"""The Family Link adapter reads tablets through the registries (ADR-0005).

No real account: devices and entities are put into the registries by hand,
with the keys and formats of docs/upstream.md, section *Which entity carries
which value*.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta
from pathlib import Path

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lares.tablets import (
    BEDTIME_UNKNOWN,
    LIMIT_NOT_SET,
    LIMIT_UNKNOWN,
    LOCK_NOT_CONFIRMED,
    LOCK_UNKNOWN,
    MAYBE_OPEN,
    NO_MORE_TIME,
    TABLET_LOCKED,
    TABLET_REFUSED,
    TIME_LEFT_UNKNOWN,
    UNKNOWN,
    UNLOCK_IN_BEDTIME,
    TabletError,
    family_link,
    get_adapter,
)
from custom_components.lares.tablets.family_link import (
    FAMILY_LINK_DOMAIN,
    FamilyLinkAdapter,
)


@pytest.fixture
def family_link_entry(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.LOADED)
    entry.add_to_hass(hass)
    return entry


def _device(hass: HomeAssistant, entry: MockConfigEntry, name: str, kind="tablet"):
    """A tablet (switch without key plus the bonus sensor), an account (keyed
    switches, no bonus sensor), or a bare device."""
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={(FAMILY_LINK_DOMAIN, name)},
        name=name,
    )
    if kind == "tablet":
        _entity(hass, entry, device, "switch", f"{name}-switch", None)
        _entity(hass, entry, device, "sensor", f"{name}-bonus", "device_active_bonus")
    elif kind == "account":
        for key in ("bedtime", "school_time", "daily_limit"):
            _entity(hass, entry, device, "switch", f"{name}-{key}", key)
    return device


def _sensor(hass, entry, device, key, state, attributes=None):
    entity = _entity(hass, entry, device, "sensor", f"{device.name}-{key}", key)
    hass.states.async_set(entity.entity_id, state, attributes or {})
    return entity


def _entity(hass, entry, device, domain, unique_id, translation_key):
    return er.async_get(hass).async_get_or_create(
        domain,
        FAMILY_LINK_DOMAIN,
        unique_id,
        config_entry=entry,
        device_id=device.id,
        translation_key=translation_key,
    )


def test_family_link_is_the_default(hass: HomeAssistant) -> None:
    assert isinstance(get_adapter(hass), FamilyLinkAdapter)


def test_without_the_integration_there_is_no_tablet(hass: HomeAssistant) -> None:
    adapter = FamilyLinkAdapter()
    assert not adapter.available(hass)
    assert adapter.tablets(hass) == []
    assert adapter.read(hass, "no-such-device") is UNKNOWN


def test_an_entry_not_loaded_offers_nothing(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(
        domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.SETUP_RETRY
    )
    entry.add_to_hass(hass)
    _device(hass, entry, "Blue tablet")
    adapter = FamilyLinkAdapter()
    assert not adapter.available(hass)
    assert adapter.tablets(hass) == []


def test_only_tablets_are_offered_not_accounts(
    hass: HomeAssistant, family_link_entry
) -> None:
    blue = _device(hass, family_link_entry, "Blue tablet")
    green = _device(hass, family_link_entry, "Green tablet")
    _device(hass, family_link_entry, "Account", kind="account")
    _device(hass, family_link_entry, "Bare", kind="bare")
    # A switch without a key alone is not a tablet: no bonus sensor.
    odd = _device(hass, family_link_entry, "Odd", kind="bare")
    _entity(hass, family_link_entry, odd, "switch", "odd-switch", None)
    dr.async_get(hass).async_update_device(green.id, name_by_user="Alex's tablet")

    adapter = FamilyLinkAdapter()
    assert adapter.available(hass)
    assert [(t.device_id, t.name) for t in adapter.tablets(hass)] == [
        (green.id, "Alex's tablet"),
        (blue.id, "Blue tablet"),
    ]


def test_the_name_of_a_tablet_is_the_one_of_the_device_page(
    hass: HomeAssistant, family_link_entry
) -> None:
    blue = _device(hass, family_link_entry, "Blue tablet")
    green = _device(hass, family_link_entry, "Green tablet")
    dr.async_get(hass).async_update_device(green.id, name_by_user="Alex's tablet")

    adapter = FamilyLinkAdapter()
    assert adapter.name(hass, blue.id) == "Blue tablet"
    assert adapter.name(hass, green.id) == "Alex's tablet"
    assert adapter.name(hass, "no-such-device") is None
    # Gone from the registry: no name, not an ID in its place.
    dr.async_get(hass).async_remove_device(blue.id)
    assert adapter.name(hass, blue.id) is None


MIN = {"unit_of_measurement": "min"}


def _switch(hass, entry, device, state="on", locked=None):
    entity = next(
        e
        for e in er.async_entries_for_device(er.async_get(hass), device.id)
        if e.domain == "switch" and e.translation_key is None
    )
    hass.states.async_set(entity.entity_id, state, {"locked": locked})
    return entity


async def test_a_bonus_is_running(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    bonus = er.async_entries_for_device(er.async_get(hass), device.id)
    bonus = next(e for e in bonus if e.translation_key == "device_active_bonus")
    hass.states.async_set(bonus.entity_id, "25", {**MIN, "bonus_granted_minutes": 30})
    reported = hass.states.get(bonus.entity_id).last_reported
    _sensor(hass, family_link_entry, device, "device_screen_time_remaining", "25", MIN)
    _sensor(hass, family_link_entry, device, "device_daily_screen_time", "95.4", MIN)
    _switch(hass, family_link_entry, device, state="on", locked=False)

    reading = FamilyLinkAdapter().read(hass, device.id)
    assert reading.time_left == 25
    assert reading.ends_at == reported + timedelta(minutes=25)
    assert reading.length == 30  # bonus_granted_minutes: the page's bar
    assert reading.screen_time_today == 95
    assert reading.locked is False


async def test_the_entities_read_are_the_ones_an_open_page_follows(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    keys = [
        "device_screen_time_remaining",
        "device_daily_screen_time",
        "device_next_restriction",
    ]
    sensors = {
        _sensor(hass, family_link_entry, device, key, "1").entity_id for key in keys
    }
    # Not read by ``read``: another sensor of Family Link, and a sensor of
    # another integration on the same device.
    _sensor(hass, family_link_entry, device, "device_battery", "50")
    other = er.async_get(hass).async_get_or_create(
        "sensor", "other", "blue-other", device_id=device.id
    )
    registry = er.async_entries_for_device(er.async_get(hass), device.id)
    own = {
        e.entity_id
        for e in registry
        if e.translation_key in (None, "device_active_bonus")
        and e.platform == FAMILY_LINK_DOMAIN
    }

    found = FamilyLinkAdapter().entities(hass, device.id)
    assert set(found) == sensors | own
    assert len(found) == 5
    assert other.entity_id not in found
    assert FamilyLinkAdapter().entities(hass, "no-such-device") == []


async def test_only_entities_of_family_link_are_its_own(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    own = _sensor(hass, family_link_entry, device, "device_daily_screen_time", "1")
    other = er.async_get(hass).async_get_or_create(
        "sensor", "other", "blue-other", device_id=device.id
    )
    adapter = FamilyLinkAdapter()
    assert adapter.owns(hass, own.entity_id)
    assert not adapter.owns(hass, other.entity_id)
    # Without a registry entry nothing says whose it is.
    assert not adapter.owns(hass, "sensor.nobody")


async def test_no_bonus_has_no_end(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    entities = er.async_entries_for_device(er.async_get(hass), device.id)
    bonus = next(e for e in entities if e.translation_key == "device_active_bonus")
    hass.states.async_set(bonus.entity_id, "0", MIN)
    _sensor(hass, family_link_entry, device, "device_screen_time_remaining", "40", MIN)

    reading = FamilyLinkAdapter().read(hass, device.id)
    assert reading.time_left == 40  # the rest of the daily limit
    assert reading.ends_at is None
    assert reading.length is None


async def test_a_bonus_without_its_length_has_no_length(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    entities = er.async_entries_for_device(er.async_get(hass), device.id)
    bonus = next(e for e in entities if e.translation_key == "device_active_bonus")
    hass.states.async_set(bonus.entity_id, "25", MIN)

    reading = FamilyLinkAdapter().read(hass, device.id)
    assert reading.ends_at is not None
    assert reading.length is None


async def test_no_daily_limit_and_no_bonus_is_unknown_not_zero(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _sensor(
        hass, family_link_entry, device, "device_screen_time_remaining", "unknown", MIN
    )
    assert FamilyLinkAdapter().read(hass, device.id).time_left is None


async def test_switch_off_is_not_locked(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _switch(hass, family_link_entry, device, state="off", locked=False)
    assert FamilyLinkAdapter().read(hass, device.id).locked is False


@pytest.mark.parametrize(("locked", "expected"), [(True, True), (None, None)])
async def test_locked_comes_from_the_attribute(
    hass: HomeAssistant, family_link_entry, locked, expected
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _switch(hass, family_link_entry, device, state="off", locked=locked)
    assert FamilyLinkAdapter().read(hass, device.id).locked is expected


def _restriction(hass, entry, device, **attributes):
    _sensor(
        hass,
        entry,
        device,
        "device_next_restriction",
        "Bedtime starts at some time",  # a sentence, never parsed
        {
            k: v.isoformat() if hasattr(v, "isoformat") else v
            for k, v in attributes.items()
        },
    )


async def test_bedtime_ahead(hass: HomeAssistant, family_link_entry) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    start = dt_util.utcnow() + timedelta(hours=2)
    _restriction(
        hass,
        family_link_entry,
        device,
        bedtime_active=False,
        bedtime_start=start,
        bedtime_end=start + timedelta(hours=10),
        next_scheduled_type="bedtime",
        next_scheduled_start=start + timedelta(days=1),
    )
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime == start


async def test_bedtime_running_or_passed_is_the_next_one(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    start = dt_util.utcnow() - timedelta(hours=1)
    tomorrow = start + timedelta(days=1)
    _restriction(
        hass,
        family_link_entry,
        device,
        bedtime_active=True,
        bedtime_start=start,
        bedtime_end=start + timedelta(hours=10),
        next_scheduled_type="bedtime",
        next_scheduled_start=tomorrow,
    )
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime == tomorrow


async def test_bedtime_passed_and_next_is_school_time(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    start = dt_util.utcnow() - timedelta(hours=12)
    _restriction(
        hass,
        family_link_entry,
        device,
        bedtime_active=False,
        bedtime_start=start,
        bedtime_end=start + timedelta(hours=10),
        next_scheduled_type="school_time",
        next_scheduled_start=start + timedelta(days=1),
    )
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime is None


async def test_no_bedtime_attributes_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _restriction(hass, family_link_entry, device, bedtime_active=False)
    assert FamilyLinkAdapter().read(hass, device.id).next_bedtime is None


async def test_a_renamed_entity_is_still_found(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    entity = _sensor(
        hass, family_link_entry, device, "device_screen_time_remaining", "12", MIN
    )
    er.async_get(hass).async_update_entity(entity.entity_id, new_entity_id="sensor.x")
    hass.states.async_set("sensor.x", "13", MIN)
    assert FamilyLinkAdapter().read(hass, device.id).time_left == 13


async def test_entities_of_other_platforms_are_ignored(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    other = er.async_get(hass).async_get_or_create(
        "sensor",
        "other",
        "x",
        config_entry=family_link_entry,
        device_id=device.id,
        translation_key="device_screen_time_remaining",
    )
    hass.states.async_set(other.entity_id, "5", MIN)
    assert FamilyLinkAdapter().read(hass, device.id).time_left is None


@pytest.mark.parametrize("state", [STATE_UNAVAILABLE, STATE_UNKNOWN, "soon"])
async def test_unavailable_values_are_unknown_never_zero(
    hass: HomeAssistant, family_link_entry, state
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    for key in (
        "device_active_bonus",
        "device_screen_time_remaining",
        "device_daily_screen_time",
    ):
        _sensor(hass, family_link_entry, device, key, state, MIN)

    assert FamilyLinkAdapter().read(hass, device.id) == UNKNOWN


async def test_the_last_value_is_the_newest_report_of_any_tablet(
    hass: HomeAssistant, family_link_entry
) -> None:
    adapter = FamilyLinkAdapter()
    assert adapter.last_value(hass) is None
    blue = _device(hass, family_link_entry, "Blue tablet")
    green = _device(hass, family_link_entry, "Green tablet")
    key = "device_screen_time_remaining"
    first = _sensor(hass, family_link_entry, blue, key, "20", MIN)
    assert adapter.last_value(hass) == hass.states.get(first.entity_id).last_reported
    second = _sensor(hass, family_link_entry, green, key, "9", MIN)
    assert adapter.last_value(hass) == hass.states.get(second.entity_id).last_reported


async def test_unavailable_states_are_no_value(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    key = "device_screen_time_remaining"
    _sensor(hass, family_link_entry, device, key, STATE_UNAVAILABLE)
    _sensor(hass, family_link_entry, device, "device_daily_screen_time", STATE_UNKNOWN)
    assert FamilyLinkAdapter().last_value(hass) is None


async def test_a_missing_unit_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _sensor(hass, family_link_entry, device, "device_screen_time_remaining", "20")
    assert FamilyLinkAdapter().read(hass, device.id).time_left is None


# -- adding time and stopping -------------------------------------------------


@dataclass
class Google:
    """The actions of HAFamilyLink, played by the test (docs/upstream.md).

    ``shows`` is the time left the tablet reports once a bonus was created:
    ``"bonus"`` for the minutes of the new bonus, a number for a fixed value
    (an older bonus that still runs), ``None`` for nothing new. ``delay``
    holds the new value back that many seconds, as Google does.
    """

    hass: HomeAssistant
    time_left: str
    bonus: str | None = None
    shows: str | int | None = "bonus"
    # False: reset_bonus is accepted, but the bonus sensor keeps its value.
    ends_bonus: bool = True
    delay: float = 0
    refuse: bool = False
    bonuses: list[dict] = field(default_factory=list)
    resets: list[dict] = field(default_factory=list)
    updates: list[dict] = field(default_factory=list)

    def set_time_left(self, value: str | int) -> None:
        self.hass.states.async_set(self.time_left, str(value), MIN)

    async def add_time_bonus(self, call: ServiceCall) -> None:
        if self.refuse:
            raise HomeAssistantError("Google said no")
        self.bonuses.append(dict(call.data))
        value = call.data["bonus_minutes"] if self.shows == "bonus" else self.shows
        if value is None:
            return
        if self.delay:
            self.hass.loop.call_later(self.delay, self.set_time_left, value)
        else:
            self.set_time_left(value)

    async def reset_bonus(self, call: ServiceCall) -> None:
        if self.refuse:
            raise HomeAssistantError("Google said no")
        self.resets.append(dict(call.data))
        if self.ends_bonus and self.bonus is not None:
            self.hass.states.async_set(self.bonus, "0", MIN)

    async def update_entity(self, call: ServiceCall) -> None:
        self.updates.append(dict(call.data))


@pytest.fixture
def fast(monkeypatch) -> None:
    """90 s of waiting become a fraction of a second."""
    monkeypatch.setattr(family_link, "WAIT_FOR_MORE_TIME", 0.2)
    monkeypatch.setattr(family_link, "WAIT_FOR_LOCK", 0.2)
    monkeypatch.setattr(family_link, "WAIT_FOR_STOP", 0.2)
    monkeypatch.setattr(family_link, "POLL_INTERVAL", 0.01)


def _google(hass, entry, device, time_left="20", register=True) -> Google:
    sensor = _sensor(
        hass, entry, device, "device_screen_time_remaining", time_left, MIN
    )
    bonus = next(
        e.entity_id
        for e in er.async_entries_for_device(er.async_get(hass), device.id)
        if e.translation_key == "device_active_bonus"
    )
    hass.states.async_set(bonus, "15", MIN)
    google = Google(hass, sensor.entity_id, bonus)
    if register:
        hass.services.async_register(
            FAMILY_LINK_DOMAIN, "add_time_bonus", google.add_time_bonus
        )
        hass.services.async_register(
            FAMILY_LINK_DOMAIN, "reset_bonus", google.reset_bonus
        )
    hass.services.async_register("homeassistant", "update_entity", google.update_entity)
    return google


def _switch_id(hass, device) -> str:
    return next(
        e.entity_id
        for e in er.async_entries_for_device(er.async_get(hass), device.id)
        if e.domain == "switch" and e.translation_key is None
    )


async def test_more_time_is_a_new_bonus_over_what_is_left(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="20")

    reading = await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert google.bonuses == [
        {"entity_id": _switch_id(hass, device), "bonus_minutes": 30}
    ]
    assert reading.time_left == 30
    # Never deleted on the way: that locks the tablet (ADR-0005).
    assert google.resets == []
    # Fresh values first (step 1).
    assert google.updates
    assert google.time_left in google.updates[0]["entity_id"]


async def test_more_time_that_arrives_late_still_counts(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="0")
    google.delay = 0.05

    reading = await FamilyLinkAdapter().async_add_time(hass, device.id, 5)

    assert reading.time_left == 5
    assert google.resets == []
    assert len(google.updates) > 2  # asked again while waiting


async def test_unknown_time_left_gives_nothing(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left=STATE_UNKNOWN)

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert err.value.reason == TIME_LEFT_UNKNOWN
    assert google.bonuses == []
    assert google.resets == []


def _limit(hass, google, enabled, minutes=0, state="0") -> None:
    hass.states.async_set(
        google.time_left,
        state,
        {**MIN, "daily_limit_enabled": enabled, "daily_limit_minutes": minutes},
    )


async def test_no_limit_a_running_bonus_is_the_time_left(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="0")
    _limit(hass, google, False)
    hass.states.async_set(google.bonus, "40", MIN)

    assert FamilyLinkAdapter().read(hass, device.id).time_left == 40

    # The new bonus shows on the bonus sensor, the time left stays 0.
    async def add(call: ServiceCall) -> None:
        google.bonuses.append(dict(call.data))
        hass.states.async_set(google.bonus, str(call.data["bonus_minutes"]), MIN)

    hass.services.async_remove(FAMILY_LINK_DOMAIN, "add_time_bonus")
    hass.services.async_register(FAMILY_LINK_DOMAIN, "add_time_bonus", add)

    reading = await FamilyLinkAdapter().async_add_time(hass, device.id, 5)

    assert [b["bonus_minutes"] for b in google.bonuses] == [45]
    assert reading.time_left == 45
    assert google.resets == []


async def test_no_limit_and_no_bonus_stays_unknown_and_refused(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left=STATE_UNKNOWN)
    _limit(hass, google, False, state=STATE_UNKNOWN)
    hass.states.async_set(google.bonus, "0", MIN)

    assert FamilyLinkAdapter().read(hass, device.id).time_left is None
    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert err.value.reason == TIME_LEFT_UNKNOWN
    assert google.bonuses == []


async def test_no_limit_bonus_only_counts_when_time_left_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left=STATE_UNKNOWN)
    _limit(hass, google, False, state=STATE_UNKNOWN)
    hass.states.async_set(google.bonus, "12", MIN)
    assert FamilyLinkAdapter().read(hass, device.id).time_left == 12

    # The larger of the two when both are known.
    _limit(hass, google, False, state="30")
    assert FamilyLinkAdapter().read(hass, device.id).time_left == 30


@pytest.mark.parametrize(
    ("minutes", "time_left", "bonus", "expected"),
    [
        (0, "0", "0", 0),
        (0, "0", "15", 0),
        (0, "15", "15", 15),
        (60, "20", "0", 20),
        (60, "20", "15", 20),
        (60, "0", "15", 0),
    ],
)
async def test_a_limit_leaves_the_values_as_they_are(
    hass: HomeAssistant, family_link_entry, minutes, time_left, bonus, expected
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device)
    _limit(hass, google, True, minutes, state=time_left)
    hass.states.async_set(google.bonus, bonus, MIN)

    assert FamilyLinkAdapter().read(hass, device.id).time_left == expected


async def test_a_refusal_by_google_is_said(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device)
    google.refuse = True

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert err.value.reason == TABLET_REFUSED
    assert google.resets == []


async def test_without_the_integration_adding_time_is_refused(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _google(hass, family_link_entry, device, register=False)

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)
    assert err.value.reason == TABLET_REFUSED


@pytest.mark.parametrize(
    "shows",
    [
        None,  # nothing new within the wait
        20,  # the old bonus still runs: "some time is left" proves nothing
        18,  # and counts down meanwhile
    ],
)
async def test_no_more_time_than_before_is_no_success(
    hass: HomeAssistant, family_link_entry, fast, shows
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="20")
    google.shows = shows

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert err.value.reason == NO_MORE_TIME
    assert len(google.bonuses) == 1
    assert google.resets == []


async def test_any_error_of_google_is_a_refusal(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device)

    async def broken(call: ServiceCall) -> None:
        raise ValueError("not what the client expected")

    hass.services.async_register(FAMILY_LINK_DOMAIN, "add_time_bonus", broken)
    hass.services.async_register(FAMILY_LINK_DOMAIN, "reset_bonus", broken)

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)
    assert err.value.reason == TABLET_REFUSED
    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_stop(hass, device.id)
    assert err.value.reason == TABLET_REFUSED
    assert google.resets == []


async def test_a_broken_refresh_does_not_stop_a_release(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="20")

    async def broken(call: ServiceCall) -> None:
        raise ValueError("not what the client expected")

    hass.services.async_register("homeassistant", "update_entity", broken)

    reading = await FamilyLinkAdapter().async_add_time(hass, device.id, 10)
    assert reading.time_left == 30
    assert len(google.bonuses) == 1


async def test_a_locked_tablet_gets_no_time(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="20")
    _switch(hass, family_link_entry, device, state="off", locked=True)

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert err.value.reason == TABLET_LOCKED
    assert google.bonuses == []
    assert google.resets == []


@pytest.mark.parametrize("locked", [False, None])
async def test_a_tablet_not_known_to_be_locked_gets_time(
    hass: HomeAssistant, family_link_entry, fast, locked
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device, time_left="20")
    _switch(hass, family_link_entry, device, locked=locked)

    reading = await FamilyLinkAdapter().async_add_time(hass, device.id, 10)

    assert reading.time_left == 30
    assert len(google.bonuses) == 1


def test_waits_the_full_90_seconds() -> None:
    assert family_link.WAIT_FOR_MORE_TIME == 90  # ADR-0005, step 3


async def test_stop_ends_every_bonus(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device)

    assert await FamilyLinkAdapter().async_stop(hass, device.id) is True

    assert google.resets == [{"entity_id": _switch_id(hass, device)}]
    assert google.bonuses == []
    # Fresh values after the reset: the page must not show the old bonus.
    assert google.updates


@pytest.mark.parametrize("bonus_after", ["15", STATE_UNKNOWN, STATE_UNAVAILABLE])
async def test_a_stop_not_seen_is_not_claimed(
    hass: HomeAssistant, family_link_entry, fast, bonus_after
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device)
    google.ends_bonus = False
    hass.states.async_set(google.bonus, bonus_after, MIN)

    # Accepted, so no error; but unknown is not 0, and 15 is not stopped.
    assert await FamilyLinkAdapter().async_stop(hass, device.id) is False
    assert len(google.resets) == 1
    assert len(google.updates) > 1  # asked again while waiting


def test_a_stop_waits_a_short_while_only() -> None:
    # A change takes 5 to 25 s to show (docs/upstream.md).
    assert 25 <= family_link.WAIT_FOR_STOP < family_link.WAIT_FOR_MORE_TIME


async def test_a_refused_stop_is_said(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google = _google(hass, family_link_entry, device)
    google.refuse = True

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_stop(hass, device.id)
    assert err.value.reason == TABLET_REFUSED


async def test_a_tablet_that_is_gone_is_refused(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_stop(hass, "no-such-device")
    assert err.value.reason == TABLET_REFUSED


# -- locking ------------------------------------------------------------------


@dataclass
class Switch:
    """The switch of a tablet, played by the test (docs/upstream.md): off
    locks, on unlocks, and the attribute ``locked`` says which it is.

    ``confirm`` False reports nothing new; ``refuse`` raises."""

    hass: HomeAssistant
    entity_id: str
    confirm: bool = True
    refuse: bool = False
    calls: list[tuple[str, dict]] = field(default_factory=list)

    async def turn_off(self, call: ServiceCall) -> None:
        self._call("turn_off", call, "off", True)

    async def turn_on(self, call: ServiceCall) -> None:
        self._call("turn_on", call, "on", False)

    def _call(self, service, call, state, locked) -> None:
        if self.refuse:
            raise HomeAssistantError("Google said no")
        self.calls.append((service, dict(call.data)))
        if self.confirm:
            self.hass.states.async_set(self.entity_id, state, {"locked": locked})


def _lockable(hass, entry, device, state, locked) -> tuple[Google, Switch]:
    google = _google(hass, entry, device)
    switch = Switch(hass, _switch(hass, entry, device, state, locked).entity_id)
    hass.services.async_register("switch", "turn_off", switch.turn_off)
    hass.services.async_register("switch", "turn_on", switch.turn_on)
    return google, switch


async def test_lock_turns_the_switch_off_and_waits_for_locked(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google, switch = _lockable(hass, family_link_entry, device, "on", False)

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, True)

    assert reading.locked is True
    assert switch.calls == [("turn_off", {"entity_id": switch.entity_id})]
    # No bonus is touched, and fresh values were asked for the switch too.
    assert google.bonuses == []
    assert google.resets == []
    assert switch.entity_id in google.updates[0]["entity_id"]


async def test_unlock_turns_the_switch_on(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google, switch = _lockable(hass, family_link_entry, device, "off", True)
    # Without a daily limit there is nothing to put back.
    hass.states.async_set(google.time_left, "20", {**MIN, "daily_limit_enabled": False})

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert reading.locked is False
    assert switch.calls == [("turn_on", {"entity_id": switch.entity_id})]
    assert google.bonuses == []
    assert google.resets == []


async def test_a_switch_off_without_a_lock_is_not_unlocked(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    # Off because the time is used up or in bedtime (upstream.md): turning it
    # on would unlock a tablet that was never locked.
    device = _device(hass, family_link_entry, "Blue tablet")
    _, switch = _lockable(hass, family_link_entry, device, "off", False)

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, False)
    assert reading.locked is False
    assert switch.calls == []

    # And locking it really locks it, although the switch is off already.
    await FamilyLinkAdapter().async_set_locked(hass, device.id, True)
    assert switch.calls == [("turn_off", {"entity_id": switch.entity_id})]


async def test_locking_a_locked_tablet_sends_nothing(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, switch = _lockable(hass, family_link_entry, device, "off", True)

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, True)
    assert reading.locked is True
    assert switch.calls == []


@pytest.mark.parametrize("locked", [True, False])
async def test_an_unknown_lock_state_sends_nothing(
    hass: HomeAssistant, family_link_entry, fast, locked
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, switch = _lockable(hass, family_link_entry, device, "off", None)

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, locked)
    assert err.value.reason == LOCK_UNKNOWN
    assert switch.calls == []


async def test_a_lock_not_reported_in_time_is_not_confirmed(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google, switch = _lockable(hass, family_link_entry, device, "on", False)
    switch.confirm = False

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, True)
    assert err.value.reason == LOCK_NOT_CONFIRMED
    assert len(switch.calls) == 1
    assert len(google.updates) > 2  # asked again while waiting


async def test_a_refused_lock_is_said(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, switch = _lockable(hass, family_link_entry, device, "on", False)
    switch.refuse = True

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, True)
    assert err.value.reason == TABLET_REFUSED


def test_waits_90_seconds_for_a_lock() -> None:
    assert family_link.WAIT_FOR_LOCK == 90


# -- unlocking puts the daily limit back -------------------------------------


@dataclass
class Tablet:
    """Switch, time left and set_daily_limit of one tablet, played by the
    test as measured (docs/upstream.md, "Measured on a real tablet"): the
    unlock lifts the daily limit, set_daily_limit puts it on again.

    Every call goes into ``calls`` in order. ``limit`` False refuses
    set_daily_limit with an error, None accepts it but nothing shows.
    ``unlock`` False refuses turn_on, None accepts it but nothing shows."""

    hass: HomeAssistant
    switch: str
    time_left: str
    limit: bool | None = True
    relock: bool = True
    unlock: bool | None = True
    calls: list[tuple[str, dict]] = field(default_factory=list)

    def _limit_enabled(self, enabled: bool) -> None:
        state = self.hass.states.get(self.time_left)
        self.hass.states.async_set(
            self.time_left,
            state.state,
            {**state.attributes, "daily_limit_enabled": enabled},
        )

    async def turn_on(self, call: ServiceCall) -> None:
        if self.unlock is False:
            raise HomeAssistantError("Google said no")
        self.calls.append(("turn_on", dict(call.data)))
        if self.unlock:
            self.hass.states.async_set(self.switch, "on", {"locked": False})
            self._limit_enabled(False)

    async def turn_off(self, call: ServiceCall) -> None:
        self.calls.append(("turn_off", dict(call.data)))
        if not self.relock:
            raise HomeAssistantError("Google said no")
        self.hass.states.async_set(self.switch, "off", {"locked": True})

    async def set_daily_limit(self, call: ServiceCall) -> None:
        self.calls.append(("set_daily_limit", dict(call.data)))
        if self.limit is False:
            raise ValueError("not what the client expected")
        if self.limit:
            self._limit_enabled(True)


def _unlockable(
    hass, entry, device, *, enabled=True, minutes=0, bedtime=False, time_left="0"
) -> tuple[Google, Tablet]:
    google = _google(hass, entry, device, time_left=time_left)
    limit = {"daily_limit_enabled": enabled, "daily_limit_minutes": minutes}
    limit = {key: value for key, value in limit.items() if value is not None}
    hass.states.async_set(google.time_left, time_left, {**MIN, **limit})
    # "missing": a tablet without the sensor device_next_restriction.
    if bedtime != "missing":
        _restriction(hass, entry, device, bedtime_active=bedtime)
    switch = _switch(hass, entry, device, "off", True).entity_id
    tablet = Tablet(hass, switch, google.time_left)
    hass.services.async_register("switch", "turn_on", tablet.turn_on)
    hass.services.async_register("switch", "turn_off", tablet.turn_off)
    hass.services.async_register(
        FAMILY_LINK_DOMAIN, "set_daily_limit", tablet.set_daily_limit
    )
    return google, tablet


@pytest.mark.parametrize("minutes", [0, 45])
async def test_unlock_sets_the_same_limit_again_after_the_unlock(
    hass: HomeAssistant, family_link_entry, fast, minutes
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    google, tablet = _unlockable(hass, family_link_entry, device, minutes=minutes)

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert reading.locked is False
    # After the unlock, never before, with the switch and no day.
    assert tablet.calls == [
        ("turn_on", {"entity_id": tablet.switch}),
        ("set_daily_limit", {"entity_id": tablet.switch, "daily_minutes": minutes}),
    ]
    assert hass.states.get(tablet.time_left).attributes["daily_limit_enabled"] is True
    # Fresh values first, including bedtime.
    restriction = _entity(
        hass,
        family_link_entry,
        device,
        "sensor",
        "Blue tablet-device_next_restriction",
        "device_next_restriction",
    ).entity_id
    assert restriction in google.updates[0]["entity_id"]
    assert google.bonuses == []
    assert google.resets == []


async def test_unlock_without_a_limit_sets_none(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(
        hass, family_link_entry, device, enabled=False, minutes=None
    )

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert reading.locked is False
    assert tablet.calls == [("turn_on", {"entity_id": tablet.switch})]


@pytest.mark.parametrize(
    ("enabled", "minutes"),
    [
        (None, None),  # no attribute at all
        ("yes", 30),  # not a bool
        (True, None),  # on, but how long is not said
        (True, -5),
        (True, 12.5),
        (True, True),
        (True, "30"),
    ],
)
async def test_an_unknown_limit_refuses_the_unlock(
    hass: HomeAssistant, family_link_entry, fast, enabled, minutes
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(
        hass, family_link_entry, device, enabled=enabled, minutes=minutes
    )

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == LIMIT_UNKNOWN
    assert tablet.calls == []


async def test_an_unavailable_time_left_refuses_the_unlock(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device)
    hass.states.async_set(
        tablet.time_left,
        STATE_UNAVAILABLE,
        {"daily_limit_enabled": True, "daily_limit_minutes": 0},
    )

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)
    assert err.value.reason == LIMIT_UNKNOWN
    assert tablet.calls == []


async def test_a_limit_is_read_while_the_time_left_is_unknown(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    # The state is unknown without time of the limit left; the attributes
    # still tell (docs/upstream.md).
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(
        hass, family_link_entry, device, minutes=30, time_left=STATE_UNKNOWN
    )

    await FamilyLinkAdapter().async_set_locked(hass, device.id, False)
    assert tablet.calls[-1] == (
        "set_daily_limit",
        {"entity_id": tablet.switch, "daily_minutes": 30},
    )


async def test_no_unlock_during_bedtime(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device, bedtime=True)

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == UNLOCK_IN_BEDTIME
    assert tablet.calls == []


def _restriction_id(hass, entry, device) -> str:
    return _entity(
        hass,
        entry,
        device,
        "sensor",
        "Blue tablet-device_next_restriction",
        "device_next_restriction",
    ).entity_id


@pytest.mark.parametrize(
    ("state", "attributes"),
    [
        (STATE_UNAVAILABLE, {"bedtime_active": False}),
        (STATE_UNAVAILABLE, {}),
        ("Bedtime starts at some time", {}),  # without the attribute
        ("Bedtime starts at some time", {"bedtime_active": None}),
        ("Bedtime starts at some time", {"bedtime_active": "false"}),
    ],
)
async def test_an_unknown_bedtime_refuses_the_unlock(
    hass: HomeAssistant, family_link_entry, fast, state, attributes
) -> None:
    # Checked as strictly as the daily limit (#71): during bedtime an unlock
    # was never measured.
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device)
    hass.states.async_set(
        _restriction_id(hass, family_link_entry, device), state, attributes
    )

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == BEDTIME_UNKNOWN
    assert tablet.calls == []


async def test_a_tablet_without_the_bedtime_sensor_unlocks_as_before(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(
        hass, family_link_entry, device, enabled=False, minutes=None, bedtime="missing"
    )

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert reading.locked is False
    assert tablet.calls == [("turn_on", {"entity_id": tablet.switch})]


async def test_locking_during_bedtime_still_works(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device, bedtime=True)
    hass.states.async_set(tablet.switch, "on", {"locked": False})

    reading = await FamilyLinkAdapter().async_set_locked(hass, device.id, True)
    assert reading.locked is True
    assert tablet.calls == [("turn_off", {"entity_id": tablet.switch})]


@pytest.mark.parametrize("limit", [False, None])  # raises, or never shows
async def test_a_limit_not_set_again_locks_again(
    hass: HomeAssistant, family_link_entry, fast, limit
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device, minutes=20)
    tablet.limit = limit

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == LIMIT_NOT_SET
    assert [name for name, _ in tablet.calls] == [
        "turn_on",
        "set_daily_limit",
        "turn_off",
    ]
    assert hass.states.get(tablet.switch).attributes["locked"] is True


async def test_a_failed_lock_again_says_the_tablet_may_be_open(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device)
    tablet.limit = False
    tablet.relock = False

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == MAYBE_OPEN
    assert [name for name, _ in tablet.calls] == [
        "turn_on",
        "set_daily_limit",
        "turn_off",
    ]


async def test_an_unlock_not_confirmed_still_sets_the_limit(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    # Google may carry the unlock out after the 90 s; without the limit the
    # tablet would then stand open (#55).
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device, minutes=20)
    tablet.unlock = None

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == LOCK_NOT_CONFIRMED
    assert tablet.calls == [
        ("turn_on", {"entity_id": tablet.switch}),
        ("set_daily_limit", {"entity_id": tablet.switch, "daily_minutes": 20}),
    ]


async def test_an_unlock_not_confirmed_without_a_limit_sets_none(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(
        hass, family_link_entry, device, enabled=False, minutes=None
    )
    tablet.unlock = None

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == LOCK_NOT_CONFIRMED
    assert tablet.calls == [("turn_on", {"entity_id": tablet.switch})]


@pytest.mark.parametrize(
    ("relock", "reason"), [(True, LIMIT_NOT_SET), (False, MAYBE_OPEN)]
)
async def test_an_unlock_not_confirmed_and_a_refused_limit_locks_again(
    hass: HomeAssistant, family_link_entry, fast, relock, reason
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device, minutes=20)
    tablet.unlock = None
    tablet.limit = False
    tablet.relock = relock

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == reason
    assert [name for name, _ in tablet.calls] == [
        "turn_on",
        "set_daily_limit",
        "turn_off",
    ]
    assert hass.states.get(tablet.switch).attributes["locked"] is True


async def test_a_refused_unlock_sends_nothing_more(
    hass: HomeAssistant, family_link_entry, fast
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    _, tablet = _unlockable(hass, family_link_entry, device, minutes=20)
    tablet.unlock = False

    with pytest.raises(TabletError) as err:
        await FamilyLinkAdapter().async_set_locked(hass, device.id, False)

    assert err.value.reason == TABLET_REFUSED
    assert tablet.calls == []


# -- app times per device (ADR-0010; docs/upstream.md, "Screen time and apps
# of one device") -----------------------------------------------------------


def _below(hass, entry, name, account):
    """A tablet of the account ``account``, with its screen time sensor."""
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={(FAMILY_LINK_DOMAIN, name)},
        name=name,
        via_device_id=account.id,
    )
    _entity(hass, entry, device, "switch", f"{name}-switch", None)
    sensor = _sensor(hass, entry, device, "device_daily_screen_time", "30")
    return device, sensor


def test_usage_devices_are_those_of_the_account(
    hass: HomeAssistant, family_link_entry
) -> None:
    account = _device(hass, family_link_entry, "Account of Alex", kind="account")
    blue, blue_sensor = _below(hass, family_link_entry, "Blue tablet", account)
    green, green_sensor = _below(hass, family_link_entry, "Green phone", account)
    # A device of the account without the sensor is not recorded.
    bare = dr.async_get(hass).async_get_or_create(
        config_entry_id=family_link_entry.entry_id,
        identifiers={(FAMILY_LINK_DOMAIN, "Watch")},
        name="Watch",
        via_device_id=account.id,
    )
    other_account = _device(hass, family_link_entry, "Account of Sam", "account")
    _below(hass, family_link_entry, "Red tablet", other_account)

    found = FamilyLinkAdapter().usage_devices(hass, blue.id)
    assert found == {
        blue.id: blue_sensor.entity_id,
        green.id: green_sensor.entity_id,
    }
    assert bare.id not in found


def test_usage_devices_without_an_account_is_the_device_itself(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    sensor = _sensor(hass, family_link_entry, device, "device_daily_screen_time", "3")
    _device(hass, family_link_entry, "Green phone")
    adapter = FamilyLinkAdapter()
    assert adapter.usage_devices(hass, device.id) == {device.id: sensor.entity_id}
    assert adapter.usage_devices(hass, "gone") == {}


def test_usage_devices_span_entries_and_leave_other_accounts_out(
    hass: HomeAssistant, family_link_entry
) -> None:
    second = MockConfigEntry(domain=FAMILY_LINK_DOMAIN, state=ConfigEntryState.LOADED)
    second.add_to_hass(hass)
    account = _device(hass, family_link_entry, "Account of Alex", kind="account")
    blue, blue_sensor = _below(hass, family_link_entry, "Blue tablet", account)
    green, green_sensor = _below(hass, second, "Green phone", account)
    other = _device(hass, second, "Account of Sam", "account")
    _below(hass, second, "Red tablet", other)

    found = FamilyLinkAdapter().usage_devices(hass, blue.id)
    assert found == {
        blue.id: blue_sensor.entity_id,
        green.id: green_sensor.entity_id,
    }


def test_nothing_reads_the_device_registry_as_a_mapping() -> None:
    root = Path(__file__).parent.parent / "custom_components" / "lares"
    for path in root.rglob("*.py"):
        text = path.read_text()
        for bad in (".devices.values()", ".devices[", ".devices.items()"):
            assert bad not in text, f"{path.name} uses {bad}"


def test_screen_time_entity_is_the_sensor_of_that_device_alone(
    hass: HomeAssistant, family_link_entry
) -> None:
    blue = _device(hass, family_link_entry, "Blue tablet")
    sensor = _sensor(hass, family_link_entry, blue, "device_daily_screen_time", "3")
    green = _device(hass, family_link_entry, "Green phone")
    adapter = FamilyLinkAdapter()
    assert adapter.screen_time_entity(hass, blue.id) == sensor.entity_id
    assert adapter.screen_time_entity(hass, green.id) is None
    assert adapter.screen_time_entity(hass, "gone") is None


def _screen(hass, state, **attributes):
    hass.states.async_set("sensor.blue_screen_time", state, attributes)
    return hass.states.get("sensor.blue_screen_time")


def test_device_apps_read_the_attribute(hass: HomeAssistant) -> None:
    state = _screen(
        hass,
        "30",
        apps=[
            {"name": "Paint Studio", "package": "com.example.paint", "minutes": 12.46},
            {"name": "com.example.read", "package": "com.example.read", "minutes": 3},
            # Without a name the package stands for it.
            {"package": "com.example.calc", "minutes": 1.0},
            {"name": "Unused", "package": "com.example.unused", "minutes": 0},
            {"name": "Bad", "package": "com.example.bad", "minutes": "4"},
            {"name": "No package", "minutes": 4},
            {"name": "Odd", "package": "com.example.odd", "minutes": True},
            "not an app",
        ],
    )
    apps = FamilyLinkAdapter().device_apps(hass, state)
    assert [(a.package, a.name, a.minutes) for a in apps] == [
        ("com.example.paint", "Paint Studio", 12.5),
        ("com.example.read", "com.example.read", 3.0),
        ("com.example.calc", "com.example.calc", 1.0),
    ]


@pytest.mark.parametrize(
    ("state", "attributes"),
    [
        (STATE_UNKNOWN, {"apps": []}),
        (STATE_UNAVAILABLE, {"apps": []}),
        ("30", {}),
        ("30", {"apps": "com.example.paint"}),
    ],
)
def test_device_apps_unknown(hass: HomeAssistant, state, attributes) -> None:
    state = _screen(hass, state, **attributes)
    assert FamilyLinkAdapter().device_apps(hass, state) is None


def test_device_apps_empty_is_known(hass: HomeAssistant) -> None:
    assert FamilyLinkAdapter().device_apps(hass, _screen(hass, "0", apps=[])) == []


def test_always_allowed_come_from_the_account(
    hass: HomeAssistant, family_link_entry
) -> None:
    account = _device(hass, family_link_entry, "Account of Alex", kind="account")
    blue, _ = _below(hass, family_link_entry, "Blue tablet", account)
    adapter = FamilyLinkAdapter()
    # No sensor yet: unknown.
    assert adapter.always_allowed(hass, blue.id) is None
    allowed = _sensor(
        hass,
        family_link_entry,
        account,
        "always_allowed_apps",
        "2",
        {"apps": [{"package": "com.example.call"}, {"package": "com.example.maps"}]},
    )
    assert adapter.always_allowed(hass, blue.id) == {
        "com.example.call",
        "com.example.maps",
    }
    hass.states.async_set(allowed.entity_id, STATE_UNAVAILABLE)
    assert adapter.always_allowed(hass, blue.id) is None
    hass.states.async_set(allowed.entity_id, "1", {"apps": "broken"})
    assert adapter.always_allowed(hass, blue.id) is None


def test_always_allowed_without_an_account_is_unknown(
    hass: HomeAssistant, family_link_entry
) -> None:
    device = _device(hass, family_link_entry, "Blue tablet")
    assert FamilyLinkAdapter().always_allowed(hass, device.id) is None
    assert FamilyLinkAdapter().always_allowed(hass, "gone") is None
