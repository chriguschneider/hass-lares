"""Tablets through HAFamilyLink, domain ``familylink`` (ADR-0005).

The only module that knows that name. What was measured about the
integration is in docs/upstream.md, section *Which entity carries which
value*; "upstream.md" below means that section. Without the integration there
is no tablet, and nothing else notices.

Entities are found through the device and the entity registry, never by
composing an entity ID, so a renamed entity still works.
"""

from __future__ import annotations

import asyncio
import logging
import math
from collections.abc import Callable
from datetime import datetime, timedelta

from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import (
    ATTR_ENTITY_ID,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
    Platform,
    UnitOfTime,
)
from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from . import (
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
    App,
    AppsReading,
    Tablet,
    TabletError,
    TabletReading,
    UsedApp,
)

_LOGGER = logging.getLogger(__name__)

FAMILY_LINK_DOMAIN = "familylink"

# Actions of the integration (docs/upstream.md, "Actions"). reset_bonus only
# ever stops a tablet: run before a new bonus it locks the tablet (ADR-0005).
SERVICE_ADD_TIME_BONUS = "add_time_bonus"
SERVICE_RESET_BONUS = "reset_bonus"
ATTR_BONUS_MINUTES = "bonus_minutes"
# Fresh values on request (upstream.md, "Cadence and limits").
SERVICE_UPDATE_ENTITY = ("homeassistant", "update_entity")
# Turning the switch of a tablet off locks it, on unlocks it (upstream.md).
SERVICE_LOCK = (Platform.SWITCH, "turn_off")
SERVICE_UNLOCK = (Platform.SWITCH, "turn_on")
# An unlock also lifts the daily limit; setting today's limit again with the
# same minutes puts it back (upstream.md, "Measured on a real tablet").
SERVICE_SET_DAILY_LIMIT = "set_daily_limit"
ATTR_DAILY_MINUTES = "daily_minutes"

# ADR-0005, step 3: how long to wait for more time than before.
WAIT_FOR_MORE_TIME = 90.0
# As long for a new lock state; then the page says it is not confirmed.
WAIT_FOR_LOCK = 90.0
# A stop is a short wait: a change takes 5 to 25 s to show (upstream.md,
# "Cadence and limits"); after that the page says it is not confirmed yet.
WAIT_FOR_STOP = 30.0
# A change takes 5 to 25 s to show (upstream.md, "Cadence and limits"), so
# asking more often than every 5 s only adds load on Google.
POLL_INTERVAL = 5.0

# translation_keys of the sensors of a tablet (upstream.md, table of entities).
KEY_BONUS = "device_active_bonus"
# Attribute of KEY_BONUS: the length of the newest bonus (upstream.md).
ATTR_BONUS_GRANTED = "bonus_granted_minutes"
KEY_TIME_LEFT = "device_screen_time_remaining"
# Attributes of KEY_TIME_LEFT: today's daily limit, also while locked
# (upstream.md).
ATTR_LIMIT_ENABLED = "daily_limit_enabled"
ATTR_LIMIT_MINUTES = "daily_limit_minutes"
KEY_SCREEN_TIME = "device_daily_screen_time"
KEY_RESTRICTION = "device_next_restriction"
# Attribute of KEY_RESTRICTION (upstream.md).
ATTR_BEDTIME_ACTIVE = "bedtime_active"
# Sensors of the account of the child, reached through via_device_id.
KEY_ACCOUNT_SCREEN_TIME = "screen_time"
KEY_ALWAYS_ALLOWED = "always_allowed_apps"

_MINUTES_PER_UNIT = {
    UnitOfTime.SECONDS: 1 / 60,
    UnitOfTime.MINUTES: 1,
    UnitOfTime.HOURS: 60,
}


def _entries(hass: HomeAssistant) -> list[str]:
    return [
        entry.entry_id
        for entry in hass.config_entries.async_entries(FAMILY_LINK_DOMAIN)
        if entry.state is ConfigEntryState.LOADED
    ]


