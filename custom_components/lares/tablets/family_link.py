"""Tablets through HAFamilyLink, domain ``familylink`` (ADR-0005).

The only module that knows that name. What was measured about the
integration is in docs/upstream.md, section *Which entity carries which
value*; "upstream.md" below means that section. Without the integration there
is no tablet, and nothing else notices.

Entities are found through the device and the entity registry, never by
composing an entity ID, so a renamed entity still works.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import (
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
    Platform,
    UnitOfTime,
)
from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from . import UNKNOWN, Tablet, TabletReading

FAMILY_LINK_DOMAIN = "familylink"

# translation_keys of the sensors of a tablet (upstream.md, table of entities).
KEY_BONUS = "device_active_bonus"
KEY_TIME_LEFT = "device_screen_time_remaining"
KEY_SCREEN_TIME = "device_daily_screen_time"
KEY_RESTRICTION = "device_next_restriction"

_MINUTES_PER_UNIT = {
    UnitOfTime.SECONDS: 1 / 60,
    UnitOfTime.MINUTES: 1,
    UnitOfTime.HOURS: 60,
}


def _entries(hass: HomeAssistant) -> list[str]:
    return [
        entry.entry_id
        for entry in hass.config_entries.async_entries(FAMILY_LINK_DOMAIN)
        if entry.state is ConfigEntryState.LOADED
    ]


def _find(
    entities: list[er.RegistryEntry], domain: str, translation_key: str | None
) -> er.RegistryEntry | None:
    # Always filtered by platform: other integrations can add entities to the
    # same device (upstream.md, "Two kinds of device").
    return next(
        (
            entity
            for entity in entities
            if entity.platform == FAMILY_LINK_DOMAIN
            and entity.domain == domain
            and entity.translation_key == translation_key
        ),
        None,
    )


def _is_tablet(entities: list[er.RegistryEntry]) -> bool:
    # The account of a child has switches too, each with a translation_key; a
    # tablet has one without, and the sensor device_active_bonus, which no
    # account has (upstream.md, "Two kinds of device").
    return (
        _find(entities, Platform.SWITCH, None) is not None
        and _find(entities, Platform.SENSOR, KEY_BONUS) is not None
    )


def _usable(state: State | None) -> State | None:
    if state is None or state.state in (STATE_UNKNOWN, STATE_UNAVAILABLE):
        return None
    return state


def _minutes(state: State | None) -> float | None:
    """Minutes of a duration sensor, in the unit it reports."""
    state = _usable(state)
    if state is None:
        return None
    factor = _MINUTES_PER_UNIT.get(state.attributes.get("unit_of_measurement"))
    if factor is None:
        return None
    try:
        return float(state.state) * factor
    except ValueError:
        return None


def _whole(minutes: float | None) -> int | None:
    return None if minutes is None else round(minutes)


def _parse(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    return dt_util.parse_datetime(value)


def _bedtime(state: State | None, now: datetime) -> datetime | None:
    """The next bedtime from the attributes of device_next_restriction.

    Never the state, which is a sentence in English (upstream.md). Today's
    bedtime while it lies ahead, else the next scheduled window if it is a
    bedtime, else unknown (school time is not a bedtime).
    """
    state = _usable(state)
    if state is None:
        return None
    today = _parse(state.attributes.get("bedtime_start"))
    if today is not None and today > now:
        return today
    if state.attributes.get("next_scheduled_type") == "bedtime":
        return _parse(state.attributes.get("next_scheduled_start"))
    return None


def _locked(state: State | None) -> bool | None:
    """The attribute ``locked`` of the switch, not its state: the switch is
    off too when the time is used up or in bedtime (upstream.md)."""
    if state is None:
        return None
    value = state.attributes.get("locked")
    return value if isinstance(value, bool) else None


class FamilyLinkAdapter:
    """Reads tablets from HAFamilyLink."""

    def available(self, hass: HomeAssistant) -> bool:
        return bool(_entries(hass))

    def tablets(self, hass: HomeAssistant) -> list[Tablet]:
        devices = dr.async_get(hass)
        entities = er.async_get(hass)
        found: dict[str, Tablet] = {}
        for entry_id in _entries(hass):
            for device in dr.async_entries_for_config_entry(devices, entry_id):
                if device.disabled:
                    continue
                if not _is_tablet(er.async_entries_for_device(entities, device.id)):
                    continue
                name = device.name_by_user or device.name or device.id
                found[device.id] = Tablet(device_id=device.id, name=name)
        return sorted(found.values(), key=lambda tablet: tablet.name.casefold())

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        if dr.async_get(hass).async_get(device_id) is None:
            return UNKNOWN
        entities = er.async_entries_for_device(er.async_get(hass), device_id)

        def state(domain: str, translation_key: str | None) -> State | None:
            entity = _find(entities, domain, translation_key)
            return hass.states.get(entity.entity_id) if entity else None

        bonus_state = state(Platform.SENSOR, KEY_BONUS)
        bonus = _minutes(bonus_state)
        # No entity says when the time ends: the last report of the bonus
        # plus its minutes, and only while a bonus runs; a daily limit runs by
        # use and has no end by the clock (upstream.md).
        ends_at = (
            bonus_state.last_reported + timedelta(minutes=bonus)
            if bonus_state is not None and bonus is not None and bonus > 0
            else None
        )
        return TabletReading(
            time_left=_whole(_minutes(state(Platform.SENSOR, KEY_TIME_LEFT))),
            ends_at=ends_at,
            screen_time_today=_whole(_minutes(state(Platform.SENSOR, KEY_SCREEN_TIME))),
            next_bedtime=_bedtime(
                state(Platform.SENSOR, KEY_RESTRICTION), dt_util.utcnow()
            ),
            locked=_locked(state(Platform.SWITCH, None)),
        )
