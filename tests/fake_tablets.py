"""A fake tablet adapter (ADR-0005: tests never use a real tablet).

Install it with the ``tablets`` fixture of ``tests/conftest.py``; later slices
add behaviour here rather than patching the real one.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field, replace
from datetime import datetime

from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import HomeAssistant, State

from custom_components.lares.tablets import (
    LOCK_UNKNOWN,
    TABLET_LOCKED,
    UNKNOWN,
    Tablet,
    TabletError,
    TabletReading,
    UsedApp,
)


@dataclass
class FakeTablets:
    """Tablets that answer what the test put in.

    ``fail`` makes adding time or stopping raise that reason; an event in
    ``holds`` keeps adding time to that tablet waiting until the test sets
    it, so a release can be seen while it is under way. ``stop_holds`` and
    ``lock_holds`` do the same for a stop and for a lock or an unlock, which
    are recorded in ``stopping`` and ``locking`` as soon as they start.
    Like the Family Link adapter, a locked tablet gets no time.
    """

    connected: bool = True
    devices: dict[str, Tablet] = field(default_factory=dict)
    readings: dict[str, TabletReading] = field(default_factory=dict)
    # Device -> the entity IDs ``read`` uses, for an open page to follow.
    watched: dict[str, list[str]] = field(default_factory=dict)
    # More entity IDs of the integration, besides those named elsewhere here.
    owned: set[str] = field(default_factory=set)
    # Device -> the devices of its account with their screen time sensor.
    usage: dict[str, dict[str, str]] = field(default_factory=dict)
    # Device -> the entity ID of its own screen time sensor.
    screen_entities: dict[str, str] = field(default_factory=dict)
    # Device -> packages always allowed on its account; missing: unknown.
    always: dict[str, set[str]] = field(default_factory=dict)
    # When a tablet last reported a value; None: never.
    reported: datetime | None = None
    fail: str | None = None
    # False: a stop is accepted, but the tablet does not report it in time.
    stop_seen: bool = True
    holds: dict[str, asyncio.Event] = field(default_factory=dict)
    stop_holds: dict[str, asyncio.Event] = field(default_factory=dict)
    lock_holds: dict[str, asyncio.Event] = field(default_factory=dict)
    stopping: list[str] = field(default_factory=list)
    locking: list[tuple[str, bool]] = field(default_factory=list)
    added: list[tuple[str, int]] = field(default_factory=list)
    stopped: list[str] = field(default_factory=list)
    locks: list[tuple[str, bool]] = field(default_factory=list)

    def add(
        self, device_id: str, name: str, reading: TabletReading = UNKNOWN
    ) -> Tablet:
        tablet = Tablet(device_id=device_id, name=name)
        self.devices[device_id] = tablet
        self.readings[device_id] = reading
        return tablet

    def available(self, hass: HomeAssistant) -> bool:
        return self.connected

    def tablets(self, hass: HomeAssistant) -> list[Tablet]:
        return list(self.devices.values()) if self.connected else []

    def name(self, hass: HomeAssistant, device_id: str) -> str | None:
        # From the device registry, which keeps the name while disconnected;
        # None for a device the test did not add, like one that is gone.
        tablet = self.devices.get(device_id)
        return tablet.name if tablet is not None else None

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        if not self.connected:
            return UNKNOWN
        return self.readings.get(device_id, UNKNOWN)

    def last_value(self, hass: HomeAssistant) -> datetime | None:
        return self.reported if self.connected else None

    def owns(self, hass: HomeAssistant, entity_id: str) -> bool:
        named = {
            *(e for ids in self.watched.values() for e in ids),
            *(e for devices in self.usage.values() for e in devices.values()),
            *self.screen_entities.values(),
        }
        return entity_id in self.owned or entity_id in named

    def entities(self, hass: HomeAssistant, device_id: str) -> list[str]:
        # Registry lookups, so also while disconnected.
        return list(self.watched.get(device_id, []))

    def usage_devices(self, hass: HomeAssistant, device_id: str) -> dict[str, str]:
        return dict(self.usage.get(device_id, {})) if self.connected else {}

    def screen_time_entity(self, hass: HomeAssistant, device_id: str) -> str | None:
        return self.screen_entities.get(device_id) if self.connected else None

    def device_apps(self, hass: HomeAssistant, state: State) -> list[UsedApp] | None:
        # The states the test writes carry ``apps`` as (package, name, minutes).
        if not self.connected or state.state in (STATE_UNKNOWN, STATE_UNAVAILABLE):
            return None
        apps = state.attributes.get("apps")
        if not isinstance(apps, list):
            return None
        return [UsedApp(*app) for app in apps if app[2] > 0]

    def always_allowed(self, hass: HomeAssistant, device_id: str) -> set[str] | None:
        if not self.connected:
            return None
        return self.always.get(device_id)

    async def async_add_time(
        self, hass: HomeAssistant, device_id: str, minutes: int
    ) -> TabletReading:
        if self.read(hass, device_id).locked is True:
            raise TabletError(TABLET_LOCKED)
        self.added.append((device_id, minutes))
        if (hold := self.holds.get(device_id)) is not None:
            await hold.wait()
        if self.fail is not None:
            raise TabletError(self.fail)
        reading = self.read(hass, device_id)
        reading = replace(reading, time_left=(reading.time_left or 0) + minutes)
        self.readings[device_id] = reading
        return reading

    async def async_stop(self, hass: HomeAssistant, device_id: str) -> bool:
        self.stopping.append(device_id)
        if (hold := self.stop_holds.get(device_id)) is not None:
            await hold.wait()
        if self.fail is not None:
            raise TabletError(self.fail)
        self.stopped.append(device_id)
        if not self.stop_seen:
            return False
        self.readings[device_id] = replace(
            self.read(hass, device_id), time_left=0, ends_at=None
        )
        return True

    async def async_set_locked(
        self, hass: HomeAssistant, device_id: str, locked: bool
    ) -> TabletReading:
        self.locking.append((device_id, locked))
        if (hold := self.lock_holds.get(device_id)) is not None:
            await hold.wait()
        if self.fail is not None:
            raise TabletError(self.fail)
        reading = self.read(hass, device_id)
        if reading.locked is None:
            raise TabletError(LOCK_UNKNOWN)
        if reading.locked is not locked:
            self.locks.append((device_id, locked))
            reading = replace(reading, locked=locked)
            self.readings[device_id] = reading
        return reading