def _find(
    entities: list[er.RegistryEntry], domain: str, translation_key: str | None
) -> er.RegistryEntry | None:
    # Always filtered by platform: other integrations can add entities to the
    # same device (upstream.md, "Two kinds of device").
    return next(
        (
            entity
            for entity in entities
            if entity.platform == FAMILY_LINK_DOMAIN
            and entity.domain == domain
            and entity.translation_key == translation_key
        ),
        None,
    )


def _is_tablet(entities: list[er.RegistryEntry]) -> bool:
    # The account of a child has switches too, each with a translation_key; a
    # tablet has one without, and the sensor device_active_bonus, which no
    # account has (upstream.md, "Two kinds of device").
    return (
        _find(entities, Platform.SWITCH, None) is not None
        and _find(entities, Platform.SENSOR, KEY_BONUS) is not None
    )


def _usable(state: State | None) -> State | None:
    if state is None or state.state in (STATE_UNKNOWN, STATE_UNAVAILABLE):
        return None
    return state


def _minutes(state: State | None) -> float | None:
    """Minutes of a duration sensor, in the unit it reports."""
    state = _usable(state)
    if state is None:
        return None
    factor = _MINUTES_PER_UNIT.get(state.attributes.get("unit_of_measurement"))
    if factor is None:
        return None
    try:
        return float(state.state) * factor
    except ValueError:
        return None


def _whole(minutes: float | None) -> int | None:
    return None if minutes is None else round(minutes)


def _granted(bonus: State | None) -> int | None:
    """The length of the newest bonus (attribute bonus_granted_minutes)."""
    value = bonus.attributes.get(ATTR_BONUS_GRANTED) if bonus is not None else None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        return None
    return round(value)


def _parse(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    return dt_util.parse_datetime(value)


def _bedtime(state: State | None, now: datetime) -> datetime | None:
    """The next bedtime from the attributes of device_next_restriction.

    Never the state, which is a sentence in English (upstream.md). Today's
    bedtime while it lies ahead, else the next scheduled window if it is a
    bedtime, else unknown (school time is not a bedtime).
    """
    state = _usable(state)
    if state is None:
        return None
    today = _parse(state.attributes.get("bedtime_start"))
    if today is not None and today > now:
        return today
    if state.attributes.get("next_scheduled_type") == "bedtime":
        return _parse(state.attributes.get("next_scheduled_start"))
    return None


def _locked(state: State | None) -> bool | None:
    """The attribute ``locked`` of the switch, not its state: the switch is
    off too when the time is used up or in bedtime (upstream.md)."""
    if state is None:
        return None
    value = state.attributes.get("locked")
    return value if isinstance(value, bool) else None


class _Unknown(Exception):
    """A value an unlock needs cannot be read."""


def _daily_limit(state: State | None) -> int | None:
    """Today's limit in minutes from the time left, ``None`` when it is off.

    Raises ``_Unknown`` when it cannot be read. Not ``_usable``: the state is
    ``unknown`` without a bonus and without time of the limit left, while the
    attributes still tell (upstream.md).
    """
    if state is None or state.state == STATE_UNAVAILABLE:
        raise _Unknown
    enabled = state.attributes.get(ATTR_LIMIT_ENABLED)
    if not isinstance(enabled, bool):
        raise _Unknown
    if not enabled:
        return None
    minutes = state.attributes.get(ATTR_LIMIT_MINUTES)
    if (
        isinstance(minutes, bool)
        or not isinstance(minutes, int | float)
        or minutes < 0
        or minutes != int(minutes)
    ):
        raise _Unknown
    return int(minutes)


def _limit_on(state: State | None) -> bool:
    try:
        return _daily_limit(state) is not None
    except _Unknown:
        return False


def _device_entities(hass: HomeAssistant, device_id: str) -> list[er.RegistryEntry]:
    if dr.async_get(hass).async_get(device_id) is None:
        return []
    return er.async_entries_for_device(er.async_get(hass), device_id)


def _packages(value: object) -> set[str] | None:
    """The packages of an attribute ``apps``; ``None`` when it is malformed."""
    if value is None:
        return set()
    if not isinstance(value, list):
        return None
    return {
        item["package"]
        for item in value
        if isinstance(item, dict) and isinstance(item.get("package"), str)
    }


def _apps(screen: State | None, allowed: State | None) -> AppsReading | None:
    """Apps of the two sensors of the account (upstream.md, "Entities of the
    account"). Unknown unless both can be read: without the list of always
    allowed apps nothing could be put into its group."""
    screen = _usable(screen)
    allowed = _usable(allowed)
    if screen is None or allowed is None:
        return None
    listed = screen.attributes.get("apps")
    if not isinstance(listed, list):
        return None
    always = _packages(allowed.attributes.get("apps"))
    if always is None:
        return None
    apps = []
    for item in listed:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str):
            continue
        minutes = item.get("minutes")
        if isinstance(minutes, bool) or not isinstance(minutes, int | float):
            continue
        if minutes <= 0:
            continue
        apps.append(
            App(
                name=item["name"],
                # Less than a minute counts as one, so no used app shows 0.
                minutes=max(1, round(minutes)),
                always_allowed=item.get("package") in always,
            )
        )
    apps.sort(key=lambda app: -app.minutes)
    return AppsReading(
        apps=tuple(apps),
        truncated=screen.attributes.get("truncated") is True
        or allowed.attributes.get("truncated") is True,
    )


