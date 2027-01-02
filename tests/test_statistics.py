"""The screen time of the last seven days, from the recorder (ADR-0010)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest
from homeassistant.components.recorder.models import StatisticMeanType
from homeassistant.components.recorder.statistics import async_import_statistics
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)
from pytest_homeassistant_custom_component.components.recorder.common import (
    async_wait_recording_done,
)

from custom_components.lares.const import (
    CONF_PARENTS,
    CONF_TABLETS,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.tablets import TabletReading

from .conftest import Users

TZ = "Europe/Zurich"
BLUE = "sensor.blue_screen_time"
GREEN = "sensor.green_screen_time"
RED = "sensor.red_screen_time"
DAYS = [
    "2027-05-04",
    "2027-05-05",
    "2027-05-06",
    "2027-05-07",
    "2027-05-08",
    "2027-05-09",
    "2027-05-10",
]


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(request):
    """``recorder_mock`` must be set up before ``hass``, so it goes first."""
    if "recorder_mock" in request.fixturenames:
        request.getfixturevalue("recorder_mock")
    request.getfixturevalue("enable_custom_integrations")


def _at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=dt_util.get_default_time_zone())


def _child(child_id: str, name: str, user: MockUser | None, *devices: str):
    data: dict[str, Any] = {CONF_TABLETS: list(devices)}
    if user is not None:
        data[CONF_USER_ID] = user.id
    return ConfigSubentryData(
        data=data,
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
async def family(hass: HomeAssistant, users: Users, tablets, freezer):
    """Alex has blue and green, Sam has red, Mia nothing; it is the 10th."""
    await hass.config.async_set_time_zone(TZ)
    freezer.move_to(_at("2027-05-10 12:00"))
    for device, name, entity in (
        ("dev-blue", "Blue", BLUE),
        ("dev-green", "Green", GREEN),
        ("dev-red", "Red", RED),
    ):
        tablets.add(device, name)
        tablets.screen_entities[device] = entity
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id, users.kim.id]},
        subentries_data=[
            _child("alex", "Alex", users.alex, "dev-blue", "dev-green"),
            _child("sam", "Sam", users.sam, "dev-red"),
            _child("mia", "Mia", None),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


@pytest.fixture
def connect(hass: HomeAssistant, hass_ws_client):
    async def _connect(user: MockUser | None):
        if user is None:
            return await hass_ws_client(hass)
        refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
        return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))

    return _connect


async def _ask(client) -> dict[str, Any]:
    await client.send_json_auto_id({"type": "lares/screen_week"})
    return await client.receive_json()


async def _record(hass: HomeAssistant, entity_id: str, rows: dict[str, float]):
    """Hourly rows with a running sum, as the recorder compiles them."""
    async_import_statistics(
        hass,
        {
            "has_sum": True,
            "mean_type": StatisticMeanType.NONE,
            "name": None,
            "source": "recorder",
            "statistic_id": entity_id,
            "unit_class": "duration",
            "unit_of_measurement": "min",
        },
        [
            {"start": _at(start), "sum": total, "state": total}
            for start, total in rows.items()
        ],
    )
    await async_wait_recording_done(hass)


# The sum before the window is 0, so the first day's change is its own.
BLUE_ROWS = {
    "2027-05-03 20:00": 0.0,
    "2027-05-04 10:00": 30.0,
    "2027-05-05 10:00": 50.0,
    "2027-05-07 10:00": 60.0,
    "2027-05-10 08:00": 160.0,
}
GREEN_ROWS = {"2027-05-03 20:00": 0.0, "2027-05-07 11:00": 5.0}


async def test_two_devices_are_summed_and_a_day_without_rows_is_null(
    recorder_mock, hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    await _record(hass, BLUE, BLUE_ROWS)
    await _record(hass, GREEN, GREEN_ROWS)
    tablets.readings["dev-blue"] = TabletReading(screen_time_today=40)
    tablets.readings["dev-green"] = TabletReading(screen_time_today=7)

    answer = await _ask(await connect(users.robin))

    assert answer["success"]
    assert answer["result"]["days"] == DAYS
    alex = answer["result"]["children"][0]
    assert alex["child"] == "alex"
    # The 7th: 10 of blue and 5 of green; the 6th, 8th and 9th have no row.
    # Today is the live 40 + 7, not the 100 of the statistics.
    assert alex["minutes"] == [30, 20, None, 15, None, None, 47]


async def test_today_comes_from_the_statistics_when_a_device_does_not_know(
    recorder_mock, hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    await _record(hass, BLUE, BLUE_ROWS)
    tablets.readings["dev-blue"] = TabletReading(screen_time_today=40)

    answer = await _ask(await connect(users.robin))

    assert answer["result"]["children"][0]["minutes"][-1] == 100


async def test_a_negative_sum_is_zero_and_children_without_devices_are_left_out(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    await _record(
        hass,
        RED,
        {"2027-05-03 20:00": 0.0, "2027-05-08 10:00": 50.0, "2027-05-09 10:00": 40.0},
    )

    answer = await _ask(await connect(users.robin))

    assert [c["child"] for c in answer["result"]["children"]] == ["alex", "sam"]
    sam = answer["result"]["children"][1]["minutes"]
    assert sam[4:6] == [50, 0]


async def test_without_the_recorder_every_past_day_is_null(
    hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    assert "recorder" not in hass.config.components
    tablets.readings["dev-blue"] = TabletReading(screen_time_today=40)
    tablets.readings["dev-green"] = TabletReading(screen_time_today=7)

    answer = await _ask(await connect(users.robin))

    alex, sam = answer["result"]["children"]
    assert alex["minutes"] == [None] * 6 + [47]
    assert sam["minutes"] == [None] * 7


async def test_without_devices_there_is_nothing(
    hass: HomeAssistant, users: Users, tablets, connect
) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id]},
        subentries_data=[_child("mia", "Mia", None)],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    answer = await _ask(await connect(users.robin))

    assert answer["success"]
    assert answer["result"]["children"] == []
    assert len(answer["result"]["days"]) == 7


async def test_a_child_gets_only_its_own(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    answer = await _ask(await connect(users.sam))

    assert [c["child"] for c in answer["result"]["children"]] == ["sam"]


async def test_nobody_else_is_served(
    hass: HomeAssistant, users: Users, family, connect
) -> None:
    stranger = MockUser(name="Hallway").add_to_hass(hass)
    for user in (stranger, None):
        answer = await _ask(await connect(user))
        assert answer["error"]["code"] == "unauthorized"


async def test_without_a_loaded_entry(
    hass: HomeAssistant, users: Users, family, connect
) -> None:
    client = await connect(users.robin)
    assert await hass.config_entries.async_unload(family.entry_id)
    await hass.async_block_till_done()

    answer = await _ask(client)

    assert answer["error"]["code"] == "not_loaded"


async def test_the_past_does_not_reach_further_than_seven_days(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    await _record(hass, BLUE, {"2027-05-01 10:00": 10.0, "2027-05-03 10:00": 25.0})

    answer = await _ask(await connect(users.robin))

    assert answer["result"]["children"][0]["minutes"] == [None] * 7
