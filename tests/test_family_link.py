"""The Family Link adapter reads tablets through the registries (ADR-0005).

No real account: devices and entities are put into the registries by hand,
with the keys and formats of docs/upstream.md, section *Which entity carries
which value*.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lares.tablets import (
    UNKNOWN,
    get_adapter,
)
from custom_components.lares.tablets.family_link import (
    FAMILY_LINK_DOMAIN,
    FamilyLinkAdapter,
)


@pytest.fixture
def family_link_entry(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.LOADED)
    entry.add_to_hass(hass)
    return entry


def _device(hass: HomeAssistant, entry: MockConfigEntry, name: str, kind="tablet"):
    """A tablet (switch without key plus the bonus sensor), an account (keyed
    switches, no bonus sensor), or a bare device."""
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={(FAMILY_LINK_DOMAIN, name)},
        name=name,
    )
    if kind == "tablet":
        _entity(hass, entry, device, "switch", f"{name}-switch", None)
        _entity(hass, entry, device, "sensor", f"{name}-bonus", "device_active_bonus")
    elif kind == "account":
        for key in ("bedtime", "school_time", "daily_limit"):
            _entity(hass, entry, device, "switch", f"{name}-{key}", key)
    return device


def _sensor(hass, entry, device, key, state, attributes=None):
    entity = _entity(hass, entry, device, "sensor", f"{device.name}-{key}", key)
    hass.states.async_set(entity.entity_id, state, attributes or {})
    return entity


def _entity(hass, entry, device, domain, unique_id, translation_key):
    return er.async_get(hass).async_get_or_create(
        domain,
        FAMILY_LINK_DOMAIN,
        unique_id,
        config_entry=entry,
        device_id=device.id,
        translation_key=translation_key,
    )


def test_family_link_is_the_default(hass: HomeAssistant) -> None:
    assert isinstance(get_adapter(hass), FamilyLinkAdapter)


def test_without_the_integration_there_is_no_tablet(hass: HomeAssistant) -> None:
    adapter = FamilyLinkAdapter()
    assert not adapter.available(hass)
    assert adapter.tablets(hass) == []
    assert adapter.read(hass, "no-such-device") is UNKNOWN


def test_an_entry_not_loaded_offers_nothing(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(
        domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.SETUP_RETRY
    )
    entry.add_to_hass(hass)
    _device(hass, entry, "Blue tablet")
    adapter = FamilyLinkAdapter()
    assert not adapter.available(hass)
    assert adapter.tablets(hass) == []


def test_only_tablets_are_offered_not_accounts(
    hass: HomeAssistant, family_link_entry
) -> None:
    blue = _device(hass, family_link_entry, "Blue tablet")
    green = _device(hass, family_link_entry, "Green tablet")
    _device(hass, family_link_entry, "Account", kind="account")
    _device(hass, family_link_entry, "Bare", kind="bare")
    # A switch without a key alone is not a tablet: no bonus sensor.
    odd = _device(hass, family_link_entry, "Odd", kind="bare")
    _entity(hass, family_link_entry, odd, "switch", "odd-switch", None)
    dr.async_get(hass).async_update_device(green.id, name_by_user="Alex's tablet")

    adapter = FamilyLinkAdapter()
    assert adapter.available(hass)
    assert [(t.device_id, t.name) for t in adapter.tablets(hass)] == [
        (green.id, "Alex's tablet"),
        (blue.id, "Blue tablet"),
    ]


MIN = {"unit_of_measurement": "min"}


def _switch(hass, entry, device, state="on", locked=None):
    entity = next(
        e
        for e in er.async_entries_for_device(er.async_get(hass), device.id)
        if e.domain == "switch" and e.translation_key is None
    )
    hass.states.async_set(entity.entity_id, state, {"locked": locked})
    return entity


async def test_a_bonus_is_running(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    bonus = er.async_entries_for_device(er.async_get(hass), device.id)
    bonus = next(e for e in bonus if e.translation_key == "device_active_bonus")
    hass.states.async_set(bonus.entity_id, "25", {**MIN, "bonus_granted_minutes": 30})
    reported = hass.states.get(bonus.entity_id).last_reported
    _sensor(hass, family_link_entry, device, "device_screen_time_remaining", "25", MIN)
    _sensor(hass, family_link_entry, device, "device_daily_screen_time", "95.4", MIN)
    _switch(hass, family_link_entry, device, state="on", locked=False)

    reading = FamilyLinkAdapter().read(hass, device.id)
    assert reading.time_left == 25
    assert reading.ends_at == reported + timedelta(minutes=25)
    assert reading.screen_time_today == 95
    assert reading.locked is False


async def test_no_bonus_has_no_end(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    entities = er.async_entries_for_device(er.async_get(hass), device.id)
    bonus = next(e for e in entities if e.translation_key == "device_active_bonus")
    hass.states.async_set(bonus.entity_id, "0", MIN)
    _sensor(hass, family_link_entry, device, "device_screen_time_remaining", "40", MIN)

    reading = FamilyLinkAdapter().read(hass, device.id)
    assert reading.time_left == 40  # the rest of the daily limit
    assert reading.ends_at is None


async def test_no_daily_limit_and_no_bonus_is_unknown_not_zero(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _sensor(
        hass, family_link_entry, device, "device_screen_time_remaining", "unknown", MIN
    )
    assert FamilyLinkAdapter().read(hass, device.id).time_left is None


async def test_switch_off_is_not_locked(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _switch(hass, family_link_entry, device, state="off", locked=False)
    assert FamilyLinkAdapter().read(hass, device.id).locked is False


@pytest.mark.parametrize(("locked", "expected"), [(True, True), (None, None)])
async def test_locked_comes_from_the_attribute(
    hass: HomeAssistant, family_link_entry, locked, expected
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _switch(hass, family_link_entry, device, state="off", locked=locked)
    assert FamilyLinkAdapter().read(hass, device.id).locked is expected


def _restriction(hass, entry, device, **attributes):
    _sensor(
        hass,
        entry,
        device,
        "device_next_restriction",
        "Bedtime starts at some time",  # a sentence, never parsed
        {
            k: v.isoformat() if hasattr(v, "isoformat") else v
            for k, v in attributes.items()
        },
    )


async def test_bedtime_ahead(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    start = dt_util.utcnow() + timedelta(hours=2)
    _restriction(
        hass,
        family_link_entry,
        device,
        bedtime_active=False,
        bedtime_start=start,
        bedtime_end=start + timedelta(hours=10),
        next_scheduled_type="bedtime",
        next_scheduled_start=start + timedelta(days=1),
    )
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime == start


async def test_bedtime_running_or_passed_is_the_next_one(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    start = dt_util.utcnow() - timedelta(hours=1)
    tomorrow = start + timedelta(days=1)
    _restriction(
        hass,
        family_link_entry,
        device,
        bedtime_active=True,
        bedtime_start=start,
        bedtime_end=start + timedelta(hours=10),
        next_scheduled_type="bedtime",
        next_scheduled_start=tomorrow,
    )
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime == tomorrow


async def test_bedtime_passed_and_next_is_school_time(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    start = dt_util.utcnow() - timedelta(hours=12)
    _restriction(
        hass,
        family_link_entry,
        device,
        bedtime_active=False,
        bedtime_start=start,
        bedtime_end=start + timedelta(hours=10),
        next_scheduled_type="school_time",
        next_scheduled_start=start + timedelta(days=1),
    )
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime is None


async def test_no_bedtime_attributes_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _restriction(hass, family_link_entry, device, bedtime_active=False)
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime is None


async def test_a_renamed_entity_is_still_found(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    entity = _sensor(
        hass, family_link_entry, device, "device_screen_time_remaining", "12", MIN
    )
    er.async_get(hass).async_update_entity(entity.entity_id, new_entity_id="sensor.x")
    hass.states.async_set("sensor.x", "13", MIN)
    assert FamilyLinkAdapter().read(hass, device.id).time_left == 13


async def test_entities_of_other_platforms_are_ignored(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    other = er.async_get(hass).async_get_or_create(
        "sensor",
        "other",
        "x",
        config_entry=family_link_entry,
        device_id=device.id,
        translation_key="device_screen_time_remaining",
    )
    hass.states.async_set(other.entity_id, "5", MIN)
    assert FamilyLinkAdapter().read(hass, device.id).time_left is None


@pytest.mark.parametrize("state", [STATE_UNAVAILABLE, STATE_UNKNOWN, "soon"])
async def test_unavailable_values_are_unknown_never_zero(
    hass: HomeAssistant, family_link_entry, state
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    for key in (
        "device_active_bonus",
        "device_screen_time_remaining",
        "device_daily_screen_time",
    ):
        _sensor(hass, family_link_entry, device, key, state, MIN)

    assert FamilyLinkAdapter().read(hass, device.id) == UNKNOWN


async def test_a_missing_unit_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _sensor(hass, family_link_entry, device, "device_screen_time_remaining", "20")
    assert FamilyLinkAdapter().read(hass, device.id).time_left is None
