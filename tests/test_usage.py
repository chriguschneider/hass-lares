"""Lares keeps the app times of every child, device and day (ADR-0010).

Tablets are played by the fake adapter; the states are written by the test.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
)

from custom_components.lares.const import (
    CONF_PARENTS,
    CONF_TABLET,
    CONF_WAITING,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.diagnostics import async_get_config_entry_diagnostics
from custom_components.lares.usage import ADDED_SETTLE, STORAGE_KEY

TZ = "Europe/Zurich"
# Alex has the tablet blue; green is a second device of the same account, not
# chosen; red is the tablet of Sam on that account too.
ACCOUNT = {"dev-blue": "sensor.blue_time", "dev-green": "sensor.green_time"}
ALL = {**ACCOUNT, "dev-red": "sensor.red_time"}
APP = ("com.example.paint", "Paint Studio", 12.5)


def _child(child_id, name, tablet=None, waiting=False) -> ConfigSubentryData:
    data: dict[str, Any] = {}
    if tablet:
        data[CONF_TABLET] = tablet
    if waiting:
        data[CONF_WAITING] = True
    return ConfigSubentryData(
        data=data,
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


ALEX = _child("child-a", "Alex", "dev-blue")
SAM = _child("child-s", "Sam", "dev-red")


def _entry(hass: HomeAssistant, *children: ConfigSubentryData) -> MockConfigEntry:
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: ["robin-id"]},
        subentries_data=list(children),
    )
    entry.add_to_hass(hass)
    return entry


async def _setup(hass, entry) -> None:
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


def _local(text: str) -> datetime:
    # The time zone of Home Assistant, set by the fixture below.
    from homeassistant.util import dt as dt_util

    return datetime.fromisoformat(text).replace(tzinfo=dt_util.get_default_time_zone())


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(request):
    """``recorder_mock`` must be set up before ``hass``, so it goes first."""
    if "recorder_mock" in request.fixturenames:
        request.getfixturevalue("recorder_mock")
    request.getfixturevalue("enable_custom_integrations")


@pytest.fixture
async def zurich(hass: HomeAssistant) -> None:
    await hass.config.async_set_time_zone(TZ)


@pytest.fixture
def family(tablets):
    """Alex with blue (green unchosen), Sam with red, on one account."""
    tablets.usage = {"dev-blue": dict(ALL), "dev-red": dict(ALL)}
    return tablets


def _set(hass, entity_id, *apps, state="30"):
    hass.states.async_set(entity_id, state, {"apps": [list(app) for app in apps]})


def _kept(entry) -> dict[str, Any]:
    return entry.runtime_data.usage.children


async def test_every_device_of_the_account_except_another_childs(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    for entity_id in ALL.values():
        _set(hass, entity_id, APP)
    entry = _entry(hass, ALEX, SAM)
    await _setup(hass, entry)

    kept = _kept(entry)
    # Read once at setup: green is kept although only blue is chosen.
    assert set(kept["child-a"]["days"]["2027-05-10"]) == {"dev-blue", "dev-green"}
    assert kept["child-a"]["days"]["2027-05-10"]["dev-green"] == {APP[0]: 12.5}
    assert kept["child-a"]["names"] == {APP[0]: "Paint Studio"}
    # Red is Sam's tablet, so only Sam keeps it, and blue is Alex's.
    assert set(kept["child-s"]["days"]["2027-05-10"]) == {"dev-red", "dev-green"}


async def test_a_waiting_childs_tablet_is_not_anyone_elses(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    for entity_id in ALL.values():
        _set(hass, entity_id, APP)
    entry = _entry(hass, ALEX, _child("child-s", "Sam", "dev-red", waiting=True))
    await _setup(hass, entry)

    kept = _kept(entry)
    assert set(kept["child-a"]["days"]["2027-05-10"]) == {"dev-blue", "dev-green"}
    # A waiting child records nothing.
    assert "child-s" not in kept


async def test_values_only_grow(hass: HomeAssistant, zurich, family, freezer) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    other = ("com.example.read", "Reader", 3.0)
    _set(hass, ACCOUNT["dev-blue"], APP, other)
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    expected = {APP[0]: 12.5, other[0]: 3.0}
    assert _kept(entry)["child-a"]["days"]["2027-05-10"]["dev-blue"] == expected

    # A lower value, an empty list, unavailable, a missing attribute.
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 4.0))
    _set(hass, ACCOUNT["dev-blue"])
    _set(hass, ACCOUNT["dev-blue"], APP, state=STATE_UNAVAILABLE)
    hass.states.async_set(ACCOUNT["dev-blue"], "31", {})
    await hass.async_block_till_done()
    assert _kept(entry)["child-a"]["days"]["2027-05-10"]["dev-blue"] == expected

    # A higher value counts, and the newest name.
    _set(hass, ACCOUNT["dev-blue"], (APP[0], "Paint Studio 2", 20.04))
    await hass.async_block_till_done()
    kept = _kept(entry)["child-a"]
    assert kept["days"]["2027-05-10"]["dev-blue"][APP[0]] == 20.0
    assert kept["names"][APP[0]] == "Paint Studio 2"


async def test_always_allowed_are_a_union(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    family.always = {"dev-blue": {"com.example.call"}}
    _set(hass, ACCOUNT["dev-blue"], APP)
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    family.always = {"dev-blue": {"com.example.maps"}}
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 13.0))
    # Unknown leaves it as it is.
    family.always = {}
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 14.0))
    await hass.async_block_till_done()
    assert _kept(entry)["child-a"]["always"]["2027-05-10"] == [
        "com.example.call",
        "com.example.maps",
    ]


async def test_the_local_day_decides(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)

    freezer.move_to(_local("2027-05-10 23:59"))
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 40.0))
    # Still yesterday's value, reported after midnight: ignored.
    freezer.move_to(_local("2027-05-11 00:02"))
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 41.0))
    freezer.move_to(_local("2027-05-11 00:06"))
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 1.5))
    await hass.async_block_till_done()

    days = _kept(entry)["child-a"]["days"]
    assert days["2027-05-10"]["dev-blue"] == {APP[0]: 40.0}
    assert days["2027-05-11"]["dev-blue"] == {APP[0]: 1.5}


async def test_a_state_reported_yesterday_is_ignored(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 22:00"))
    _set(hass, ACCOUNT["dev-blue"], APP)
    freezer.move_to(_local("2027-05-11 09:00"))
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    async_fire_time_changed(hass, _local("2027-05-11 09:06"))
    await hass.async_block_till_done()
    assert _kept(entry) == {}


@pytest.mark.parametrize(
    ("moment", "day"),
    [
        # Summer time starts 2027-03-28 02:00 (UTC+1 -> UTC+2).
        ("2027-03-28 00:30", "2027-03-28"),
        ("2027-03-28 03:30", "2027-03-28"),
        ("2027-03-28 23:59", "2027-03-28"),
        # Summer time ends 2027-10-31 03:00 (UTC+2 -> UTC+1).
        ("2027-10-31 00:30", "2027-10-31"),
        ("2027-10-31 02:30", "2027-10-31"),
        ("2027-10-31 23:59", "2027-10-31"),
    ],
)
async def test_the_days_around_summer_time(
    hass: HomeAssistant, zurich, family, freezer, moment, day
) -> None:
    freezer.move_to(_local(moment))
    _set(hass, ACCOUNT["dev-blue"], APP)
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert list(_kept(entry)["child-a"]["days"]) == [day]


async def test_a_new_device_is_found_by_the_poll(
    hass: HomeAssistant, zurich, tablets, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    tablets.usage = {"dev-blue": {"dev-blue": ACCOUNT["dev-blue"]}}
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    _set(hass, ACCOUNT["dev-green"], APP)
    tablets.usage = {"dev-blue": dict(ACCOUNT)}
    freezer.tick(timedelta(minutes=5))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert set(_kept(entry)["child-a"]["days"]["2027-05-10"]) == {"dev-green"}
    # And its changes are heard from now on.
    _set(hass, ACCOUNT["dev-green"], (APP[0], APP[1], 30.0))
    await hass.async_block_till_done()
    assert _kept(entry)["child-a"]["days"]["2027-05-10"]["dev-green"][APP[0]] == 30.0


async def test_values_survive_unload_and_setup(
    hass: HomeAssistant, zurich, family, freezer, hass_storage
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    _set(hass, ACCOUNT["dev-blue"], APP)
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass_storage[STORAGE_KEY]["data"]["children"]["child-a"]["days"] == {
        "2027-05-10": {"dev-blue": {APP[0]: 12.5}}
    }

    hass.states.async_remove(ACCOUNT["dev-blue"])
    await _setup(hass, entry)
    assert _kept(entry)["child-a"]["days"]["2027-05-10"]["dev-blue"] == {APP[0]: 12.5}


async def test_a_tablets_integration_loaded_later_is_read_within_seconds(
    hass: HomeAssistant, zurich, tablets, freezer
) -> None:
    """Family Link loads after Lares: not 5 minutes without app times (#167)."""
    freezer.move_to(_local("2027-05-10 12:00"))
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert "child-a" not in _kept(entry)

    # Now its devices and entities are there, one after the other.
    tablets.usage = {"dev-blue": dict(ACCOUNT)}
    _set(hass, ACCOUNT["dev-blue"], APP)
    _set(hass, ACCOUNT["dev-green"], APP)
    # Not of the tablets' integration: no second look for it.
    hass.states.async_set("light.kitchen", "on")
    await hass.async_block_till_done()
    freezer.tick(timedelta(seconds=ADDED_SETTLE))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert set(_kept(entry)["child-a"]["days"]["2027-05-10"]) == {
        "dev-blue",
        "dev-green",
    }


async def test_an_unrelated_entity_does_not_make_it_look_again(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    recorder = entry.runtime_data.usage
    with patch.object(recorder, "_refresh") as refresh:
        hass.states.async_set("light.kitchen", "on")
        # A sensor it follows already is read by its own listener.
        _set(hass, ACCOUNT["dev-blue"], APP)
        await hass.async_block_till_done()
        freezer.tick(timedelta(seconds=ADDED_SETTLE))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()
    refresh.assert_not_called()
    assert _kept(entry)["child-a"]["days"]["2027-05-10"]["dev-blue"] == {APP[0]: 12.5}


async def test_unload_while_a_look_is_due_leaves_nothing_behind(
    hass: HomeAssistant, zurich, tablets, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    recorder = entry.runtime_data.usage
    tablets.usage = {"dev-blue": dict(ACCOUNT)}
    _set(hass, ACCOUNT["dev-blue"], APP)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    with patch.object(recorder, "_refresh") as refresh:
        freezer.tick(timedelta(seconds=ADDED_SETTLE))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()
        _set(hass, "sensor.other_time", APP)
        await hass.async_block_till_done()
    refresh.assert_not_called()


def _stored(children: Any) -> dict[str, Any]:
    return {"version": 1, "minor_version": 1, "key": STORAGE_KEY, "data": children}


async def test_removed_children_and_old_days_are_dropped(
    hass: HomeAssistant, zurich, family, freezer, hass_storage
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    hass_storage[STORAGE_KEY] = _stored(
        {
            "children": {
                "child-gone": {
                    "names": {APP[0]: APP[1]},
                    "days": {"2027-05-09": {"dev-blue": {APP[0]: 1.0}}},
                    "always": {},
                },
                "child-a": {
                    "names": {APP[0]: APP[1], "com.example.old": "Old"},
                    "days": {
                        # 800 days before 2027-05-10, and 799.
                        "2025-03-01": {"dev-blue": {"com.example.old": 5.0}},
                        "2025-03-02": {"dev-blue": {APP[0]: 2.0}},
                    },
                    "always": {"2025-03-01": ["com.example.call"]},
                },
                "child-s": {"names": {}, "days": {}, "always": {}},
            }
        }
    )
    entry = _entry(hass, ALEX, _child("child-s", "Sam", waiting=True))
    await _setup(hass, entry)

    kept = _kept(entry)
    assert set(kept) == {"child-a", "child-s"}
    assert kept["child-a"] == {
        "names": {APP[0]: APP[1]},
        "days": {"2025-03-02": {"dev-blue": {APP[0]: 2.0}}},
        "always": {},
    }
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert "child-gone" not in hass_storage[STORAGE_KEY]["data"]["children"]


async def test_removing_the_integration_removes_the_store(
    hass: HomeAssistant, zurich, family, freezer, hass_storage
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    _set(hass, ACCOUNT["dev-blue"], APP)
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert STORAGE_KEY in hass_storage

    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert STORAGE_KEY not in hass_storage


async def test_an_unreadable_store_records_nothing(
    hass: HomeAssistant, zurich, family, freezer, hass_storage, caplog
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    _set(hass, ACCOUNT["dev-blue"], APP)
    load = Store.async_load

    async def broken(self):
        if self.key == STORAGE_KEY:
            raise OSError("disk")
        return await load(self)

    entry = _entry(hass, ALEX)
    with patch.object(Store, "async_load", broken):
        await _setup(hass, entry)
    assert entry.runtime_data.usage.enabled is False
    _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], 20.0))
    freezer.tick(timedelta(minutes=20))
    async_fire_time_changed(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert STORAGE_KEY not in hass_storage
    assert "OSError" in caplog.text
    assert "disk" not in caplog.text


@pytest.mark.parametrize(
    "content",
    [
        [],
        {"children": []},
        {"children": {"child-a": {"names": {}, "days": {"today": {}}, "always": {}}}},
        {"children": {"child-a": {"names": {}, "days": {}}}},
        {
            "children": {
                "child-a": {
                    "names": {},
                    "days": {"2027-05-09": {"dev-blue": {APP[0]: "12"}}},
                    "always": {},
                }
            }
        },
    ],
)
async def test_content_of_the_wrong_shape_is_left_alone(
    hass: HomeAssistant, zurich, family, freezer, hass_storage, content
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    _set(hass, ACCOUNT["dev-blue"], APP)
    hass_storage[STORAGE_KEY] = _stored(content)
    before = json.dumps(hass_storage[STORAGE_KEY])
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert entry.runtime_data.usage.enabled is False
    freezer.tick(timedelta(minutes=20))
    async_fire_time_changed(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert json.dumps(hass_storage[STORAGE_KEY]) == before


async def test_a_change_every_minute_is_written_within_15_minutes(
    hass: HomeAssistant, zurich, family, freezer, hass_storage
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert STORAGE_KEY not in hass_storage

    for minute in range(1, 17):
        freezer.tick(timedelta(minutes=1))
        async_fire_time_changed(hass)
        _set(hass, ACCOUNT["dev-blue"], (APP[0], APP[1], float(minute)))
        await hass.async_block_till_done()
        if STORAGE_KEY in hass_storage:
            break
    # The first change came after one minute, the write 15 minutes later.
    assert minute == 16
    days = hass_storage[STORAGE_KEY]["data"]["children"]["child-a"]["days"]
    assert days["2027-05-10"]["dev-blue"][APP[0]] >= 15.0


async def test_without_family_link_and_without_a_tablet_nothing_is_stored(
    hass: HomeAssistant, zurich, freezer, hass_storage
) -> None:
    # No fake adapter: the real one, without HAFamilyLink.
    freezer.move_to(_local("2027-05-10 12:00"))
    entry = _entry(hass, ALEX, _child("child-m", "Mia"))
    await _setup(hass, entry)
    freezer.tick(timedelta(minutes=20))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert _kept(entry) == {}
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert STORAGE_KEY not in hass_storage


async def test_diagnostics_and_logs_name_nothing(
    hass: HomeAssistant, zurich, family, freezer, caplog
) -> None:
    caplog.set_level(logging.DEBUG, logger="custom_components.lares")
    freezer.move_to(_local("2027-05-10 12:00"))
    family.always = {"dev-blue": {"com.example.call"}}
    for entity_id in ALL.values():
        _set(hass, entity_id, APP)
    entry = _entry(hass, ALEX, SAM)
    await _setup(hass, entry)
    freezer.tick(timedelta(minutes=20))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    # Called directly: the frozen clock would outdate the token of a client.
    result = await async_get_config_entry_diagnostics(hass, entry)
    assert result["usage"] == {
        "recording": True,
        "children_recorded": 2,
        "days_recorded": 2,
    }
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()

    dumped = json.dumps(result)
    # Only what Lares logs: the test harness logs the stores it writes.
    logged = " ".join(
        f"{record.getMessage()} {record.args}"
        for record in caplog.records
        if record.name.startswith("custom_components.lares")
    )
    for secret in (APP[0], APP[1], "com.example.call", "dev-", "child-a", "child-s"):
        assert secret not in dumped
        assert secret not in logged


# -- the days the recorder still has ------------------------------------------


async def _past(hass, freezer, moment, *apps) -> None:
    from pytest_homeassistant_custom_component.components.recorder.common import (
        async_wait_recording_done,
    )

    freezer.move_to(_local(moment))
    _set(hass, ACCOUNT["dev-blue"], *apps)
    await async_wait_recording_done(hass)


async def test_the_recorders_past_days_are_taken_over_once(
    recorder_mock, hass: HomeAssistant, zurich, family, freezer
) -> None:
    other = ("com.example.read", "Reader", 3.0)
    await _past(hass, freezer, "2027-05-07 12:00", (APP[0], APP[1], 5.0))
    await _past(hass, freezer, "2027-05-07 18:00", (APP[0], APP[1], 9.0), other)
    await _past(hass, freezer, "2027-05-07 19:00", (APP[0], APP[1], 2.0))
    # Between 00:00 and 00:05 it may still be the day before's value.
    await _past(hass, freezer, "2027-05-08 00:02", (APP[0], APP[1], 99.0))
    await _past(hass, freezer, "2027-05-08 10:00", (APP[0], APP[1], 7.0))
    await _past(hass, freezer, "2027-05-09 10:00", (APP[0], APP[1], 1.5))
    freezer.move_to(_local("2027-05-10 12:00"))
    hass.states.async_remove(ACCOUNT["dev-blue"])
    family.always = {"dev-blue": {"com.example.call"}}
    family.usage = {"dev-blue": {"dev-blue": ACCOUNT["dev-blue"]}}

    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    await hass.async_block_till_done(wait_background_tasks=True)

    kept = _kept(entry)["child-a"]
    assert kept["days"]["2027-05-07"]["dev-blue"] == {APP[0]: 9.0, other[0]: 3.0}
    assert kept["days"]["2027-05-08"]["dev-blue"] == {APP[0]: 7.0}
    assert kept["days"]["2027-05-09"]["dev-blue"] == {APP[0]: 1.5}
    assert kept["always"]["2027-05-08"] == ["com.example.call"]
    assert kept["done"] == ["dev-blue"]

    # A second setup reads nothing again.
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    with patch(
        "homeassistant.components.recorder.history.get_significant_states"
    ) as read:
        await _setup(hass, entry)
        await hass.async_block_till_done(wait_background_tasks=True)
    read.assert_not_called()

    # A device that appears later is read once.
    family.usage = {
        "dev-blue": {"dev-blue": ACCOUNT["dev-blue"], "dev-green": "sensor.green"}
    }
    freezer.tick(timedelta(minutes=5))
    async_fire_time_changed(hass)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert _kept(entry)["child-a"]["done"] == ["dev-blue", "dev-green"]


async def test_without_the_recorder_nothing_is_read(
    hass: HomeAssistant, zurich, family, freezer
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    assert "recorder" not in hass.config.components
    entry = _entry(hass, ALEX)
    await _setup(hass, entry)
    assert "done" not in _kept(entry).get("child-a", {})


async def test_a_failing_read_marks_nothing_and_logs_no_app(
    recorder_mock, hass: HomeAssistant, zurich, family, freezer, caplog
) -> None:
    freezer.move_to(_local("2027-05-10 12:00"))
    _set(hass, ACCOUNT["dev-blue"], APP)
    entry = _entry(hass, ALEX)
    with patch(
        "homeassistant.components.recorder.history.get_significant_states",
        side_effect=OSError("disk"),
    ):
        await _setup(hass, entry)
        await hass.async_block_till_done(wait_background_tasks=True)
    assert "done" not in _kept(entry)["child-a"]
    # Only what Lares logs: the recorder logs its own queries.
    logged = " ".join(
        f"{record.getMessage()} {record.args}"
        for record in caplog.records
        if record.name.startswith("custom_components.lares")
    )
    assert "OSError" in logged
    for secret in (APP[0], APP[1], "dev-", "child-a", "disk"):
        assert secret not in logged

    # Tried again at the next setup.
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    await _setup(hass, entry)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert sorted(_kept(entry)["child-a"]["done"]) == sorted(ALL)
