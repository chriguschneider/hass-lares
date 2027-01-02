"""Children that wait until the setup is finished, and where the steps stand
(#85, ADR-0003 amendment 2027-01-02, ADR-0008)."""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest
from freezegun.api import FrozenDateTimeFactory
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
    async_fire_time_changed,
)

from custom_components.lares.access import Family
from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_SETUP_DONE,
    CONF_SETUP_STEP,
    CONF_TABLET,
    CONF_USER_ID,
    CONF_WAITING,
    DOMAIN,
    SUBENTRY_CHILD,
)

from .conftest import Users

TZ = "Europe/Zurich"


def _child(child_id: str, name: str, user_id=None, waiting=False, nuces=4, tablet=None):
    data: dict[str, Any] = {CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: nuces}
    if waiting:
        data[CONF_WAITING] = True
    if tablet:
        data[CONF_TABLET] = tablet
    return ConfigSubentryData(
        data=data,
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
def make_entry(
    hass: HomeAssistant,
    users: Users,
    freezer: FrozenDateTimeFactory,
    monkeypatch: pytest.MonkeyPatch,
):
    # Timers do not run while the clock is frozen; yield instead of sleeping.
    monkeypatch.setattr("custom_components.lares.setup_commands.RELOAD_POLL", 0)

    async def _make(children, options=None) -> MockConfigEntry:
        await hass.config.async_set_time_zone(TZ)
        freezer.move_to("2027-01-05 12:00:00+01:00")
        entry = MockConfigEntry(
            domain=DOMAIN,
            title="Lares",
            options={CONF_PARENTS: [users.robin.id], **(options or {})},
            subentries_data=children,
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


async def _midnight(hass, freezer, day: str) -> None:
    freezer.move_to(f"{day} 00:00:00+01:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


# -- a waiting child ------------------------------------------------------------


async def test_a_waiting_child_has_nothing_and_is_in_no_command(
    hass: HomeAssistant, make_entry, users: Users, connect, freezer
) -> None:
    entry = await make_entry([_child("alex", "Alex", users.alex.id)])
    client = await connect(users.robin)
    store = entry.runtime_data

    added = await _send(client, type="lares/setup/child/add", name="Mia", waiting=True)
    assert added["success"]
    mia = added["result"]["child"]
    # No reload, no account, no sensor, no device.
    assert entry.runtime_data is store
    assert mia in entry.runtime_data.family.waiting
    assert mia not in entry.runtime_data.family.children
    assert entry.subentries[mia].data[CONF_WAITING] is True

    await _midnight(hass, freezer, "2027-01-06")
    await _midnight(hass, freezer, "2027-01-07")
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()

    ledger = entry.runtime_data.ledger
    assert mia not in ledger.accounts
    assert all(b["child"] != mia for b in ledger.bookings)
    assert not [e for e in er.async_get(hass).entities.values() if mia in e.unique_id]
    assert (
        dr.async_get(hass).async_get_device_by_identifier((DOMAIN, mia), entry.entry_id)
        is None
    )
    client = await connect(users.robin)  # the token is old after two days
    # In no view and no command.
    view = (await _send(client, type="lares/family"))["result"]
    assert [c["id"] for c in view["children"]] == ["alex"]
    for msg in (
        {"type": "lares/book", "child": mia, "use": "give", "nuces": 1},
        {"type": "lares/release", "child": mia, "nuces": 1},
    ):
        answer = await _send(client, **msg)
        assert answer["error"]["code"] == "not_found"
    # But the setup lists it, and changes and removes it.
    listed = (await _send(client, type="lares/setup"))["result"]["children"]
    assert {c["id"]: c["waiting"] for c in listed} == {"alex": False, mia: True}

    store = entry.runtime_data
    saved = await _send(client, type="lares/setup/child/save", child=mia, name="Mya")
    assert saved["success"]
    assert entry.subentries[mia].title == "Mya"
    assert entry.subentries[mia].data[CONF_WAITING] is True
    assert entry.runtime_data is store  # a new name does not reload it either

    removed = await _send(client, type="lares/setup/child/remove", child=mia)
    assert removed["success"]
    assert mia not in entry.subentries
    assert entry.runtime_data is store


async def test_user_and_tablet_of_a_waiting_child_are_taken(
    hass: HomeAssistant, make_entry, users: Users, connect, tablets
) -> None:
    tablets.add("tab-sam", "Green tablet")
    entry = await make_entry(
        [_child("sam", "Sam", users.sam.id, waiting=True, tablet="tab-sam")]
    )
    client = await connect(users.robin)

    answer = await _send(
        client, type="lares/setup/child/add", name="Alex", user_id=users.sam.id
    )
    assert answer["error"]["code"] == "user_taken"
    answer = await _send(
        client, type="lares/setup/child/add", name="Alex", tablets=["tab-sam"]
    )
    assert answer["error"]["code"] == "tablet_taken"
    # A user of a waiting child cannot become a parent.
    answer = await _send(
        client, type="lares/setup/parents", parents=[users.robin.id, users.sam.id]
    )
    assert answer["error"]["code"] == "parent_is_child"
    # It has no access yet.
    family = Family.from_entry(entry)
    assert family.access(users.sam.id) == "none"
    sam = await connect(users.sam)
    view = (await _send(sam, type="lares/family"))["result"]
    assert view["access"] == "none"


async def test_the_dialog_keeps_a_child_waiting(
    hass: HomeAssistant, make_entry, users: Users
) -> None:
    from homeassistant import config_entries
    from homeassistant.data_entry_flow import FlowResultType

    entry = await make_entry([_child("mia", "Mia", waiting=True)])
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_CHILD),
        context={"source": config_entries.SOURCE_RECONFIGURE, "subentry_id": "mia"},
    )
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], {"name": "Mia", CONF_NUCES_PER_DAY: 3}
    )
    assert result["type"] is FlowResultType.ABORT
    await hass.async_block_till_done()
    assert entry.subentries["mia"].data[CONF_WAITING] is True
    assert entry.subentries["mia"].data[CONF_NUCES_PER_DAY] == 3
    assert "mia" in Family.from_entry(entry).waiting


