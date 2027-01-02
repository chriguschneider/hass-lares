"""Shared pytest fixtures.

``enable_custom_integrations`` (autouse) makes every test that requests the
``hass`` fixture load the custom component from the repo tree. Tests that
do not use ``hass`` (pure-Python and metadata tests) are unaffected.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser

from custom_components.lares.const import CONF_PARENTS, DOMAIN
from custom_components.lares.tablets import DATA_ADAPTER

from .fake_tablets import FakeTablets


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load custom_components/ from this repo in every hass test."""
    return


@dataclass
class Users:
    """Home Assistant users of an invented family (ADR-0002)."""

    robin: MockUser
    kim: MockUser
    alex: MockUser
    sam: MockUser
    inactive: MockUser
    system: MockUser


@pytest.fixture
def users(hass) -> Users:
    """Parents Robin and Kim, children Alex and Sam, and two not offered."""
    return Users(
        robin=MockUser(name="Robin").add_to_hass(hass),
        kim=MockUser(name="Kim").add_to_hass(hass),
        alex=MockUser(name="Alex").add_to_hass(hass),
        sam=MockUser(name="Sam").add_to_hass(hass),
        inactive=MockUser(name="Gone", is_active=False).add_to_hass(hass),
        system=MockUser(name="Supervisor", system_generated=True).add_to_hass(hass),
    )


@pytest.fixture
def config_entry(hass) -> MockConfigEntry:
    """A config entry as the config flow creates it, added but not set up."""
    entry = MockConfigEntry(
        domain=DOMAIN, title="Lares", data={}, options={CONF_PARENTS: ["robin-id"]}
    )
    entry.add_to_hass(hass)
    return entry


@pytest.fixture
def tablets(hass) -> FakeTablets:
    """A fake tablet adapter in place of the real one, with no tablets yet."""
    fake = FakeTablets()
    hass.data[DATA_ADAPTER] = fake
    return fake


def state_listeners(hass) -> int:
    """Every listener on states: on the bus, and the callbacks of the trackers
    of Home Assistant that share one bus listener between them."""
    from homeassistant.helpers import event

    keyed = 0
    for key in (
        event._TRACK_STATE_CHANGE_DATA,  # noqa: SLF001
        event._TRACK_STATE_ADDED_DOMAIN_DATA,  # noqa: SLF001
        event._TRACK_STATE_REMOVED_DOMAIN_DATA,  # noqa: SLF001
    ):
        if (data := hass.data.get(key)) is not None:
            keyed += sum(len(jobs) for jobs in data.callbacks.values())
    return hass.bus.async_listeners().get("state_changed", 0) + keyed


@pytest.fixture
def mock_upstream() -> Iterator[None]:
    """Replace every upstream call the integration makes.

    Lares calls nothing (ADR-0002). If an adapter ever does, patch it here,
    so every test that sets up an entry stays off the network.
    """
    yield