def _used_apps(state: State | None) -> list[UsedApp] | None:
    """The attribute ``apps`` of device_daily_screen_time (docs/upstream.md,
    "Screen time and apps of one device")."""
    state = _usable(state)
    if state is None:
        return None
    listed = state.attributes.get("apps")
    if not isinstance(listed, list):
        return None
    used = []
    for item in listed:
        if not isinstance(item, dict):
            continue
        package = item.get("package")
        minutes = item.get("minutes")
        if not isinstance(package, str) or not package:
            continue
        if isinstance(minutes, bool) or not isinstance(minutes, int | float):
            continue
        if not math.isfinite(minutes) or minutes <= 0:
            continue
        name = item.get("name")
        used.append(
            UsedApp(
                package=package,
                # Upstream gives the package as name without a title.
                name=name if isinstance(name, str) and name else package,
                minutes=round(float(minutes), 1),
            )
        )
    return used


class FamilyLinkAdapter:
    """Reads, adds time to, stops and locks tablets through HAFamilyLink."""

    def usage_devices(self, hass: HomeAssistant, device_id: str) -> dict[str, str]:
        devices = dr.async_get(hass)
        device = devices.async_get(device_id)
        if device is None:
            return {}
        # The devices of one account hang below its device (upstream.md, "Two
        # kinds of device"), so a second device is recorded before it is chosen.
        if device.via_device_id is None:
            candidates = [device]
        else:
            # The registry's mapping is deprecated; a device belongs to one
            # config entry, but keying by id keeps each device once regardless.
            below = {
                other.id: other
                for entry_id in _entries(hass)
                for other in dr.async_entries_for_config_entry(devices, entry_id)
                if other.via_device_id == device.via_device_id
            }
            candidates = list(below.values())
        entities = er.async_get(hass)
        found: dict[str, str] = {}
        for candidate in candidates:
            sensor = _find(
                er.async_entries_for_device(entities, candidate.id),
                Platform.SENSOR,
                KEY_SCREEN_TIME,
            )
            if sensor is not None:
                found[candidate.id] = sensor.entity_id
        return found

    def screen_time_entity(self, hass: HomeAssistant, device_id: str) -> str | None:
        sensor = _find(
            _device_entities(hass, device_id), Platform.SENSOR, KEY_SCREEN_TIME
        )
        return sensor.entity_id if sensor is not None else None

    def device_apps(self, hass: HomeAssistant, state: State) -> list[UsedApp] | None:
        return _used_apps(state)

    def always_allowed(self, hass: HomeAssistant, device_id: str) -> set[str] | None:
        device = dr.async_get(hass).async_get(device_id)
        if device is None or device.via_device_id is None:
            return None
        entity = _find(
            _device_entities(hass, device.via_device_id),
            Platform.SENSOR,
            KEY_ALWAYS_ALLOWED,
        )
        state = _usable(hass.states.get(entity.entity_id) if entity else None)
        if state is None:
            return None
        return _packages(state.attributes.get("apps"))

    def apps(self, hass: HomeAssistant, device_id: str) -> AppsReading | None:
        device = dr.async_get(hass).async_get(device_id)
        if device is None or device.via_device_id is None:
            return None
        entities = _device_entities(hass, device.via_device_id)

        def state(key: str) -> State | None:
            entity = _find(entities, Platform.SENSOR, key)
            return hass.states.get(entity.entity_id) if entity else None

        return _apps(state(KEY_ACCOUNT_SCREEN_TIME), state(KEY_ALWAYS_ALLOWED))

    def available(self, hass: HomeAssistant) -> bool:
        return bool(_entries(hass))

    def tablets(self, hass: HomeAssistant) -> list[Tablet]:
        devices = dr.async_get(hass)
        entities = er.async_get(hass)
        found: dict[str, Tablet] = {}
        for entry_id in _entries(hass):
            for device in dr.async_entries_for_config_entry(devices, entry_id):
                if device.disabled:
                    continue
                if not _is_tablet(er.async_entries_for_device(entities, device.id)):
                    continue
                name = device.name_by_user or device.name or device.id
                found[device.id] = Tablet(device_id=device.id, name=name)
        return sorted(found.values(), key=lambda tablet: tablet.name.casefold())

    def last_value(self, hass: HomeAssistant) -> datetime | None:
        # Only states with a value count: an unavailable entity is rewritten
        # too, and that is no value.
        newest: datetime | None = None
        for tablet in self.tablets(hass):
            for entity in _device_entities(hass, tablet.device_id):
                if entity.platform != FAMILY_LINK_DOMAIN:
                    continue
                state = _usable(hass.states.get(entity.entity_id))
                if state is None:
                    continue
                if newest is None or state.last_reported > newest:
                    newest = state.last_reported
        return newest

    def name(self, hass: HomeAssistant, device_id: str) -> str | None:
        # The name a user gave the device first, as the device page shows it.
        device = dr.async_get(hass).async_get(device_id)
        if device is None:
            return None
        return device.name_by_user or device.name

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        if dr.async_get(hass).async_get(device_id) is None:
            return UNKNOWN
        entities = er.async_entries_for_device(er.async_get(hass), device_id)

        def state(domain: str, translation_key: str | None) -> State | None:
            entity = _find(entities, domain, translation_key)
            return hass.states.get(entity.entity_id) if entity else None

        bonus_state = state(Platform.SENSOR, KEY_BONUS)
        bonus = _minutes(bonus_state)
        # No entity says when the time ends: the last report of the bonus
        # plus its minutes, and only while a bonus runs; a daily limit runs by
        # use and has no end by the clock (upstream.md).
        ends_at = (
            bonus_state.last_reported + timedelta(minutes=bonus)
            if bonus_state is not None and bonus is not None and bonus > 0
            else None
        )
        time_left_state = state(Platform.SENSOR, KEY_TIME_LEFT)
        time_left = _whole(_minutes(time_left_state))
        # Without a daily limit the sensor says 0 while a bonus runs (read
        # from the code of 2.11.0, not measured; upstream.md): the bonus is
        # the time left then. A limit that is on, or cannot be read, leaves
        # the value as it is.
        try:
            limit_off = _daily_limit(time_left_state) is None
        except _Unknown:
            limit_off = False
        whole_bonus = _whole(bonus)
        if limit_off and whole_bonus is not None and whole_bonus > 0:
            time_left = max(time_left or 0, whole_bonus)
        return TabletReading(
            time_left=time_left,
            ends_at=ends_at,
            length=_granted(bonus_state) if ends_at is not None else None,
            screen_time_today=_whole(_minutes(state(Platform.SENSOR, KEY_SCREEN_TIME))),
            next_bedtime=_bedtime(
                state(Platform.SENSOR, KEY_RESTRICTION), dt_util.utcnow()
            ),
            locked=_locked(state(Platform.SWITCH, None)),
        )

    async def _async_refresh(self, hass: HomeAssistant, device_id: str) -> None:
        """Ask for fresh values; the ones there are stay when that fails."""
        entities = _device_entities(hass, device_id)
        entity_ids = [
            entity.entity_id
            for domain, key in (
                (Platform.SENSOR, KEY_TIME_LEFT),
                (Platform.SENSOR, KEY_BONUS),
                (Platform.SENSOR, KEY_RESTRICTION),
                (Platform.SWITCH, None),
            )
            if (entity := _find(entities, domain, key)) is not None
        ]
        if not entity_ids:
            return
        try:
            await hass.services.async_call(
                *SERVICE_UPDATE_ENTITY,
                {ATTR_ENTITY_ID: entity_ids},
                blocking=True,
            )
        except Exception as err:  # noqa: BLE001 - a foreign action
            # Unavailable for a few seconds is normal (upstream.md); the
            # wait below decides, not one failed refresh. A cancelled task is
            # no Exception and passes. Only the type is logged: no IDs, no names.
            _LOGGER.debug("Refreshing a tablet failed: %s", type(err).__name__)

    async def _async_call(
        self,
        hass: HomeAssistant,
        device_id: str,
        service: str,
        data: dict,
        domain: str = FAMILY_LINK_DOMAIN,
    ) -> None:
        switch = _find(_device_entities(hass, device_id), Platform.SWITCH, None)
        if switch is None:
            raise TabletError(TABLET_REFUSED)
        try:
            await hass.services.async_call(
                domain,
                service,
                {ATTR_ENTITY_ID: switch.entity_id, **data},
                blocking=True,
            )
        except Exception as err:  # noqa: BLE001 - a foreign action
            # Whatever the other integration raises is a refusal for the
            # parent; a cancelled task is no Exception and passes.
            _LOGGER.warning("%s was refused: %s", service, type(err).__name__)
            raise TabletError(TABLET_REFUSED) from err

    async def async_add_time(
        self, hass: HomeAssistant, device_id: str, minutes: int
    ) -> TabletReading:
        # 1. Fresh values. Without a known time left the new bonus could be
        #    shorter than the one that runs.
        await self._async_refresh(hass, device_id)
        reading = self.read(hass, device_id)
        # A locked tablet gets no time; an unknown lock state does not stop
        # a release.
        if reading.locked is True:
            raise TabletError(TABLET_LOCKED)
        before = reading.time_left
        if before is None:
            raise TabletError(TIME_LEFT_UNKNOWN)
        # 2. A new bonus over everything left plus the new minutes: a bonus
        #    cannot be changed, and deleting the old one first locks the
        #    tablet (upstream.md). Never reset_bonus here.
        await self._async_call(
            hass,
            device_id,
            SERVICE_ADD_TIME_BONUS,
            {ATTR_BONUS_MINUTES: before + minutes},
        )
        # 3. Only *more* time than before proves the new bonus: the old one
        #    still runs, and the check inside add_time_bonus accepts it too.
        return await self._async_wait(
            hass,
            device_id,
            lambda r: r.time_left is not None and r.time_left > before,
            WAIT_FOR_MORE_TIME,
            NO_MORE_TIME,
        )

    async def _async_wait(
        self,
        hass: HomeAssistant,
        device_id: str,
        done: Callable[[TabletReading], bool],
        timeout: float,
        reason: str,
    ) -> TabletReading:
        """Fresh values until ``done``; ``TabletError(reason)`` after timeout."""
        deadline = hass.loop.time() + timeout
        while True:
            await self._async_refresh(hass, device_id)
            reading = self.read(hass, device_id)
            if done(reading):
                return reading
            remaining = deadline - hass.loop.time()
            if remaining <= 0:
                raise TabletError(reason)
            await asyncio.sleep(min(POLL_INTERVAL, remaining))

    def _bonus(self, hass: HomeAssistant, device_id: str) -> float | None:
        bonus = _find(_device_entities(hass, device_id), Platform.SENSOR, KEY_BONUS)
        return _minutes(hass.states.get(bonus.entity_id)) if bonus else None

    async def async_stop(self, hass: HomeAssistant, device_id: str) -> bool:
        # Ends every bonus of the day (upstream.md), which is what stop means.
        await self._async_call(hass, device_id, SERVICE_RESET_BONUS, {})
        # Only a bonus sensor that says 0 proves it; an unknown one does not.
        try:
            await self._async_wait(
                hass,
                device_id,
                lambda _reading: self._bonus(hass, device_id) == 0,
                WAIT_FOR_STOP,
                # Never leaves the adapter: a stop not seen yet is no error.
                "stop_not_seen",
            )
        except TabletError:
            return False
        return True

    async def async_set_locked(
        self, hass: HomeAssistant, device_id: str, locked: bool
    ) -> TabletReading:
        await self._async_refresh(hass, device_id)
        reading = self.read(hass, device_id)
        # Only the attribute `locked` tells: the switch is off too when the
        # time is used up or in bedtime (upstream.md), so switching it on
        # without knowing would unlock a tablet that was never locked.
        if reading.locked is None:
            raise TabletError(LOCK_UNKNOWN)
        if reading.locked is locked:
            return reading
        if locked:
            # Also ends the running bonus (upstream.md); the page says so
            # before, and the account stays (ADR-0003).
            return await self._async_switch(hass, device_id, True)
        return await self._async_unlock(hass, device_id)

    async def _async_switch(
        self, hass: HomeAssistant, device_id: str, locked: bool
    ) -> TabletReading:
        domain, service = SERVICE_LOCK if locked else SERVICE_UNLOCK
        await self._async_call(hass, device_id, service, {}, domain=domain)
        return await self._async_wait(
            hass,
            device_id,
            lambda r: r.locked is locked,
            WAIT_FOR_LOCK,
            LOCK_NOT_CONFIRMED,
        )

    def _state(
        self, hass: HomeAssistant, device_id: str, domain: str, key: str | None
    ) -> State | None:
        entity = _find(_device_entities(hass, device_id), domain, key)
        return hass.states.get(entity.entity_id) if entity else None

    async def _async_unlock(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        """Unlock, then put back the daily limit the unlock lifts (upstream.md,
        "Measured on a real tablet"), so the tablet is never more open than
        before the lock. The values are fresh: async_set_locked asked."""

        def time_left() -> State | None:
            return self._state(hass, device_id, Platform.SENSOR, KEY_TIME_LEFT)

        try:
            limit = _daily_limit(time_left())
        except _Unknown:
            raise TabletError(LIMIT_UNKNOWN) from None
        # What an unlock does during bedtime was not measured (upstream.md), so
        # a tablet that has the sensor and does not say is refused as strictly
        # as an unknown daily limit. Without the sensor there is nothing to ask.
        entity = _find(
            _device_entities(hass, device_id), Platform.SENSOR, KEY_RESTRICTION
        )
        if entity is not None:
            restriction = hass.states.get(entity.entity_id)
            active = (
                restriction.attributes.get(ATTR_BEDTIME_ACTIVE)
                if restriction is not None and restriction.state != STATE_UNAVAILABLE
                else None
            )
            if not isinstance(active, bool):
                raise TabletError(BEDTIME_UNKNOWN)
            if active:
                raise TabletError(UNLOCK_IN_BEDTIME)

        domain, service = SERVICE_UNLOCK
        # A refused unlock sent nothing that could open the tablet.
        await self._async_call(hass, device_id, service, {}, domain=domain)
        try:
            reading = await self._async_wait(
                hass,
                device_id,
                lambda r: r.locked is False,
                WAIT_FOR_LOCK,
                LOCK_NOT_CONFIRMED,
            )
        except TabletError:
            if limit is None:
                raise
            reading = None
        if limit is None:
            return reading
        try:
            # After the unlock, never before: the unlock is what lifts it. Also
            # when it was not confirmed: Google may carry it out later, and
            # the tablet would then stand open (#55).
            await self._async_call(
                hass, device_id, SERVICE_SET_DAILY_LIMIT, {ATTR_DAILY_MINUTES: limit}
            )
        except TabletError:
            pass
        else:
            # Whether the limit is on cannot be told before the unlock shows.
            if reading is None:
                raise TabletError(LOCK_NOT_CONFIRMED)
            try:
                return await self._async_wait(
                    hass,
                    device_id,
                    lambda r: r.locked is False and _limit_on(time_left()),
                    WAIT_FOR_LOCK,
                    LIMIT_NOT_SET,
                )
            except TabletError:
                pass
        # Without its limit the tablet would stay open: lock it again.
        try:
            await self._async_switch(hass, device_id, True)
        except TabletError:
            raise TabletError(MAYBE_OPEN) from None
        raise TabletError(LIMIT_NOT_SET)
