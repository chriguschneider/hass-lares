"""The sidebar entry, only for whom the page is (ADR-0008, #94).

The frontend keeps the hidden pages of a user under the key ``sidebar`` of
that user's store (docs/upstream.md, *The sidebar of a user*). These tests
play the frontend with that store; no real browser is involved.
"""

from __future__ import annotations

import logging
from typing import Any
from unittest.mock import patch

import pytest
from homeassistant.components.frontend import async_register_built_in_panel
from homeassistant.components.frontend.storage import DATA_STORAGE, async_user_store
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import async_dispatcher_send
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)

from custom_components.lares import sidebar as sidebar_module
from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_SHOW_PAGE,
    CONF_USER_ID,
    DOMAIN,
    SIGNAL_FAMILY_CHANGED,
    SUBENTRY_CHILD,
)
from custom_components.lares.diagnostics import async_get_config_entry_diagnostics
from custom_components.lares.page import PAGE_URL_PATH
from custom_components.lares.sidebar import (
    DATA_SIDEBAR,
    MAX_KNOWN,
    PANEL,
    STORAGE_KEY,
)

from .conftest import Users


def _child(child_id: str, name: str, user_id: str | None) -> ConfigSubentryData:
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 0},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
def wall(hass: HomeAssistant) -> MockUser:
    """A wall tablet: signed in, neither parent nor child."""
    return MockUser(name="Hallway").add_to_hass(hass)


@pytest.fixture
def boss(hass: HomeAssistant) -> MockUser:
    """An administrator who is no parent."""
    return MockUser(name="Boss", is_owner=True).add_to_hass(hass)


async def _sidebar(hass: HomeAssistant, user: MockUser) -> Any:
    return (await async_user_store(hass, user.id)).data.get("sidebar")


async def _set(hass: HomeAssistant, user: MockUser, value: Any) -> None:
    """What *Edit sidebar* writes (frontend/set_user_data)."""
    await (await async_user_store(hass, user.id)).async_set_item("sidebar", value)


def _entry(
    hass: HomeAssistant, users: Users, parents: list[str] | None = None, **options
) -> MockConfigEntry:
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={
            CONF_PARENTS: (
                parents if parents is not None else [users.robin.id, users.kim.id]
            ),
            **options,
        },
        subentries_data=[
            _child("alex", "Alex", users.alex.id),
            _child("sam", "Sam", users.sam.id),
        ],
    )
    entry.add_to_hass(hass)
    return entry


async def _setup(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def _restart(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    """Everything in memory goes; what is on disk stays."""
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    hass.data.pop(DATA_SIDEBAR, None)
    hass.data.pop(DATA_STORAGE, None)
    await _setup(hass, entry)


async def _set_parents(
    hass: HomeAssistant, entry: MockConfigEntry, parents: list[str]
) -> None:
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_PARENTS: parents}
    )
    await hass.async_block_till_done()


async def _set_child_user(
    hass: HomeAssistant, entry: MockConfigEntry, child_id: str, user_id: str | None
) -> None:
    subentry = entry.subentries[child_id]
    hass.config_entries.async_update_subentry(
        entry, subentry, data={**subentry.data, CONF_USER_ID: user_id}
    )
    await hass.async_block_till_done()


class Writes:
    """Counts what Lares reads and writes of the user stores."""

    def __init__(self) -> None:
        self.opened = 0
        self.written = 0
        self.fail = 0
        self.who: list[str] = []

    def __enter__(self) -> Writes:
        real_open = sidebar_module.async_user_store
        counter = self

        async def opened(hass, user_id):
            counter.opened += 1
            counter.who.append(user_id)
            store = await real_open(hass, user_id)
            real_set = type(store).async_set_item

            async def set_item(key, value):
                counter.written += 1
                if counter.fail:
                    counter.fail -= 1
                    # What HA does: data first, then the file, which fails.
                    store.data[key] = value
                    raise OSError("disk full")
                await real_set(store, key, value)

            store.async_set_item = set_item
            return store

        self._patch = patch.object(sidebar_module, "async_user_store", opened)
        self._patch.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self._patch.stop()


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser):
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


