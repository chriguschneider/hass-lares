"""Adding, changing and removing children on the page, server side (#84).

Parents only (ADR-0004). One check for the commands and the dialog; adding,
removing and renaming reload Lares and answer once it is loaded again, the
rest is taken in place. Tablets are the fake adapter (ADR-0005).
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from homeassistant import config_entries
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)
from pytest_homeassistant_custom_component.components.diagnostics import (
    get_diagnostics_for_config_entry,
)

from custom_components.lares.access import Family
from custom_components.lares.const import (
    CONF_COLOR,
    CONF_NAME,
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_TABLET,
    CONF_TABLETS,
    CONF_USER_ID,
    CONF_WAITING,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.ledger import KIND_TABLET
from custom_components.lares.tablets import TabletReading

from .conftest import Users
from .fake_tablets import FakeTablets


def _child(
    child_id: str,
    name: str,
    user_id: str | None = None,
    tablet: str | None = None,
    color: int | None = None,
):
    data: dict[str, Any] = {CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 2}
    if tablet is not None:
        data[CONF_TABLET] = tablet
    if color is not None:
        data[CONF_COLOR] = color
    return ConfigSubentryData(
        data=data,
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
def make_entry(hass: HomeAssistant, users: Users, tablets: FakeTablets):
    """Lares with these parents and children; two tablets are there."""
    tablets.add("tab-alex", "Blue tablet", TabletReading(time_left=20, locked=False))
    tablets.add("tab-spare", "Spare tablet", TabletReading(time_left=5, locked=False))

    async def _make(parents: list[str], children=None) -> MockConfigEntry:
        if children is None:
            children = [
                _child("alex", "Alex", users.alex.id, "tab-alex"),
                _child("mia", "Mia"),
            ]
        entry = MockConfigEntry(
            domain=DOMAIN,
            title="Lares",
            options={CONF_PARENTS: parents},
            subentries_data=children,
        )
        entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        return entry

    return _make


@pytest.fixture
async def entry(make_entry, users: Users) -> MockConfigEntry:
    return await make_entry([users.robin.id, users.kim.id])


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser):
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


@pytest.fixture
def reloads(hass: HomeAssistant, monkeypatch) -> list[str]:
    """Every reload of an entry, counted where the update listener calls it."""
    calls: list[str] = []
    reload = hass.config_entries.async_reload

    async def counted(entry_id: str) -> bool:
        calls.append(entry_id)
        return await reload(entry_id)

    monkeypatch.setattr(hass.config_entries, "async_reload", counted)
    return calls


async def _send(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id(msg)
    return await client.receive_json()


async def _add(client, **fields: Any) -> dict[str, Any]:
    return await _send(client, type="lares/setup/child/add", **fields)


async def _save(client, child: str, **fields: Any) -> dict[str, Any]:
    return await _send(client, type="lares/setup/child/save", child=child, **fields)


async def _remove(client, child: str) -> dict[str, Any]:
    return await _send(client, type="lares/setup/child/remove", child=child)


def _data(entry: MockConfigEntry) -> dict[str, tuple[str, dict[str, Any]]]:
    return {sid: (sub.title, dict(sub.data)) for sid, sub in entry.subentries.items()}


def _device(hass: HomeAssistant, entry, child_id: str):
    """The device of a child, or None."""
    registry = dr.async_get(hass)
    for device in dr.async_entries_for_config_entry(registry, entry.entry_id):
        if (DOMAIN, child_id) in device.identifiers:
            return device
    return None


# -- who may ------------------------------------------------------------------


@pytest.mark.parametrize("who", ["child", "wall", "admin", "admin_no_parent"])
async def test_only_a_parent_may_set_up_children(
    hass: HomeAssistant, make_entry, users: Users, connect, reloads, who: str
) -> None:
    admin = MockUser(name="Boss", is_owner=True).add_to_hass(hass)
    # An administrator while no parent is there may choose the parents, but
    # not set up children: "setup" access is not enough.
    entry = await make_entry([] if who == "admin_no_parent" else [users.robin.id])
    user = {
        "child": users.alex,
        "wall": MockUser(name="Hallway").add_to_hass(hass),
        "admin": admin,
        "admin_no_parent": admin,
    }[who]
    client = await connect(user)
    before = _data(entry)
    for answer in (
        await _add(client, name="Sam"),
        await _save(client, "alex", name="Alexa", color=3),
        await _remove(client, "alex"),
        await _send(client, type="lares/setup/tablets"),
    ):
        assert answer["success"] is False
        assert answer["error"]["code"] == "unauthorized"
    await hass.async_block_till_done()
    assert _data(entry) == before
    assert reloads == []


async def test_unauthorized_comes_before_not_found_and_the_checks(
    entry, users: Users, connect
) -> None:
    client = await connect(users.alex)
    assert (await _remove(client, "nobody"))["error"]["code"] == "unauthorized"
    assert (await _add(client, name=" "))["error"]["code"] == "unauthorized"


async def test_while_lares_is_not_loaded_it_is_unauthorized(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    assert await hass.config_entries.async_unload(entry.entry_id)
    client = await connect(users.robin)
    assert (await _add(client, name="Sam"))["error"]["code"] == "unauthorized"
    assert (await _send(client, type="lares/setup/tablets"))["error"]["code"] == (
        "unauthorized"
    )


# -- adding -------------------------------------------------------------------


async def test_a_parent_adds_a_child(
    hass: HomeAssistant, entry, users: Users, connect, reloads
) -> None:
    client = await connect(users.robin)
    answer = await _add(
        client,
        name=" Sam ",
        user_id=users.sam.id,
        tablets=["tab-spare"],
        nuces_per_day=3,
    )
    assert answer["success"], answer
    child_id = answer["result"]["child"]
    assert reloads == [entry.entry_id]
    title, data = _data(entry)[child_id]
    assert title == "Sam"
    # Alex shows 0, Mia 1: the lowest colour nobody shows is 2.
    assert data == {
        CONF_USER_ID: users.sam.id,
        CONF_NUCES_PER_DAY: 3,
        CONF_TABLETS: ["tab-spare"],
        CONF_COLOR: 2,
    }
    # Loaded with the new child when the answer came.
    store = entry.runtime_data
    assert child_id in store.family.children
    assert child_id in store.ledger.accounts
    assert _device(hass, entry, child_id) is not None
    assert er.async_get(hass).async_get_entity_id(
        "sensor", DOMAIN, f"{child_id}_balance"
    )
    # Sam sees their own account now.
    view = (await _send(await connect(users.sam), type="lares/family"))["result"]
    assert [c["id"] for c in view["children"]] == [child_id]
    assert view["children"][0]["color"] == 2


async def test_adding_without_anything_but_a_name(entry, users: Users, connect) -> None:
    client = await connect(users.robin)
    answer = await _add(client, name="Sam", user_id=None, tablets=[], color=7)
    title, data = _data(entry)[answer["result"]["child"]]
    assert data == {CONF_USER_ID: None, CONF_NUCES_PER_DAY: 6, CONF_COLOR: 7}


async def test_the_colour_of_a_new_child(make_entry, users: Users, connect) -> None:
    # Stored colours 0 to 9 are all shown: the number of children modulo 10.
    children = [_child(f"c{i}", f"Child {i}", color=i) for i in range(10)]
    children.append(_child("c10", "Child 10", color=4))
    entry = await make_entry([users.robin.id], children)
    client = await connect(users.robin)
    answer = await _add(client, name="Sam")
    assert _data(entry)[answer["result"]["child"]][1][CONF_COLOR] == 1


def test_the_lowest_colour_nobody_shows() -> None:
    def family(*colors: int | None) -> Family:
        from custom_components.lares.access import Child

        return Family(
            parents=frozenset(),
            children={
                f"c{i}": Child(f"c{i}", "X", None, 1, color=color)
                for i, color in enumerate(colors)
            },
        )

    assert family().free_color() == 0
    # Without a stored colour the place shows: 0 and 1 here, 3 is stored.
    assert family(None, None, 3).free_color() == 2
    assert family(0, 0, 1).free_color() == 2
    assert family(*range(10)).free_color() == 0
    # The place modulo 10: the eleventh child shows 0.
    assert family(*[None] * 11).free_color() == 1
    assert family(*[None] * 11).shown_color("c10") == 0
    assert family(*[None] * 11).view_color("c10") == 10


# -- changing -----------------------------------------------------------------


async def test_user_tablet_colour_and_nuces_are_taken_in_place(
    hass: HomeAssistant, entry, users: Users, connect, reloads
) -> None:
    store = entry.runtime_data
    client = await connect(users.robin)
    answer = await _save(
        client,
        "mia",
        user_id=users.sam.id,
        tablets=["tab-spare"],
        color=5,
        nuces_per_day=4,
    )
    assert answer["result"] == {"child": "mia"}
    await hass.async_block_till_done()
    assert reloads == []
    assert entry.runtime_data is store
    mia = store.family.children["mia"]
    assert (mia.user_id, mia.tablet, mia.color, mia.nuces_per_day) == (
        users.sam.id,
        "tab-spare",
        5,
        4,
    )
    # At once: the new user sees their account without waiting.
    view = (await _send(await connect(users.sam), type="lares/family"))["result"]
    assert [(c["id"], c["color"]) for c in view["children"]] == [("mia", 5)]


async def test_null_clears_and_what_is_missing_stays(
    hass: HomeAssistant, entry, users: Users, connect, reloads
) -> None:
    client = await connect(users.robin)
    assert (await _save(client, "alex", color=8))["success"]
    _title, data = _data(entry)["alex"]
    assert data[CONF_USER_ID] == users.alex.id
    # Stored as a list of one with the first write, the old field gone.
    assert data[CONF_TABLETS] == ["tab-alex"]
    assert CONF_TABLET not in data
    assert data[CONF_COLOR] == 8

    assert (await _save(client, "alex", user_id=None, tablets=[]))["success"]
    _title, data = _data(entry)["alex"]
    assert data[CONF_USER_ID] is None
    assert CONF_TABLET not in data
    assert CONF_TABLETS not in data
    assert data[CONF_COLOR] == 8
    assert data[CONF_NUCES_PER_DAY] == 2
    await hass.async_block_till_done()
    assert reloads == []
    assert entry.runtime_data.family.children["alex"].tablet is None


async def test_a_rename_reloads_once_and_keeps_the_account(
    hass: HomeAssistant, entry, users: Users, connect, reloads
) -> None:
    client = await connect(users.robin)
    assert (await _send(client, type="lares/book", child="alex", use="give", nuces=3))[
        "success"
    ]
    balance = entry.runtime_data.ledger.balance("alex")
    bookings = list(entry.runtime_data.ledger.bookings)
    store = entry.runtime_data

    answer = await _save(client, "alex", name="Alexandra", color=4)
    assert answer["result"] == {"child": "alex"}
    assert reloads == [entry.entry_id]
    assert entry.runtime_data is not store
    assert entry.runtime_data.family.children["alex"].name == "Alexandra"
    assert entry.runtime_data.ledger.balance("alex") == balance
    assert entry.runtime_data.ledger.bookings == bookings
    device = _device(hass, entry, "alex")
    assert device.name == "Alexandra"

    # The same name again changes nothing and reloads nothing.
    assert (await _save(client, "alex", name="Alexandra"))["success"]
    await hass.async_block_till_done()
    assert reloads == [entry.entry_id]


# -- removing -----------------------------------------------------------------


async def test_removing_takes_account_bookings_device_and_sensor(
    hass: HomeAssistant, entry, users: Users, tablets: FakeTablets, connect, reloads
) -> None:
    client = await connect(users.robin)
    for child in ("alex", "mia"):
        await _send(client, type="lares/book", child=child, use="give", nuces=3)
    mia_balance = entry.runtime_data.ledger.balance("mia")
    mia_bookings = [
        b for b in entry.runtime_data.ledger.bookings if b["child"] == "mia"
    ]

    assert (await _remove(client, "alex"))["result"] == {}
    assert reloads == [entry.entry_id]
    assert "alex" not in entry.subentries
    ledger = entry.runtime_data.ledger
    assert "alex" not in ledger.accounts
    assert not [b for b in ledger.bookings if b["child"] == "alex"]
    assert _device(hass, entry, "alex") is None
    assert not er.async_get(hass).async_get_entity_id("sensor", DOMAIN, "alex_balance")
    # Mia keeps hers.
    assert ledger.balance("mia") == mia_balance
    assert [b for b in ledger.bookings if b["child"] == "mia"] == mia_bookings
    assert er.async_get(hass).async_get_entity_id("sensor", DOMAIN, "mia_balance")
    # Nothing was sent to the tablet.
    assert tablets.added == tablets.stopped == tablets.locking == []


async def test_removing_keeps_the_stored_colour_of_another(
    make_entry, users: Users, connect
) -> None:
    entry = await make_entry(
        [users.robin.id],
        [_child("alex", "Alex"), _child("sam", "Sam", color=6), _child("mia", "Mia")],
    )
    client = await connect(users.robin)
    view = (await _send(client, type="lares/family"))["result"]
    assert [c["color"] for c in view["children"]] == [0, 6, 2]
    assert (await _remove(client, "alex"))["success"]
    view = (await _send(client, type="lares/family"))["result"]
    # Sam keeps 6; Mia without one moves up to her new place.
    assert [(c["id"], c["color"]) for c in view["children"]] == [("sam", 6), ("mia", 1)]
    assert _data(entry)["sam"][1][CONF_COLOR] == 6


# -- one after the other ----------------------------------------------------------


async def test_the_next_command_after_the_answer_is_not_refused(
    entry, users: Users, connect
) -> None:
    # No async_block_till_done in between: the answer came after the reload.
    client = await connect(users.robin)
    first = await _add(client, name="Sam")
    assert first["success"], first
    sam = first["result"]["child"]
    second = await _save(client, sam, name="Samuel")
    assert second["success"], second
    third = await _add(client, name="Noa")
    assert third["success"], third
    fourth = await _remove(client, sam)
    assert fourth["success"], fourth
    assert [c.name for c in entry.runtime_data.family.children.values()] == [
        "Alex",
        "Mia",
        "Noa",
    ]


async def test_not_loaded_in_time_is_an_error_and_stays_stored(
    hass: HomeAssistant, entry, users: Users, connect, monkeypatch
) -> None:
    monkeypatch.setattr("custom_components.lares.actions.STORE_WAIT", 0.1)

    async def no_reload(entry_id: str) -> bool:
        return True

    monkeypatch.setattr(hass.config_entries, "async_reload", no_reload)
    client = await connect(users.robin)
    answer = await _add(client, name="Sam")
    assert answer["error"]["code"] == "not_loaded"
    assert [s.title for s in entry.subentries.values()] == ["Alex", "Mia", "Sam"]


# -- the errors -----------------------------------------------------------------


@pytest.fixture
async def errors_entry(hass: HomeAssistant, make_entry, users: Users):
    """Alex has a user and a tablet; Mia has nothing."""
    return await make_entry([users.robin.id])


def _error_cases(users: Users) -> list[tuple[dict[str, Any], str]]:
    """For Mia; the same for the commands and the dialog."""
    return [
        ({CONF_NAME: "  "}, "no_name"),
        ({CONF_NAME: "Mia", CONF_NUCES_PER_DAY: 2.5}, "not_whole"),
        ({CONF_NAME: "Mia", CONF_USER_ID: users.robin.id}, "child_is_parent"),
        ({CONF_NAME: "Mia", CONF_USER_ID: users.alex.id}, "user_taken"),
        ({CONF_NAME: "Mia", CONF_TABLETS: ["tab-alex"]}, "tablet_taken"),
    ]


async def test_every_error_of_the_commands_and_nothing_is_stored(
    hass: HomeAssistant, errors_entry, users: Users, connect, reloads
) -> None:
    entry = errors_entry
    client = await connect(users.robin)
    before = _data(entry)
    cases = [
        *_error_cases(users),
        ({CONF_NAME: "Mia", CONF_NUCES_PER_DAY: -1}, "not_whole"),
        ({CONF_NAME: "Mia", CONF_USER_ID: "no-such-user"}, "unknown_user"),
        ({CONF_NAME: "Mia", CONF_USER_ID: users.inactive.id}, "unknown_user"),
        ({CONF_NAME: "Mia", CONF_USER_ID: users.system.id}, "unknown_user"),
        ({CONF_NAME: "Mia", CONF_TABLETS: ["no-such-tablet"]}, "unknown_tablet"),
        ({CONF_NAME: "Mia", CONF_TABLETS: ["tab-spare", "no-such"]}, "unknown_tablet"),
        ({CONF_NAME: "Mia", CONF_TABLETS: ["tab-spare", "tab-alex"]}, "tablet_taken"),
        (
            {CONF_NAME: "Mia", CONF_TABLET: "tab-spare"},
            "invalid_format",
        ),
        ({CONF_NAME: "Mia", CONF_TABLETS: "tab-spare"}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_COLOR: 10}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_COLOR: -1}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_COLOR: 2.0}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_COLOR: True}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_COLOR: "2"}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_NUCES_PER_DAY: "3"}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_NUCES_PER_DAY: True}, "invalid_format"),
        ({CONF_NAME: 5}, "invalid_format"),
        ({CONF_NAME: "Mia", CONF_USER_ID: 5}, "invalid_format"),
    ]
    for fields, code in cases:
        for answer in (
            await _add(client, **fields),
            await _save(client, "mia", **fields),
        ):
            assert answer["success"] is False, fields
            assert answer["error"]["code"] == code, fields
            # No user ID in the message.
            for user in (users.robin, users.alex, users.inactive, users.system):
                assert user.id not in answer["error"]["message"]
    # A child that is not there.
    assert (await _save(client, "nobody", color=1))["error"]["code"] == "not_found"
    assert (await _remove(client, "nobody"))["error"]["code"] == "not_found"
    await hass.async_block_till_done()
    assert _data(entry) == before
    assert reloads == []


async def test_the_dialog_refuses_the_same(
    hass: HomeAssistant, errors_entry, users: Users, tablets: FakeTablets
) -> None:
    entry = errors_entry
    before = _data(entry)
    for fields, code in _error_cases(users):
        for child_id in (None, "mia"):
            result = await _dialog(hass, entry, child_id)
            result = await hass.config_entries.subentries.async_configure(
                result["flow_id"], {CONF_NUCES_PER_DAY: 2, **fields}
            )
            assert result["type"] is FlowResultType.FORM, fields
            assert list(result["errors"].values()) == [code], fields

    # A user switched off, a tablet gone, between the form and saving it.
    result = await _dialog(hass, entry, "mia")
    await hass.auth.async_update_user(users.sam, is_active=False)
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"],
        {CONF_NAME: "Mia", CONF_NUCES_PER_DAY: 2, CONF_USER_ID: users.sam.id},
    )
    assert result["errors"] == {CONF_USER_ID: "unknown_user"}
    result = await _dialog(hass, entry, "mia")
    del tablets.devices["tab-spare"]
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"],
        {CONF_NAME: "Mia", CONF_NUCES_PER_DAY: 2, CONF_TABLETS: ["tab-spare"]},
    )
    assert result["errors"] == {CONF_TABLETS: "unknown_tablet"}
    await hass.async_block_till_done()
    assert _data(entry) == before


async def test_a_stored_user_or_tablet_may_stay(
    hass: HomeAssistant, errors_entry, users: Users, tablets: FakeTablets, connect
) -> None:
    entry = errors_entry
    await hass.auth.async_update_user(users.alex, is_active=False)
    tablets.connected = False
    client = await connect(users.robin)
    answer = await _save(
        client, "alex", user_id=users.alex.id, tablets=["tab-alex"], nuces_per_day=5
    )
    assert answer["success"], answer
    _title, data = _data(entry)["alex"]
    assert (data[CONF_USER_ID], data[CONF_TABLETS], data[CONF_NUCES_PER_DAY]) == (
        users.alex.id,
        ["tab-alex"],
        5,
    )
    # Another child may not take them, though.
    answer = await _save(client, "mia", tablets=["tab-alex"])
    assert answer["error"]["code"] == "unknown_tablet"


# -- the dialog ------------------------------------------------------------------


async def _dialog(hass: HomeAssistant, entry, child_id: str | None):
    context = (
        {"source": config_entries.SOURCE_USER}
        if child_id is None
        else {"source": config_entries.SOURCE_RECONFIGURE, "subentry_id": child_id}
    )
    return await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_CHILD), context=context
    )


async def test_the_dialog_stores_a_colour_and_keeps_it(
    hass: HomeAssistant, entry, users: Users, reloads
) -> None:
    result = await _dialog(hass, entry, None)
    assert CONF_COLOR not in result["data_schema"].schema
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {CONF_NAME: "Sam", CONF_NUCES_PER_DAY: 1}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert reloads == [entry.entry_id]
    (sam,) = [sid for sid, sub in entry.subentries.items() if sub.title == "Sam"]
    assert entry.subentries[sam].data[CONF_COLOR] == 2

    # A change in the dialog keeps the colour and is taken in place.
    store = entry.runtime_data
    hass.config_entries.async_update_subentry(
        entry, entry.subentries[sam], data={**entry.subentries[sam].data, CONF_COLOR: 9}
    )
    await hass.async_block_till_done()
    result = await _dialog(hass, entry, sam)
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"],
        {CONF_NAME: "Sam", CONF_NUCES_PER_DAY: 4, CONF_USER_ID: users.sam.id},
    )
    assert result["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert entry.subentries[sam].data[CONF_COLOR] == 9
    assert entry.runtime_data is store
    assert store.family.children[sam].user_id == users.sam.id
    assert store.family.children[sam].nuces_per_day == 4
    assert reloads == [entry.entry_id]


# -- the tablets and the setup tab -----------------------------------------------


async def test_the_tablets_with_the_child_that_has_one(
    entry, users: Users, tablets: FakeTablets, connect
) -> None:
    client = await connect(users.robin)
    answer = await _send(client, type="lares/setup/tablets")
    assert answer["result"] == {
        "tablets": [
            {"id": "tab-alex", "name": "Blue tablet", "child": "alex"},
            {"id": "tab-spare", "name": "Spare tablet", "child": None},
        ]
    }
    tablets.connected = False
    answer = await _send(client, type="lares/setup/tablets")
    assert answer["result"] == {"tablets": []}


async def test_the_setup_tab_shows_the_stored_colour(
    make_entry, users: Users, connect
) -> None:
    children = [_child(f"c{i}", f"Child {i}") for i in range(11)]
    children[1] = _child("c1", "Child 1", color=7)
    await make_entry([users.robin.id], children)
    client = await connect(users.robin)
    setup = (await _send(client, type="lares/setup"))["result"]["children"]
    assert [c["color"] for c in setup] == [0, 7, 2, 3, 4, 5, 6, 7, 8, 9, 0]
    # The view sends the place as today; the page takes it modulo 10.
    view = (await _send(client, type="lares/family"))["result"]["children"]
    assert [c["color"] for c in view] == [0, 7, 2, 3, 4, 5, 6, 7, 8, 9, 10]


async def test_no_name_user_or_tablet_of_a_child_in_the_diagnostics(
    hass: HomeAssistant, hass_client, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    await _add(client, name="Samantha", user_id=users.sam.id, tablets=["tab-spare"])
    text = str(await get_diagnostics_for_config_entry(hass, hass_client, entry))
    for secret in (
        "Alex",
        "Samantha",
        users.alex.id,
        users.sam.id,
        "tab-alex",
        "tab-spare",
    ):
        assert secret not in text


# -- while something runs -----------------------------------------------------------


async def _until_added(tablets: FakeTablets, device_id: str) -> None:
    while not any(added == device_id for added, _ in tablets.added):
        await asyncio.sleep(0)


def _tablet_bookings(store) -> list[dict[str, Any]]:
    return [b for b in store.ledger.bookings if b["kind"] == KIND_TABLET]


async def test_removing_a_child_during_its_release_books_nothing(
    hass: HomeAssistant, entry, users: Users, tablets: FakeTablets, connect
) -> None:
    robin = await connect(users.robin)
    kim = await connect(users.kim)
    await _send(robin, type="lares/book", child="alex", use="give", nuces=5)
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    await robin.send_json_auto_id(
        {"type": "lares/release", "child": "alex", "nuces": 2}
    )
    await _until_added(tablets, "tab-alex")

    assert (await _remove(kim, "alex"))["success"]
    hold.set()
    answer = await robin.receive_json()
    assert answer["error"]["code"] == "time_given_not_booked"
    store = entry.runtime_data
    assert "alex" not in store.ledger.accounts
    assert _tablet_bookings(store) == []
    # Nothing broke: Lares goes on.
    assert (await _send(kim, type="lares/book", child="mia", use="give", nuces=1))[
        "success"
    ]


async def test_adding_a_child_during_a_release_still_books(
    hass: HomeAssistant, entry, users: Users, tablets: FakeTablets, connect
) -> None:
    robin = await connect(users.robin)
    kim = await connect(users.kim)
    await _send(robin, type="lares/book", child="alex", use="give", nuces=5)
    balance = entry.runtime_data.ledger.balance("alex")
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    await robin.send_json_auto_id(
        {"type": "lares/release", "child": "alex", "nuces": 2}
    )
    await _until_added(tablets, "tab-alex")

    store = entry.runtime_data
    assert (await _add(kim, name="Sam"))["success"]
    assert entry.runtime_data is not store
    hold.set()
    answer = await robin.receive_json()
    assert answer["success"], answer
    assert entry.runtime_data.ledger.balance("alex") == balance - 2
    assert len(_tablet_bookings(entry.runtime_data)) == 1


# -- several devices (ADR-0009) ---------------------------------------------------


async def test_none_one_or_two_devices_on_add_and_save(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    for fields, stored in (
        ({}, None),
        ({"tablets": []}, None),
        ({"tablets": ["tab-spare"]}, ["tab-spare"]),
        ({"tablets": ["tab-spare", "tab-alex", "tab-spare"]}, None),
    ):
        answer = await _add(client, name="Sam", **fields)
        if fields.get("tablets") == ["tab-spare", "tab-alex", "tab-spare"]:
            # Alex has tab-alex already.
            assert answer["error"]["code"] == "tablet_taken"
            continue
        assert answer["success"], answer
        _title, data = _data(entry)[answer["result"]["child"]]
        assert data.get(CONF_TABLETS) == stored
        assert CONF_TABLET not in data
        await _remove(client, answer["result"]["child"])

    # Two devices on a child that has none, duplicates removed, order kept.
    answer = await _save(client, "mia", tablets=["tab-spare", "tab-spare"])
    assert answer["success"], answer
    assert _data(entry)["mia"][1][CONF_TABLETS] == ["tab-spare"]
    assert entry.runtime_data.family.children["mia"].tablets == ("tab-spare",)
    answer = await _save(client, "alex", tablets=["tab-alex", "tab-spare"])
    assert answer["error"]["code"] == "tablet_taken"
    await _save(client, "mia", tablets=[])
    answer = await _save(client, "alex", tablets=["tab-alex", "tab-spare"])
    assert answer["success"], answer
    family = entry.runtime_data.family
    assert family.children["alex"].tablets == ("tab-alex", "tab-spare")
    assert family.children["alex"].tablet == "tab-alex"
    assert CONF_TABLET not in _data(entry)["alex"][1]
    assert CONF_TABLETS not in _data(entry)["mia"][1]


async def test_the_old_field_is_refused_and_tablets_replaces_the_list(
    entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert (await _save(client, "alex", tablets=["tab-alex", "tab-spare"]))["success"]
    assert (await _save(client, "alex", tablets=["tab-spare"]))["success"]
    assert _data(entry)["alex"][1][CONF_TABLETS] == ["tab-spare"]
    assert (await _save(client, "alex", tablets=[]))["success"]
    assert CONF_TABLETS not in _data(entry)["alex"][1]
    before = _data(entry)
    answer = await _save(client, "alex", tablet="tab-alex")
    assert answer["error"]["code"] == "invalid_format"
    assert _data(entry) == before


async def test_a_second_device_leaves_account_colour_and_sensor_alone(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    store = entry.runtime_data
    before = store.ledger.accounts["alex"]
    color = store.family.children["alex"].color
    client = await connect(users.robin)
    assert (await _save(client, "alex", tablets=["tab-alex", "tab-spare"]))["success"]
    await hass.async_block_till_done()
    assert entry.runtime_data is store
    assert store.ledger.accounts["alex"] == before
    assert store.family.children["alex"].color == color
    assert er.async_get(hass).async_get_entity_id("sensor", DOMAIN, "alex_balance")


async def test_a_device_of_a_waiting_child_is_taken(
    make_entry, users: Users, connect
) -> None:
    waiting = _child("sam", "Sam", tablet="tab-spare")
    waiting["data"][CONF_WAITING] = True
    entry = await make_entry(
        [users.robin.id], [_child("alex", "Alex", users.alex.id, "tab-alex"), waiting]
    )
    client = await connect(users.robin)
    answer = await _save(client, "alex", tablets=["tab-alex", "tab-spare"])
    assert answer["error"]["code"] == "tablet_taken"
    assert _data(entry)["alex"][1].get(CONF_TABLET) == "tab-alex"


async def test_the_owner_of_every_device(entry, users: Users, connect) -> None:
    client = await connect(users.robin)
    await _save(client, "alex", tablets=["tab-alex", "tab-spare"])
    answer = await _send(client, type="lares/setup/tablets")
    assert [(t["id"], t["child"]) for t in answer["result"]["tablets"]] == [
        ("tab-alex", "alex"),
        ("tab-spare", "alex"),
    ]
    setup = (await _send(client, type="lares/setup"))["result"]["children"]
    alex = next(c for c in setup if c["id"] == "alex")
    assert "tablet" not in alex
    assert alex["tablets"] == ["tab-alex", "tab-spare"]


async def test_an_absent_stored_device_stays(
    hass: HomeAssistant, entry, users: Users, tablets: FakeTablets, connect
) -> None:
    assert await _save(
        await connect(users.robin), "alex", tablets=["tab-alex", "tab-spare"]
    )
    del tablets.devices["tab-spare"]
    client = await connect(users.robin)
    answer = await _save(client, "alex", tablets=["tab-alex", "tab-spare"], color=4)
    assert answer["success"], answer
    assert _data(entry)["alex"][1][CONF_TABLETS] == ["tab-alex", "tab-spare"]
