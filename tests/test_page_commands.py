"""The page's commands: the server decides what a user sees (ADR-0004)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pytest
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import DATA_DISPATCHER
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)

from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_USER_ID,
    DOMAIN,
    NUX_MONEY_VALUE,
    NUX_TABLET_MINUTES,
    SUBENTRY_CHILD,
)
from custom_components.lares.page import SIGNAL_FAMILY_CHANGED
from custom_components.lares.store import LaresStore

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
async def entry(hass: HomeAssistant, users: Users) -> MockConfigEntry:
    """Robin and Kim are parents, Alex, Sam and Mia children; Alex has 10."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id, users.kim.id]},
        subentries_data=[
            _child("alex", "Alex", users.alex.id),
            _child("sam", "Sam", users.sam.id),
            _child("mia", "Mia", None),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await entry.runtime_data.async_book("alex", 10, "given", user=users.robin.id)
    return entry


@pytest.fixture
def store(entry: MockConfigEntry) -> LaresStore:
    return entry.runtime_data


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    """A websocket client signed in as the given user."""

    async def _connect(user: MockUser | None):
        if user is None:
            # The default client: an administrator who is no parent.
            return await hass_ws_client(hass)
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


@pytest.fixture
def wall(hass: HomeAssistant) -> MockUser:
    """A wall tablet: signed in, neither parent nor child."""
    return MockUser(name="Hallway").add_to_hass(hass)


async def _send(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id(msg)
    return await client.receive_json()


DAY = {"nuces_per_day": 0}


def _all_children(alex: int = 10) -> list[dict[str, Any]]:
    return [
        {"id": "alex", "name": "Alex", "balance": alex, "color": 0, **DAY},
        {"id": "sam", "name": "Sam", "balance": 0, "color": 1, **DAY},
        {"id": "mia", "name": "Mia", "balance": 0, "color": 2, **DAY},
    ]


NUX = {"minutes": NUX_TABLET_MINUTES, "money": NUX_MONEY_VALUE, "currency": "EUR"}
RULES = {"tablet": True, "pocket_money": True, "tablet_limit": None}


def _ids(hass: HomeAssistant) -> set[str]:
    return {user.id for user in hass.auth._store._users.values()}  # noqa: SLF001


def _assert_no_user_id(hass: HomeAssistant, answer: Any) -> None:
    text = repr(answer)
    for user_id in _ids(hass):
        assert user_id not in text


# -- lares/family -------------------------------------------------------------


async def test_a_parent_sees_everything_and_the_parents(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.kim)
    answer = await _send(client, type="lares/family")
    assert answer["success"]
    assert answer["result"] == {
        "access": "parent",
        "parent": True,
        "children": _all_children(),
        "nux": NUX,
        "rules": RULES,
        "plain": False,
        "parents": ["Kim", "Robin"],
        "connection_problem": False,
        "setup": {"done": True, "step": 1, "waiting": 0},
    }
    _assert_no_user_id(hass, answer)


@pytest.mark.parametrize(("who", "admin"), [("admin", True), ("wall", False)])
async def test_anybody_else_gets_nothing_about_the_family(
    hass: HomeAssistant,
    entry,
    users: Users,
    wall: MockUser,
    connect,
    who: str,
    admin: bool,
) -> None:
    client = await connect(None if who == "admin" else wall)
    answer = await _send(client, type="lares/family")
    assert answer["result"] == {
        "access": "none",
        "parent": False,
        "children": [],
        "admin": admin,
    }
    for name in ("Alex", "Sam", "Mia", "Robin", "Kim"):
        assert name not in repr(answer)
    _assert_no_user_id(hass, answer)


@pytest.mark.parametrize("who", ["admin", "wall"])
@pytest.mark.parametrize(
    "msg",
    [
        {"type": "lares/bookings"},
        {"type": "lares/week", "first_day": 1},
        {"type": "lares/apps"},
        {"type": "lares/setup"},
        {"type": "lares/book", "child": "alex", "use": "give", "nuces": 1},
    ],
)
async def test_anybody_else_is_refused_the_other_commands(
    hass: HomeAssistant, entry, wall: MockUser, connect, who: str, msg: dict
) -> None:
    client = await connect(None if who == "admin" else wall)
    answer = await _send(client, **msg)
    assert not answer["success"]
    assert answer["error"]["code"] == "unauthorized"


async def test_a_child_asking_for_bookings_is_not_refused(
    entry, users: Users, connect
) -> None:
    client = await connect(users.alex)
    answer = await _send(client, type="lares/bookings")
    assert answer["success"]


async def test_the_balance_sensors_are_unchanged(hass: HomeAssistant, entry) -> None:
    # Sensors are not the page: they keep one state per child.
    balances = sorted(s.state for s in hass.states.async_all("sensor"))
    assert balances == ["0", "0", "10"]


async def test_a_child_sees_only_itself_in_its_own_colour(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.sam)
    answer = await _send(client, type="lares/family")
    assert answer["result"] == {
        "access": "child",
        "parent": False,
        "children": [{"id": "sam", "name": "Sam", "balance": 0, "color": 1, **DAY}],
        "nux": NUX,
        "rules": RULES,
        "plain": False,
    }
    # Nobody else is named, not even a sibling or a parent.
    for name in ("Alex", "Mia", "Robin", "Kim"):
        assert name not in repr(answer)
    _assert_no_user_id(hass, answer)


async def test_family_without_a_loaded_entry(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert await hass.config_entries.async_unload(entry.entry_id)
    answer = await _send(client, type="lares/family")
    assert not answer["success"]
    assert answer["error"]["code"] == "not_loaded"


# -- lares/book ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("use", "delta", "kind"),
    [("give", 3, "given"), ("take", -3, "taken"), ("pay_out", -3, "pocket_money")],
)
async def test_a_parent_books(
    entry, store: LaresStore, users: Users, connect, use: str, delta: int, kind: str
) -> None:
    client = await connect(users.kim)
    answer = await _send(client, type="lares/book", child="alex", use=use, nuces=3)
    assert answer["success"]
    assert answer["result"]["balance"] == 10 + delta
    assert store.ledger.balance("alex") == 10 + delta
    booking = store.ledger.bookings[-1]
    assert (booking["user"], booking["kind"], booking["amount"]) == (
        users.kim.id,
        kind,
        delta,
    )


@pytest.mark.parametrize("use", ["give", "take", "pay_out"])
@pytest.mark.parametrize("who", ["alex", "sam", "admin", "wall"])
async def test_everybody_else_is_unauthorized(
    entry,
    store: LaresStore,
    users: Users,
    wall: MockUser,
    connect,
    use: str,
    who: str,
) -> None:
    user = {"alex": users.alex, "sam": users.sam, "admin": None, "wall": wall}[who]
    client = await connect(user)
    bookings = list(store.ledger.bookings)
    answer = await _send(client, type="lares/book", child="alex", use=use, nuces=3)
    assert not answer["success"]
    assert answer["error"]["code"] == "unauthorized"
    assert store.ledger.bookings == bookings


async def test_book_is_unauthorized_without_a_loaded_entry(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert await hass.config_entries.async_unload(entry.entry_id)
    answer = await _send(client, type="lares/book", child="alex", use="give", nuces=1)
    assert answer["error"]["code"] == "unauthorized"


async def test_book_refuses_what_the_ledger_refuses(
    entry, store: LaresStore, users: Users, connect
) -> None:
    client = await connect(users.robin)
    answer = await _send(
        client, type="lares/book", child="alex", use="pay_out", nuces=11
    )
    assert answer["error"]["code"] == "not_enough_nuces"
    answer = await _send(client, type="lares/book", child="nobody", use="give", nuces=1)
    assert answer["error"]["code"] == "not_found"
    for bad in (0, 2.5, "x"):
        answer = await _send(
            client, type="lares/book", child="alex", use="give", nuces=bad
        )
        assert answer["error"]["code"] == "invalid_format"
    answer = await _send(client, type="lares/book", child="alex", use="spend", nuces=1)
    assert answer["error"]["code"] == "invalid_format"
    assert store.ledger.balance("alex") == 10


async def test_pay_out_answers_with_the_money(entry, users: Users, connect) -> None:
    client = await connect(users.robin)
    answer = await _send(
        client, type="lares/book", child="alex", use="pay_out", nuces=4
    )
    assert answer["result"] == {
        "nuces": 4,
        "balance": 6,
        "money": 1.0,
        "value": NUX_MONEY_VALUE,
    }


# -- lares/subscribe ----------------------------------------------------------


async def _subscribe(client) -> int:
    await client.send_json_auto_id({"type": "lares/subscribe"})
    answer = await client.receive_json()
    assert answer["success"]
    return answer["id"]


async def _event(client, msg_id: int) -> Any:
    msg = await client.receive_json()
    assert msg["id"] == msg_id
    assert msg["type"] == "event"
    return msg["event"]


async def test_subscribe_sends_the_view_and_again_after_a_booking(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    parent = await connect(users.robin)
    child = await connect(users.alex)
    parent_sub = await _subscribe(parent)
    child_sub = await _subscribe(child)
    assert (await _event(parent, parent_sub))["children"] == _all_children()
    first = await _event(child, child_sub)
    assert [c["balance"] for c in first["children"]] == [10]

    await parent.send_json_auto_id(
        {"type": "lares/book", "child": "alex", "use": "give", "nuces": 2}
    )
    # The event may come before or after the answer of the booking.
    msgs = [await parent.receive_json(), await parent.receive_json()]
    (answer,) = [m for m in msgs if m["type"] == "result"]
    (event,) = [m["event"] for m in msgs if m["type"] == "event"]
    assert answer["success"]
    assert event["children"] == _all_children(alex=12)
    child_event = await _event(child, child_sub)
    assert child_event["children"] == [
        {"id": "alex", "name": "Alex", "balance": 12, "color": 0, **DAY}
    ]
    _assert_no_user_id(hass, child_event)


async def test_a_parent_who_stops_being_one_gets_the_new_view(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.kim)
    sub = await _subscribe(client)
    assert (await _event(client, sub))["parent"] is True

    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_PARENTS: [users.robin.id]}
    )
    await hass.async_block_till_done()
    # Taken in place: the entry is not reloaded, so no gap in between.
    view = await _event(client, sub)
    assert view == {
        "access": "none",
        "parent": False,
        "children": [],
        "admin": False,
    }

    answer = await _send(client, type="lares/book", child="alex", use="give", nuces=1)
    assert answer["error"]["code"] == "unauthorized"

    # And back: the same user becomes a parent again.
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_PARENTS: [users.robin.id, users.kim.id]}
    )
    await hass.async_block_till_done()
    view = await _event(client, sub)
    assert view["access"] == "parent"
    assert view["children"] == _all_children()


