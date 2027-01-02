"""Release, stop, lock and unlock, as actions and as page commands (ADR-0004,
ADR-0005).

The tablet is the fake adapter (``tests/fake_tablets.py``); what the Family
Link adapter does with Google is in ``tests/test_family_link.py``.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import device_registry as dr
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
    async_fire_time_changed,
)

from custom_components.lares.actions import (
    async_release,
    async_set_tablet_lock,
    async_stop_tablet,
)
from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_NUX_MINUTES,
    CONF_PARENTS,
    CONF_TABLET,
    CONF_TABLET_LIMIT,
    CONF_TABLETS,
    CONF_USE_TABLET,
    CONF_USER_ID,
    DOMAIN,
    NUX_TABLET_MINUTES,
    SUBENTRY_CHILD,
)
from custom_components.lares.page import DEVICE_SETTLE, TABLET_REFRESH
from custom_components.lares.store import LaresStore
from custom_components.lares.tablets import (
    LIMIT_NOT_SET,
    LIMIT_UNKNOWN,
    LOCK_NOT_CONFIRMED,
    LOCK_UNKNOWN,
    MAYBE_OPEN,
    NO_MORE_TIME,
    TABLET_LOCKED,
    TABLET_REFUSED,
    TIME_LEFT_UNKNOWN,
    UNLOCK_IN_BEDTIME,
    TabletReading,
)

from .conftest import Users, state_listeners
from .fake_tablets import FakeTablets


def _child(child_id: str, name: str, user_id: str | None, tablet: str | None):
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 0, CONF_TABLET: tablet},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
async def store(hass: HomeAssistant, users: Users, tablets: FakeTablets) -> LaresStore:
    """Alex (10 Nuces) and Sam (5) have tablets with 20 minutes left; Mia none."""
    tablets.add("tab-alex", "Blue tablet", TabletReading(time_left=20))
    tablets.add("tab-sam", "Green tablet", TabletReading(time_left=20))
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id, users.kim.id]},
        subentries_data=[
            _child("alex", "Alex", users.alex.id, "tab-alex"),
            _child("sam", "Sam", users.sam.id, "tab-sam"),
            _child("mia", "Mia", None, None),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store: LaresStore = entry.runtime_data
    await store.async_book("alex", 10, "given", user=users.robin.id)
    await store.async_book("sam", 5, "given", user=users.robin.id)
    return store


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser | None):
        if user is None:
            return await hass_ws_client(hass)  # an administrator, no parent
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


def _device_id(hass: HomeAssistant, child_id: str) -> str:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    device = dr.async_get(hass).async_get_device_by_identifier(
        (DOMAIN, child_id), entry.entry_id
    )
    assert device is not None
    return device.id


async def _action(
    hass: HomeAssistant,
    service: str,
    user: MockUser | None,
    child: str = "alex",
    nuces: int = 2,
    tablet: str | None = None,
) -> Any:
    data: dict[str, Any] = {"device_id": _device_id(hass, child)}
    if service == "release":
        data["nuces"] = nuces
    if tablet is not None:
        data["tablet"] = tablet
    return await hass.services.async_call(
        DOMAIN,
        service,
        data,
        blocking=True,
        context=Context(user_id=user.id if user else None),
        return_response=service == "release",
    )


async def _command(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id(msg)
    return await client.receive_json()


def _tablet_bookings(store: LaresStore) -> list[dict[str, Any]]:
    return [b for b in store.ledger.bookings if b["kind"] == "tablet"]


# -- release --------------------------------------------------------------------


def _without_id(view: dict) -> dict:
    """The values of a device view, without its name and ID."""
    return {k: v for k, v in view.items() if k not in ("name", "id")}


async def test_a_parent_releases_by_action(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    response = await _action(hass, "release", users.kim, nuces=2)

    assert tablets.added == [("tab-alex", 2 * NUX_TABLET_MINUTES)]
    assert response == {
        "nuces": 2,
        "minutes": 10,
        "balance": 8,
        "time_left": 30,
        "ends_at": None,
        "tablet": "tab-alex",
    }
    (booking,) = _tablet_bookings(store)
    assert (booking["user"], booking["amount"], booking["value"]) == (
        users.kim.id,
        -2,
        NUX_TABLET_MINUTES,
    )


async def test_a_parent_releases_on_the_page(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    client = await connect(users.robin)
    answer = await _command(client, type="lares/release", child="alex", nuces=3)

    assert answer["success"]
    assert answer["result"]["balance"] == 7
    assert answer["result"]["minutes"] == 15
    assert store.ledger.balance("alex") == 7
    assert tablets.added == [("tab-alex", 15)]


@pytest.mark.parametrize(
    "reason", [TIME_LEFT_UNKNOWN, TABLET_REFUSED, NO_MORE_TIME, TABLET_LOCKED]
)
async def test_a_failed_release_books_nothing_and_says_why(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
    reason: str,
) -> None:
    tablets.fail = reason
    bookings = list(store.ledger.bookings)

    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.robin)
    assert err.value.translation_key == reason

    client = await connect(users.robin)
    answer = await _command(client, type="lares/release", child="alex", nuces=2)
    assert answer["error"]["code"] == reason

    assert store.ledger.bookings == bookings
    assert store.ledger.balance("alex") == 10


async def test_a_child_without_a_tablet_is_refused(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    await store.async_book("mia", 5, "given", user=users.robin.id)
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.robin, child="mia")
    assert err.value.translation_key == "no_tablet"

    client = await connect(users.robin)
    for msg in (
        {"type": "lares/release", "child": "mia", "nuces": 1},
        {"type": "lares/stop_tablet", "child": "mia"},
        {"type": "lares/lock_tablet", "child": "mia"},
        {"type": "lares/unlock_tablet", "child": "mia"},
    ):
        answer = await _command(client, **msg)
        assert answer["error"]["code"] == "no_tablet"
    assert tablets.added == []
    assert store.ledger.balance("mia") == 5


async def test_more_than_the_account_holds_gives_no_time(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    with pytest.raises(ServiceValidationError, match="11 Nuces needed, but only 10"):
        await _action(hass, "release", users.robin, nuces=11)
    client = await connect(users.robin)
    answer = await _command(client, type="lares/release", child="alex", nuces=11)
    assert answer["error"]["code"] == "not_enough_nuces"
    assert tablets.added == []
    assert store.ledger.balance("alex") == 10


async def test_unknown_child_on_the_page(
    store: LaresStore, users: Users, connect
) -> None:
    client = await connect(users.robin)
    answer = await _command(client, type="lares/release", child="nobody", nuces=1)
    assert answer["error"]["code"] == "not_found"
    for command in ("stop_tablet", "lock_tablet", "unlock_tablet"):
        answer = await _command(client, type=f"lares/{command}", child="nobody")
        assert answer["error"]["code"] == "not_found"


async def _until_added(tablets: FakeTablets, device_id: str) -> None:
    while not any(added == device_id for added, _ in tablets.added):
        await asyncio.sleep(0)


async def test_one_release_per_child_at_a_time_and_others_go_on(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    first = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _until_added(tablets, "tab-alex")

    # The same child again, by the other parent: refused, nothing sent on.
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.kim, nuces=1)
    assert err.value.translation_key == "release_running"
    assert tablets.added == [("tab-alex", 10)]

    # Another child is not held up.
    await _action(hass, "release", users.kim, child="sam", nuces=1)
    assert store.ledger.balance("sam") == 4

    hold.set()
    await first
    assert store.ledger.balance("alex") == 8
    # Done: the next release for Alex goes through again.
    await _action(hass, "release", users.kim, nuces=1)
    assert store.ledger.balance("alex") == 7


async def test_a_failed_release_frees_the_child(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    tablets.fail = NO_MORE_TIME
    with pytest.raises(ServiceValidationError):
        await _action(hass, "release", users.robin)
    tablets.fail = None
    await _action(hass, "release", users.robin)
    assert store.ledger.balance("alex") == 8


async def test_nuces_spent_while_google_works_are_not_booked_twice(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=4))
    await _until_added(tablets, "tab-alex")
    await _action_pay_out(hass, users.kim, 10)
    hold.set()

    with pytest.raises(ServiceValidationError) as err:
        await release
    assert err.value.translation_key == "time_given_not_booked"
    # The time stays, the account does not go below 0 for it.
    assert store.ledger.balance("alex") == 0
    assert _tablet_bookings(store) == []


async def test_a_reload_during_a_release_keeps_the_booking(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _until_added(tablets, "tab-alex")

    # A setting changed while Google works: a new store takes over.
    # No async_block_till_done here: it would wait for the release itself.
    assert await hass.config_entries.async_reload(entry.entry_id)
    new_store: LaresStore = entry.runtime_data
    assert new_store is not store

    hold.set()
    response = await release

    assert response["balance"] == 8
    assert new_store.ledger.balance("alex") == 8
    assert len(_tablet_bookings(new_store)) == 1
    # Not lost when the next reload loads from disk.
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.ledger.balance("alex") == 8


async def test_no_store_after_the_wait_is_time_given_not_booked(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    monkeypatch,
) -> None:
    monkeypatch.setattr("custom_components.lares.actions.STORE_WAIT", 0.05)
    monkeypatch.setattr("custom_components.lares.actions.STORE_POLL", 0.01)
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _until_added(tablets, "tab-alex")

    assert await hass.config_entries.async_unload(entry.entry_id)
    hold.set()

    with pytest.raises(ServiceValidationError) as err:
        await release
    assert err.value.translation_key == "time_given_not_booked"
    assert _tablet_bookings(store) == []


async def _action_pay_out(hass: HomeAssistant, user: MockUser, nuces: int) -> None:
    await hass.services.async_call(
        DOMAIN,
        "pay_out",
        {"device_id": _device_id(hass, "alex"), "nuces": nuces},
        blocking=True,
        context=Context(user_id=user.id),
    )


# -- stop -----------------------------------------------------------------------


async def test_stop_changes_no_balance(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    await _action(hass, "release", users.robin, nuces=2)
    bookings = list(store.ledger.bookings)

    assert await _action(hass, "stop_tablet", users.kim) is None
    client = await connect(users.robin)
    answer = await _command(client, type="lares/stop_tablet", child="sam")
    assert answer["success"]
    assert answer["result"] == {"stopped": True}

    assert tablets.stopped == ["tab-alex", "tab-sam"]
    # No refund: what happens on a tablet never changes the account (ADR-0003).
    assert store.ledger.bookings == bookings
    assert store.ledger.balance("alex") == 8


async def test_a_stop_not_seen_yet_is_not_claimed(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    tablets.stop_seen = False
    bookings = list(store.ledger.bookings)
    client = await connect(users.robin)
    answer = await _command(client, type="lares/stop_tablet", child="alex")
    assert answer["success"]
    assert answer["result"] == {"stopped": False}
    assert store.ledger.bookings == bookings


async def _subscribed(connect, user: MockUser):
    page = await connect(user)
    await page.send_json_auto_id({"type": "lares/subscribe"})
    await page.receive_json()
    return page, (await page.receive_json())["event"]


async def test_an_open_page_gets_the_stopped_tablet_at_once(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    ends = datetime(2027, 1, 1, 17, 30, tzinfo=UTC)
    tablets.readings["tab-alex"] = TabletReading(time_left=25, ends_at=ends)
    page, first = await _subscribed(connect, users.kim)
    assert first["children"][0]["tablets"][0]["ends_at"] == ends.isoformat()

    client = await connect(users.robin)
    answer = await _command(client, type="lares/stop_tablet", child="alex")
    assert answer["success"]
    # Without waiting for the minute.
    tablet = (await page.receive_json())["event"]["children"][0]["tablets"][0]
    assert tablet["ends_at"] is None
    assert tablet["time_left"] == 0


async def test_an_open_page_gets_the_tablet_after_a_failed_release_at_once(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    page, _ = await _subscribed(connect, users.kim)
    tablets.fail = NO_MORE_TIME
    # Google may have given the time all the same: the page must see it.
    tablets.readings["tab-alex"] = TabletReading(time_left=30)
    client = await connect(users.robin)
    answer = await _command(client, type="lares/release", child="alex", nuces=2)
    assert answer["error"]["code"] == NO_MORE_TIME
    tablet = (await page.receive_json())["event"]["children"][0]["tablets"][0]
    assert tablet["time_left"] == 30


async def test_a_refused_stop_says_why(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    tablets.fail = TABLET_REFUSED
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "stop_tablet", users.robin)
    assert err.value.translation_key == TABLET_REFUSED
    client = await connect(users.robin)
    answer = await _command(client, type="lares/stop_tablet", child="alex")
    assert answer["error"]["code"] == TABLET_REFUSED


# -- lock and unlock --------------------------------------------------------------


def _lockable(tablets: FakeTablets, locked: bool | None = False) -> None:
    for device_id in ("tab-alex", "tab-sam"):
        tablets.readings[device_id] = TabletReading(time_left=20, locked=locked)


async def test_a_parent_locks_and_unlocks(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    _lockable(tablets)
    bookings = list(store.ledger.bookings)

    assert await _action(hass, "lock_tablet", users.kim) is None
    assert tablets.readings["tab-alex"].locked is True
    client = await connect(users.robin)
    answer = await _command(client, type="lares/unlock_tablet", child="alex")
    assert answer["success"]
    assert answer["result"] == {"locked": False}

    assert tablets.locks == [("tab-alex", True), ("tab-alex", False)]
    # Neither a balance nor the time given changes (ADR-0003).
    assert store.ledger.bookings == bookings
    assert tablets.added == []
    assert tablets.stopped == []
    assert tablets.readings["tab-alex"].time_left == 20


async def test_locking_a_locked_tablet_changes_nothing(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    _lockable(tablets, locked=True)
    await _action(hass, "lock_tablet", users.robin)
    client = await connect(users.robin)
    answer = await _command(client, type="lares/lock_tablet", child="sam")
    assert answer["result"] == {"locked": True}
    _lockable(tablets, locked=False)
    await _action(hass, "unlock_tablet", users.robin)
    assert tablets.locks == []


@pytest.mark.parametrize("command", ["lock_tablet", "unlock_tablet"])
async def test_an_unknown_lock_state_changes_nothing(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
    command: str,
) -> None:
    _lockable(tablets, locked=None)
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, command, users.robin)
    assert err.value.translation_key == LOCK_UNKNOWN
    client = await connect(users.robin)
    answer = await _command(client, type=f"lares/{command}", child="alex")
    assert answer["error"]["code"] == LOCK_UNKNOWN
    assert tablets.locks == []


async def test_a_lock_not_confirmed_says_so(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    _lockable(tablets)
    tablets.fail = LOCK_NOT_CONFIRMED
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "lock_tablet", users.robin)
    assert err.value.translation_key == LOCK_NOT_CONFIRMED
    client = await connect(users.robin)
    answer = await _command(client, type="lares/lock_tablet", child="alex")
    assert answer["error"]["code"] == LOCK_NOT_CONFIRMED


@pytest.mark.parametrize(
    "reason", [LIMIT_UNKNOWN, UNLOCK_IN_BEDTIME, LIMIT_NOT_SET, MAYBE_OPEN]
)
async def test_an_unlock_that_did_not_stay_is_said_and_books_nothing(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
    reason: str,
) -> None:
    _lockable(tablets, locked=True)
    bookings = list(store.ledger.bookings)
    tablets.fail = reason
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "unlock_tablet", users.robin)
    assert err.value.translation_key == reason
    client = await connect(users.robin)
    answer = await _command(client, type="lares/unlock_tablet", child="alex")
    assert answer["error"]["code"] == reason
    # The account never follows the tablet (ADR-0003).
    assert store.ledger.bookings == bookings


async def test_an_open_page_gets_the_new_lock_state_at_once(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    _lockable(tablets)
    page = await connect(users.kim)
    await page.send_json_auto_id({"type": "lares/subscribe"})
    await page.receive_json()
    first = (await page.receive_json())["event"]
    assert first["children"][0]["tablets"][0]["locked"] is False

    client = await connect(users.robin)
    answer = await _command(client, type="lares/lock_tablet", child="alex")
    assert answer["success"]
    # Without waiting for the minute.
    msg = await page.receive_json()
    assert msg["event"]["children"][0]["tablets"][0]["locked"] is True


# -- tablet values in the view --------------------------------------------------


async def test_the_view_has_tablet_values_only_for_a_child_with_a_tablet(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    ends = datetime(2027, 1, 1, 17, 30, tzinfo=UTC)
    bed = datetime(2027, 1, 1, 19, 0, tzinfo=UTC)
    tablets.readings["tab-alex"] = TabletReading(
        time_left=25,
        ends_at=ends,
        length=30,
        screen_time_today=40,
        next_bedtime=bed,
        locked=False,
    )
    # Sam's tablet says nothing: unknown stays None, never 0.
    tablets.readings["tab-sam"] = TabletReading()

    client = await connect(users.robin)
    answer = await _command(client, type="lares/family")
    children = {child["id"]: child for child in answer["result"]["children"]}
    assert _without_id(children["alex"]["tablets"][0]) == {
        "time_left": 25,
        "ends_at": ends.isoformat(),
        "length": 30,
        "screen_time_today": 40,
        "bedtime": bed.isoformat(),
        "locked": False,
    }
    assert _without_id(children["sam"]["tablets"][0]) == {
        "time_left": None,
        "ends_at": None,
        "length": None,
        "screen_time_today": None,
        "bedtime": None,
        "locked": None,
    }
    assert "tablets" not in children["mia"]

    # A child sees its own tablet, nothing of a sibling's.
    child = await connect(users.sam)
    answer = await _command(child, type="lares/family")
    (only,) = answer["result"]["children"]
    assert only["id"] == "sam"
    assert "tablets" in only
    assert "tablet" not in only


async def test_an_open_page_gets_the_tablet_values_every_minute(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    client = await connect(users.robin)
    await client.send_json_auto_id({"type": "lares/subscribe"})
    sub = (await client.receive_json())["id"]
    first = (await client.receive_json())["event"]
    assert first["children"][0]["tablets"][0]["time_left"] == 20

    # No booking, only the tablet changes.
    tablets.readings["tab-alex"] = TabletReading(time_left=12)
    async_fire_time_changed(hass, dt_util.utcnow() + TABLET_REFRESH)
    msg = await client.receive_json()
    assert msg["id"] == sub
    assert msg["event"]["children"][0]["tablets"][0]["time_left"] == 12


# -- only parents -----------------------------------------------------------------


TABLET_SERVICES = ["release", "stop_tablet", "lock_tablet", "unlock_tablet"]


@pytest.mark.parametrize("service", TABLET_SERVICES)
@pytest.mark.parametrize("who", ["alex", "sam", "admin", "none"])
async def test_nobody_else_releases_stops_or_locks_by_action(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    service: str,
    who: str,
) -> None:
    # The fake is in the other state, so a lock or unlock would go through.
    _lockable(tablets, locked=service == "unlock_tablet")
    admin = await hass.auth.async_create_user("Admin", group_ids=[GROUP_ID_ADMIN])
    user = {"alex": users.alex, "sam": users.sam, "admin": admin, "none": None}[who]
    bookings = list(store.ledger.bookings)
    with pytest.raises(Unauthorized):
        await _action(hass, service, user)
    assert tablets.added == []
    assert tablets.stopped == []
    assert tablets.locks == []
    assert store.ledger.bookings == bookings


@pytest.mark.parametrize("command", TABLET_SERVICES)
@pytest.mark.parametrize("who", ["alex", "sam", "admin", "wall"])
async def test_nobody_else_releases_stops_or_locks_on_the_page(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
    command: str,
    who: str,
) -> None:
    _lockable(tablets, locked=command == "unlock_tablet")
    wall = MockUser(name="Hallway").add_to_hass(hass)
    user = {"alex": users.alex, "sam": users.sam, "admin": None, "wall": wall}[who]
    client = await connect(user)
    msg: dict[str, Any] = {"type": f"lares/{command}", "child": "alex"}
    if command == "release":
        msg["nuces"] = 2
    bookings = list(store.ledger.bookings)

    answer = await _command(client, **msg)

    assert answer["error"]["code"] == "unauthorized"
    assert tablets.added == []
    assert tablets.stopped == []
    assert tablets.locks == []
    assert store.ledger.bookings == bookings


async def test_a_release_by_a_function_caller_checks_the_user(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    with pytest.raises(Unauthorized):
        await async_release(hass, store, users.alex.id, "alex", 1)
    with pytest.raises(Unauthorized):
        await async_stop_tablet(hass, store, None, "alex")
    _lockable(tablets)
    with pytest.raises(Unauthorized):
        await async_set_tablet_lock(hass, store, users.sam.id, "alex", True)
    assert tablets.added == []
    assert tablets.stopped == []
    assert tablets.locks == []


# -- one thing at a time on a tablet (#71) ------------------------------------------


async def _settle() -> None:
    """Let every task that can go on run until it waits.

    Not ``hass.async_block_till_done``: it would wait for the held calls.
    """
    for _ in range(50):
        await asyncio.sleep(0)


async def _until(condition) -> None:
    async with asyncio.timeout(5):
        while not condition():
            await asyncio.sleep(0)


async def test_a_release_asked_for_during_a_lock_sends_no_bonus(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    _lockable(tablets)
    hold = tablets.lock_holds["tab-alex"] = asyncio.Event()
    lock = hass.async_create_task(_action(hass, "lock_tablet", users.kim))
    await _until(lambda: tablets.locking)

    # The tablet still reads unlocked, but the release waits for its turn.
    client = await connect(users.robin)
    await client.send_json_auto_id(
        {"type": "lares/release", "child": "alex", "nuces": 2}
    )
    await _settle()
    assert tablets.added == []

    hold.set()
    await lock
    assert (await client.receive_json())["error"]["code"] == TABLET_LOCKED
    assert tablets.added == []
    assert _tablet_bookings(store) == []


async def test_a_stop_during_a_release_runs_after_it(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    hold = tablets.holds["tab-alex"] = asyncio.Event()
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _until_added(tablets, "tab-alex")

    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _settle()
    # Waits, and is not refused.
    assert tablets.stopping == []
    assert not stop.done()

    hold.set()
    await release
    await stop
    assert tablets.stopped == ["tab-alex"]
    # No refund for the stop (ADR-0003).
    assert store.ledger.balance("alex") == 8


async def test_two_releases_at_once_book_once_also_while_waiting(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    hold = tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)

    first = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _settle()
    # A double tap while the first one still waits for its turn.
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.robin, nuces=2)
    assert err.value.translation_key == "release_running"
    client = await connect(users.kim)
    answer = await _command(client, type="lares/release", child="alex", nuces=2)
    assert answer["error"]["code"] == "release_running"

    hold.set()
    await stop
    await first
    assert tablets.added == [("tab-alex", 10)]
    assert len(_tablet_bookings(store)) == 1
    assert store.ledger.balance("alex") == 8


async def test_two_children_do_not_hold_each_other_up(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    _lockable(tablets)
    hold = tablets.lock_holds["tab-alex"] = asyncio.Event()
    lock = hass.async_create_task(_action(hass, "lock_tablet", users.kim))
    await _until(lambda: tablets.locking)

    await _action(hass, "release", users.robin, child="sam", nuces=1)
    await _action(hass, "stop_tablet", users.robin, child="sam")
    await _action(hass, "lock_tablet", users.robin, child="sam")
    assert store.ledger.balance("sam") == 4
    assert tablets.stopped == ["tab-sam"]
    assert ("tab-sam", True) in tablets.locks

    hold.set()
    await lock


async def test_an_unlock_after_an_unlock_finds_the_tablet_open(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    _lockable(tablets, locked=True)
    hold = tablets.lock_holds["tab-alex"] = asyncio.Event()
    first = hass.async_create_task(_action(hass, "unlock_tablet", users.kim))
    await _until(lambda: tablets.locking)
    second = hass.async_create_task(_action(hass, "unlock_tablet", users.robin))
    await _settle()
    # The second waits for its turn and is not refused.
    assert len(tablets.locking) == 1
    assert not second.done()

    hold.set()
    await first
    await second
    assert len(tablets.locking) == 2
    # Sent once: the second one read the tablet open.
    assert tablets.locks == [("tab-alex", False)]


async def test_a_cancelled_call_gives_its_turn_back(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    # Never set: both calls are cancelled.
    tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)
    waiting = hass.async_create_task(_action(hass, "release", users.robin))
    await _settle()

    # Cancelled while it waits, and the one holding the turn too.
    waiting.cancel()
    stop.cancel()
    with pytest.raises(asyncio.CancelledError):
        await waiting
    with pytest.raises(asyncio.CancelledError):
        await stop

    del tablets.stop_holds["tab-alex"]
    async with asyncio.timeout(5):
        await _action(hass, "release", users.robin, nuces=1)
        await _action(hass, "stop_tablet", users.kim)
    assert store.ledger.balance("alex") == 9


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({CONF_USE_TABLET: False}, "use_off"),
        ({CONF_TABLET_LIMIT: 5}, "daily_limit"),
        ("pay_out", "not_enough_nuces"),
    ],
)
async def test_what_changes_during_the_wait_counts_and_the_tablet_gets_nothing(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    change: dict[str, Any] | str,
    reason: str,
) -> None:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    hold = tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _settle()

    if change == "pay_out":
        await _action_pay_out(hass, users.kim, 9)
    else:
        hass.config_entries.async_update_entry(
            entry, options={**entry.options, **change}
        )
        await _settle()
    hold.set()
    await stop

    with pytest.raises(ServiceValidationError) as err:
        await release
    assert err.value.translation_key == reason
    assert tablets.added == []
    assert _tablet_bookings(store) == []


async def test_a_new_value_of_a_nux_during_the_wait_counts(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    hold = tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _settle()

    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_NUX_MINUTES: 7}
    )
    await _until(lambda: entry.runtime_data.rules.minutes == 7)
    hold.set()
    await stop

    assert (await release)["minutes"] == 14
    assert tablets.added == [("tab-alex", 14)]
    (booking,) = _tablet_bookings(entry.runtime_data)
    assert booking["value"] == 7


async def test_a_child_removed_during_the_wait_gets_nothing(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets
) -> None:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    hold = tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _settle()

    # A reload with the family as it is now; no async_block_till_done, it
    # would wait for the held stop.
    assert hass.config_entries.async_remove_subentry(entry, "alex")
    await _until(
        lambda: any(
            loaded.runtime_data is not store
            for loaded in hass.config_entries.async_loaded_entries(DOMAIN)
        )
    )
    hold.set()
    await stop

    with pytest.raises(ServiceValidationError) as err:
        await release
    assert err.value.translation_key == "no_child"
    assert tablets.added == []


async def _event(page) -> dict[str, Any]:
    async with asyncio.timeout(5):
        return (await page.receive_json())["event"]


@pytest.mark.parametrize("service", TABLET_SERVICES)
async def test_an_open_page_learns_about_every_action_also_a_failed_one(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
    service: str,
) -> None:
    _lockable(tablets, locked=service == "unlock_tablet")
    page, _ = await _subscribed(connect, users.kim)
    # The tablet changed all the same, as after a failure Google may have
    # done it later.
    tablets.readings["tab-alex"] = TabletReading(time_left=45, locked=False)
    tablets.fail = TABLET_REFUSED

    with pytest.raises(ServiceValidationError):
        await _action(hass, service, users.robin)

    tablet = (await _event(page))["children"][0]["tablets"][0]
    assert tablet["time_left"] == 45


@pytest.mark.parametrize("service", TABLET_SERVICES)
async def test_an_open_page_learns_about_every_action(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
    service: str,
) -> None:
    _lockable(tablets, locked=service == "unlock_tablet")
    page, _ = await _subscribed(connect, users.kim)
    await _action(hass, service, users.robin)
    expected = tablets.readings["tab-alex"]
    tablet = (await _event(page))["children"][0]["tablets"][0]
    assert (tablet["time_left"], tablet["locked"]) == (
        expected.time_left,
        expected.locked,
    )


async def test_an_open_page_learns_about_maybe_open_at_once(
    store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    _lockable(tablets, locked=True)
    page, first = await _subscribed(connect, users.kim)
    assert first["children"][0]["tablets"][0]["locked"] is True
    # The unlock went through, the limit did not come back, nor the lock.
    tablets.readings["tab-alex"] = TabletReading(time_left=20, locked=False)
    tablets.fail = MAYBE_OPEN

    client = await connect(users.robin)
    answer = await _command(client, type="lares/unlock_tablet", child="alex")
    assert answer["error"]["code"] == MAYBE_OPEN
    assert (await _event(page))["children"][0]["tablets"][0]["locked"] is False


# -- several devices per child (ADR-0009, #125) ------------------------------------


async def _set_tablets(hass: HomeAssistant, child_id: str, tablets: list[str]) -> None:
    """Give the child these devices, as the setup stores them; in place."""
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    subentry = entry.subentries[child_id]
    data = {k: v for k, v in subentry.data.items() if k != CONF_TABLET}
    hass.config_entries.async_update_subentry(
        entry, subentry, data={**data, CONF_TABLETS: tablets}
    )
    await _until(
        lambda: entry.runtime_data.family.children[child_id].tablets == tuple(tablets)
    )


@pytest.fixture
async def two(hass: HomeAssistant, store: LaresStore, tablets: FakeTablets) -> None:
    """Alex has a second device, the red one, with 15 minutes left."""
    tablets.add("tab-red", "Red tablet", TabletReading(time_left=15))
    await _set_tablets(hass, "alex", ["tab-alex", "tab-red"])


def _sent(tablets: FakeTablets, service: str) -> list[str]:
    """The devices the call reached."""
    if service == "release":
        return [device for device, _ in tablets.added]
    if service == "stop_tablet":
        return list(tablets.stopped)
    return [device for device, _ in tablets.locks]


def _command_msg(service: str, tablet: str | None, child: str = "alex") -> dict:
    msg: dict[str, Any] = {"type": f"lares/{service}", "child": child}
    if service == "release":
        msg["nuces"] = 2
    if tablet is not None:
        msg["tablet"] = tablet
    return msg


def _both_lockable(tablets: FakeTablets, locked: bool) -> None:
    _lockable(tablets, locked=locked)
    tablets.readings["tab-red"] = TabletReading(time_left=15, locked=locked)


@pytest.mark.parametrize("service", TABLET_SERVICES)
@pytest.mark.parametrize(
    ("named", "reached"), [(None, "tab-alex"), ("tab-red", "tab-red")]
)
async def test_an_action_reaches_the_named_device_else_the_first(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    service: str,
    named: str | None,
    reached: str,
) -> None:
    _both_lockable(tablets, locked=service == "unlock_tablet")
    response = await _action(hass, service, users.robin, tablet=named)

    assert _sent(tablets, service) == [reached]
    if service == "release":
        assert response["tablet"] == reached
        (booking,) = _tablet_bookings(store)
        # One booking as before; it does not name the device (ADR-0009).
        assert reached not in booking.values()
    else:
        assert response is None


@pytest.mark.parametrize("service", TABLET_SERVICES)
@pytest.mark.parametrize(
    ("named", "reached"), [(None, "tab-alex"), ("tab-red", "tab-red")]
)
async def test_a_command_reaches_the_named_device_else_the_first(
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
    service: str,
    named: str | None,
    reached: str,
) -> None:
    _both_lockable(tablets, locked=service == "unlock_tablet")
    client = await connect(users.kim)
    answer = await _command(client, **_command_msg(service, named))

    assert answer["success"], answer
    assert _sent(tablets, service) == [reached]
    if service == "release":
        assert answer["result"]["tablet"] == reached
    elif service == "stop_tablet":
        assert answer["result"] == {"stopped": True}
    else:
        assert answer["result"] == {"locked": service == "lock_tablet"}


@pytest.mark.parametrize("service", TABLET_SERVICES)
@pytest.mark.parametrize(
    ("child", "named"),
    [
        ("alex", "tab-sam"),  # a sibling's
        ("alex", "tab-nobody"),  # nobody's
        ("mia", "tab-alex"),  # a child without any device
    ],
)
async def test_a_device_that_is_not_the_childs_is_refused(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
    service: str,
    child: str,
    named: str,
) -> None:
    _both_lockable(tablets, locked=service == "unlock_tablet")
    await store.async_book("mia", 5, "given", user=users.robin.id)
    bookings = list(store.ledger.bookings)

    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, service, users.robin, child=child, tablet=named)
    assert err.value.translation_key == "wrong_tablet"
    client = await connect(users.robin)
    answer = await _command(client, **_command_msg(service, named, child))
    assert answer["error"]["code"] == "wrong_tablet"

    assert tablets.added == []
    assert tablets.stopping == []
    assert tablets.locking == []
    assert store.ledger.bookings == bookings


@pytest.mark.parametrize("service", TABLET_SERVICES)
@pytest.mark.parametrize("who", ["alex", "sam", "admin", "nobody"])
async def test_nobody_else_acts_on_a_named_device(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
    service: str,
    who: str,
) -> None:
    _both_lockable(tablets, locked=service == "unlock_tablet")
    wall = MockUser(name="Hallway").add_to_hass(hass)
    admin = await hass.auth.async_create_user("Admin", group_ids=[GROUP_ID_ADMIN])
    # An action without a user; on the page a user who is nobody of the family.
    action_user = {"alex": users.alex, "sam": users.sam, "admin": admin}.get(who)
    page_user = {"alex": users.alex, "sam": users.sam, "admin": None}.get(who, wall)
    bookings = list(store.ledger.bookings)

    with pytest.raises(Unauthorized):
        await _action(hass, service, action_user, tablet="tab-red")
    client = await connect(page_user)
    answer = await _command(client, **_command_msg(service, "tab-red"))
    assert answer["error"]["code"] == "unauthorized"

    assert tablets.added == []
    assert tablets.stopping == []
    assert tablets.locking == []
    assert store.ledger.bookings == bookings


async def test_one_release_per_child_also_for_two_devices(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
) -> None:
    _both_lockable(tablets, locked=False)
    # The first release waits for its turn behind a held stop of the blue one.
    hold = tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)
    first = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _settle()

    # A release on the other device is refused: balance and limit count once.
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.kim, nuces=1, tablet="tab-red")
    assert err.value.translation_key == "release_running"
    client = await connect(users.kim)
    answer = await _command(client, **_command_msg("release", "tab-red"))
    assert answer["error"]["code"] == "release_running"

    # Stop and lock of the other device have their own turn and do not wait.
    async with asyncio.timeout(5):
        await _action(hass, "stop_tablet", users.kim, tablet="tab-red")
        await _action(hass, "lock_tablet", users.kim, tablet="tab-red")
    assert tablets.stopped == ["tab-red"]
    assert tablets.locks == [("tab-red", True)]
    assert not first.done()

    hold.set()
    await stop
    await first
    assert tablets.added == [("tab-alex", 10)]
    assert len(_tablet_bookings(store)) == 1
    assert store.ledger.balance("alex") == 8


async def test_the_limit_of_the_day_counts_both_devices(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
) -> None:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_TABLET_LIMIT: 15}
    )
    await _until(lambda: entry.runtime_data.rules.tablet_limit == 15)

    await _action(hass, "release", users.robin, nuces=2)
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.robin, nuces=2, tablet="tab-red")
    assert err.value.translation_key == "daily_limit"
    assert err.value.translation_placeholders == {
        "minutes_left": "5",
        "nuces_left": "1",
        "nuces_text": "1 Nux",
    }
    client = await connect(users.kim)
    answer = await _command(client, **_command_msg("release", "tab-red"))
    assert answer["error"]["code"] == "daily_limit"

    # What is left goes to either device.
    await _action(hass, "release", users.robin, nuces=1, tablet="tab-red")
    assert tablets.added == [("tab-alex", 10), ("tab-red", 5)]
    assert entry.runtime_data.ledger.balance("alex") == 7


async def test_a_failed_release_on_one_device_leaves_the_other(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
) -> None:
    blue = tablets.readings["tab-alex"]
    bookings = list(store.ledger.bookings)
    tablets.fail = NO_MORE_TIME

    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.robin, tablet="tab-red")
    assert err.value.translation_key == NO_MORE_TIME

    assert tablets.added == [("tab-red", 10)]
    assert tablets.readings["tab-alex"] == blue
    assert store.ledger.bookings == bookings
    # The child is free again, for either device.
    tablets.fail = None
    await _action(hass, "release", users.robin, nuces=1)
    assert store.ledger.balance("alex") == 9


async def test_locking_one_device_leaves_the_other_open(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
) -> None:
    _both_lockable(tablets, locked=False)

    await _action(hass, "lock_tablet", users.robin, tablet="tab-red")
    assert tablets.readings["tab-red"].locked is True
    assert tablets.readings["tab-alex"] == TabletReading(time_left=20, locked=False)

    # The blue one still gets time, the red one does not.
    await _action(hass, "release", users.robin, nuces=1)
    assert tablets.added == [("tab-alex", 5)]
    client = await connect(users.kim)
    answer = await _command(client, **_command_msg("release", "tab-red"))
    assert answer["error"]["code"] == TABLET_LOCKED


@pytest.mark.parametrize("service", TABLET_SERVICES)
async def test_a_device_taken_from_the_child_during_the_wait_gets_nothing(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    service: str,
) -> None:
    _both_lockable(tablets, locked=service == "unlock_tablet")
    hold = tablets.stop_holds["tab-red"] = asyncio.Event()
    stop = hass.async_create_task(
        _action(hass, "stop_tablet", users.kim, tablet="tab-red")
    )
    await _until(lambda: tablets.stopping)
    waiting = hass.async_create_task(
        _action(hass, service, users.robin, tablet="tab-red")
    )
    await _settle()

    await _set_tablets(hass, "alex", ["tab-alex"])
    hold.set()
    await stop

    with pytest.raises(ServiceValidationError) as err:
        await waiting
    assert err.value.translation_key == "wrong_tablet"
    # Nothing sent after the stop that held the turn.
    assert tablets.added == []
    assert tablets.stopping == ["tab-red"]
    assert tablets.locking == []
    assert _tablet_bookings(store) == []


async def test_without_a_name_the_wait_follows_the_new_first_device(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
) -> None:
    hold = tablets.stop_holds["tab-alex"] = asyncio.Event()
    stop = hass.async_create_task(_action(hass, "stop_tablet", users.kim))
    await _until(lambda: tablets.stopping)
    release = hass.async_create_task(_action(hass, "release", users.robin, nuces=2))
    await _settle()

    await _set_tablets(hass, "alex", ["tab-red"])
    hold.set()
    await stop

    assert (await release)["tablet"] == "tab-red"
    assert tablets.added == [("tab-red", 10)]


# -- every device in the view ----------------------------------------------------


def _values(reading: TabletReading) -> dict[str, Any]:
    return {
        "time_left": reading.time_left,
        "ends_at": reading.ends_at.isoformat() if reading.ends_at else None,
        "length": reading.length,
        "screen_time_today": reading.screen_time_today,
        "bedtime": reading.next_bedtime.isoformat() if reading.next_bedtime else None,
        "locked": reading.locked,
    }


async def test_a_parent_sees_every_device_with_its_id(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    ends = datetime(2027, 1, 1, 17, 30, tzinfo=UTC)
    red = TabletReading(time_left=15, ends_at=ends, length=20, locked=True)
    tablets.add("tab-red", "Red tablet", red)
    # In the order chosen; one that is gone keeps its place, unknown.
    await _set_tablets(hass, "alex", ["tab-red", "tab-gone", "tab-alex"])

    client = await connect(users.robin)
    answer = await _command(client, type="lares/family")
    children = {child["id"]: child for child in answer["result"]["children"]}
    assert children["alex"]["tablets"] == [
        {"name": "Red tablet", **_values(red), "id": "tab-red"},
        {"name": None, **_values(TabletReading()), "id": "tab-gone"},
        {
            "name": "Blue tablet",
            **_values(TabletReading(time_left=20)),
            "id": "tab-alex",
        },
    ]
    # The old ``tablet`` is gone (ADR-0009, #136).
    assert "tablet" not in children["alex"]
    assert [t["id"] for t in children["sam"]["tablets"]] == ["tab-sam"]
    assert "tablets" not in children["mia"]


async def test_a_child_sees_its_devices_without_ids(
    store: LaresStore, users: Users, tablets: FakeTablets, two: None, connect
) -> None:
    client = await connect(users.alex)
    answer = await _command(client, type="lares/family")
    (only,) = answer["result"]["children"]
    assert only["tablets"] == [
        {"name": "Blue tablet", **_values(TabletReading(time_left=20))},
        {"name": "Red tablet", **_values(TabletReading(time_left=15))},
    ]
    # No device ID anywhere in the view of a child.
    assert "tab-" not in str(answer["result"])


@pytest.mark.parametrize("access", ["none", "setup"])
async def test_no_devices_for_none_and_setup(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
    access: str,
) -> None:
    if access == "setup":
        # No active parent: an administrator may only set up.
        entry = hass.config_entries.async_entries(DOMAIN)[0]
        hass.config_entries.async_update_entry(
            entry, options={**entry.options, CONF_PARENTS: [users.inactive.id]}
        )
        await _until(lambda: not entry.runtime_data.family.is_parent(users.robin.id))
        client = await connect(None)
    else:
        client = await connect(MockUser(name="Hallway").add_to_hass(hass))
    answer = await _command(client, type="lares/family")
    assert answer["result"]["access"] == access
    assert answer["result"]["children"] == []
    assert "tab-" not in str(answer["result"])


async def test_an_open_page_gets_the_state_of_each_device(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    two: None,
    connect,
) -> None:
    _both_lockable(tablets, locked=False)
    page, first = await _subscribed(connect, users.kim)
    assert [t["locked"] for t in first["children"][0]["tablets"]] == [False, False]

    await _action(hass, "lock_tablet", users.robin, tablet="tab-red")
    event = await _event(page)
    assert [t["locked"] for t in event["children"][0]["tablets"]] == [False, True]
    assert event["children"][0]["tablets"][0]["locked"] is False


async def test_a_device_of_any_child_makes_the_connection_used(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    # No value from any tablet ever.
    await _set_tablets(hass, "alex", [])
    await _set_tablets(hass, "sam", [])
    client = await connect(users.robin)
    answer = await _command(client, type="lares/family")
    assert answer["result"]["connection_problem"] is False

    # Mia, who had none, gets one: now the silence is a problem.
    tablets.add("tab-red", "Red tablet")
    await _set_tablets(hass, "mia", ["tab-red"])
    answer = await _command(client, type="lares/family")
    assert answer["result"]["connection_problem"] is True


# -- a change on a device reaches an open page at once (#167) ---------------------

# The entities the fake adapter says it reads; invented, like the devices.
BLUE = ["switch.blue_tablet", "sensor.blue_time_left"]
GREEN = ["switch.green_tablet"]
RED = ["switch.red_tablet"]


@pytest.fixture
def watched(tablets: FakeTablets) -> None:
    tablets.watched.update({"tab-alex": BLUE, "tab-sam": GREEN, "tab-red": RED})


def _settled(hass: HomeAssistant) -> None:
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=DEVICE_SETTLE))


async def _nothing_sent(hass: HomeAssistant, page) -> None:
    """No event before the answer to a ping."""
    _settled(hass)
    await hass.async_block_till_done()
    await page.send_json_auto_id({"type": "ping"})
    async with asyncio.timeout(5):
        assert (await page.receive_json())["type"] == "pong"


async def test_a_tablet_locked_while_the_page_is_open_shows_at_once(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    watched: None,
    connect,
) -> None:
    _lockable(tablets)
    page, first = await _subscribed(connect, users.kim)
    assert first["children"][0]["tablets"][0]["locked"] is False

    # Locked elsewhere, in the app of Google: no action of Lares, no booking.
    tablets.readings["tab-alex"] = TabletReading(time_left=20, locked=True)
    hass.states.async_set(BLUE[0], "off", {"locked": True})
    # Long before the refresh of every minute.
    _settled(hass)
    event = await _event(page)
    assert event["children"][0]["tablets"][0]["locked"] is True


async def test_many_changes_at_once_send_one_view(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    watched: None,
    connect,
) -> None:
    page, _ = await _subscribed(connect, users.kim)
    # Family Link writes the entities of a poll one after the other.
    tablets.readings["tab-alex"] = TabletReading(time_left=12)
    for entity_id in [*BLUE, *GREEN]:
        hass.states.async_set(entity_id, "1")
    await hass.async_block_till_done()
    _settled(hass)
    event = await _event(page)
    assert event["children"][0]["tablets"][0]["time_left"] == 12
    await _nothing_sent(hass, page)


async def test_a_device_chosen_later_is_followed_and_a_removed_one_not(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    watched: None,
    connect,
) -> None:
    page, _ = await _subscribed(connect, users.kim)
    tablets.add("tab-red", "Red tablet", TabletReading(time_left=15))
    await _set_tablets(hass, "alex", ["tab-red"])
    # The view of the change of the family.
    await _event(page)

    tablets.readings["tab-red"] = TabletReading(time_left=9)
    hass.states.async_set(RED[0], "on")
    _settled(hass)
    event = await _event(page)
    assert event["children"][0]["tablets"][0]["time_left"] == 9

    # The blue one is not Alex's any more: its changes send nothing.
    hass.states.async_set(BLUE[0], "off")
    await _nothing_sent(hass, page)


async def test_an_entity_that_appears_later_is_followed(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
) -> None:
    # Family Link is set up after Lares: nothing to follow at first.
    page, _ = await _subscribed(connect, users.kim)
    tablets.watched["tab-alex"] = BLUE
    # The refresh of every minute looks again.
    async_fire_time_changed(hass, dt_util.utcnow() + TABLET_REFRESH)
    await _event(page)

    tablets.readings["tab-alex"] = TabletReading(time_left=3)
    hass.states.async_set(BLUE[1], "3")
    _settled(hass)
    assert (await _event(page))["children"][0]["tablets"][0]["time_left"] == 3


async def test_a_child_hears_nothing_of_a_siblings_device(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    watched: None,
    connect,
) -> None:
    page, first = await _subscribed(connect, users.alex)
    assert [c["id"] for c in first["children"]] == ["alex"]

    tablets.readings["tab-sam"] = TabletReading(time_left=1, locked=True)
    hass.states.async_set(GREEN[0], "off", {"locked": True})
    await _nothing_sent(hass, page)

    # Its own still does, and only with itself in it.
    tablets.readings["tab-alex"] = TabletReading(time_left=4)
    hass.states.async_set(BLUE[1], "4")
    _settled(hass)
    event = await _event(page)
    assert [c["id"] for c in event["children"]] == ["alex"]
    assert "tab-" not in str(event)


async def test_closing_the_page_leaves_no_device_listener(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    watched: None,
    connect,
) -> None:
    before = state_listeners(hass)
    page, _ = await _subscribed(connect, users.kim)
    # The persons, and the entities of the devices of both children.
    assert state_listeners(hass) > before + 1
    # A change on its way when the page closes is dropped with it.
    hass.states.async_set(BLUE[0], "off")
    await page.close()
    await hass.async_block_till_done()
    assert state_listeners(hass) == before
    _settled(hass)
    await hass.async_block_till_done()
