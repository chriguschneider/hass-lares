"""The Family Link adapter reads tablets through the registries (ADR-0005).

No real account: devices and entities are put into the registries by hand.
Which entities HAFamilyLink creates is not measured yet (docs/upstream.md),
so the reading tests map made-up translation keys, named ``test_*``.
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lares.tablets import (
    UNKNOWN,
    TabletReading,
    family_link,
    get_adapter,
)
from custom_components.lares.tablets.family_link import (
    FAMILY_LINK_DOMAIN,
    FamilyLinkAdapter,
)

KEYS = {
    "time_left": ("sensor", "test_time_left"),
    "ends_at": ("sensor", "test_ends_at"),
    "screen_time_today": ("sensor", "test_screen_time"),
    "next_bedtime": ("sensor", "test_bedtime"),
    "locked": ("switch", "test_locked"),
}


@pytest.fixture
def family_link_entry(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.LOADED)
    entry.add_to_hass(hass)
    return entry


def _device(hass: HomeAssistant, entry: MockConfigEntry, name: str, switch=True):
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={(FAMILY_LINK_DOMAIN, name)},
        name=name,
    )
    if switch:
        _entity(hass, entry, device, "switch", f"{name}-switch", None)
    return device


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


def test_devices_with_a_switch_are_tablets(
    hass: HomeAssistant, family_link_entry
) -> None:
    blue = _device(hass, family_link_entry, "Blue tablet")
    green = _device(hass, family_link_entry, "Green tablet")
    _device(hass, family_link_entry, "Account", switch=False)
    dr.async_get(hass).async_update_device(green.id, name_by_user="Alex's tablet")

    adapter = FamilyLinkAdapter()
    assert adapter.available(hass)
    assert [(t.device_id, t.name) for t in adapter.tablets(hass)] == [
        (green.id, "Alex's tablet"),
        (blue.id, "Blue tablet"),
    ]


def test_nothing_is_read_until_the_entities_are_measured(
    hass: HomeAssistant, family_link_entry
) -> None:
    # docs/upstream.md does not say yet which entity carries which value.
    assert family_link.ENTITY_KEYS == {}
    device = _device(hass, family_link_entry, "Blue tablet")
    assert FamilyLinkAdapter().read(hass, device.id) == UNKNOWN


async def test_values_are_read_through_the_registry(
    hass: HomeAssistant, family_link_entry, monkeypatch
) -> None:
    monkeypatch.setattr(family_link, "ENTITY_KEYS", KEYS)
    device = _device(hass, family_link_entry, "Blue tablet")
    ids = {
        key: _entity(
            hass, family_link_entry, device, domain, f"blue-{key}", translation_key
        ).entity_id
        for key, (domain, translation_key) in KEYS.items()
    }
    hass.states.async_set(ids["time_left"], "0.5", {"unit_of_measurement": "h"})
    hass.states.async_set(ids["ends_at"], "2027-01-01T17:30:00+00:00")
    hass.states.async_set(
        ids["screen_time_today"], "95", {"unit_of_measurement": "min"}
    )
    hass.states.async_set(ids["next_bedtime"], "2027-01-01T19:00:00+00:00")
    hass.states.async_set(ids["locked"], "off")

    assert FamilyLinkAdapter().read(hass, device.id) == TabletReading(
        time_left=30,
        ends_at=datetime(2027, 1, 1, 17, 30, tzinfo=UTC),
        screen_time_today=95,
        next_bedtime=datetime(2027, 1, 1, 19, tzinfo=UTC),
        locked=False,
    )

    # A renamed entity is still found: nothing composes entity IDs.
    registry = er.async_get(hass)
    registry.async_update_entity(ids["time_left"], new_entity_id="sensor.renamed")
    hass.states.async_set("sensor.renamed", "12", {"unit_of_measurement": "min"})
    assert FamilyLinkAdapter().read(hass, device.id).time_left == 12


@pytest.mark.parametrize("state", [STATE_UNAVAILABLE, STATE_UNKNOWN, "soon"])
async def test_unavailable_values_are_unknown_never_zero(
    hass: HomeAssistant, family_link_entry, monkeypatch, state
) -> None:
    monkeypatch.setattr(family_link, "ENTITY_KEYS", KEYS)
    device = _device(hass, family_link_entry, "Blue tablet")
    for key, (domain, translation_key) in KEYS.items():
        entity = _entity(
            hass, family_link_entry, device, domain, f"blue-{key}", translation_key
        )
        hass.states.async_set(entity.entity_id, state, {"unit_of_measurement": "min"})

    assert FamilyLinkAdapter().read(hass, device.id) == UNKNOWN


async def test_a_missing_entity_or_unit_is_unknown(
    hass: HomeAssistant, family_link_entry, monkeypatch
) -> None:
    monkeypatch.setattr(family_link, "ENTITY_KEYS", KEYS)
    device = _device(hass, family_link_entry, "Blue tablet")
    entity = _entity(
        hass, family_link_entry, device, "sensor", "blue-left", "test_time_left"
    )
    hass.states.async_set(entity.entity_id, "20")  # no unit

    assert FamilyLinkAdapter().read(hass, device.id) == UNKNOWN