async def test_a_child_who_stops_being_one_gets_the_new_view(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.sam)
    sub = await _subscribe(client)
    assert [c["id"] for c in (await _event(client, sub))["children"]] == ["sam"]

    subentry = entry.subentries["sam"]
    hass.config_entries.async_update_subentry(
        entry, subentry, data={**subentry.data, CONF_USER_ID: None}
    )
    await hass.async_block_till_done()
    # Taken in place (#84): no reload, so no None in between.
    view = await _event(client, sub)
    assert view["access"] == "none"
    assert view["children"] == []


async def test_a_removed_entry_leaves_no_view(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    sub = await _subscribe(client)
    await _event(client, sub)
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _event(client, sub) is None


def _listeners(hass: HomeAssistant) -> int:
    return len(hass.data.get(DATA_DISPATCHER, {}).get(SIGNAL_FAMILY_CHANGED, {}))


async def test_unsubscribe_leaves_no_listener(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    # Relative: Lares itself listens too (the sidebar entry, #94).
    before = _listeners(hass)
    client = await connect(users.robin)
    sub = await _subscribe(client)
    await _event(client, sub)
    assert _listeners(hass) == before + 1

    answer = await _send(client, type="unsubscribe_events", subscription=sub)
    assert answer["success"]
    assert _listeners(hass) == before


async def test_closing_the_connection_leaves_no_listener(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    before = _listeners(hass)
    client = await connect(users.robin)
    sub = await _subscribe(client)
    await _event(client, sub)
    assert _listeners(hass) == before + 1

    await client.close()
    await hass.async_block_till_done()
    assert _listeners(hass) == before


# -- the picture of a child -----------------------------------------------------


def _person(hass: HomeAssistant, name: str, user: MockUser | None, picture, **more):
    attributes: dict[str, Any] = {"friendly_name": name, **more}
    if user is not None:
        attributes["user_id"] = user.id
    if picture is not None:
        attributes["entity_picture"] = picture
    hass.states.async_set(f"person.{name.lower()}", "home", attributes)


def _pictures(view: dict[str, Any]) -> dict[str, Any]:
    return {c["id"]: c.get("picture") for c in view["children"]}


async def test_a_child_gets_the_picture_of_its_own_person(
    hass: HomeAssistant, entry, users: Users, connect, caplog
) -> None:
    _person(hass, "Alex", users.alex, "/api/image/serve/abc/512x512")
    _person(hass, "Sam", users.sam, "https://example.com/sam.png")
    # A person of somebody else, and one of no child, change nothing.
    _person(hass, "Robin", users.robin, "/local/robin.png")

    parent = await _send(await connect(users.robin), type="lares/family")
    assert _pictures(parent["result"]) == {
        "alex": "/api/image/serve/abc/512x512",
        "sam": "https://example.com/sam.png",
        "mia": None,
    }
    own = await _send(await connect(users.sam), type="lares/family")
    assert _pictures(own["result"]) == {"sam": "https://example.com/sam.png"}
    assert "abc" not in repr(own)
    # No picture in any log, and diagnostics do not know it either.
    from custom_components.lares.diagnostics import async_get_config_entry_diagnostics

    # Only what Lares logs: Home Assistant logs every message at debug level.
    assert not [
        r
        for r in caplog.records
        if r.name.startswith("custom_components.lares") and "png" in r.getMessage()
    ]
    assert "png" not in repr(await async_get_config_entry_diagnostics(hass, entry))


async def test_no_picture_without_person_or_picture(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    # Alex: a person without a picture. Sam: no person at all. Mia has no user,
    # so a person without a user_id is never hers.
    _person(hass, "Alex", users.alex, None)
    _person(hass, "Mia", None, "/local/mia.png")
    view = (await _send(await connect(users.robin), type="lares/family"))["result"]
    assert _pictures(view) == {"alex": None, "sam": None, "mia": None}
    assert all("picture" not in child for child in view["children"])


@pytest.mark.parametrize(
    "bad",
    [
        "javascript:alert(1)",
        "//example.com/a.png",
        "/\\example.com/a.png",
        "data:image/png;base64,AAAA",
        "ftp://example.com/a.png",
        "",
        42,
    ],
)
async def test_an_unsafe_picture_is_left_out(
    hass: HomeAssistant, entry, users: Users, connect, bad
) -> None:
    _person(hass, "Alex", users.alex, bad)
    view = (await _send(await connect(users.robin), type="lares/family"))["result"]
    assert _pictures(view)["alex"] is None


async def test_the_page_gets_a_new_view_for_a_new_picture_not_for_a_location(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    sub = await _subscribe(client)
    assert _pictures(await _event(client, sub))["alex"] is None

    _person(hass, "Alex", users.alex, "/local/one.png")
    await hass.async_block_till_done()
    assert _pictures(await _event(client, sub))["alex"] == "/local/one.png"

    # Only the state and a location change: nothing is sent ...
    hass.states.async_set(
        "person.alex",
        "not_home",
        {
            "friendly_name": "Alex",
            "user_id": users.alex.id,
            "entity_picture": "/local/one.png",
            "latitude": 1.0,
            "longitude": 2.0,
        },
    )
    await hass.async_block_till_done()
    # ... so the next event is the one of the new picture.
    _person(hass, "Alex", users.alex, "/local/two.png")
    await hass.async_block_till_done()
    assert _pictures(await _event(client, sub))["alex"] == "/local/two.png"


async def test_unsubscribe_leaves_no_person_listener(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    def listeners() -> int:
        return hass.bus.async_listeners().get("state_changed", 0)

    before = listeners()
    client = await connect(users.robin)
    sub = await _subscribe(client)
    await _event(client, sub)
    assert listeners() > before
    answer = await _send(client, type="unsubscribe_events", subscription=sub)
    assert answer["success"]
    assert listeners() == before


# -- lares/bookings and lares/week --------------------------------------------


def _at(day: int, hour: int = 12) -> datetime:
    # January 2027: the 1st is a Friday, so the 4th is a Monday.
    return datetime(2027, 1, day, hour, tzinfo=UTC)


@pytest.fixture
async def history(hass: HomeAssistant, entry, store: LaresStore, users: Users) -> None:
    """Daily Nuces on two days for all; Alex given, spent, taken; Sam paid out."""
    await hass.config.async_set_time_zone("UTC")
    ledger = store.ledger
    ledger.bookings.clear()
    ledger._ids.clear()  # noqa: SLF001
    for day in (4, 5):
        for child in ("alex", "sam", "mia"):
            ledger.book(
                child, 2, "daily", now=_at(day, 0), booking_id=f"d:{child}:{day}"
            )
    ledger.book("alex", 3, "given", now=_at(5, 9), user=users.robin.id)
    ledger.book("alex", -2, "tablet", now=_at(5, 10), user=users.kim.id, value=5)
    ledger.book("sam", -1, "pocket_money", now=_at(6, 8), user=users.kim.id, value=0.25)
    ledger.book("alex", -1, "taken", now=_at(6, 9), user="gone")


async def test_bookings_newest_first_with_who(
    hass: HomeAssistant, history, users: Users, connect
) -> None:
    client = await connect(users.robin)
    answer = await _send(client, type="lares/bookings")
    assert answer["success"]
    result = answer["result"]
    assert result["more"] is False
    kinds = [b["kind"] for b in result["bookings"]]
    assert kinds == ["taken", "pocket_money", "tablet", "given", "daily", "daily"]
    assert result["bookings"][0]["by"] == {"former": True}
    assert result["bookings"][1]["by"] == {"name": "Kim"}
    assert result["bookings"][3]["by"] == {"name": "Robin"}
    assert result["bookings"][4]["by"] is None
    _assert_no_user_id(hass, answer)
    # The daily Nuces of a day: one entry, a line per child.
    daily = result["bookings"][4]
    assert [line["child"] for line in daily["lines"]] == ["alex", "sam", "mia"]
    assert {line["amount"] for line in daily["lines"]} == {2}


async def test_bookings_filter_by_child(history, users: Users, connect) -> None:
    client = await connect(users.robin)
    answer = await _send(client, type="lares/bookings", child="sam")
    lines = [line for b in answer["result"]["bookings"] for line in b["lines"]]
    assert {line["child"] for line in lines} == {"sam"}
    assert len(answer["result"]["bookings"]) == 3


async def test_a_child_gets_only_its_own_bookings(
    hass: HomeAssistant, history, users: Users, connect
) -> None:
    client = await connect(users.sam)
    answer = await _send(client, type="lares/bookings")
    lines = [line for b in answer["result"]["bookings"] for line in b["lines"]]
    assert {line["child"] for line in lines} == {"sam"}
    # Names of parents stay with parents.
    assert all(b["by"] in (None, {}) for b in answer["result"]["bookings"])
    assert "Kim" not in repr(answer)
    _assert_no_user_id(hass, answer)
    # Asking for a sibling is refused.
    refused = await _send(client, type="lares/bookings", child="alex")
    assert not refused["success"]
    assert refused["error"]["code"] == "not_found"


async def test_bookings_come_in_pages(history, users: Users, connect) -> None:
    client = await connect(users.robin)
    first = await _send(client, type="lares/bookings", limit=4)
    assert first["result"]["more"] is True
    assert len(first["result"]["bookings"]) == 4
    second = await _send(
        client, type="lares/bookings", limit=4, before=first["result"]["cursor"]
    )
    assert second["result"]["more"] is False
    ids = [b["id"] for b in first["result"]["bookings"] + second["result"]["bookings"]]
    assert len(ids) == 6
    assert len(set(ids)) == 6


async def test_bookings_until_include_the_whole_local_day(
    hass: HomeAssistant, history, store: LaresStore, users: Users, connect
) -> None:
    await hass.config.async_set_time_zone("Europe/Zurich")
    # 23:30 on the 5th in Zurich, and 00:30 on the 6th.
    for booking_id, hour in (("late", 22), ("next", 23)):
        store.ledger.book(
            "alex",
            1,
            "given",
            now=datetime(2027, 1, 5, hour, 30, tzinfo=UTC),
            user=users.robin.id,
            booking_id=booking_id,
        )
    client = await connect(users.robin)

    answer = await _send(client, type="lares/bookings", until="2027-01-05")

    bookings = answer["result"]["bookings"]
    ids = [b["id"] for b in bookings]
    assert ids[0] == "late"
    assert ids[-2:] == ["daily:2027-01-05", "daily:2027-01-04"]
    assert [b["kind"] for b in bookings] == [
        "given",
        "tablet",
        "given",
        "daily",
        "daily",
    ]
    assert answer["result"]["more"] is False

    # Pages work the same way.
    seen: list[str] = []
    cursor = None
    for _ in range(3):
        more = {"before": cursor} if cursor else {}
        page = await _send(
            client, type="lares/bookings", until="2027-01-05", limit=2, **more
        )
        seen += [b["id"] for b in page["result"]["bookings"]]
        cursor = page["result"]["cursor"]
    assert seen == ids
    assert page["result"]["more"] is False

    # A child: its own only; a sibling is not found.
    sam = await connect(users.sam)
    answer = await _send(sam, type="lares/bookings", until="2027-01-05")
    assert [b["id"] for b in answer["result"]["bookings"]] == [
        "daily:2027-01-05",
        "daily:2027-01-04",
    ]
    lines = [line for b in answer["result"]["bookings"] for line in b["lines"]]
    assert {line["child"] for line in lines} == {"sam"}
    refused = await _send(sam, type="lares/bookings", child="alex", until="2027-01-05")
    assert refused["error"]["code"] == "not_found"

    wrong = await _send(client, type="lares/bookings", until="yesterday")
    assert wrong["error"]["code"] == "invalid_format"


async def test_bookings_without_a_loaded_entry(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert await hass.config_entries.async_unload(entry.entry_id)
    answer = await _send(client, type="lares/bookings")
    assert answer["error"]["code"] == "not_loaded"


async def test_the_week_is_the_sum_of_the_bookings(
    history, users: Users, freezer, connect
) -> None:
    freezer.move_to("2027-01-06 15:00:00+00:00")  # a Wednesday
    client = await connect(users.robin)
    monday = await _send(client, type="lares/week", first_day=1)
    assert monday["result"]["start"] == "2027-01-04"
    assert monday["result"]["end"] == "2027-01-10"
    by_child = {c["child"]: c for c in monday["result"]["children"]}
    assert by_child["alex"] == {
        "child": "alex",
        "received": 2 + 2 + 3,
        "taken": 1,
        "spent": 2,
        "paid_out": 0,
    }
    assert by_child["sam"]["paid_out"] == 1
    # A week that begins on a Sunday starts the day before.
    sunday = await _send(client, type="lares/week", first_day=7)
    assert sunday["result"]["start"] == "2027-01-03"
    # Only the bookings of the week count.
    freezer.move_to("2027-01-20 15:00:00+00:00")
    later = await _send(client, type="lares/week", first_day=1)
    assert all(c["received"] == 0 for c in later["result"]["children"])


async def test_the_week_of_a_child_is_its_own(
    history, users: Users, freezer, connect
) -> None:
    freezer.move_to("2027-01-06 15:00:00+00:00")
    client = await connect(users.sam)
    answer = await _send(client, type="lares/week", first_day=1)
    assert [c["child"] for c in answer["result"]["children"]] == ["sam"]


# -- lares/statistics (#131) --------------------------------------------------


async def _statistics(client, **more: Any) -> dict[str, Any]:
    return await _send(client, type="lares/statistics", period="week", offset=0, **more)


async def test_a_parent_gets_the_statistics_of_every_child(
    entry, users: Users, connect
) -> None:
    client = await connect(users.robin)

    answer = await _statistics(client)

    assert answer["success"]
    assert [c["child"] for c in answer["result"]["children"]] == ["alex", "sam", "mia"]
    one = await _statistics(client, child="sam")
    assert [c["child"] for c in one["result"]["children"]] == ["sam"]
    unknown = await _statistics(client, child="nobody")
    assert unknown["error"]["code"] == "not_found"


async def test_a_child_gets_only_its_own_statistics(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.alex)

    answer = await _statistics(client)
    own = await _statistics(client, child="alex")
    sibling = await _statistics(client, child="sam")

    assert [c["child"] for c in answer["result"]["children"]] == ["alex"]
    assert [c["child"] for c in own["result"]["children"]] == ["alex"]
    assert sibling["error"]["code"] == "not_found"
    _assert_no_user_id(hass, answer)


@pytest.mark.parametrize("who", ["admin", "wall"])
async def test_nobody_else_gets_statistics(
    entry, who: str, wall: MockUser, connect
) -> None:
    client = await connect(None if who == "admin" else wall)

    answer = await _statistics(client)

    assert answer["error"]["code"] == "unauthorized"


async def test_an_administrator_in_the_setup_gets_no_statistics(
    hass: HomeAssistant, connect
) -> None:
    # No parent chosen yet: the administrator may only set up.
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: []},
        subentries_data=[_child("mia", "Mia", None)],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    answer = await _statistics(await connect(None))

    assert answer["error"]["code"] == "unauthorized"


@pytest.mark.parametrize("bad", [{"period": "decade"}, {"offset": 1}, {"offset": "-1"}])
async def test_statistics_refuse_a_wrong_period(
    entry, users: Users, connect, bad: dict[str, Any]
) -> None:
    client = await connect(users.robin)

    answer = await _send(
        client, **{"type": "lares/statistics", "period": "day", "offset": 0, **bad}
    )

    assert answer["error"]["code"] == "invalid_format"


async def test_statistics_without_a_loaded_entry(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert await hass.config_entries.async_unload(entry.entry_id)

    answer = await _statistics(client)

    assert answer["error"]["code"] == "not_loaded"