async def _send_known(client, known: Any) -> dict[str, Any]:
    await client.send_json_auto_id({"type": "lares/sidebar", "known": known})
    return await client.receive_json()


def test_the_panel_is_the_page() -> None:
    assert PANEL == PAGE_URL_PATH


# -- the list of a user --------------------------------------------------------


async def test_a_list_on_the_server_gets_the_entry(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"panelOrder": ["map", "lares"], "hiddenPanels": ["energy"]})
    await _setup(hass, _entry(hass, users))
    # Order and the other hidden pages stay.
    assert await _sidebar(hass, wall) == {
        "panelOrder": ["map", "lares"],
        "hiddenPanels": ["energy", "lares"],
    }
    # Parents and children keep theirs untouched.
    for user in (users.robin, users.kim, users.alex, users.sam):
        assert await _sidebar(hass, user) is None


async def test_without_a_list_nothing_until_the_browser_sent_its_own(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    await _setup(hass, _entry(hass, users))
    assert await _sidebar(hass, wall) is None

    client = await connect(wall)
    answer = await _send_known(client, ["energy"])
    assert answer["success"]
    assert answer["result"] == {}
    # The pages hidden only in the browser stay hidden.
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}

    # Sent again after the next load: nothing is added twice.
    await _send_known(client, ["energy"])
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}


async def test_an_empty_list_from_the_browser_covers_it_too(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    await _setup(hass, _entry(hass, users))
    await _send_known(await connect(wall), [])
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["lares"]}


async def test_a_list_on_the_server_wins_over_the_browser(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["map"]})
    await _setup(hass, _entry(hass, users))
    await _send_known(await connect(wall), ["energy"])
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["map", "lares"]}


async def test_hidden_by_the_user_is_never_taken_out(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["lares", "energy"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["lares", "energy"]}

    # Made a parent: the user hid it, so it stays hidden.
    await _set_parents(hass, entry, [users.robin.id, wall.id])
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["lares", "energy"]}


async def test_hidden_by_the_user_through_the_browser_is_theirs(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    entry = _entry(hass, users)
    await _setup(hass, entry)
    await _send_known(await connect(wall), ["lares"])
    # Nothing written: the browser hides it already, and no list covers it.
    assert await _sidebar(hass, wall) is None
    await _set_parents(hass, entry, [users.robin.id, wall.id])
    assert await _sidebar(hass, wall) is None


async def test_brought_back_by_the_user_is_not_hidden_again(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["energy"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}

    # Edit sidebar: the entry back.
    await _set(hass, wall, {"hiddenPanels": ["energy"]})
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy"]}

    await _restart(hass, entry)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy"]}


async def test_a_created_key_is_removed_again(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    await _set(hass, wall, {"panelOrder": ["map"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    await _send_known(await connect(wall), [])
    assert await _sidebar(hass, wall) == {
        "panelOrder": ["map"],
        "hiddenPanels": ["lares"],
    }

    await _set_parents(hass, entry, [users.robin.id, wall.id])
    assert await _sidebar(hass, wall) == {"panelOrder": ["map"]}


async def test_a_created_key_alone_leaves_no_sidebar(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    entry = _entry(hass, users)
    await _setup(hass, entry)
    await _send_known(await connect(wall), [])
    await _set_parents(hass, entry, [users.robin.id, wall.id])
    assert await _sidebar(hass, wall) is None


async def test_a_list_that_was_there_stays_when_empty(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": []})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["lares"]}
    await _set_parents(hass, entry, [users.robin.id, wall.id])
    # Not created by Lares: the empty list of the user stays.
    assert await _sidebar(hass, wall) == {"hiddenPanels": []}


async def test_a_list_the_frontend_never_writes_is_left_alone(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": "energy"})
    await _setup(hass, _entry(hass, users))
    assert await _sidebar(hass, wall) == {"hiddenPanels": "energy"}


# -- who has it ----------------------------------------------------------------


async def test_becoming_a_parent_or_a_child_gives_it_back(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["energy"]})
    await _set(hass, users.kim, {"hiddenPanels": []})
    entry = _entry(hass, users, parents=[users.robin.id, users.kim.id])
    await _setup(hass, entry)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}

    # A child: back.
    await _set_child_user(hass, entry, "sam", wall.id)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy"]}
    # No longer a child: gone again.
    await _set_child_user(hass, entry, "sam", None)
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}
    # A parent: back.
    await _set_parents(hass, entry, [users.robin.id, users.kim.id, wall.id])
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy"]}

    # Kim stops being a parent: gone.
    await _set_parents(hass, entry, [users.robin.id, wall.id])
    assert await _sidebar(hass, users.kim) == {"hiddenPanels": ["lares"]}


async def test_an_administrator_keeps_it_while_there_is_no_parent(
    hass: HomeAssistant, users: Users, boss: MockUser
) -> None:
    await _set(hass, boss, {"hiddenPanels": ["energy"]})
    entry = _entry(hass, users, parents=[])
    await _setup(hass, entry)
    # Has to choose the parents.
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["energy"]}

    await _set_parents(hass, entry, [users.robin.id])
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["energy", "lares"]}


async def test_the_last_parent_switched_off_gives_the_administrator_the_entry(
    hass: HomeAssistant, users: Users, boss: MockUser
) -> None:
    await _set(hass, boss, {"hiddenPanels": []})
    await _setup(hass, _entry(hass, users, parents=[users.robin.id]))
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["lares"]}

    # user_updated
    await hass.auth.async_update_user(users.robin, is_active=False)
    await hass.async_block_till_done()
    assert await _sidebar(hass, boss) == {"hiddenPanels": []}

    await hass.auth.async_update_user(users.robin, is_active=True)
    await hass.async_block_till_done()
    # Hidden once, and given back: a new loss of access hides it again.
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["lares"]}


async def test_the_last_parent_deleted_gives_the_administrator_the_entry(
    hass: HomeAssistant, users: Users, boss: MockUser
) -> None:
    await _set(hass, boss, {"hiddenPanels": ["energy"]})
    entry = _entry(hass, users, parents=[users.robin.id])
    await _setup(hass, entry)
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["energy", "lares"]}

    with Writes() as writes:
        await hass.auth.async_remove_user(users.robin)
        await hass.async_block_till_done()
        # Only the administrator's store was opened and written.
        assert set(writes.who) == {boss.id}
        assert writes.written == 1
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["energy"]}


