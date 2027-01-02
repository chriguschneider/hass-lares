"""Statistics of screen time, apps and the account (ADR-0010).

Home Assistant compiles long-term statistics for the screen time sensor of
every device; the app times come from what ``usage.py`` keeps and the Nuces
from the bookings. Read only and computed per request: nothing is cached here,
and nothing of it is logged. The recorder is an ``after_dependency``: without
it every past day is unknown.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .ledger import (
    KIND_DAILY,
    KIND_GIVEN,
    KIND_POCKET_MONEY,
    KIND_TABLET,
    KIND_TAKEN,
    Ledger,
)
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


# -- apps and Nuces (#132) ---------------------------------------------------


class _Kept:
    """The kept app times of one child, summed over the devices it has now.

    A day is kept when one of them has an entry, even an empty one.
    """

    def __init__(self, kept: dict[str, Any] | None, devices: tuple[str, ...]) -> None:
        kept = kept or {}
        self.names: dict[str, str] = kept.get("names", {})
        self._always: dict[str, list[str]] = kept.get("always", {})
        self.days: dict[date, dict[str, float]] = {}
        for iso, by_device in kept.get("days", {}).items():
            chosen = [by_device[d] for d in devices if d in by_device]
            if not chosen:
                continue
            apps: dict[str, float] = {}
            for device_apps in chosen:
                for package, minutes in device_apps.items():
                    apps[package] = apps.get(package, 0.0) + minutes
            self.days[date.fromisoformat(iso)] = apps

    def always(self, day: date) -> set[str]:
        return set(self._always.get(day.isoformat(), ()))

    def always_minutes(self, day: date) -> float | None:
        """Minutes of the apps always allowed that day; ``None`` unless kept."""
        apps = self.days.get(day)
        if apps is None:
            return None
        allowed = self.always(day)
        return sum(minutes for package, minutes in apps.items() if package in allowed)

    def always_columns(
        self, child: _Child, minutes: list[int | None]
    ) -> list[int | None]:
        """Per column never more than its screen time, and only where known."""
        win = child.win
        if win.period == "day":
            return [None] * len(win.columns)
        found: list[int | None] = []
        for column, total in zip(win.columns, minutes, strict=True):
            if total is None:
                found.append(None)
                continue
            if win.period != "year":
                value = self.always_minutes(column)
                found.append(None if value is None else min(_rounded(value), total))
                continue
            # The mean per known day, only when every known day is kept.
            values: list[float] | None = []
            last = min(_month_end(column), win.end, win.today)
            for day in _days(max(column, win.start), last):
                screen = child.day(day)
                if screen is None:
                    continue
                value = self.always_minutes(day)
                if value is None:
                    values = None
                    break
                values.append(min(value, screen))
            mean = _mean(values) if values else None
            found.append(None if mean is None else min(mean, total))
        return found

    def apps(self, win: Window) -> list[dict[str, Any]]:
        """The apps of the period, most used first."""
        now_days = [day for day in win.days() if day in self.days]
        totals: dict[str, float] = {}
        allowed: dict[str, bool] = {}
        for day in now_days:
            always = self.always(day)
            for package, minutes in self.days[day].items():
                totals[package] = totals.get(package, 0.0) + minutes
                # As on the last day of the period it was used.
                allowed[package] = package in always
        before_days = _days(*win.before)
        complete = all(day in self.days for day in before_days)
        before: dict[str, float] = {}
        if complete:
            for day in before_days:
                for package, minutes in self.days[day].items():
                    before[package] = before.get(package, 0.0) + minutes
        found = []
        for package, total in sorted(
            totals.items(), key=lambda item: (-item[1], self.name(item[0]))
        ):
            change = None
            if complete:
                change = round(
                    total / len(now_days) - before.get(package, 0.0) / len(before_days)
                )
            found.append(
                {
                    "name": self.name(package),
                    "minutes": _rounded(total),
                    "always_allowed": allowed[package],
                    "change": change,
                }
            )
        return found

    def name(self, package: str) -> str:
        return self.names.get(package, package)

    def since(self) -> str | None:
        return min(self.days).isoformat() if self.days else None


_IN = frozenset({KIND_DAILY, KIND_GIVEN})
_OUT = frozenset({KIND_TABLET, KIND_POCKET_MONEY})


class _Account:
    """The bookings of one child by local day, and its balance now."""

    def __init__(
        self, win: Window, bookings: list[dict[str, Any]], balance: int
    ) -> None:
        self.win = win
        self.balance = balance
        self.bookings = [
            (dt_util.as_local(datetime.fromisoformat(b["time"])).date(), b)
            for b in bookings
        ]
        # What is before the first booking is not known; today always is.
        self.first = min((day for day, _ in self.bookings), default=win.today)
        self.first = min(self.first, win.today)

    def _sum(self, first: date, last: date, kinds: frozenset[str]) -> int:
        """Positive: what came in or went out between both days."""
        return sum(
            abs(b["amount"])
            for day, b in self.bookings
            if first <= day <= last and b["kind"] in kinds
        )

    def stand(self, last: date) -> int | None:
        """The balance at the end of ``last``."""
        last = min(last, self.win.today)
        if last < self.first:
            return None
        return self.balance - sum(b["amount"] for day, b in self.bookings if day > last)

    def _columns(self) -> list[tuple[date, date]]:
        win = self.win
        if win.period == "year":
            return [
                (max(first, win.start), min(_month_end(first), win.end))
                for first in win.columns
            ]
        return [(day, day) for day in win.columns]

    def view(self) -> dict[str, Any]:
        win = self.win
        start, end = win.start, win.end
        tablet = [
            b
            for day, b in self.bookings
            if start <= day <= end and b["kind"] == KIND_TABLET
        ]
        found: dict[str, Any] = {
            "received": self._sum(start, end, _IN),
            "taken": self._sum(start, end, frozenset({KIND_TAKEN})),
            "tablet": self._sum(start, end, frozenset({KIND_TABLET})),
            "pocket_money": self._sum(start, end, frozenset({KIND_POCKET_MONEY})),
            # With the value a Nux had when it was booked (ADR-0003).
            "minutes_released": round(
                sum(-b["amount"] * (b["value"] or 0) for b in tablet)
            ),
            "balance": self.stand(end),
            "in": [],
            "out": [],
            "stand": [],
        }
        if win.period == "day":
            return found
        for first, last in self._columns():
            if first > win.today or min(last, win.today) < self.first:
                found["in"].append(None)
                found["out"].append(None)
                found["stand"].append(None)
                continue
            found["in"].append(self._sum(first, last, _IN))
            found["out"].append(self._sum(first, last, _OUT))
            found["stand"].append(self.stand(last))
        return found


async def async_statistics(
    hass: HomeAssistant,
    win: Window,
    devices_by_child: dict[str, tuple[str, ...]],
    kept: dict[str, dict[str, Any]] | None = None,
    ledger: Ledger | None = None,
) -> dict[str, Any]:
    """The screen time, apps and Nuces of a period per child (#131, #132,
    ADR-0010).

    Only the devices a child has now count, also for the past. Unknown is
    ``None``, never 0; averages count known days only. ``kept`` are the app
    times of ``UsageRecorder.children``; nothing of them is logged.
    """
    kept = kept or {}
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

    back = any(earlier.values())

    children = []
    for child_id, devices in devices_by_child.items():
        live_values = {d: adapter.read(hass, d).screen_time_today for d in devices}
        live = (
            live_values
            if devices and all(v is not None for v in live_values.values())
            else None
        )
        child = _Child(win, devices, entities, daily, hourly, live)
        apps = _Kept(kept.get(child_id), devices)
        bookings = (
            [b for b in ledger.bookings if b["child"] == child_id] if ledger else []
        )
        balance = (
            ledger.accounts[child_id].balance
            if ledger and child_id in ledger.accounts
            else 0
        )
        account = _Account(win, bookings, balance)
        back = (
            back
            or any(day < win.start for day in apps.days)
            or any(day < win.start for day, _ in account.bookings)
        )
        minutes = child.columns()
        children.append(
            {
                "child": child_id,
                "minutes": minutes,
                "always_allowed": apps.always_columns(child, minutes),
                "average": _mean(child.known(win.start, win.end)),
                "before": _mean(child.known(*win.before)),
                "devices": child.device_sums(hass),
                "heat": child.heat(),
                "apps": apps.apps(win),
                "apps_since": apps.since(),
                "nuces": account.view(),
            }
        )
    return {
        "period": win.period,
        "offset": win.offset,
        "start": win.start.isoformat(),
        "end": win.end.isoformat(),
        "rolling": win.rolling,
        "back": back,
        "now": win.now,
        "columns": [_column_name(win.period, c) for c in win.columns],
        "children": children,
    }
