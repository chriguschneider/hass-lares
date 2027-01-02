"""Keeps the ledger on disk and credits the daily Nuces (ADR-0003).

Balances and bookings are written together to one ``Store``. A booking is on
disk before ``async_book`` returns, so a restart right after the answer loses
nothing. Listeners (the sensors and the open pages) are told after every change.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .access import Family
from .const import DOMAIN
from .ledger import STORAGE_VERSION, Ledger, LedgerError
from .rules import Rules

if TYPE_CHECKING:
    from .usage import UsageRecorder

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.ledger"

type LaresConfigEntry = ConfigEntry[LaresStore]


class LaresStore:
    """The ledger of one config entry, on disk and in memory."""

    def __init__(
        self, hass: HomeAssistant, family: Family, rules: Rules | None = None
    ) -> None:
        self.hass = hass
        self.family = family
        self.rules = rules if rules is not None else Rules()
        self.ledger = Ledger()
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        # One change at a time, so a failed write can be rolled back without
        # losing a booking that another caller got an answer for.
        self._lock = asyncio.Lock()
        self._listeners: list[Callable[[], None]] = []
        self._unsub_midnight: CALLBACK_TYPE | None = None
        # The app times of the children, set by the setup (ADR-0010).
        self.usage: UsageRecorder | None = None

    # -- lifecycle --------------------------------------------------------

    async def async_load(self) -> None:
        """Read the ledger, match it to the children, credit missed days."""
        data = await self._store.async_load()
        if data is not None:
            try:
                self.ledger = Ledger.from_dict(data)
            except LedgerError as err:
                # Never start over with empty accounts: the file stays as it
                # is, and the entry fails until somebody looks at it.
                raise ConfigEntryError(f"stored ledger is unreadable: {err}") from err

        now = dt_util.utcnow()
        today = dt_util.as_local(now).date()
        for child_id in list(self.ledger.accounts):
            if child_id not in self.family.children:
                self.ledger.remove_account(child_id)
        for child_id in self.family.children:
            if child_id not in self.ledger.accounts:
                # The day before today, so the daily Nuces of the day a child
                # starts are credited at once (ADR-0003, amendment 2027-01-02).
                self.ledger.add_account(child_id, today - timedelta(days=1))
        self._credit_daily(now)
        await self._async_save()

        self._unsub_midnight = async_track_time_change(
            self.hass, self._async_midnight, hour=0, minute=0, second=0
        )

    @callback
    def async_unload(self) -> None:
        if self._unsub_midnight is not None:
            self._unsub_midnight()
            self._unsub_midnight = None
        self._listeners.clear()

    async def async_remove(self) -> None:
        """The integration is removed: its accounts go with it."""
        await self._store.async_remove()

    # -- changes ----------------------------------------------------------

    async def async_book(
        self,
        child: str,
        amount: int,
        kind: str,
        *,
        user: str | None = None,
        value: float | None = None,
        booking_id: str | None = None,
    ) -> dict[str, Any] | None:
        """Book through the ledger and return once it is on disk.

        Raises ``LedgerError`` when a rule is broken; a failed write undoes
        the booking and raises too, so no caller is told about a booking
        that a restart would forget.
        """
        async with self._lock:
            before = self.ledger.to_dict()
            booking = self.ledger.book(
                child,
                amount,
                kind,
                now=dt_util.utcnow(),
                user=user,
                value=value,
                booking_id=booking_id,
            )
            if booking is None:
                return None
            try:
                await self._async_save()
            except Exception:
                self.ledger = Ledger.from_dict(before)
                raise
        self._notify()
        return booking

    @callback
    def async_set_rules(self, family: Family, rules: Rules) -> None:
        """Take changed rules or Nuces per day without a reload.

        Balances and bookings stay as they are; new Nuces per day come with
        the next midnight, as the day that was credited never goes back.
        """
        if family == self.family and rules == self.rules:
            return
        self.family = family
        self.rules = rules
        self._notify()

    async def _async_midnight(self, now: datetime) -> None:
        async with self._lock:
            # Days without a booking (every child at 0) still move
            # ``last_daily``; that must reach the disk, or a restart after new
            # Nuces per day would credit those days (ADR-0003, ADR-0007).
            before = self.ledger.to_dict()
            booked = self._credit_daily(dt_util.utcnow())
            if self.ledger.to_dict() == before:
                return
            try:
                await self._async_save()
            except Exception:
                # Nobody waits for a timer: go back and try again at the next
                # midnight, which credits both days once.
                self.ledger = Ledger.from_dict(before)
                _LOGGER.exception("Could not save the daily Nuces")
                return
        if booked:
            self._notify()

    def _credit_daily(self, now: datetime) -> list[dict[str, Any]]:
        booked: list[dict[str, Any]] = []
        tz = dt_util.get_default_time_zone()
        for child in self.family.children.values():
            booked += self.ledger.credit_daily(
                child.child_id, child.nuces_per_day, now=now, tz=tz
            )
        return booked

    async def _async_save(self) -> None:
        await self._store.async_save(self.ledger.to_dict())

    # -- listeners --------------------------------------------------------

    @callback
    def async_add_listener(self, listener: Callable[[], None]) -> CALLBACK_TYPE:
        """Call ``listener`` after every change; returns the unsubscribe."""
        self._listeners.append(listener)

        @callback
        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    @callback
    def _notify(self) -> None:
        for listener in list(self._listeners):
            listener()
