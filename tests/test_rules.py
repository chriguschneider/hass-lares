"""The command lares/rules: what a Nux is worth, the uses and the most tablet
time a day (ADR-0003, ADR-0004, ADR-0005, #16).

Only parents change them; a new value applies to later bookings, balances and
old bookings stay. Nuces per day are not a rule for everybody: the command
refuses them. The tablet is the fake adapter.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from freezegun.api import FrozenDateTimeFactory
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import device_registry as dr
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
    async_fire_time_changed,
)

from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_NUX_MINUTES,
    CONF_PARENTS,
    CONF_TABLET,
    CONF_TABLET_LIMIT,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.ledger import Ledger
from custom_components.lares.store import LaresStore
from custom_components.lares.tablets import TabletReading

from .conftest import Users
from .fake_tablets import FakeTablets

TZ = "Europe/Zurich"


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
    """Robin and Kim are parents; Alex (20 Nuces) and Sam have tablets, Mia
    none. Everybody gets 2 Nuces a day."""
    await hass.config.async_set_time_zone(TZ)
    freezer.move_to("2027-01-05 12:00:00+01:00")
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
    await entry.runtime_data.async_book("alex", 20, "given", user=users.robin.id)
    return entry


@pytest.fixture
def store(entry: MockConfigEntry) -> LaresStore:
    return entry.runtime_data


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser | None):
        if user is None:
            return await hass_ws_client(hass)  # an administrator, no parent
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


async def _rules(client, **rules: Any) -> dict[str, Any]:
    return await _send(client, type="lares/rules", **rules)


async def _action(hass: HomeAssistant, service: str, user: MockUser, nuces: int) -> Any:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    device = dr.async_get(hass).async_get_device_by_identifier(
        (DOMAIN, "alex"), entry.entry_id
    )
    assert device is not None
    return await hass.services.async_call(
        DOMAIN,
        service,
        {"device_id": device.id, "nuces": nuces},
        blocking=True,
        context=Context(user_id=user.id),
        return_response=True,
    )


# -- who may change them ------------------------------------------------------


async def test_a_parent_changes_the_rules(
    hass: HomeAssistant, entry, store: LaresStore, users: Users, connect
) -> None:
    client = await connect(users.kim)
    answer = await _rules(
        client,
        minutes=10,
        money=0.5,
        tablet=True,
        pocket_money=False,
        tablet_limit=60,
    )
    assert answer["success"]
    assert answer["result"] == {
        "minutes": 10,
        "money": 0.5,
        "tablet": True,
        "pocket_money": False,
        "tablet_limit": 60,
    }
    await hass.async_block_till_done()
    # Stored in the entry, so the rules survive a restart.
    assert entry.options[CONF_NUX_MINUTES] == 10
    assert entry.options[CONF_TABLET_LIMIT] == 60
    assert entry.subentries["alex"].data[CONF_NUCES_PER_DAY] == 2
    # Taken in place: the same store, not a reload.
    assert entry.runtime_data is store
    assert store.rules.minutes == 10
    assert store.family.children["alex"].nuces_per_day == 2


@pytest.mark.parametrize("who", ["alex", "sam", "admin", "wall"])
async def test_everybody_else_is_unauthorized(
    hass: HomeAssistant,
    entry,
    store: LaresStore,
    users: Users,
    wall: MockUser,
    connect,
    who: str,
) -> None:
    user = {"alex": users.alex, "sam": users.sam, "admin": None, "wall": wall}[who]
    client = await connect(user)
    options = dict(entry.options)
    answer = await _rules(client, minutes=10)
    assert not answer["success"]
    assert answer["error"]["code"] == "unauthorized"
    await hass.async_block_till_done()
    assert dict(entry.options) == options
    assert entry.subentries["alex"].data[CONF_NUCES_PER_DAY] == 2
    assert store.rules.minutes == 5


async def test_nobody_changes_them_without_a_loaded_entry(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert await hass.config_entries.async_unload(entry.entry_id)
    answer = await _rules(client, minutes=10)
    assert answer["error"]["code"] == "unauthorized"


async def test_the_values_are_checked(
    hass: HomeAssistant, entry, store: LaresStore, users: Users, connect
) -> None:
    client = await connect(users.robin)
    options = dict(entry.options)
    # Below 3 minutes a Nux could run down before the release is seen (#16).
    for bad in (
        {"minutes": 2},
        {"minutes": 4.5},
        {"minutes": 1441},
        {"money": 0},
        {"money": -1},
        {"money": "1"},
        {"tablet": "yes"},
        {"tablet_limit": 0},
    ):
        answer = await _rules(client, **bad)
        assert answer["error"]["code"] == "invalid_format", bad
    # Nuces per day are set with setup/child/save only.
    answer = await _rules(client, nuces_per_day={"alex": 9})
    assert answer["error"]["code"] == "invalid_format"
    await hass.async_block_till_done()
    assert entry.subentries["alex"].data[CONF_NUCES_PER_DAY] == 2
    assert dict(entry.options) == options
    assert store.rules.minutes == 5

    answer = await _rules(client, minutes=3, money=0.125, tablet_limit=None)
    assert answer["success"]
    assert answer["result"]["minutes"] == 3
    # In cents.
    assert answer["result"]["money"] == 0.12
    assert answer["result"]["tablet_limit"] is None


# -- what a change does ----------------------------------------------------------


async def test_a_new_value_applies_to_later_bookings_only(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
) -> None:
    client = await connect(users.robin)
    answer = await _send(client, type="lares/release", child="alex", nuces=2)
    assert answer["result"]["minutes"] == 10
    answer = await _send(
        client, type="lares/book", child="alex", use="pay_out", nuces=2
    )
    assert answer["result"]["money"] == 0.5
    bookings = [dict(b) for b in store.ledger.bookings]
    balance = store.ledger.balance("alex")

    assert (await _rules(client, minutes=6, money=1))["success"]
    # Balances and old bookings stay.
    assert store.ledger.balance("alex") == balance
    assert store.ledger.bookings == bookings

    answer = await _send(client, type="lares/release", child="alex", nuces=2)
    assert answer["result"]["minutes"] == 12
    assert tablets.added[-1] == ("tab-alex", 12)
    answer = await _send(
        client, type="lares/book", child="alex", use="pay_out", nuces=2
    )
    assert answer["result"]["money"] == 2.0
    assert [b["value"] for b in store.ledger.bookings if b["value"]] == [5, 0.25, 6, 1]


async def test_nuces_per_day_apply_from_the_next_midnight(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    freezer: FrozenDateTimeFactory,
    connect,
) -> None:
    client = await connect(users.robin)
    answer = await _send(
        client, type="lares/setup/child/save", child="sam", nuces_per_day=5
    )
    assert answer["success"]
    await hass.async_block_till_done()
    # Nothing more today: the day was credited already, with the first Nuces.
    assert store.ledger.balance("sam") == 2

    freezer.move_to("2027-01-06 00:00:00+01:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert store.ledger.balance("sam") == 2 + 5
    assert store.ledger.balance("mia") == 2 + 2


async def test_an_open_page_gets_the_new_rules_without_a_gap(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.alex)
    await client.send_json_auto_id({"type": "lares/subscribe"})
    sub = (await client.receive_json())["id"]
    first = (await client.receive_json())["event"]
    assert first["nux"]["minutes"] == 5
    assert first["rules"] == {
        "tablet": True,
        "pocket_money": True,
        "tablet_limit": None,
    }

    parent = await connect(users.robin)
    assert (await _rules(parent, minutes=8, tablet_limit=30))["success"]
    await hass.async_block_till_done()
    msg = await client.receive_json()
    assert msg["id"] == sub
    # A view, not None: the entry was not reloaded.
    assert msg["event"]["nux"]["minutes"] == 8
    assert msg["event"]["rules"]["tablet_limit"] == 30


async def test_changed_parents_keep_the_store(
    hass: HomeAssistant, entry, store: LaresStore, users: Users
) -> None:
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_PARENTS: [users.robin.id]}
    )
    await hass.async_block_till_done()
    assert entry.runtime_data is store
    assert not store.family.is_parent(users.kim.id)
    assert store.family.is_parent(users.robin.id)


async def test_the_rules_survive_a_reload(
    hass: HomeAssistant, entry, users: Users, connect
) -> None:
    client = await connect(users.robin)
    assert (await _rules(client, minutes=7, pocket_money=False))["success"]
    await hass.async_block_till_done()
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.rules.minutes == 7
    assert entry.runtime_data.rules.pocket_money is False


# -- the uses -------------------------------------------------------------------


async def test_a_use_that_is_off_is_refused(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
) -> None:
    client = await connect(users.robin)
    assert (await _rules(client, tablet=False, pocket_money=False))["success"]
    bookings = list(store.ledger.bookings)

    answer = await _send(client, type="lares/release", child="alex", nuces=1)
    assert answer["error"]["code"] == "use_off"
    answer = await _send(
        client, type="lares/book", child="alex", use="pay_out", nuces=1
    )
    assert answer["error"]["code"] == "use_off"
    for service in ("release", "pay_out"):
        with pytest.raises(ServiceValidationError) as err:
            await _action(hass, service, users.robin, 1)
        assert err.value.translation_key == "use_off"
    assert tablets.added == []
    assert store.ledger.bookings == bookings

    # Giving and taking are no uses and stay.
    answer = await _send(client, type="lares/book", child="alex", use="give", nuces=1)
    assert answer["success"]


# -- the most tablet time a day ----------------------------------------------------


@pytest.mark.parametrize(
    ("left", "text"), [(0, "0 Nuces"), (1, "1 Nux"), (2, "2 Nuces")]
)
@pytest.mark.parametrize("language", ["en", "de"])
def test_the_daily_limit_message_says_nux_for_one(
    left: int, text: str, language: str
) -> None:
    from custom_components.lares.actions import nuces_text

    base = Path(__file__).parent.parent / "custom_components" / "lares"
    files = {"en": "translations/en.json", "de": "translations/de.json"}
    message = json.loads((base / files[language]).read_text())["exceptions"][
        "daily_limit"
    ]["message"]
    shown = message.format(minutes_left=5, nuces_text=nuces_text(left))
    assert f", {text}." in shown
    assert "1 Nuces" not in shown


async def test_a_release_beyond_the_limit_is_refused_and_says_what_is_left(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    connect,
) -> None:
    client = await connect(users.robin)
    assert (await _rules(client, tablet_limit=30))["success"]
    assert (await _send(client, type="lares/release", child="alex", nuces=4))["success"]
    bookings = list(store.ledger.bookings)

    answer = await _send(client, type="lares/release", child="alex", nuces=3)
    assert answer["error"]["code"] == "daily_limit"
    assert answer["error"]["translation_placeholders"] == {
        "minutes_left": "10",
        "nuces_left": "2",
        "nuces_text": "2 Nuces",
    }
    assert "10 minutes" in answer["error"]["message"]
    with pytest.raises(ServiceValidationError) as err:
        await _action(hass, "release", users.robin, 3)
    assert err.value.translation_key == "daily_limit"
    assert err.value.translation_placeholders == {
        "minutes_left": "10",
        "nuces_left": "2",
        "nuces_text": "2 Nuces",
    }
    # Nothing given, nothing booked.
    assert tablets.added == [("tab-alex", 20)]
    assert store.ledger.bookings == bookings

    # Exactly what is left is fine; another child has a limit of its own.
    assert (await _send(client, type="lares/release", child="alex", nuces=2))["success"]
    await store.async_book("sam", 6, "given", user=users.robin.id)
    assert (await _send(client, type="lares/release", child="sam", nuces=6))["success"]


async def test_the_limit_counts_the_bookings_of_the_local_day(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    tablets: FakeTablets,
    freezer: FrozenDateTimeFactory,
    connect,
) -> None:
    client = await connect(users.robin)
    # 20 minutes at 5 a Nux, then the value changes: what was released stays
    # 20 minutes.
    assert (await _send(client, type="lares/release", child="alex", nuces=4))["success"]
    assert (await _rules(client, minutes=10, tablet_limit=30))["success"]
    answer = await _send(client, type="lares/release", child="alex", nuces=2)
    assert answer["error"]["translation_placeholders"] == {
        "minutes_left": "10",
        "nuces_left": "1",
        "nuces_text": "1 Nux",
    }
    # Stopping gives nothing back (ADR-0003).
    assert (await _send(client, type="lares/stop_tablet", child="alex"))["success"]
    answer = await _send(client, type="lares/release", child="alex", nuces=2)
    assert answer["error"]["code"] == "daily_limit"

    # 23:30 UTC is already the next day in Zurich.
    freezer.move_to("2027-01-05 23:30:00+00:00")
    assert (await _send(client, type="lares/release", child="alex", nuces=3))["success"]


def test_the_ledger_sums_the_tablet_minutes_of_a_day() -> None:
    tz = ZoneInfo(TZ)
    ledger = Ledger()
    ledger.add_account("alex", date(2027, 1, 4))
    ledger.book("alex", 20, "given", now=datetime(2027, 1, 5, 6, tzinfo=tz), user="r")
    for hour, nuces, value in ((8, 2, 5), (9, 1, 10), (23, 1, 5)):
        ledger.book(
            "alex",
            -nuces,
            "tablet",
            now=datetime(2027, 1, 5, hour, tzinfo=tz),
            user="r",
            value=value,
        )
    ledger.book(
        "alex",
        -1,
        "pocket_money",
        now=datetime(2027, 1, 5, 10, tzinfo=tz),
        user="r",
        value=0.25,
    )
    assert ledger.tablet_minutes("alex", date(2027, 1, 5), tz) == 25
    assert ledger.tablet_minutes("alex", date(2027, 1, 6), tz) == 0
