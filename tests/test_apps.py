"""The apps of today: the Family Link adapter and the command ``lares/apps``
(ADR-0004, ADR-0005). Formats are those of docs/upstream.md, "Entities of the
account"; apps, like everybody else here, are invented."""

from __future__ import annotations

import logging
from typing import Any

import pytest
from homeassistant.config_entries import ConfigEntryState, ConfigSubentryData
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)

from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_TABLET,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.tablets import App, AppsReading
from custom_components.lares.tablets.family_link import (
    FAMILY_LINK_DOMAIN,
    FamilyLinkAdapter,
)

from .conftest import Users
from .fake_tablets import FakeTablets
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


# -- the command --------------------------------------------------------------


def _child(child_id, name, user_id, tablet):
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 0, CONF_TABLET: tablet},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
async def family(hass: HomeAssistant, users: Users, tablets: FakeTablets) -> None:
    tablets.add("tab-alex", "Blue tablet")
    tablets.add("tab-sam", "Green tablet")
    tablets.app_readings["tab-alex"] = AppsReading(
        apps=(
            App("Video", 40, False),
            App("Drawing", 12, False),
            App("Phone", 10, True),
            App("Clock", 3, True),
        ),
        truncated=True,
    )
    # Sam's tablet says nothing.
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id]},
        subentries_data=[
            _child("alex", "Alex", users.alex.id, "tab-alex"),
            _child("sam", "Sam", users.sam.id, "tab-sam"),
            _child("mia", "Mia", None, None),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser):
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


async def _apps(client) -> dict[str, Any]:
    await client.send_json_auto_id({"type": "lares/apps"})
    return await client.receive_json()


async def test_a_parent_gets_the_groups_with_their_sums(
    family, users: Users, connect
) -> None:
    answer = await _apps(await connect(users.robin))
    assert answer["success"]
    alex, sam = answer["result"]["children"]  # Mia has no tablet: not in it
    assert alex == {
        "child": "alex",
        "apps": {
            "used": {
                "minutes": 52,
                "apps": [
                    {"name": "Video", "minutes": 40},
                    {"name": "Drawing", "minutes": 12},
                ],
            },
            "always_allowed": {
                "minutes": 13,
                "apps": [
                    {"name": "Phone", "minutes": 10},
                    {"name": "Clock", "minutes": 3},
                ],
            },
            "truncated": True,
        },
    }
    # Unknown is null, never a group of 0 minutes.
    assert sam == {"child": "sam", "apps": None}


async def test_a_child_gets_only_its_own_apps(family, users: Users, connect) -> None:
    answer = await _apps(await connect(users.alex))
    assert [c["child"] for c in answer["result"]["children"]] == ["alex"]
    answer = await _apps(await connect(users.sam))
    assert answer["result"]["children"] == [{"child": "sam", "apps": None}]


async def test_without_a_loaded_entry(
    hass: HomeAssistant, users: Users, connect
) -> None:
    from custom_components.lares.page import async_setup_commands

    async_setup_commands(hass)
    answer = await _apps(await connect(users.robin))
    assert not answer["success"]
    assert answer["error"]["code"] == "not_loaded"