async def test_a_deleted_user_loses_the_mark_and_the_store_is_not_touched(
    hass: HomeAssistant, users: Users, wall: MockUser, hass_storage
) -> None:
    await _set(hass, wall, {"hiddenPanels": []})
    await _setup(hass, _entry(hass, users))
    assert wall.id in hass.data[DATA_SIDEBAR].marks

    with Writes() as writes:
        await hass.auth.async_remove_user(wall)
        await hass.async_block_till_done()
        assert writes.opened == 0
    assert wall.id not in hass.data[DATA_SIDEBAR].marks
    assert wall.id not in repr(hass_storage[STORAGE_KEY])


async def test_a_new_user_is_looked_at(hass: HomeAssistant, users: Users) -> None:
    await _setup(hass, _entry(hass, users))
    # user_added: a new user has no list yet, so nothing is written.
    with Writes() as writes:
        new = await hass.auth.async_create_user("Guest")
        await hass.async_block_till_done()
        assert writes.opened == 1
        assert writes.written == 0
    assert await _sidebar(hass, new) is None


# -- the table of #94 ----------------------------------------------------------


async def test_reload_and_restart_write_nothing_twice(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["energy"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    with Writes() as writes:
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
        await _restart(hass, entry)
        assert writes.written == 0
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}


async def test_the_store_gone_for_a_moment_does_nothing(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": []})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    with Writes() as writes:
        async_dispatcher_send(hass, SIGNAL_FAMILY_CHANGED, None)
        await hass.async_block_till_done()
        assert writes.opened == 0
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["lares"]}


async def test_a_hundred_bookings_read_and_write_nothing(
    hass: HomeAssistant, users: Users, wall: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": []})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    with Writes() as writes:
        for _ in range(100):
            await entry.runtime_data.async_book("alex", 1, "given", user=users.robin.id)
        await hass.async_block_till_done()
        assert writes.opened == 0
        assert writes.written == 0


@pytest.mark.parametrize("why", ["show_page_off", "address_taken"])
async def test_without_the_page_nothing_is_hidden_and_hidden_stays(
    hass: HomeAssistant,
    users: Users,
    wall: MockUser,
    boss: MockUser,
    hass_storage,
    why: str,
) -> None:
    # Hidden by Lares in an earlier run.
    hass_storage[STORAGE_KEY] = {
        "version": 1,
        "key": STORAGE_KEY,
        "data": {"users": {wall.id: {"ours": True, "created": False}}},
    }
    await _set(hass, wall, {"hiddenPanels": ["lares"]})
    await _set(hass, boss, {"hiddenPanels": ["energy"]})
    if why == "show_page_off":
        entry = _entry(hass, users, **{CONF_SHOW_PAGE: False})
    else:
        async_register_built_in_panel(hass, "iframe", frontend_url_path=PANEL)
        entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["energy"]}
    # Made a parent: would get it back, but nothing is changed without the page.
    await _set_parents(hass, entry, [users.robin.id, wall.id])
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["lares"]}
    # A new one is not hidden either.
    guest = await hass.auth.async_create_user("Guest")
    await _set(hass, guest, {"hiddenPanels": []})
    await _set_parents(hass, entry, [users.robin.id])
    await hass.async_block_till_done()
    assert await _sidebar(hass, guest) == {"hiddenPanels": []}
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["energy"]}


