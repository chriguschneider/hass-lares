"""The screen time of the last seven days, from the recorder (ADR-0010)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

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
from custom_components.lares.statistics import hour_exists, window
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


# -- lares/statistics (#131) --------------------------------------------------

ZURICH = ZoneInfo(TZ)


def _when(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=ZURICH)


def _d(text: str) -> date:
    return date.fromisoformat(text)


# now, period, offset -> start, end, first and last column, rolling, now, before
WINDOWS = [
    # A Wednesday in May.
    ("2027-05-12 15:30", "day", 0, "2027-05-12", "2027-05-12", 0, 23, False, 15,
     ("2027-05-11", "2027-05-11")),
    ("2027-05-12 15:30", "day", -2, "2027-05-10", "2027-05-10", 0, 23, False, None,
     ("2027-05-09", "2027-05-09")),
    ("2027-05-12 15:30", "week", 0, "2027-05-10", "2027-05-16", "2027-05-10",
     "2027-05-16", False, 2, ("2027-05-03", "2027-05-05")),
    ("2027-05-12 15:30", "week", -1, "2027-05-03", "2027-05-09", "2027-05-03",
     "2027-05-09", False, None, ("2027-04-26", "2027-05-02")),
    ("2027-05-12 15:30", "month", 0, "2027-04-13", "2027-05-12", "2027-04-13",
     "2027-05-12", True, 29, ("2027-03-14", "2027-04-12")),
    ("2027-05-12 15:30", "month", -1, "2027-04-01", "2027-04-30", "2027-04-01",
     "2027-04-30", False, None, ("2027-03-01", "2027-03-31")),
    ("2027-05-12 15:30", "month", -2, "2027-03-01", "2027-03-31", "2027-03-01",
     "2027-03-31", False, None, ("2027-02-01", "2027-02-28")),
    ("2027-05-12 15:30", "year", 0, "2026-06-01", "2027-05-12", "2026-06-01",
     "2027-05-01", True, 11, ("2025-06-01", "2026-05-12")),
    ("2027-05-12 15:30", "year", -1, "2026-01-01", "2026-12-31", "2026-01-01",
     "2026-12-01", False, None, ("2025-01-01", "2025-12-31")),
    ("2027-05-12 15:30", "year", -2, "2025-01-01", "2025-12-31", "2025-01-01",
     "2025-12-01", False, None, ("2024-01-01", "2024-12-31")),
    # New Year's Day, a Friday.
    ("2027-01-01 09:00", "day", 0, "2027-01-01", "2027-01-01", 0, 23, False, 9,
     ("2026-12-31", "2026-12-31")),
    ("2027-01-01 09:00", "week", 0, "2026-12-28", "2027-01-03", "2026-12-28",
     "2027-01-03", False, 4, ("2026-12-21", "2026-12-25")),
    ("2027-01-01 09:00", "month", 0, "2026-12-03", "2027-01-01", "2026-12-03",
     "2027-01-01", True, 29, ("2026-11-03", "2026-12-02")),
    ("2027-01-01 09:00", "month", -1, "2026-12-01", "2026-12-31", "2026-12-01",
     "2026-12-31", False, None, ("2026-11-01", "2026-11-30")),
    ("2027-01-01 09:00", "year", 0, "2026-02-01", "2027-01-01", "2026-02-01",
     "2027-01-01", True, 11, ("2025-02-01", "2026-01-01")),
    ("2027-01-01 09:00", "year", -1, "2026-01-01", "2026-12-31", "2026-01-01",
     "2026-12-01", False, None, ("2025-01-01", "2025-12-31")),
    # The first of a month, just after midnight.
    ("2027-06-01 00:10", "month", 0, "2027-05-03", "2027-06-01", "2027-05-03",
     "2027-06-01", True, 29, ("2027-04-03", "2027-05-02")),
    ("2027-06-01 00:10", "month", -1, "2027-05-01", "2027-05-31", "2027-05-01",
     "2027-05-31", False, None, ("2027-04-01", "2027-04-30")),
    ("2027-06-01 00:10", "year", 0, "2026-07-01", "2027-06-01", "2026-07-01",
     "2027-06-01", True, 11, ("2025-07-01", "2026-06-01")),
    ("2027-06-01 00:10", "week", 0, "2027-05-31", "2027-06-06", "2027-05-31",
     "2027-06-06", False, 1, ("2027-05-24", "2027-05-25")),
    # The 29th of February compares with the 28th.
    ("2028-02-29 12:00", "year", 0, "2027-03-01", "2028-02-29", "2027-03-01",
     "2028-02-01", True, 11, ("2026-03-01", "2027-02-28")),
    # A Sunday: the whole week is compared.
    ("2027-05-16 20:00", "week", 0, "2027-05-10", "2027-05-16", "2027-05-10",
     "2027-05-16", False, 6, ("2027-05-03", "2027-05-09")),
]  # fmt: skip


def _column(value: Any) -> Any:
    return _d(value) if isinstance(value, str) else value


@pytest.mark.parametrize(
    ("now", "period", "offset", "start", "end", "first", "last", "rolling",
     "current", "before"),
    WINDOWS,
)  # fmt: skip
def test_the_window_of_a_period(
    now, period, offset, start, end, first, last, rolling, current, before
) -> None:
    win = window(period, offset, _when(now))

    assert (win.start, win.end) == (_d(start), _d(end))
    assert (win.columns[0], win.columns[-1]) == (_column(first), _column(last))
    assert win.rolling is rolling
    assert win.now == current
    assert win.before == (_d(before[0]), _d(before[1]))
    count = {"day": 24, "week": 7, "year": 12}.get(period)
    if count is None:
        assert len(win.columns) == (win.end - win.start).days + 1
    else:
        assert len(win.columns) == count


@pytest.mark.parametrize("day", ["2027-03-28", "2027-10-31"])
def test_a_day_of_summer_time_has_24_columns(day: str) -> None:
    assert window("day", -1, _when(f"{day} 00:00") + timedelta(days=1)).columns == (
        list(range(24))
    )


async def test_the_hour_skipped_by_summer_time_does_not_exist(
    hass: HomeAssistant,
) -> None:
    await hass.config.async_set_time_zone(TZ)

    assert [h for h in range(24) if not hour_exists(_d("2027-03-28"), h)] == [2]
    assert all(hour_exists(_d("2027-10-31"), h) for h in range(24))
    assert all(hour_exists(_d("2027-05-10"), h) for h in range(24))


async def _stats(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id({"type": "lares/statistics", **msg})
    return await client.receive_json()


async def _record_utc(hass: HomeAssistant, entity_id: str, rows: dict[str, float]):
    """Like ``_record``, the hours given in UTC."""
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
            {"start": datetime.fromisoformat(start).replace(tzinfo=UTC), "sum": total}
            for start, total in rows.items()
        ],
    )
    await async_wait_recording_done(hass)


# Long before every window that is compared, so it is only ever "back".
OLD = "2027-04-20 20:00"


async def test_a_week_back_with_two_devices(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    await _record(
        hass,
        BLUE,
        {
            OLD: 0.0,
            "2027-05-04 10:00": 30.0,
            "2027-05-05 10:00": 50.0,
            "2027-05-07 10:00": 60.0,
        },
    )
    await _record(hass, GREEN, {OLD: 0.0, "2027-05-07 11:00": 5.0})

    answer = await _stats(await connect(users.robin), period="week", offset=-1)

    assert answer["success"]
    result = answer["result"]
    assert result["columns"][0] == "2027-05-03"
    assert (result["start"], result["end"]) == ("2027-05-03", "2027-05-09")
    assert (result["rolling"], result["now"], result["back"]) == (False, None, True)
    alex = result["children"][0]
    assert alex["child"] == "alex"
    # A gap stays null; the 7th is 10 of blue and 5 of green.
    assert alex["minutes"] == [None, 30, 20, None, 15, None, None]
    # 65 minutes over three known days.
    assert alex["average"] == 22
    # The week before has no known day.
    assert alex["before"] is None
    assert alex["devices"] == [
        {"name": "Blue", "minutes": 60},
        {"name": "Green", "minutes": 5},
    ]
    heat = alex["heat"]
    assert len(heat) == 7 and all(len(row) == 24 for row in heat)
    assert heat[0] == [None] * 24
    assert heat[1][10] == 30 and heat[1][9] == 0
    assert heat[2][10] == 20
    assert (heat[4][10], heat[4][11]) == (10, 5)
    assert heat[3] == heat[5] == heat[6] == [None] * 24
    sam, mia = result["children"][1:]
    assert sam["minutes"] == [None] * 7 and sam["heat"][0] == [None] * 24
    assert mia == {
        "child": "mia",
        "minutes": [None] * 7,
        "always_allowed": [None] * 7,
        "average": None,
        "before": None,
        "devices": [],
        "heat": [[None] * 24] * 7,
        "apps": [],
        "apps_since": None,
        # Nothing is booked for her before today: last week is unknown.
        "nuces": {
            "received": 0,
            "taken": 0,
            "tablet": 0,
            "pocket_money": 0,
            "minutes_released": 0,
            "balance": None,
            "in": [None] * 7,
            "out": [None] * 7,
            "stand": [None] * 7,
        },
    }


async def test_this_week_is_compared_up_to_todays_weekday(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    # It is Monday the 10th: only Monday the 3rd counts before.
    await _record(
        hass,
        BLUE,
        {OLD: 0.0, "2027-05-03 10:00": 20.0, "2027-05-04 10:00": 50.0},
    )

    answer = await _stats(await connect(users.robin), period="week", offset=0)

    result = answer["result"]
    assert result["now"] == 0
    alex = result["children"][0]
    assert alex["minutes"] == [None] * 7
    assert alex["average"] is None
    assert alex["before"] == 20


async def test_today_by_the_hour(
    recorder_mock, hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    # It is 12:00: hours 8 and 9 are in the statistics, 12 is running.
    await _record(
        hass,
        BLUE,
        {"2027-05-08 20:00": 0.0, "2027-05-10 08:00": 10.0, "2027-05-10 09:00": 25.0},
    )
    tablets.readings["dev-blue"] = TabletReading(screen_time_today=40)
    tablets.readings["dev-green"] = TabletReading(screen_time_today=7)

    answer = await _stats(await connect(users.robin), period="day", offset=0)

    result = answer["result"]
    assert result["columns"] == list(range(24))
    assert (result["now"], result["back"]) == (12, True)
    alex = result["children"][0]
    # 47 live, less the 25 of the hours that are over.
    assert alex["minutes"] == [None] * 8 + [10, 15, None, None, 22] + [None] * 11
    assert alex["average"] == 47
    assert alex["before"] is None
    assert alex["devices"] == [
        {"name": "Blue", "minutes": 40},
        {"name": "Green", "minutes": 7},
    ]
    assert alex["heat"] == []


async def test_the_running_hour_is_never_below_zero(
    recorder_mock, hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    await _record(hass, RED, {"2027-05-08 20:00": 0.0, "2027-05-10 08:00": 30.0})
    tablets.readings["dev-red"] = TabletReading(screen_time_today=20)

    answer = await _stats(
        await connect(users.robin), period="day", offset=0, child="sam"
    )

    sam = answer["result"]["children"]
    assert [c["child"] for c in sam] == ["sam"]
    assert sam[0]["minutes"][8] == 30
    assert sam[0]["minutes"][12] == 0


async def test_a_day_back_is_compared_with_the_day_before(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    await _record(
        hass,
        BLUE,
        {OLD: 0.0, "2027-05-08 18:00": 12.0, "2027-05-09 07:00": 20.0},
    )

    answer = await _stats(await connect(users.robin), period="day", offset=-1)

    alex = answer["result"]["children"][0]
    assert answer["result"]["now"] is None
    assert alex["minutes"][7] == 8
    assert alex["average"] == 8
    assert alex["before"] == 12


async def test_a_day_when_summer_time_ends(
    recorder_mock, hass: HomeAssistant, users: Users, family, freezer, connect
) -> None:
    freezer.move_to(_at("2027-11-01 12:00"))
    # 00:00 and 01:00 UTC are both 02:00 in Zurich that night.
    await _record_utc(
        hass,
        BLUE,
        {
            "2027-10-30 18:00": 0.0,
            "2027-10-31 00:00": 10.0,
            "2027-10-31 01:00": 25.0,
            "2027-10-31 02:00": 30.0,
        },
    )

    answer = await _stats(await connect(users.robin), period="day", offset=-1)

    minutes = answer["result"]["children"][0]["minutes"]
    assert len(minutes) == 24
    assert minutes[:5] == [None, None, 25, 5, None]


async def test_a_day_when_summer_time_begins(
    recorder_mock, hass: HomeAssistant, users: Users, family, freezer, connect
) -> None:
    freezer.move_to(_at("2027-03-29 12:00"))
    # 00:00 UTC is 01:00 in Zurich, 01:00 UTC already 03:00.
    await _record_utc(
        hass,
        BLUE,
        {"2027-03-27 18:00": 0.0, "2027-03-28 00:00": 10.0, "2027-03-28 01:00": 18.0},
    )

    answer = await _stats(await connect(users.robin), period="day", offset=-1)

    minutes = answer["result"]["children"][0]["minutes"]
    assert len(minutes) == 24
    assert minutes[:5] == [None, 10, None, 8, None]


async def test_a_year_is_the_mean_per_known_day_of_each_month(
    recorder_mock, hass: HomeAssistant, users: Users, family, connect
) -> None:
    await _record(
        hass,
        BLUE,
        {
            "2026-05-20 20:00": 0.0,
            "2027-04-02 10:00": 10.0,
            "2027-04-03 10:00": 40.0,
            "2027-05-04 10:00": 50.0,
        },
    )

    answer = await _stats(await connect(users.robin), period="year", offset=0)

    result = answer["result"]
    assert result["columns"] == [f"2026-{m:02d}" for m in range(6, 13)] + [
        f"2027-{m:02d}" for m in range(1, 6)
    ]
    assert (result["start"], result["end"]) == ("2026-06-01", "2027-05-10")
    assert (result["rolling"], result["now"], result["back"]) == (True, 11, True)
    alex = result["children"][0]
    assert alex["minutes"] == [None] * 10 + [20, 10]
    assert alex["average"] == 17
    assert alex["before"] is None
    assert alex["devices"][0] == {"name": "Blue", "minutes": 50}
    # Friday the 2nd, Saturday the 3rd and Tuesday the 4th at 10.
    assert (alex["heat"][4][10], alex["heat"][5][10], alex["heat"][1][10]) == (
        10,
        30,
        10,
    )
    assert alex["heat"][1][11] == 0


async def test_today_counts_in_the_heat_only_for_hours_that_are_over(
    recorder_mock, hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    # Monday the 3rd and today, Monday the 10th, at 12:00.
    await _record(
        hass,
        BLUE,
        {
            # Before the last 30 days.
            "2027-04-01 20:00": 0.0,
            "2027-05-03 09:00": 20.0,
            "2027-05-03 14:00": 30.0,
            "2027-05-10 09:00": 70.0,
        },
    )
    tablets.readings["dev-blue"] = TabletReading(screen_time_today=55)
    tablets.readings["dev-green"] = TabletReading(screen_time_today=0)

    answer = await _stats(await connect(users.robin), period="month", offset=0)

    alex = answer["result"]["children"][0]
    # 20 and 40 at nine; at two o'clock only the 3rd counts.
    assert alex["heat"][0][9] == 30
    assert alex["heat"][0][14] == 10
    assert alex["minutes"][-1] == 55
    assert alex["minutes"][-8] == 30
    assert alex["average"] == round((30 + 55) / 2)


async def test_a_device_taken_away_no_longer_counts(
    recorder_mock, hass: HomeAssistant, users: Users, family, tablets, connect
) -> None:
    await _record(hass, BLUE, {OLD: 0.0, "2027-05-04 10:00": 30.0})
    await _record(hass, GREEN, {OLD: 0.0, "2027-05-04 11:00": 5.0})
    alex = next(s for s in family.subentries.values() if s.subentry_id == "alex")
    hass.config_entries.async_update_subentry(
        family, alex, data={**alex.data, CONF_TABLETS: ["dev-blue"]}
    )
    await hass.async_block_till_done()

    answer = await _stats(
        await connect(users.robin), period="week", offset=-1, child="alex"
    )

    child = answer["result"]["children"][0]
    assert child["minutes"][1] == 30
    assert child["devices"] == [{"name": "Blue", "minutes": 30}]
    assert child["heat"][1][11] == 0


async def test_without_the_recorder_everything_is_null(
    hass: HomeAssistant, users: Users, family, connect
) -> None:
    assert "recorder" not in hass.config.components

    for period, columns in (("day", 24), ("week", 7), ("month", 30), ("year", 12)):
        answer = await _stats(await connect(users.robin), period=period, offset=0)
        assert answer["success"]
        result = answer["result"]
        assert result["back"] is False
        for child in result["children"]:
            assert child["minutes"] == [None] * columns
            assert child["average"] is None
            assert child["before"] is None
            assert all(d["minutes"] is None for d in child["devices"])
            assert child["heat"] == ([] if period == "day" else [[None] * 24] * 7)
