"""Screen time per day, read from the statistics of the recorder (ADR-0010).

Home Assistant compiles long-term statistics for the screen time sensor of
every device; nothing is kept here. Read only, and nothing of it is logged.
The recorder is an ``after_dependency``: without it every past day is unknown.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .tablets import get_adapter

WEEK_DAYS = 7


def week_days(today: date) -> list[date]:
    """The last seven days, today last."""
    return [today - timedelta(days=back) for back in range(WEEK_DAYS - 1, -1, -1)]


async def async_daily_change(
    hass: HomeAssistant, entity_ids: list[str], first: date
) -> dict[str, dict[date, float]]:
    """Minutes per entity and local day from ``first`` on; a day without a row
    is missing. Empty without the recorder, without entities or when it fails.
    """
    if not entity_ids or "recorder" not in hass.config.components:
        return {}
    # Imported here: the recorder is only an after_dependency.
    from homeassistant.components.recorder import get_instance
    from homeassistant.components.recorder.statistics import statistics_during_period

    start = datetime.combine(first, time(0), tzinfo=dt_util.get_default_time_zone())
    try:
        rows = await get_instance(hass).async_add_executor_job(
            statistics_during_period,
            hass,
            start,
            None,
            set(entity_ids),
            "day",
            {"duration": "min"},
            {"change"},
        )
    except Exception:  # noqa: BLE001 - the chart shows unknown days instead
        return {}
    found: dict[str, dict[date, float]] = {}
    for entity_id, items in rows.items():
        days: dict[date, float] = {}
        for item in items:
            change = item.get("change")
            if change is None:
                continue
            day = dt_util.as_local(dt_util.utc_from_timestamp(item["start"])).date()
            days[day] = days.get(day, 0.0) + float(change)
        found[entity_id] = days
    return found


async def async_screen_week(
    hass: HomeAssistant, devices_by_child: dict[str, tuple[str, ...]]
) -> dict[str, Any]:
    """``{"days": [...7 ISO dates, today last], "children": [...]}``.

    Per day the sum over the devices that have a row, ``None`` when none has;
    a negative sum is 0. Today is the live value when every device of the
    child knows it, else the statistics.
    """
    adapter = get_adapter(hass)
    today = dt_util.now().date()
    days = week_days(today)
    entities = {
        device_id: adapter.screen_time_entity(hass, device_id)
        for devices in devices_by_child.values()
        for device_id in devices
    }
    found = await async_daily_change(
        hass, sorted({e for e in entities.values() if e is not None}), days[0]
    )
    children = []
    for child_id, devices in devices_by_child.items():
        minutes: list[int | None] = []
        for day in days:
            values = [
                found[entity][day]
                for device_id in devices
                if (entity := entities[device_id]) in found and day in found[entity]
            ]
            total = max(sum(values), 0) if values else None
            if day == today:
                live = [adapter.read(hass, d).screen_time_today for d in devices]
                if all(value is not None for value in live):
                    total = sum(live)
            minutes.append(None if total is None else round(total))
        children.append({"child": child_id, "minutes": minutes})
    return {"days": [day.isoformat() for day in days], "children": children}


# -- lares/statistics (#131) -------------------------------------------------

PERIODS = ("day", "week", "month", "year")
HOURS = 24
# Month opens with the last 30 days, Year with the last 12 months (ADR-0010).
ROLLING_DAYS = 30
YEAR_MONTHS = 12


@dataclass(frozen=True)
class Window:
    """What one answer covers, worked out in the time zone of Home Assistant.

    ``columns`` are hours (day), dates (week, month) or the first day of a
    month (year). ``end`` is the last day included, today while rolling.
    ``before`` is the compared range, both days included.
    """

    period: str
    offset: int
    today: date
    hour: int
    start: date
    end: date
    columns: list[Any]
    rolling: bool
    now: int | None
    before: tuple[date, date]

    def days(self) -> list[date]:
        """Every day of the window up to today."""
        return _days(self.start, min(self.end, self.today))


def _days(first: date, last: date) -> list[date]:
    return [first + timedelta(days=n) for n in range((last - first).days + 1)]


def _month(first: date, months: int) -> date:
    """The first of the month ``months`` after the month of ``first``."""
    index = first.year * 12 + first.month - 1 + months
    return date(index // 12, index % 12 + 1, 1)


def _month_end(first: date) -> date:
    return _month(first, 1) - timedelta(days=1)


def _year_before(day: date) -> date:
    """The same date a year earlier; the 29th of February becomes the 28th."""
    try:
        return day.replace(year=day.year - 1)
    except ValueError:
        return day.replace(year=day.year - 1, day=28)


def window(period: str, offset: int, now: datetime) -> Window:
    """The columns and the compared range of a period; ``now`` is local."""
    today = now.date()
    rolling = False
    current = None
    if period == "day":
        start = end = today + timedelta(days=offset)
        columns: list[Any] = list(range(HOURS))
        before = (start - timedelta(days=1),) * 2
        if offset == 0:
            current = now.hour
    elif period == "week":
        start = today - timedelta(days=today.weekday() - 7 * offset)
        end = start + timedelta(days=6)
        columns = _days(start, end)
        # This week only up to today's weekday, so both cover as many days.
        last = today.weekday() if offset == 0 else 6
        before = (start - timedelta(days=7), start - timedelta(days=7 - last))
        if offset == 0:
            current = today.weekday()
    elif period == "month":
        if offset == 0:
            rolling = True
            start, end = today - timedelta(days=ROLLING_DAYS - 1), today
            before = (start - timedelta(days=ROLLING_DAYS), start - timedelta(days=1))
            current = ROLLING_DAYS - 1
        else:
            start = _month(today.replace(day=1), offset)
            end = _month_end(start)
            before = (_month(start, -1), start - timedelta(days=1))
        columns = _days(start, end)
    elif period == "year":
        if offset == 0:
            rolling = True
            start = _month(today.replace(day=1), 1 - YEAR_MONTHS)
            end = today
            before = (_year_before(start), _year_before(today))
            current = YEAR_MONTHS - 1
        else:
            start = date(today.year + offset, 1, 1)
            end = date(start.year, 12, 31)
            before = (date(start.year - 1, 1, 1), date(start.year - 1, 12, 31))
        columns = [_month(start, n) for n in range(YEAR_MONTHS)]
    else:
        raise ValueError(period)
    return Window(
        period=period,
        offset=offset,
        today=today,
        hour=now.hour,
        start=start,
        end=end,
        columns=columns,
        rolling=rolling,
        now=current,
        before=before,
    )


def hour_exists(day: date, hour: int) -> bool:
    """False for the hour skipped when summer time begins."""
    local = datetime.combine(day, time(hour), tzinfo=dt_util.get_default_time_zone())
    return dt_util.as_local(dt_util.as_utc(local)).hour == hour


def _column_name(period: str, column: Any) -> Any:
    if period == "day":
        return column
    if period == "year":
        return f"{column.year:04d}-{column.month:02d}"
    return column.isoformat()


async def _changes(
    hass: HomeAssistant,
    entity_ids: list[str],
    start: datetime,
    end: datetime | None,
    period: str,
) -> dict[str, list[tuple[datetime, float]]]:
    """The ``change`` rows per entity with their local start; empty without
    the recorder, without entities or when it fails."""
    if not entity_ids or "recorder" not in hass.config.components:
        return {}
    # Imported here: the recorder is only an after_dependency.
    from homeassistant.components.recorder import get_instance
    from homeassistant.components.recorder.statistics import statistics_during_period

    try:
        rows = await get_instance(hass).async_add_executor_job(
            statistics_during_period,
            hass,
            start,
            end,
            set(entity_ids),
            period,
            {"duration": "min"},
            {"change"},
        )
    except Exception:  # noqa: BLE001 - unknown instead of an error
        return {}
    return {
        entity_id: [
            (
                dt_util.as_local(dt_util.utc_from_timestamp(item["start"])),
                float(item["change"]),
            )
            for item in items
            if item.get("change") is not None
        ]
        for entity_id, items in rows.items()
    }


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(0), tzinfo=dt_util.get_default_time_zone())


def _rounded(value: float | None) -> int | None:
    return None if value is None else round(max(value, 0))


def _mean(values: list[float]) -> int | None:
    return _rounded(sum(values) / len(values)) if values else None


class _Child:
    """The numbers of one child from the rows of its devices."""

    def __init__(
        self,
        win: Window,
        devices: tuple[str, ...],
        entities: dict[str, str | None],
        daily: dict[str, dict[date, float]],
        hourly: dict[str, dict[tuple[date, int], float]],
        live: dict[str, float] | None,
    ) -> None:
        self.win = win
        self.devices = devices
        self.entities = entities
        self.daily = daily
        self.hourly = hourly
        self.live = live

    def device_day(self, device_id: str, day: date) -> float | None:
        if day == self.win.today and self.live is not None:
            return self.live[device_id]
        entity = self.entities[device_id]
        return self.daily.get(entity, {}).get(day) if entity else None

    def day(self, day: date) -> float | None:
        if day > self.win.today:
            return None
        values = [
            value
            for device_id in self.devices
            if (value := self.device_day(device_id, day)) is not None
        ]
        return max(sum(values), 0) if values else None

    def known(self, first: date, last: date) -> list[float]:
        return [
            value
            for day in _days(first, min(last, self.win.today))
            if (value := self.day(day)) is not None
        ]

    def hour(self, day: date, hour: int) -> float | None:
        values = [
            self.hourly[entity][(day, hour)]
            for device_id in self.devices
            if (entity := self.entities[device_id]) in self.hourly
            and (day, hour) in self.hourly[entity]
        ]
        return max(sum(values), 0) if values else None

    def hours(self) -> list[int | None]:
        win = self.win
        day = win.start
        minutes: list[int | None] = []
        for hour in win.columns:
            if not hour_exists(day, hour) or (win.now is not None and hour > win.now):
                minutes.append(None)
            elif hour == win.now and self.live is not None:
                # The running hour has no row yet: the live total minus the
                # hours that are over.
                finished = [
                    value
                    for h in range(hour)
                    if (value := self.hour(day, h)) is not None
                ]
                minutes.append(_rounded(sum(self.live.values()) - sum(finished)))
            else:
                minutes.append(_rounded(self.hour(day, hour)))
        return minutes

    def columns(self) -> list[int | None]:
        win = self.win
        if win.period == "day":
            return self.hours()
        if win.period == "year":
            return [
                _mean(
                    self.known(max(first, win.start), min(_month_end(first), win.end))
                )
                for first in win.columns
            ]
        return [_rounded(self.day(day)) for day in win.columns]

    def heat(self) -> list[list[int | None]]:
        """Minutes per weekday and hour over the days the statistics know."""
        win = self.win
        if win.period == "day":
            return []
        sums = [[0.0] * HOURS for _ in range(7)]
        counts = [[0] * HOURS for _ in range(7)]
        known = {
            day
            for device_id in self.devices
            if (entity := self.entities[device_id]) in self.hourly
            for (day, _hour) in self.hourly[entity]
        }
        for day in win.days():
            if day not in known:
                continue
            # Today only with the hours that are over.
            last = win.hour if day == win.today else HOURS
            for hour in range(last):
                sums[day.weekday()][hour] += self.hour(day, hour) or 0
                counts[day.weekday()][hour] += 1
        return [
            [
                _rounded(total / count) if count else None
                for total, count in zip(sums[weekday], counts[weekday], strict=True)
            ]
            for weekday in range(7)
        ]

    def device_sums(self, hass: HomeAssistant) -> list[dict[str, Any]]:
        adapter = get_adapter(hass)
        found = []
        for device_id in self.devices:
            values = [
                value
                for day in self.win.days()
                if (value := self.device_day(device_id, day)) is not None
            ]
            found.append(
                {
                    "name": adapter.name(hass, device_id),
                    "minutes": _rounded(sum(values)) if values else None,
                }
            )
        return found


def _by_day(rows: dict[str, list[tuple[datetime, float]]]) -> dict[str, dict]:
    found: dict[str, dict[date, float]] = {}
    for entity_id, items in rows.items():
        days = found.setdefault(entity_id, {})
        for start, change in items:
            days[start.date()] = days.get(start.date(), 0.0) + change
    return found


def _by_hour(rows: dict[str, list[tuple[datetime, float]]]) -> dict[str, dict]:
    found: dict[str, dict[tuple[date, int], float]] = {}
    for entity_id, items in rows.items():
        hours = found.setdefault(entity_id, {})
        for start, change in items:
            # Two rows of one local hour, when summer time ends, are added.
            key = (start.date(), start.hour)
            hours[key] = hours.get(key, 0.0) + change
    return found


async def async_statistics(
    hass: HomeAssistant, win: Window, devices_by_child: dict[str, tuple[str, ...]]
) -> dict[str, Any]:
    """The screen time of a period per child (#131, ADR-0010).

    Only the devices a child has now count, also for the past. Unknown is
    ``None``, never 0; averages count known days only.
    """
    adapter = get_adapter(hass)
    entities = {
        device_id: adapter.screen_time_entity(hass, device_id)
        for devices in devices_by_child.values()
        for device_id in devices
    }
    ids = sorted({e for e in entities.values() if e is not None})
    after = _midnight(win.end + timedelta(days=1))
    first = min(win.start, win.before[0])
    daily = _by_day(await _changes(hass, ids, _midnight(first), after, "day"))
    hourly = _by_hour(await _changes(hass, ids, _midnight(win.start), after, "hour"))
    # Month rows are few; any of them before the start is a known day.
    earlier = await _changes(
        hass, ids, dt_util.utc_from_timestamp(0), _midnight(win.start), "month"
    )

    children = []
    for child_id, devices in devices_by_child.items():
        live_values = {d: adapter.read(hass, d).screen_time_today for d in devices}
        live = (
            live_values
            if devices and all(v is not None for v in live_values.values())
            else None
        )
        child = _Child(win, devices, entities, daily, hourly, live)
        children.append(
            {
                "child": child_id,
                "minutes": child.columns(),
                "average": _mean(child.known(win.start, win.end)),
                "before": _mean(child.known(*win.before)),
                "devices": child.device_sums(hass),
                "heat": child.heat(),
            }
        )
    return {
        "period": win.period,
        "offset": win.offset,
        "start": win.start.isoformat(),
        "end": win.end.isoformat(),
        "rolling": win.rolling,
        "back": any(earlier.values()),
        "now": win.now,
        "columns": [_column_name(win.period, c) for c in win.columns],
        "children": children,
    }
