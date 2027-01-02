"""The ledger on disk, the daily Nuces and the balance sensors."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest.mock import patch

import pytest
from freezegun.api import FrozenDateTimeFactory
from homeassistant.config_entries import ConfigEntryState, ConfigSubentryData
from homeassistant.const import ATTR_UNIT_OF_MEASUREMENT, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
)

from custom_components.lares import PLATFORMS
from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_USER_ID,
    CONF_WAITING,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.ledger import KIND_GIVEN, KIND_TAKEN, STORAGE_VERSION
from custom_components.lares.store import STORAGE_KEY

TZ = "Europe/Zurich"


def _child(child_id: str, name: str, nuces: int = 6) -> ConfigSubentryData:
    return ConfigSubentryData(
        data={CONF_USER_ID: None, CONF_NUCES_PER_DAY: nuces},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


def _seed(hass_storage: dict[str, Any], accounts: dict[str, Any]) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": 1,
        "key": STORAGE_KEY,
        "data": {"version": STORAGE_VERSION, "accounts": accounts, "bookings": []},
    }


@pytest.fixture
async def fresh_entry(hass: HomeAssistant, freezer: FrozenDateTimeFactory):
    """Robin is a parent; Alex gets 6 Nuces a day, Sam 4. No accounts yet."""
    await hass.config.async_set_time_zone(TZ)
    freezer.move_to("2027-01-05 12:00:00+01:00")
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: ["robin-id"]},
        subentries_data=[_child("alex", "Alex", 6), _child("sam", "Sam", 4)],
    )
    entry.add_to_hass(hass)
    return entry


@pytest.fixture
async def family_entry(fresh_entry: MockConfigEntry, hass_storage):
    """The same family with accounts that exist already, at 0 and credited up
    to today: what most tests start from."""
    _seed(
        hass_storage,
        {
            "alex": {"balance": 0, "last_daily": "2027-01-05"},
            "sam": {"balance": 0, "last_daily": "2027-01-05"},
        },
    )
    return fresh_entry


async def _setup(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


def _stored(hass_storage: dict[str, Any]) -> dict[str, Any]:
    return hass_storage[STORAGE_KEY]["data"]


def _balance_entity(hass: HomeAssistant, child_id: str) -> str | None:
    return er.async_get(hass).async_get_entity_id(
        "sensor", DOMAIN, f"{child_id}_balance"
    )


async def test_only_sensors(hass: HomeAssistant) -> None:
    # ADR-0004: no entity that could change an account.
    assert PLATFORMS == [Platform.SENSOR]


async def test_new_accounts_start_with_the_first_nuces(
    hass: HomeAssistant, fresh_entry: MockConfigEntry, hass_storage
) -> None:
    await _setup(hass, fresh_entry)

    stored = _stored(hass_storage)
    assert stored["accounts"] == {
        "alex": {"balance": 6, "last_daily": "2027-01-05"},
        "sam": {"balance": 4, "last_daily": "2027-01-05"},
    }
    # One booking a child, with the usual ID of the day.
    assert sorted(b["id"] for b in stored["bookings"]) == [
        "daily:alex:2027-01-05",
        "daily:sam:2027-01-05",
    ]
    assert {b["kind"] for b in stored["bookings"]} == {"daily"}


async def test_first_nuces_once_a_day_even_after_a_restart(
    hass: HomeAssistant,
    fresh_entry: MockConfigEntry,
    freezer: FrozenDateTimeFactory,
) -> None:
    # 23:59: the first Nuces of the 5th, and a restart credits nothing more.
    freezer.move_to("2027-01-05 23:59:00+01:00")
    await _setup(hass, fresh_entry)
    assert fresh_entry.runtime_data.ledger.balance("alex") == 6
    assert await hass.config_entries.async_reload(fresh_entry.entry_id)
    await hass.async_block_till_done()
    assert fresh_entry.runtime_data.ledger.balance("alex") == 6

    # 00:01: the next day, one more, never two.
    freezer.move_to("2027-01-06 00:01:00+01:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert fresh_entry.runtime_data.ledger.balance("alex") == 12


async def test_no_first_booking_without_daily_nuces(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, hass_storage
) -> None:
    await hass.config.async_set_time_zone(TZ)
    freezer.move_to("2027-01-05 12:00:00+01:00")
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: ["robin-id"]},
        subentries_data=[_child("alex", "Alex", 0)],
    )
    entry.add_to_hass(hass)
    await _setup(hass, entry)

    stored = _stored(hass_storage)
    assert stored["accounts"] == {"alex": {"balance": 0, "last_daily": "2027-01-05"}}
    assert stored["bookings"] == []


async def test_waiting_child_has_nothing_until_it_starts(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    hass_storage,
) -> None:
    await hass.config.async_set_time_zone(TZ)
    freezer.move_to("2027-01-05 12:00:00+01:00")
    mia = ConfigSubentryData(
        data={CONF_USER_ID: None, CONF_NUCES_PER_DAY: 5, CONF_WAITING: True},
        subentry_id="mia",
        subentry_type=SUBENTRY_CHILD,
        title="Mia",
        unique_id=None,
    )
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: ["robin-id"]},
        subentries_data=[_child("alex", "Alex", 6), mia],
    )
    entry.add_to_hass(hass)
    await _setup(hass, entry)

    # Two midnights and a restart.
    await _midnight(hass, freezer, "2027-01-06")
    await _midnight(hass, freezer, "2027-01-07")
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()

    assert set(_stored(hass_storage)["accounts"]) == {"alex"}
    assert {b["child"] for b in _stored(hass_storage)["bookings"]} == {"alex"}
    assert _balance_entity(hass, "mia") is None
    assert "mia" not in entry.runtime_data.family.children
    assert "mia" in entry.runtime_data.family.waiting
    assert (
        dr.async_get(hass).async_get_device_by_identifier(
            (DOMAIN, "mia"), entry.entry_id
        )
        is None
    )

    # Finished on the third day: the Nuces of that day only, then one a day.
    freezer.move_to("2027-01-07 12:00:00+01:00")
    subentry = entry.subentries["mia"]
    data = {k: v for k, v in subentry.data.items() if k != CONF_WAITING}
    hass.config_entries.async_update_subentry(entry, subentry, data=data)
    await hass.async_block_till_done()
    assert entry.runtime_data.ledger.balance("mia") == 5
    await _midnight(hass, freezer, "2027-01-08")
    assert entry.runtime_data.ledger.balance("mia") == 10


async def test_booking_is_on_disk_before_the_answer(
    hass: HomeAssistant, family_entry: MockConfigEntry, hass_storage
) -> None:
    await _setup(hass, family_entry)
    store = family_entry.runtime_data

    booking = await store.async_book("alex", 3, KIND_GIVEN, user="robin-id")

    # No block_till_done: the write must have happened inside the await.
    stored = _stored(hass_storage)
    assert stored["accounts"]["alex"]["balance"] == 3
    assert stored["bookings"] == [booking]


async def test_restart_keeps_balance_and_bookings(
    hass: HomeAssistant, family_entry: MockConfigEntry, hass_storage
) -> None:
    await _setup(hass, family_entry)
    store = family_entry.runtime_data
    await store.async_book("alex", 3, KIND_GIVEN, user="robin-id")
    await store.async_book("sam", -2, KIND_TAKEN, user="robin-id")
    bookings = list(store.ledger.bookings)

    assert await hass.config_entries.async_reload(family_entry.entry_id)
    await hass.async_block_till_done()

    store = family_entry.runtime_data
    assert store.ledger.balance("alex") == 3
    assert store.ledger.balance("sam") == -2
    assert store.ledger.bookings == bookings


async def test_failed_write_undoes_the_booking(
    hass: HomeAssistant, family_entry: MockConfigEntry, hass_storage
) -> None:
    await _setup(hass, family_entry)
    store = family_entry.runtime_data

    with (
        patch.object(store._store, "async_save", side_effect=OSError("disk full")),
        pytest.raises(OSError),
    ):
        await store.async_book("alex", 3, KIND_GIVEN, user="robin-id")

    assert store.ledger.balance("alex") == 0
    assert store.ledger.bookings == []


async def test_daily_nuces_at_local_midnight(
    hass: HomeAssistant,
    family_entry: MockConfigEntry,
    hass_storage,
    freezer: FrozenDateTimeFactory,
) -> None:
    await _setup(hass, family_entry)
    entity_id = _balance_entity(hass, "alex")

    freezer.move_to("2027-01-05 23:59:59+01:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert hass.states.get(entity_id).state == "0"

    freezer.move_to("2027-01-06 00:00:00+01:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    assert hass.states.get(entity_id).state == "6"
    assert hass.states.get(_balance_entity(hass, "sam")).state == "4"
    stored = _stored(hass_storage)
    assert stored["accounts"]["alex"] == {"balance": 6, "last_daily": "2027-01-06"}
    assert [b["kind"] for b in stored["bookings"]] == ["daily", "daily"]


async def test_start_after_three_days_off_credits_three_days(
    hass: HomeAssistant,
    family_entry: MockConfigEntry,
    hass_storage,
    freezer: FrozenDateTimeFactory,
) -> None:
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": 1,
        "key": STORAGE_KEY,
        "data": {
            "version": STORAGE_VERSION,
            "accounts": {
                "alex": {"balance": 2, "last_daily": "2027-01-02"},
                "sam": {"balance": -1, "last_daily": "2027-01-02"},
            },
            "bookings": [],
        },
    }

    await _setup(hass, family_entry)

    store = family_entry.runtime_data
    assert store.ledger.balance("alex") == 2 + 3 * 6
    assert store.ledger.balance("sam") == -1 + 3 * 4
    assert sorted(b["time"] for b in store.ledger.bookings if b["child"] == "alex") == [
        dt_util.as_utc(
            dt_util.parse_datetime(f"2027-01-0{day}T00:00:00+01:00")
        ).isoformat()
        for day in (3, 4, 5)
    ]
    assert _stored(hass_storage)["accounts"]["alex"]["last_daily"] == "2027-01-05"

    # A reload on the same day credits nothing more.
    assert await hass.config_entries.async_reload(family_entry.entry_id)
    await hass.async_block_till_done()
    assert family_entry.runtime_data.ledger.balance("alex") == 20


async def test_unreadable_ledger_is_not_replaced(
    hass: HomeAssistant, family_entry: MockConfigEntry, hass_storage
) -> None:
    broken = {"version": 99, "accounts": {}, "bookings": []}
    hass_storage[STORAGE_KEY] = {
        "version": STORAGE_VERSION,
        "minor_version": 1,
        "key": STORAGE_KEY,
        "data": broken,
    }

    assert not await hass.config_entries.async_setup(family_entry.entry_id)
    await hass.async_block_till_done()

    assert family_entry.state is ConfigEntryState.SETUP_ERROR
    assert _stored(hass_storage) == broken


async def test_sensor_per_child(
    hass: HomeAssistant, family_entry: MockConfigEntry
) -> None:
    await _setup(hass, family_entry)
    await family_entry.runtime_data.async_book("alex", 3, KIND_GIVEN, user="robin-id")
    await hass.async_block_till_done()

    entity_id = _balance_entity(hass, "alex")
    state = hass.states.get(entity_id)
    assert state.state == "3"
    assert state.attributes[ATTR_UNIT_OF_MEASUREMENT] == "Nuces"
    # Nothing about bookings in the attributes, so nothing of it in the
    # recorder either.
    assert set(state.attributes) == {
        "friendly_name",
        "state_class",
        "unit_of_measurement",
    }
    assert state.attributes["friendly_name"] == "Alex Balance"

    entity = er.async_get(hass).async_get(entity_id)
    assert entity.config_subentry_id == "alex"
    device = dr.async_get(hass).async_get(entity.device_id)
    assert device.identifiers == {(DOMAIN, "alex")}
    assert device.name == "Alex"
    assert device.config_entry_id == family_entry.entry_id
    assert device.config_subentry_id == "alex"

    assert _balance_entity(hass, "sam") is not None
    assert len(hass.states.async_entity_ids()) == 2


async def test_removing_a_child_removes_sensor_and_bookings(
    hass: HomeAssistant, family_entry: MockConfigEntry, hass_storage
) -> None:
    await _setup(hass, family_entry)
    store = family_entry.runtime_data
    await store.async_book("alex", 3, KIND_GIVEN, user="robin-id")
    await store.async_book("sam", 2, KIND_GIVEN, user="robin-id")
    entity_id = _balance_entity(hass, "alex")

    assert hass.config_entries.async_remove_subentry(family_entry, "alex")
    await hass.async_block_till_done()

    assert _balance_entity(hass, "alex") is None
    assert hass.states.get(entity_id) is None
    devices = dr.async_get(hass)
    assert (
        devices.async_get_device_by_identifier((DOMAIN, "alex"), family_entry.entry_id)
        is None
    )
    assert devices.async_get_device_by_identifier(
        (DOMAIN, "sam"), family_entry.entry_id
    )
    stored = _stored(hass_storage)
    assert set(stored["accounts"]) == {"sam"}
    assert [b["child"] for b in stored["bookings"]] == ["sam"]
    assert family_entry.runtime_data.ledger.balance("sam") == 2


async def test_removing_lares_deletes_the_ledger(
    hass: HomeAssistant, family_entry: MockConfigEntry, hass_storage
) -> None:
    await _setup(hass, family_entry)
    assert STORAGE_KEY in hass_storage

    assert await hass.config_entries.async_remove(family_entry.entry_id)
    await hass.async_block_till_done()

    assert STORAGE_KEY not in hass_storage


async def test_unload_stops_the_midnight_timer(
    hass: HomeAssistant,
    family_entry: MockConfigEntry,
    hass_storage,
    freezer: FrozenDateTimeFactory,
) -> None:
    await _setup(hass, family_entry)
    assert await hass.config_entries.async_unload(family_entry.entry_id)
    await hass.async_block_till_done()

    freezer.tick(timedelta(days=1))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    assert _stored(hass_storage)["accounts"]["alex"]["balance"] == 0


async def _midnight(hass: HomeAssistant, freezer: FrozenDateTimeFactory, day: str):
    freezer.move_to(f"{day} 00:00:00+01:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_days_without_nuces_are_not_credited_later(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    hass_storage,
) -> None:
    await hass.config.async_set_time_zone(TZ)
    freezer.move_to("2027-01-05 12:00:00+01:00")
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: ["robin-id"]},
        subentries_data=[_child("alex", "Alex", 0), _child("sam", "Sam", 0)],
    )
    entry.add_to_hass(hass)
    await _setup(hass, entry)

    for day in ("2027-01-06", "2027-01-07", "2027-01-08"):
        await _midnight(hass, freezer, day)
    # The days that passed are on disk, not only in memory.
    assert _stored(hass_storage)["accounts"]["alex"]["last_daily"] == "2027-01-08"

    subentry = entry.subentries["alex"]
    hass.config_entries.async_update_subentry(
        entry, subentry, data={**subentry.data, CONF_NUCES_PER_DAY: 5}
    )
    await hass.async_block_till_done()
    freezer.move_to("2027-01-08 12:00:00+01:00")
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.ledger.balance("alex") == 0

    await _midnight(hass, freezer, "2027-01-09")
    assert entry.runtime_data.ledger.balance("alex") == 5


async def test_failed_write_at_midnight_keeps_the_ledger(
    hass: HomeAssistant,
    family_entry: MockConfigEntry,
    hass_storage,
    freezer: FrozenDateTimeFactory,
) -> None:
    await _setup(hass, family_entry)
    store = family_entry.runtime_data

    with patch.object(store._store, "async_save", side_effect=OSError("disk full")):
        await _midnight(hass, freezer, "2027-01-06")
    assert store.ledger.balance("alex") == 0
    assert store.ledger.bookings == []
    assert store.ledger.to_dict()["accounts"]["alex"]["last_daily"] == "2027-01-05"

    await _midnight(hass, freezer, "2027-01-07")
    assert store.ledger.balance("alex") == 12
    assert len([b for b in store.ledger.bookings if b["child"] == "alex"]) == 2