async def test_removing_lares_leaves_no_trace(
    hass: HomeAssistant, users: Users, wall: MockUser, boss: MockUser, hass_storage
) -> None:
    await _set(hass, wall, {"panelOrder": ["map"], "hiddenPanels": ["energy"]})
    await _set(hass, boss, {"hiddenPanels": ["lares", "map"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await _sidebar(hass, wall) == {
        "panelOrder": ["map"],
        "hiddenPanels": ["energy", "lares"],
    }
    assert STORAGE_KEY in hass_storage

    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    # Other hidden pages stay; what the user hid stays hidden.
    assert await _sidebar(hass, wall) == {
        "panelOrder": ["map"],
        "hiddenPanels": ["energy"],
    }
    assert await _sidebar(hass, boss) == {"hiddenPanels": ["lares", "map"]}
    assert STORAGE_KEY not in hass_storage


async def test_removing_lares_after_a_restart_still_shows_all(
    hass: HomeAssistant, users: Users, wall: MockUser, hass_storage
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["energy"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    hass.data.pop(DATA_SIDEBAR)
    hass.data.pop(DATA_STORAGE)

    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy"]}
    assert STORAGE_KEY not in hass_storage


# -- failures ------------------------------------------------------------------


async def test_a_write_that_fails_once_is_tried_again(
    hass: HomeAssistant, users: Users, wall: MockUser, caplog
) -> None:
    await _set(hass, wall, {"hiddenPanels": ["energy"]})
    entry = _entry(hass, users)
    with Writes() as writes, caplog.at_level(logging.WARNING):
        writes.fail = 1
        await _setup(hass, entry)
        assert entry.state.name == "LOADED"
        # As before: the data of the store and the mark.
        assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy"]}
        assert wall.id not in hass.data[DATA_SIDEBAR].marks
        warnings = [r for r in caplog.records if r.name == sidebar_module.__name__]
        assert [r.levelname for r in warnings] == ["WARNING"]
        for user in (wall, users.robin, users.alex):
            assert user.id not in warnings[0].getMessage()

        # The next sync, here after a booking, tries again.
        await entry.runtime_data.async_book("alex", 1, "given", user=users.robin.id)
        await hass.async_block_till_done()
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}


async def test_a_failing_user_store_does_not_stop_setup_or_a_command(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    async def broken(hass, user_id):
        raise OSError("unreadable")

    entry = _entry(hass, users)
    with patch.object(sidebar_module, "async_user_store", broken):
        await _setup(hass, entry)
        assert entry.state.name == "LOADED"
        answer = await _send_known(await connect(wall), ["energy"])
        assert answer["success"]
        assert answer["result"] == {}
        assert await hass.config_entries.async_unload(entry.entry_id)


async def test_unreadable_marks_change_no_sidebar(
    hass: HomeAssistant, users: Users, wall: MockUser, caplog
) -> None:
    await _set(hass, wall, {"hiddenPanels": []})
    entry = _entry(hass, users)
    with patch(
        "homeassistant.helpers.storage.Store.async_load",
        side_effect=ValueError("broken"),
    ):
        # Only the marks are loaded through this; the ledger too, so only
        # the sidebar is set up by hand here.
        sidebar = sidebar_module.get_sidebar(hass)
        await sidebar.async_load()
    assert sidebar.broken
    await _setup(hass, entry)
    assert entry.state.name == "LOADED"
    assert await _sidebar(hass, wall) == {"hiddenPanels": []}
    diagnostics = await async_get_config_entry_diagnostics(hass, entry)
    assert diagnostics["sidebar"]["readable"] is False


# -- the command ---------------------------------------------------------------


async def test_the_command_changes_only_the_one_who_sends_it(
    hass: HomeAssistant, users: Users, wall: MockUser, boss: MockUser, connect
) -> None:
    other = MockUser(name="Guest").add_to_hass(hass)
    await _setup(hass, _entry(hass, users))
    answer = await _send_known(await connect(wall), ["energy"])
    assert answer == {
        "id": answer["id"],
        "type": "result",
        "success": True,
        "result": {},
    }
    assert await _sidebar(hass, wall) == {"hiddenPanels": ["energy", "lares"]}
    for user in (other, boss, users.robin, users.alex):
        assert await _sidebar(hass, user) is None


@pytest.mark.parametrize("who", ["robin", "alex"])
async def test_the_command_does_nothing_for_who_has_access(
    hass: HomeAssistant, users: Users, connect, who: str
) -> None:
    await _setup(hass, _entry(hass, users))
    user = getattr(users, who)
    answer = await _send_known(await connect(user), ["energy"])
    assert answer["success"]
    assert answer["result"] == {}
    assert await _sidebar(hass, user) is None


async def test_the_command_does_nothing_while_lares_is_not_loaded(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    entry = _entry(hass, users)
    await _setup(hass, entry)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    answer = await _send_known(await connect(wall), ["energy"])
    assert answer["success"]
    assert answer["result"] == {}
    assert await _sidebar(hass, wall) is None


@pytest.mark.parametrize(
    "known",
    [
        None,
        "energy",
        {"energy": True},
        ["energy", 3],
        [None],
        [["energy"]],
        ["p"] * (MAX_KNOWN + 1),
    ],
)
async def test_bad_input_is_refused(
    hass: HomeAssistant, users: Users, wall: MockUser, connect, known: Any
) -> None:
    await _setup(hass, _entry(hass, users))
    answer = await _send_known(await connect(wall), known)
    assert not answer["success"]
    assert answer["error"]["code"] == "invalid_format"
    assert await _sidebar(hass, wall) is None


async def test_the_most_known_pages_are_taken(
    hass: HomeAssistant, users: Users, wall: MockUser, connect
) -> None:
    await _setup(hass, _entry(hass, users))
    known = [f"p{i}" for i in range(MAX_KNOWN)]
    answer = await _send_known(await connect(wall), known)
    assert answer["success"]
    assert await _sidebar(hass, wall) == {"hiddenPanels": [*known, "lares"]}


async def test_the_command_never_stores_what_the_browser_sent(
    hass: HomeAssistant, users: Users, wall: MockUser, connect, hass_storage
) -> None:
    await _setup(hass, _entry(hass, users))
    await _send_known(await connect(wall), ["secret-page"])
    assert "secret-page" not in repr(hass_storage.get(STORAGE_KEY))


# -- diagnostics ---------------------------------------------------------------


async def test_no_user_id_in_the_diagnostics(
    hass: HomeAssistant, users: Users, wall: MockUser, boss: MockUser
) -> None:
    await _set(hass, wall, {"hiddenPanels": []})
    await _set(hass, boss, {"hiddenPanels": ["lares"]})
    entry = _entry(hass, users)
    await _setup(hass, entry)
    diagnostics = await async_get_config_entry_diagnostics(hass, entry)
    assert diagnostics["sidebar"] == {
        "readable": True,
        "hidden_by_lares": 1,
        "hidden_by_user": 1,
    }
    text = repr(diagnostics)
    for user in await hass.auth.async_get_users():
        assert user.id not in text
