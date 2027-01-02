"""Screen time per day, read from the statistics of the recorder (ADR-0010).

Home Assistant compiles long-term statistics for the screen time sensor of
every device; nothing is kept here. Read only, and nothing of it is logged.
The recorder is an ``after_dependency``: without it every past day is unknown.
"""

from __future__ import annotations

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
