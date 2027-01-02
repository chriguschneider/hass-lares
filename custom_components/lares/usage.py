"""Keeps the app times of every child, device and day (ADR-0010).

Per child, local date and device the largest minutes seen per package, the
newest name per package, and the packages always allowed that day. A value
only grows: an outage, an empty list or a value that jumps back changes
nothing. Written to a ``Store`` of its own, at most 15 minutes after the first
unsaved change, and on unload.

The first time a device is recorded, the days the recorder still has are read
from its history in the background (``_backfill``); a device is read once.

Nothing here is logged or shown in diagnostics except counts and error types:
no app name, package, device ID or child ID (ADR-0002).
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Iterable
from datetime import date, datetime, time, timedelta
from functools import partial
from typing import Any

from homeassistant.const import MATCH_ALL
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, State, callback
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_added_domain,
    async_track_state_change_event,
    async_track_time_interval,
)
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .access import Family
from .const import DOMAIN
from .tablets import get_adapter

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.usage"
STORAGE_VERSION = 1
KEEP_DAYS = 800
# Seconds. Every call of async_delay_save moves the write back, so it is only
# called when no save is pending.
SAVE_DELAY = 900
# Also picks up new devices and changed assignments.
POLL_INTERVAL = timedelta(minutes=5)
# Seconds after an entity of the tablets appeared before looking again.
ADDED_SETTLE = 2.0
# Readings before this may still be those of the day before (ADR-0010).
QUIET_UNTIL = time(0, 5)


def _is_minutes(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _is_date(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def _valid_child(child: object) -> bool:
    if not isinstance(child, dict):
        return False
    names, days, always = child.get("names"), child.get("days"), child.get("always")
    if not isinstance(names, dict) or not isinstance(days, dict):
        return False
    if not isinstance(always, dict):
        return False
    done = child.get("done", [])
    if not isinstance(done, list) or not all(isinstance(d, str) for d in done):
        return False
    if not all(isinstance(k, str) and isinstance(v, str) for k, v in names.items()):
        return False
    for day, devices in days.items():
        if not _is_date(day) or not isinstance(devices, dict):
            return False
        for apps in devices.values():
            if not isinstance(apps, dict) or not all(
                isinstance(k, str) and _is_minutes(v) for k, v in apps.items()
            ):
                return False
    for day, packages in always.items():
        if not _is_date(day) or not isinstance(packages, list):
            return False
        if not all(isinstance(package, str) for package in packages):
            return False
    return True


def parse(data: object) -> dict[str, dict[str, Any]] | None:
    """The children of stored data; ``None`` when its shape is wrong."""
    if not isinstance(data, dict):
        return None
    children = data.get("children")
    if not isinstance(children, dict):
        return None
    if not all(_valid_child(child) for child in children.values()):
        return None
    return children


def _new_child() -> dict[str, Any]:
    return {"names": {}, "days": {}, "always": {}}


class UsageRecorder:
    """Records the app times of the children of one config entry."""

    def __init__(self, hass: HomeAssistant, family: Callable[[], Family]) -> None:
        self.hass = hass
        # A callable: the family of the store changes in place.
        self._family = family
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._children: dict[str, dict[str, Any]] = {}
        self.enabled = False
        self._pending = False
        # entity_id -> [(child_id, device_id)]
        self._targets: dict[str, list[tuple[str, str]]] = {}
        self._unsub_states: CALLBACK_TYPE | None = None
        self._unsub_poll: CALLBACK_TYPE | None = None
        self._unsub_added: CALLBACK_TYPE | None = None
        self._unsub_later: CALLBACK_TYPE | None = None
        self._pruned: date | None = None
        self._backfill_task: asyncio.Task[None] | None = None
        # (child_id, device_id) whose read failed; tried again at the next setup.
        self._failed: set[tuple[str, str]] = set()

    # -- lifecycle --------------------------------------------------------

    async def async_load(self) -> None:
        """Read what was kept and start recording. Never raises: Lares works
        without app times."""
        try:
            data = await self._store.async_load()
        except Exception as err:  # noqa: BLE001 - recording stays off
            _LOGGER.warning(
                "Kept app times cannot be read, none are recorded: %s",
                type(err).__name__,
            )
            return
        if data is None:
            children: dict[str, dict[str, Any]] | None = {}
        else:
            children = parse(data)
        if children is None:
            # The file stays as it is for somebody to look at.
            _LOGGER.warning("Kept app times have the wrong shape, none are recorded")
            return
        self._children = children
        self.enabled = True

        family = self._family()
        known = set(family.children) | set(family.waiting)
        changed = False
        for child_id in list(self._children):
            if child_id not in known:
                del self._children[child_id]
                changed = True
        changed |= self._prune(self._today())
        if changed:
            self._schedule_save()

        self._unsub_poll = async_track_time_interval(
            self.hass, self._async_poll, POLL_INTERVAL
        )
        self._unsub_added = async_track_state_added_domain(
            self.hass, MATCH_ALL, self._async_state_added
        )
        self._refresh()

    async def async_unload(self) -> None:
        if self._backfill_task is not None:
            self._backfill_task.cancel()
            self._backfill_task = None
        if self._unsub_poll is not None:
            self._unsub_poll()
            self._unsub_poll = None
        if self._unsub_added is not None:
            self._unsub_added()
            self._unsub_added = None
        if self._unsub_later is not None:
            self._unsub_later()
            self._unsub_later = None
        if self._unsub_states is not None:
            self._unsub_states()
            self._unsub_states = None
        self._targets = {}
        if self._pending:
            # Cancels the delayed write and writes now.
            await self._store.async_save(self._data())

    async def async_remove(self) -> None:
        """The integration is removed: the app times go with it."""
        await self._store.async_remove()

    # -- what is kept -----------------------------------------------------

    @property
    def children(self) -> dict[str, dict[str, Any]]:
        """What is kept, in the shape of the store; not to be changed."""
        return self._children

    @property
    def children_recorded(self) -> int:
        return sum(1 for child in self._children.values() if child["days"])

    @property
    def days_recorded(self) -> int:
        return sum(len(child["days"]) for child in self._children.values())

    # -- recording --------------------------------------------------------

    def _today(self) -> date:
        return dt_util.as_local(dt_util.utcnow()).date()

    @callback
    def _async_poll(self, _now: datetime) -> None:
        self._refresh()

    @callback
    def _async_state_added(self, event: Event) -> None:
        """An entity of the tablets' integration appeared: it loaded after
        Lares, or got a new device. Looked at within seconds, not at the next
        poll; the entities of one load come together, so one look for all."""
        if self._unsub_later is not None or event.data["entity_id"] in self._targets:
            return
        if not get_adapter(self.hass).owns(self.hass, event.data["entity_id"]):
            return
        self._unsub_later = async_call_later(self.hass, ADDED_SETTLE, self._async_added)

    @callback
    def _async_added(self, _now: datetime) -> None:
        self._unsub_later = None
        self._refresh()

    def _find_targets(self) -> dict[str, list[tuple[str, str]]]:
        family = self._family()
        everyone = [*family.children.values(), *family.waiting.values()]
        adapter = get_adapter(self.hass)
        targets: dict[str, list[tuple[str, str]]] = {}
        # Waiting children and children without a tablet record nothing.
        for child in family.children.values():
            if not child.tablets:
                continue
            others = {
                tablet
                for other in everyone
                if other.child_id != child.child_id
                for tablet in other.tablets
            }
            for tablet in child.tablets:
                devices = adapter.usage_devices(self.hass, tablet)
                for device_id, entity_id in devices.items():
                    if device_id not in child.tablets and device_id in others:
                        continue
                    pair = (child.child_id, device_id)
                    if pair not in targets.setdefault(entity_id, []):
                        targets[entity_id].append(pair)
        return targets

    @callback
    def _refresh(self) -> None:
        """Find the devices again and read every one of them."""
        if not self.enabled:
            return
        today = self._today()
        if self._pruned != today and self._prune(today):
            self._schedule_save()
        targets = self._find_targets()
        if set(targets) != set(self._targets):
            if self._unsub_states is not None:
                self._unsub_states()
                self._unsub_states = None
            if targets:
                self._unsub_states = async_track_state_change_event(
                    self.hass, list(targets), self._async_state_changed
                )
        self._targets = targets
        for entity_id in targets:
            self._read(entity_id, self.hass.states.get(entity_id))
        self._start_backfill()

    @callback
    def _async_state_changed(self, event: Event) -> None:
        self._read(event.data["entity_id"], event.data.get("new_state"))

    def _read(self, entity_id: str, state: State | None) -> None:
        if state is None:
            return
        reported = dt_util.as_local(state.last_reported)
        if reported.date() != self._today() or reported.time() < QUIET_UNTIL:
            return
        self._record(state, reported, self._targets.get(entity_id, ()))

    def _record(
        self,
        state: State,
        when: datetime,
        pairs: Iterable[tuple[str, str]],
    ) -> None:
        """Merge one state, reported at ``when`` (local), into the days."""
        adapter = get_adapter(self.hass)
        apps = adapter.device_apps(self.hass, state)
        if apps is None:
            return
        day = when.date().isoformat()
        changed = False
        for child_id, device_id in pairs:
            child = self._children.setdefault(child_id, _new_child())
            kept = child["days"].setdefault(day, {})
            if device_id not in kept:
                # An empty list is a known day without apps.
                kept[device_id] = {}
                changed = True
            device = kept[device_id]
            for app in apps:
                minutes = round(app.minutes, 1)
                if minutes > device.get(app.package, 0):
                    device[app.package] = minutes
                    changed = True
                if child["names"].get(app.package) != app.name:
                    child["names"][app.package] = app.name
                    changed = True
            always = adapter.always_allowed(self.hass, device_id)
            if always:
                before = child["always"].get(day, [])
                merged = sorted(set(before) | always)
                if merged != before:
                    child["always"][day] = merged
                    changed = True
        if changed:
            self._schedule_save()

    # -- days before Lares kept them --------------------------------------

    def _pending_backfill(self) -> dict[str, list[tuple[str, str]]]:
        pending: dict[str, list[tuple[str, str]]] = {}
        for entity_id, pairs in self._targets.items():
            for child_id, device_id in pairs:
                child = self._children.get(child_id)
                if child is not None and device_id in child.get("done", ()):
                    continue
                if (child_id, device_id) in self._failed:
                    continue
                pending.setdefault(entity_id, []).append((child_id, device_id))
        return pending

    def _start_backfill(self) -> None:
        """Read the history of devices not read yet, in the background."""
        if self._backfill_task is not None and not self._backfill_task.done():
            return
        if "recorder" not in self.hass.config.components:
            return
        pending = self._pending_backfill()
        if not pending:
            return
        self._backfill_task = self.hass.async_create_background_task(
            self._backfill(pending), "lares usage backfill"
        )

    async def _backfill(self, pending: dict[str, list[tuple[str, str]]]) -> None:
        # Imported here: the recorder is only an after_dependency.
        from homeassistant.components.recorder import get_instance
        from homeassistant.components.recorder.history import get_significant_states

        try:
            instance = get_instance(self.hass)
            if not await instance.async_db_ready:
                return
            keep_days = int(instance.keep_days)
        except Exception as err:  # noqa: BLE001 - app times stay as they are
            _LOGGER.warning(
                "The history of app times cannot be read: %s", type(err).__name__
            )
            self._failed.update(p for pairs in pending.values() for p in pairs)
            return

        today = self._today()
        zone = dt_util.get_default_time_zone()
        for entity_id, pairs in pending.items():
            try:
                for back in range(keep_days, 0, -1):
                    day = today - timedelta(days=back)
                    start = datetime.combine(day, time(0), tzinfo=zone)
                    end = datetime.combine(
                        day + timedelta(days=1), time(0), tzinfo=zone
                    )
                    found = await instance.async_add_executor_job(
                        partial(
                            get_significant_states,
                            self.hass,
                            start,
                            end,
                            [entity_id],
                            None,
                            include_start_time_state=False,
                            significant_changes_only=False,
                            minimal_response=False,
                            no_attributes=False,
                        )
                    )
                    self._merge_history(found.get(entity_id, ()), day, pairs)
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001 - tried again at next setup
                _LOGGER.warning(
                    "The history of app times cannot be read: %s", type(err).__name__
                )
                self._failed.update(pairs)
                continue
            for child_id, device_id in pairs:
                child = self._children.setdefault(child_id, _new_child())
                done = child.setdefault("done", [])
                if device_id not in done:
                    done.append(device_id)
            self._schedule_save()

    def _merge_history(
        self,
        states: Iterable[State | dict[str, Any]],
        day: date,
        pairs: list[tuple[str, str]],
    ) -> None:
        for state in states:
            if not isinstance(state, State):
                continue
            when = dt_util.as_local(state.last_updated)
            # The same rules as a live reading: a reading between 00:00 and
            # 00:05 may still be the day before's.
            if when.date() != day or when.time() < QUIET_UNTIL:
                continue
            self._record(state, when, pairs)

    def _prune(self, today: date) -> bool:
        """Drop days older than KEEP_DAYS and the names nobody uses."""
        self._pruned = today
        cutoff = (today - timedelta(days=KEEP_DAYS)).isoformat()
        changed = False
        for child in self._children.values():
            for key in ("days", "always"):
                for day in [d for d in child[key] if d <= cutoff]:
                    del child[key][day]
                    changed = True
            used = {
                package
                for devices in child["days"].values()
                for apps in devices.values()
                for package in apps
            }
            for package in [p for p in child["names"] if p not in used]:
                del child["names"][package]
                changed = True
        return changed

    # -- saving -----------------------------------------------------------

    def _schedule_save(self) -> None:
        if self._pending:
            return
        self._pending = True
        self._store.async_delay_save(self._data, SAVE_DELAY)

    def _data(self) -> dict[str, Any]:
        # Called when the write happens, serialised right away in the loop.
        self._pending = False
        return {"children": self._children}
