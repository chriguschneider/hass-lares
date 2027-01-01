"""Release, stop, lock and unlock, as actions and as page commands (ADR-0004,
ADR-0005).

The tablet is the fake adapter (``tests/fake_tablets.py``); what the Family
Link adapter does with Google is in ``tests/test_family_link.py``.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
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
    CONF_PARENTS,
    CONF_TABLET,
    CONF_USER_ID,
    DOMAIN,
    NUX_TABLET_MINUTES,
    SUBENTRY_CHILD,
)
from custom_components.lares.page import TABLET_REFRESH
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

from .conftest import Users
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
) -> Any:
    data: dict[str, Any] = {"device_id": _device_id(hass, child)}
    if service == "release":
        data["nuces"] = nuces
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
    assert first["children"][0]["tablet"]["ends_at"] == ends.isoformat()

    client = await connect(users.robin)
    answer = await _command(client, type="lares/stop_tablet", child="alex")
    assert answer["success"]
    # Without waiting for the minute.
    tablet = (await page.receive_json())["event"]["children"][0]["tablet"]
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
    tablet = (await page.receive_json())["event"]["children"][0]["tablet"]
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
    assert first["children"][0]["tablet"]["locked"] is False

    client = await connect(users.robin)
    answer = await _command(client, type="lares/lock_tablet", child="alex")
    assert answer["success"]
    # Without waiting for the minute.
    msg = await page.receive_json()
    assert msg["event"]["children"][0]["tablet"]["locked"] is True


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
    assert children["alex"]["tablet"] == {
        "time_left": 25,
        "ends_at": ends.isoformat(),
        "length": 30,
        "screen_time_today": 40,
        "bedtime": bed.isoformat(),
        "locked": False,
    }
    assert children["sam"]["tablet"] == {
        "time_left": None,
        "ends_at": None,
        "length": None,
        "screen_time_today": None,
        "bedtime": None,
        "locked": None,
    }
    assert "tablet" not in children["mia"]

    # A child sees its own tablet, nothing of a sibling's.
    child = await connect(users.sam)
    answer = await _command(child, type="lares/family")
    (only,) = answer["result"]["children"]
    assert only["id"] == "sam"
    assert "tablet" in only


async def test_an_open_page_gets_the_tablet_values_every_minute(
    hass: HomeAssistant, store: LaresStore, users: Users, tablets: FakeTablets, connect
) -> None:
    client = await connect(users.robin)
    await client.send_json_auto_id({"type": "lares/subscribe"})
    sub = (await client.receive_json())["id"]
    first = (await client.receive_json())["event"]
    assert first["children"][0]["tablet"]["time_left"] == 20

    # No booking, only the tablet changes.
    tablets.readings["tab-alex"] = TabletReading(time_left=12)
    async_fire_time_changed(hass, dt_util.utcnow() + TABLET_REFRESH)
    msg = await client.receive_json()
    assert msg["id"] == sub
    assert msg["event"]["children"][0]["tablet"]["time_left"] == 12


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
