"""Choosing the parents on the page: who may, and what is stored (#83, ADR-0004).

An administrator is a parent's equal only while no chosen parent is an active
user; then they may list the users and choose the parents, and nothing else.
"""

from __future__ import annotations

from typing import Any

import pytest
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)
from pytest_homeassistant_custom_component.components.diagnostics import (
    get_diagnostics_for_config_entry,
)

from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)

from .conftest import Users


def _child(child_id: str, name: str, user_id: str | None):
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 2},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
def make_entry(hass: HomeAssistant, users: Users):
    """Set Lares up with these parents; Alex is a child, Mia has no user."""

    async def _make(parents: list[str], extra_children=()) -> MockConfigEntry:
        entry = MockConfigEntry(
            domain=DOMAIN,
            title="Lares",
            options={CONF_PARENTS: parents},
            subentries_data=[
                _child("alex", "Alex", users.alex.id),
                _child("mia", "Mia", None),
                *extra_children,
            ],
        )
        entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        return entry

    return _make


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser):
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


async def _send(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id(msg)
    return await client.receive_json()


async def _users(client) -> dict[str, Any]:
    return await _send(client, type="lares/setup/users")


async def _parents(client, parents: list[str]) -> dict[str, Any]:
    return await _send(client, type="lares/setup/parents", parents=parents)


async def _view(client) -> dict[str, Any]:
    return (await _send(client, type="lares/family"))["result"]


@pytest.fixture
def admin(hass: HomeAssistant) -> MockUser:
    return MockUser(name="Boss", is_owner=True).add_to_hass(hass)


# -- who may ------------------------------------------------------------------


async def test_a_parent_lists_the_users(
    make_entry, users: Users, admin, connect
) -> None:
    await make_entry([users.robin.id, users.kim.id])
    client = await connect(users.kim)
    result = (await _users(client))["result"]["users"]
    names = [u["name"] for u in result]
    assert names == sorted(names, key=str.casefold)
    # Not the switched off one and not the system user.
    assert "Gone" not in names
    assert "Supervisor" not in names
    by_name = {u["name"]: u for u in result}
    assert by_name["Robin"]["role"] == "parent"
    assert by_name["Robin"]["you"] is False
    assert by_name["Kim"]["you"] is True
    assert by_name["Alex"]["role"] == "child"
    assert by_name["Alex"]["child"] == "alex"
    assert by_name["Sam"]["role"] is None
    assert by_name["Sam"]["child"] is None
    assert by_name["Robin"]["id"] == users.robin.id


async def test_a_user_without_a_name_is_listed_by_its_id(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    nameless = MockUser(name="").add_to_hass(hass)
    await make_entry([users.robin.id])
    result = (await _users(await connect(users.robin)))["result"]["users"]
    assert [u for u in result if u["id"] == nameless.id][0]["name"] == nameless.id


async def test_a_parent_chooses_the_parents(make_entry, users: Users, connect) -> None:
    entry = await make_entry([users.robin.id])
    client = await connect(users.robin)
    answer = await _parents(client, [users.kim.id])
    assert answer["result"] == {"access": "none"}
    assert entry.options[CONF_PARENTS] == [users.kim.id]
    # Robin left themselves out and is refused from now on.
    assert (await _users(client))["error"]["code"] == "unauthorized"


@pytest.mark.parametrize("who", ["alex", "wall", "admin"])
async def test_nobody_else_may_set_up_while_a_parent_is_there(
    hass: HomeAssistant, make_entry, users: Users, admin, connect, who: str
) -> None:
    entry = await make_entry([users.robin.id])
    user = {
        "alex": users.alex,
        "wall": MockUser(name="Hallway").add_to_hass(hass),
        "admin": admin,
    }[who]
    client = await connect(user)
    for answer in (await _users(client), await _parents(client, [user.id])):
        assert answer["success"] is False
        assert answer["error"]["code"] == "unauthorized"
    assert entry.options[CONF_PARENTS] == [users.robin.id]


async def test_without_a_loaded_entry_it_is_unauthorized(
    hass: HomeAssistant, make_entry, users: Users, admin, connect
) -> None:
    entry = await make_entry([users.robin.id])
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    for user in (admin, users.robin):
        client = await connect(user)
        assert (await _users(client))["error"]["code"] == "unauthorized"
        assert (await _parents(client, [users.kim.id]))["error"]["code"] == (
            "unauthorized"
        )
    assert entry.options[CONF_PARENTS] == [users.robin.id]


# -- the administrator ----------------------------------------------------------


@pytest.mark.parametrize(
    "parents",
    [[], ["deleted-user-id"], ["inactive"], ["deleted-user-id", "inactive"]],
)
async def test_an_administrator_sets_up_while_there_is_no_parent(
    make_entry, users: Users, admin, connect, parents: list[str]
) -> None:
    await make_entry([users.inactive.id if p == "inactive" else p for p in parents])
    client = await connect(admin)
    assert await _view(client) == {
        "access": "setup",
        "parent": False,
        "children": [],
        "admin": True,
    }
    assert (await _users(client))["success"]
    # Nothing else: not the rules, not the setup tab, not the children.
    for msg in (
        {"type": "lares/setup"},
        {"type": "lares/rules", "minutes": 7},
        {"type": "lares/bookings"},
        {"type": "lares/week", "first_day": 1},
        {"type": "lares/apps"},
        {"type": "lares/book", "child": "alex", "use": "give", "nuces": 1},
    ):
        answer = await _send(client, **msg)
        assert answer["error"]["code"] == "unauthorized", msg


async def test_not_while_one_of_two_parents_is_active(
    make_entry, users: Users, admin, connect
) -> None:
    await make_entry([users.inactive.id, users.kim.id])
    client = await connect(admin)
    assert (await _view(client))["access"] == "none"
    assert (await _users(client))["error"]["code"] == "unauthorized"


async def test_not_an_administrator_who_is_a_child(
    hass: HomeAssistant, make_entry, users: Users, admin, connect
) -> None:
    await make_entry([], [_child("boss", "Boss", admin.id)])
    client = await connect(admin)
    assert (await _view(client))["access"] == "child"
    assert (await _users(client))["error"]["code"] == "unauthorized"


async def test_an_administrator_who_is_switched_off_or_not_one_gets_nothing(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    await make_entry([])
    # Robin is no administrator.
    client = await connect(users.robin)
    assert (await _view(client))["access"] == "none"
    assert (await _users(client))["error"]["code"] == "unauthorized"


async def test_after_choosing_robin_the_administrator_has_nothing(
    make_entry, users: Users, admin, connect
) -> None:
    entry = await make_entry([])
    client = await connect(admin)
    answer = await _parents(client, [users.robin.id])
    assert answer["result"] == {"access": "none"}
    assert entry.options[CONF_PARENTS] == [users.robin.id]
    assert (await _view(client))["access"] == "none"
    assert (await _parents(client, [admin.id]))["error"]["code"] == "unauthorized"


async def test_an_administrator_who_chooses_themselves_is_a_parent(
    make_entry, users: Users, admin, connect
) -> None:
    await make_entry([])
    client = await connect(admin)
    answer = await _parents(client, [admin.id])
    assert answer["result"] == {"access": "parent"}
    view = await _view(client)
    assert view["access"] == "parent"
    assert view["parent"] is True


# -- the errors -------------------------------------------------------------------


async def test_every_error_and_nothing_is_stored(
    make_entry, users: Users, connect
) -> None:
    entry = await make_entry([users.robin.id])
    client = await connect(users.robin)
    cases = [
        ([], "no_parent"),
        (["no-such-user"], "unknown_user"),
        ([users.inactive.id], "unknown_user"),
        ([users.system.id], "unknown_user"),
        ([users.kim.id, "no-such-user"], "unknown_user"),
        ([users.alex.id], "parent_is_child"),
        ([users.kim.id, users.alex.id], "parent_is_child"),
    ]
    for parents, code in cases:
        answer = await _parents(client, parents)
        assert answer["success"] is False
        assert answer["error"]["code"] == code, parents
        # No user ID in the message.
        assert not any(p in answer["error"]["message"] for p in parents if p)
        assert entry.options[CONF_PARENTS] == [users.robin.id]


async def test_unauthorized_comes_before_the_other_errors(
    make_entry, users: Users, connect
) -> None:
    await make_entry([users.robin.id])
    client = await connect(users.kim)
    answer = await _parents(client, [])
    assert answer["error"]["code"] == "unauthorized"


# -- without a reload -----------------------------------------------------------


async def test_the_store_stays_and_an_open_page_gets_the_new_view(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    entry = await make_entry([users.robin.id])
    store = entry.runtime_data
    kim = await connect(users.kim)
    await kim.send_json_auto_id({"type": "lares/subscribe"})
    sub = (await kim.receive_json())["id"]
    assert (await kim.receive_json())["event"]["access"] == "none"

    assert (await _parents(await connect(users.robin), [users.robin.id, users.kim.id]))[
        "success"
    ]
    await hass.async_block_till_done()
    msg = await kim.receive_json()
    assert msg["id"] == sub
    assert msg["event"]["access"] == "parent"
    assert entry.runtime_data is store
    assert store.family.is_parent(users.kim.id)


async def test_parents_from_the_options_dialog_are_taken_in_place(
    hass: HomeAssistant, make_entry, users: Users
) -> None:
    entry = await make_entry([users.robin.id])
    store = entry.runtime_data
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.kim.id], "show_page": True}
    )
    await hass.async_block_till_done()
    assert entry.runtime_data is store
    assert store.family.is_parent(users.kim.id)
    assert not store.family.is_parent(users.robin.id)

    # Hiding the page still reloads.
    result = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.kim.id], "show_page": False}
    )
    await hass.async_block_till_done()
    assert entry.runtime_data is not store


# -- no user ID in a view --------------------------------------------------------


async def test_no_user_id_in_the_diagnostics(
    hass: HomeAssistant, hass_client, make_entry, users: Users
) -> None:
    entry = await make_entry([users.robin.id])
    result = await get_diagnostics_for_config_entry(hass, hass_client, entry)
    text = str(result)
    assert users.robin.id not in text
    assert users.alex.id not in text


async def test_no_user_id_in_any_view(make_entry, users: Users, admin, connect) -> None:
    await make_entry([users.robin.id, users.kim.id])
    ids = [u.id for u in (users.robin, users.kim, users.alex, users.sam, admin)]
    for user in (users.robin, users.alex, users.sam, admin):
        client = await connect(user)
        text = str(await _view(client))
        assert not any(i in text for i in ids if i != user.id), user.name
    # The setup tab names the parents, never their IDs; the user IDs of the
    # children are there for the setup (#84).
    text = str(await _send(await connect(users.robin), type="lares/setup"))
    assert not any(u.id in text for u in (users.robin, users.kim, admin))
    assert users.alex.id in text
