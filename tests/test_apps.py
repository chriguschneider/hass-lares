"""The apps of today: the Family Link adapter
(ADR-0005). Formats are those of docs/upstream.md, "Entities of the
account"; apps, like everybody else here, are invented."""

from __future__ import annotations

import logging

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
)

from custom_components.lares.tablets import App, AppsReading
from custom_components.lares.tablets.family_link import (
    FAMILY_LINK_DOMAIN,
    FamilyLinkAdapter,
)

from .conftest import Users
from .test_family_link import _device, _sensor

# -- the adapter --------------------------------------------------------------


@pytest.fixture
def family_link_entry(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.LOADED)
    entry.add_to_hass(hass)
    return entry


SCREEN = [
    {"name": "Drawing", "package": "a.draw", "minutes": 12.4, "time": "x"},
    {"name": "Video", "package": "a.video", "minutes": 40.0, "time": "x"},
    {"name": "Phone", "package": "a.phone", "minutes": 9.6, "time": "x"},
    {"name": "Blip", "package": "a.blip", "minutes": 0.2, "time": "x"},
    {"name": "Unused", "package": "a.unused", "minutes": 0, "time": "x"},
]
ALLOWED = [
    {"name": "Phone", "package": "a.phone"},
    {"name": "Clock", "package": "a.clock"},
]


def _account_and_tablet(hass, entry, screen=SCREEN, allowed=ALLOWED, **attrs):
    account = _device(hass, entry, "Account", kind="account")
    tablet = _device(hass, entry, "Blue tablet")
    dr.async_get(hass).async_update_device(tablet.id, via_device_id=account.id)
    if screen is not None:
        _sensor(hass, entry, account, "screen_time", "62", {"apps": screen, **attrs})
    if allowed is not None:
        _sensor(
            hass,
            entry,
            account,
            "always_allowed_apps",
            "2",
            {"apps": allowed} if allowed else {},
        )
    return account, tablet


async def test_apps_have_name_minutes_and_the_group(
    hass: HomeAssistant, family_link_entry
) -> None:
    _, tablet = _account_and_tablet(hass, family_link_entry)
    reading = FamilyLinkAdapter().apps(hass, tablet.id)
    assert reading == AppsReading(
        apps=(
            App("Video", 40, False),
            App("Drawing", 12, False),
            App("Phone", 10, True),
            # Used for less than a minute counts as one, never 0.
            App("Blip", 1, False),
        ),
        truncated=False,
    )


async def test_no_always_allowed_apps_is_an_empty_group(
    hass: HomeAssistant, family_link_entry
) -> None:
    _, tablet = _account_and_tablet(hass, family_link_entry, allowed={})
    reading = FamilyLinkAdapter().apps(hass, tablet.id)
    assert reading is not None
    assert not any(app.always_allowed for app in reading.apps)


async def test_truncated_is_passed_on(hass: HomeAssistant, family_link_entry) -> None:
    _, tablet = _account_and_tablet(hass, family_link_entry, truncated=True)
    assert FamilyLinkAdapter().apps(hass, tablet.id).truncated is True


@pytest.mark.parametrize("missing", ["screen", "allowed", "both", "no_account"])
async def test_apps_unknown_without_values(
    hass: HomeAssistant, family_link_entry, missing: str
) -> None:
    if missing == "no_account":
        tablet = _device(hass, family_link_entry, "Blue tablet")
    else:
        _, tablet = _account_and_tablet(
            hass,
            family_link_entry,
            screen=None if missing in ("screen", "both") else SCREEN,
            allowed=None if missing in ("allowed", "both") else ALLOWED,
        )
    assert FamilyLinkAdapter().apps(hass, tablet.id) is None


async def test_unavailable_sensor_is_unknown_not_empty(
    hass: HomeAssistant, family_link_entry
) -> None:
    _, tablet = _account_and_tablet(hass, family_link_entry)
    hass.states.async_set("sensor.account", STATE_UNAVAILABLE)
    assert FamilyLinkAdapter().apps(hass, tablet.id) is None


async def test_a_screen_time_without_the_list_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    _, tablet = _account_and_tablet(hass, family_link_entry)
    hass.states.async_set("sensor.account", "0", {})
    assert FamilyLinkAdapter().apps(hass, tablet.id) is None


async def test_apps_are_not_logged(
    hass: HomeAssistant, family_link_entry, caplog: pytest.LogCaptureFixture
) -> None:
    _, tablet = _account_and_tablet(hass, family_link_entry)
    with caplog.at_level(logging.DEBUG):
        FamilyLinkAdapter().apps(hass, tablet.id)
    assert "Drawing" not in caplog.text
    assert "a.draw" not in caplog.text


# -- the removed command --------------------------------------------------------


async def test_nothing_answers_lares_apps_any_more(
    hass: HomeAssistant, users: Users, hass_ws_client
) -> None:
    """The page reads the apps from ``lares/statistics`` (ADR-0010, #136)."""
    from custom_components.lares.page import async_setup_commands

    async_setup_commands(hass)
    refresh = await hass.auth.async_create_refresh_token(users.robin, CLIENT_ID)
    client = await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))
    await client.send_json_auto_id({"type": "lares/apps"})
    answer = await client.receive_json()
    assert not answer["success"]
    assert answer["error"]["code"] == "unknown_command"
