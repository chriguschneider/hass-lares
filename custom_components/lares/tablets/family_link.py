"""Tablets through HAFamilyLink, domain ``familylink`` (ADR-0005).

The only module that knows that name. What was measured about the
integration is in docs/upstream.md. Without it there is no tablet, and
nothing else notices.

Entities are found through the device and the entity registry, never by
composing an entity ID, so a renamed entity still works.
"""

from __future__ import annotations

from datetime import datetime

from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import (
    STATE_OFF,
    STATE_ON,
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

# Which entity of a device carries which value: (platform, translation_key).
# Empty on purpose: docs/upstream.md does not yet say which entities
# HAFamilyLink creates per device, and nothing here is guessed. Until it is
# measured every value is unknown. Keys: time_left, ends_at,
# screen_time_today, next_bedtime, locked.
ENTITY_KEYS: dict[str, tuple[str, str]] = {}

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


def _has_switch(entities: er.EntityRegistry, device_id: str) -> bool:
    # A tablet is a device with a switch: the actions of HAFamilyLink take
    # the switch of the device (docs/upstream.md).
    return any(
        entity.domain == Platform.SWITCH and entity.platform == FAMILY_LINK_DOMAIN
        for entity in er.async_entries_for_device(entities, device_id)
    )


def _minutes(state: State | None) -> int | None:
    """Whole minutes of a duration sensor, in the unit it reports."""
    if state is None or state.state in (STATE_UNKNOWN, STATE_UNAVAILABLE):
        return None
    factor = _MINUTES_PER_UNIT.get(state.attributes.get("unit_of_measurement"))
    if factor is None:
        return None
    try:
        return round(float(state.state) * factor)
    except ValueError:
        return None


def _timestamp(state: State | None) -> datetime | None:
    if state is None or state.state in (STATE_UNKNOWN, STATE_UNAVAILABLE):
        return None
    return dt_util.parse_datetime(state.state)


def _on_off(state: State | None) -> bool | None:
    if state is None:
        return None
    return {STATE_ON: True, STATE_OFF: False}.get(state.state)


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
                if device.disabled or not _has_switch(entities, device.id):
                    continue
                name = device.name_by_user or device.name or device.id
                found[device.id] = Tablet(device_id=device.id, name=name)
        return sorted(found.values(), key=lambda tablet: tablet.name.casefold())

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        if dr.async_get(hass).async_get(device_id) is None:
            return UNKNOWN
        states: dict[str, State | None] = {}
        entities = er.async_entries_for_device(er.async_get(hass), device_id)
        for key, (domain, translation_key) in ENTITY_KEYS.items():
            entity = next(
                (
                    entity
                    for entity in entities
                    if entity.platform == FAMILY_LINK_DOMAIN
                    and entity.domain == domain
                    and entity.translation_key == translation_key
                ),
                None,
            )
            states[key] = hass.states.get(entity.entity_id) if entity else None
        return TabletReading(
            time_left=_minutes(states.get("time_left")),
            ends_at=_timestamp(states.get("ends_at")),
            screen_time_today=_minutes(states.get("screen_time_today")),
            next_bedtime=_timestamp(states.get("next_bedtime")),
            locked=_on_off(states.get("locked")),
        )