# -- finishing --------------------------------------------------------------------


async def test_finish_one_child_then_all_then_again(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    entry = await make_entry(
        [
            _child("alex", "Alex", users.alex.id),
            _child("mia", "Mia", waiting=True, nuces=5),
            _child("sam", "Sam", users.sam.id, waiting=True, nuces=3),
        ],
        {CONF_SETUP_DONE: False},
    )
    client = await connect(users.robin)

    answer = await _send(client, type="lares/setup/finish", child="mia")
    assert answer["result"] == {"children": ["mia"]}
    store = entry.runtime_data
    assert store.ledger.balance("mia") == 5  # the Nuces of that day at once
    assert "sam" not in store.ledger.accounts
    # One child does not finish the setup.
    assert entry.options[CONF_SETUP_DONE] is False

    # Again: nothing changes, and nobody reloads.
    again = await _send(client, type="lares/setup/finish", child="mia")
    assert again["result"] == {"children": []}
    assert entry.runtime_data is store

    answer = await _send(client, type="lares/setup/finish")
    assert answer["result"] == {"children": ["sam"]}
    assert entry.options[CONF_SETUP_DONE] is True
    assert entry.runtime_data.ledger.balance("sam") == 3
    assert entry.runtime_data.ledger.balance("mia") == 5  # never twice
    assert not entry.runtime_data.family.waiting

    store = entry.runtime_data
    assert (await _send(client, type="lares/setup/finish"))["result"] == {
        "children": []
    }
    assert entry.runtime_data is store

    answer = await _send(client, type="lares/setup/finish", child="nobody")
    assert answer["error"]["code"] == "not_found"


async def test_finish_with_all_children_reloads_once(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    entry = await make_entry(
        [_child("mia", "Mia", waiting=True), _child("sam", "Sam", waiting=True)],
        {CONF_SETUP_DONE: False},
    )
    store = entry.runtime_data
    client = await connect(users.robin)

    with patch.object(
        hass.config_entries, "async_reload", wraps=hass.config_entries.async_reload
    ) as reload:
        answer = await _send(client, type="lares/setup/finish")
        await hass.async_block_till_done()
    assert sorted(answer["result"]["children"]) == ["mia", "sam"]
    assert entry.runtime_data is not store
    assert reload.call_count == 1


async def test_finish_reloads_only_after_every_child_started(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    """The reload must not start inside the first change (#165).

    When nothing in unload and setup has to wait, a reload that starts there
    runs to its end before the command has started the next child; the new
    setup then reloads once more for it. That only happened under load, so
    this looks at what the reload sees when it starts.
    """
    entry = await make_entry(
        [_child("mia", "Mia", waiting=True), _child("sam", "Sam", waiting=True)],
        {CONF_SETUP_DONE: False},
    )
    client = await connect(users.robin)
    real_reload = hass.config_entries.async_reload
    waiting_at_reload: list[list[str]] = []

    async def _reload(entry_id: str) -> bool:
        waiting_at_reload.append(
            sorted(
                child_id
                for child_id, sub in entry.subentries.items()
                if sub.data.get(CONF_WAITING)
            )
        )
        return await real_reload(entry_id)

    with patch.object(hass.config_entries, "async_reload", side_effect=_reload):
        answer = await _send(client, type="lares/setup/finish")
        await hass.async_block_till_done()
    assert sorted(answer["result"]["children"]) == ["mia", "sam"]
    assert waiting_at_reload == [[]]
    assert set(entry.runtime_data.family.children) == {"mia", "sam"}


@pytest.mark.parametrize(
    "when",
    [
        # While the new setup loads the store: no listener is registered yet,
        # the setup takes it as soon as its listener is (#165).
        "while_loading",
        # After the platforms: the new setup's listener hears of it.
        "after_setup",
    ],
)
async def test_a_change_during_the_reload_is_taken(
    hass: HomeAssistant, make_entry, users: Users, connect, when: str
) -> None:
    """A rename during the reload of finishing reloads once more, and is kept."""
    entry = await make_entry(
        [_child("mia", "Mia", waiting=True), _child("sam", "Sam", waiting=True)],
        {CONF_SETUP_DONE: False},
    )
    client = await connect(users.robin)
    renamed = False

    def _rename() -> None:
        nonlocal renamed
        if renamed:
            return
        renamed = True
        hass.config_entries.async_update_subentry(
            entry, entry.subentries["sam"], title="Samuel"
        )

    from custom_components.lares.store import LaresStore

    real_load = LaresStore.async_load
    real_forward = hass.config_entries.async_forward_entry_setups

    async def _load(self) -> None:
        await real_load(self)
        if when == "while_loading" and self is not store:
            _rename()

    async def _forward(entry_, platforms) -> None:
        await real_forward(entry_, platforms)
        if when == "after_setup" and entry_.runtime_data is not store:
            _rename()

    store = entry.runtime_data
    with (
        patch.object(LaresStore, "async_load", _load),
        patch.object(hass.config_entries, "async_forward_entry_setups", _forward),
        patch.object(
            hass.config_entries, "async_reload", wraps=hass.config_entries.async_reload
        ) as reload,
    ):
        answer = await _send(client, type="lares/setup/finish")
        await hass.async_block_till_done()
    assert renamed
    assert sorted(answer["result"]["children"]) == ["mia", "sam"]
    # Once for finishing, once for the new name.
    assert reload.call_count == 2
    assert entry.runtime_data.family.children["sam"].name == "Samuel"
    device = dr.async_get(hass).async_get_device_by_identifier(
        (DOMAIN, "sam"), entry.entry_id
    )
    assert device is not None
    assert device.name == "Samuel"


async def test_finish_without_any_child_only_marks_the_setup_done(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    entry = await make_entry([], {CONF_SETUP_DONE: False})
    store = entry.runtime_data
    client = await connect(users.robin)

    answer = await _send(client, type="lares/setup/finish")
    assert answer["result"] == {"children": []}
    assert entry.options[CONF_SETUP_DONE] is True
    assert entry.runtime_data is store


async def test_a_child_started_late_in_the_evening_and_after_midnight(
    hass: HomeAssistant, make_entry, users: Users, connect, freezer
) -> None:
    entry = await make_entry(
        [
            _child("mia", "Mia", waiting=True, nuces=5),
            _child("sam", "Sam", waiting=True, nuces=0),
        ],
        {CONF_SETUP_DONE: False},
    )
    client = await connect(users.robin)
    freezer.move_to("2027-01-05 23:59:00+01:00")
    await _send(client, type="lares/setup/finish")
    ledger = entry.runtime_data.ledger
    assert ledger.balance("mia") == 5
    # With 0 Nuces a day there is no booking at all.
    assert [b["child"] for b in ledger.bookings] == ["mia"]

    # A restart right after finishing credits nothing more.
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.ledger.balance("mia") == 5

    await _midnight(hass, freezer, "2027-01-06")
    assert entry.runtime_data.ledger.balance("mia") == 10


# -- where the steps stand --------------------------------------------------------


async def test_an_entry_without_the_options_is_done(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    entry = await make_entry([])
    client = await connect(users.robin)
    view = (await _send(client, type="lares/family"))["result"]
    assert view["setup"] == {"done": True, "step": 1, "waiting": 0}
    assert CONF_SETUP_DONE not in entry.options


@pytest.mark.parametrize(
    "options",
    [{CONF_SETUP_DONE: "no", CONF_SETUP_STEP: 9}, {CONF_SETUP_STEP: True}],
)
async def test_unknown_stored_values_fall_back(
    hass: HomeAssistant, make_entry, users: Users, options
) -> None:
    entry = await make_entry([], options)
    family = Family.from_entry(entry)
    assert family.setup_done is True
    assert family.setup_step == 1


async def test_the_step_is_stored_and_survives_a_restart(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    entry = await make_entry(
        [_child("mia", "Mia", waiting=True)], {CONF_SETUP_DONE: False}
    )
    store = entry.runtime_data
    client = await connect(users.robin)

    assert (await _send(client, type="lares/setup/step", step=3))["success"]
    assert entry.runtime_data is store  # no reload
    view = (await _send(client, type="lares/family"))["result"]
    assert view["setup"] == {"done": False, "step": 3, "waiting": 1}

    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    view = (await _send(client, type="lares/family"))["result"]
    assert view["setup"] == {"done": False, "step": 3, "waiting": 1}

    for step in (0, 5, "2"):
        answer = await _send(client, type="lares/setup/step", step=step)
        assert not answer["success"]
    assert entry.options[CONF_SETUP_STEP] == 3


async def test_the_options_dialog_keeps_the_setup_state(
    hass: HomeAssistant, make_entry, users: Users
) -> None:
    entry = await make_entry([], {CONF_SETUP_DONE: False, CONF_SETUP_STEP: 2})
    result = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.robin.id], "show_page": True}
    )
    await hass.async_block_till_done()
    assert entry.options[CONF_SETUP_DONE] is False
    assert entry.options[CONF_SETUP_STEP] == 2


async def test_only_a_parent_sees_the_state_of_the_setup(
    hass: HomeAssistant, make_entry, users: Users, connect
) -> None:
    await make_entry([_child("alex", "Alex", users.alex.id)])
    view = (await _send(await connect(users.alex), type="lares/family"))["result"]
    assert "setup" not in view


@pytest.mark.parametrize("who", ["alex", "stranger"])
@pytest.mark.parametrize(
    "msg",
    [
        {"type": "lares/setup/step", "step": 2},
        {"type": "lares/setup/finish"},
        {"type": "lares/setup/finish", "child": "mia"},
    ],
)
async def test_step_and_finish_refuse_everybody_but_a_parent(
    hass: HomeAssistant, make_entry, users: Users, connect, who: str, msg
) -> None:
    entry = await make_entry(
        [_child("alex", "Alex", users.alex.id), _child("mia", "Mia", waiting=True)],
        {CONF_SETUP_DONE: False},
    )
    user = users.alex if who == "alex" else MockUser(name="Boss", is_owner=True)
    if who == "stranger":
        user.add_to_hass(hass)
    answer = await _send(await connect(user), **msg)
    assert answer["error"]["code"] == "unauthorized"
    assert "mia" in Family.from_entry(entry).waiting
    assert entry.options[CONF_SETUP_DONE] is False
    assert CONF_SETUP_STEP not in entry.options
