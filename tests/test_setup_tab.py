"""The tab Setup on the server: who may do what and how the tablets connection
is (ADR-0004, ADR-0005, #17).

Only parents get it; a connection without a value for 15 minutes is a problem
that Today names. The tablet is the fake adapter.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import pytest
from freezegun.api import FrozenDateTimeFactory
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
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
from custom_components.lares.tablets import TabletReading

from .conftest import Users
from .fake_tablets import FakeTablets

NOW = "2027-01-05 12:00:00+00:00"


def _child(child_id: str, name: str, user_id: str | None, tablet: str | None):
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 2, CONF_TABLET: tablet},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
async def entry(
    hass: HomeAssistant,
    users: Users,
    tablets: FakeTablets,
    freezer: FrozenDateTimeFactory,
) -> MockConfigEntry:
    """Robin and Kim are parents; Alex has a tablet, Mia none."""
    freezer.move_to(NOW)
    tablets.add("tab-alex", "Blue tablet", TabletReading(time_left=20))
    tablets.add("tab-spare", "Spare tablet", TabletReading(time_left=5))
    tablets.reported = datetime.fromisoformat(NOW) - timedelta(minutes=2)
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id, users.kim.id]},
        subentries_data=[
            _child("alex", "Alex", users.alex.id, "tab-alex"),
            _child("mia", "Mia", None, None),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser | None):
        if user is None:
            return await hass_ws_client(hass)  # an administrator, no parent
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


async def _send(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id(msg)
    return await client.receive_json()


async def _setup(client) -> dict[str, Any]:
    return await _send(client, type="lares/setup")


async def test_a_parent_sees_who_may_do_what_and_the_connection(
    entry, users: Users, tablets: FakeTablets, connect
) -> None:
    result = (await _setup(await connect(users.robin)))["result"]
    assert result["parents"] == sorted([users.robin.name, users.kim.name])
    assert [c["name"] for c in result["children"]] == ["Alex", "Mia"]
    assert [c["own_user"] for c in result["children"]] == [True, False]
    assert result["connection"] == {
        "available": True,
        "tablets": 2,
        "last_value": "2027-01-05T11:58:00+00:00",
        "problem": False,
    }
    # For the setup, a parent gets what each child has (#84) ...
    assert result["children"] == [
        {
            "id": "alex",
            "name": "Alex",
            "own_user": True,
            "user_id": users.alex.id,
            "tablet": "tab-alex",
            "tablets": ["tab-alex"],
            "nuces_per_day": 2,
            "color": 0,
            "waiting": False,
        },
        {
            "id": "mia",
            "name": "Mia",
            "own_user": False,
            "user_id": None,
            "tablet": None,
            "tablets": [],
            "nuces_per_day": 2,
            "color": 1,
            "waiting": False,
        },
    ]
    # ... and never the ID of a parent.
    text = str(result)
    assert users.robin.id not in text
    assert users.kim.id not in text


@pytest.mark.parametrize("who", ["alex", "sam", "wall", "admin"])
async def test_everybody_else_is_unauthorized(
    hass: HomeAssistant, entry, users: Users, connect, who: str
) -> None:
    user = {
        "alex": users.alex,
        "sam": users.sam,
        "wall": MockUser(name="Hallway").add_to_hass(hass),
        "admin": None,  # an administrator is no parent (ADR-0004)
    }[who]
    response = await _setup(await connect(user))
    assert response["success"] is False
    assert response["error"]["code"] == "unauthorized"


async def test_the_link_to_the_settings_is_for_administrators(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    await hass.auth.async_update_user(users.robin, group_ids=["system-admin"])
    admin = (await _setup(await connect(users.robin)))["result"]["admin"]
    await hass.auth.async_update_user(users.kim, group_ids=["system-users"])
    plain = (await _setup(await connect(users.kim)))["result"]["admin"]
    assert (admin, plain) == (True, False)


async def test_a_connection_silent_for_15_minutes_is_a_problem(
    entry, users: Users, tablets: FakeTablets, freezer: FrozenDateTimeFactory, connect
) -> None:
    client = await connect(users.robin)
    freezer.move_to(datetime.fromisoformat(NOW) + timedelta(minutes=12))
    assert (await _setup(client))["result"]["connection"]["problem"] is False
    # 2 minutes old at the start, so 16 minutes after this.
    freezer.move_to(datetime.fromisoformat(NOW) + timedelta(minutes=14, seconds=1))
    connection = (await _setup(client))["result"]["connection"]
    assert connection["problem"] is True
    # The last value is still named, so the parent sees how old it is.
    assert connection["last_value"] == "2027-01-05T11:58:00+00:00"


async def test_a_connection_that_never_gave_a_value_is_a_problem(
    entry, users: Users, tablets: FakeTablets, connect
) -> None:
    tablets.reported = None
    connection = (await _setup(await connect(users.robin)))["result"]["connection"]
    assert connection["problem"] is True
    assert connection["last_value"] is None


async def test_a_connection_that_is_gone_is_a_problem_for_a_child_with_a_tablet(
    entry, users: Users, tablets: FakeTablets, connect
) -> None:
    tablets.connected = False
    connection = (await _setup(await connect(users.robin)))["result"]["connection"]
    assert connection == {
        "available": False,
        "tablets": 0,
        "last_value": None,
        "problem": True,
    }


async def test_no_tablet_for_any_child_is_no_problem(
    hass: HomeAssistant, users: Users, tablets: FakeTablets, connect
) -> None:
    tablets.connected = False
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id]},
        subentries_data=[_child("mia", "Mia", None, None)],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    connection = (await _setup(await connect(users.robin)))["result"]["connection"]
    assert connection["problem"] is False


async def test_today_gets_the_problem_only_for_a_parent(
    entry, users: Users, tablets: FakeTablets, connect
) -> None:
    tablets.reported = None
    parent = await connect(users.robin)
    child = await connect(users.alex)
    seen_by_parent = (await _send(parent, type="lares/family"))["result"]
    seen_by_child = (await _send(child, type="lares/family"))["result"]
    assert seen_by_parent["connection_problem"] is True
    assert "connection_problem" not in seen_by_child
