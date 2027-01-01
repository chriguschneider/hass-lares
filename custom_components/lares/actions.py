"""Actions for parents: give, take, pay out, release, stop, lock and unlock
(ADR-0003 to 5).

Every action looks at ``context.user_id`` before it looks at anything else, and
only a parent gets through. Nobody else changes a balance or a tablet: not a
child, not an administrator who is no parent, not a call without a user.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import voluptuous as vol
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
    callback,
)
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util import dt as dt_util

from .const import DOMAIN, SIGNAL_FAMILY_CHANGED
from .ledger import (
    KIND_GIVEN,
    KIND_POCKET_MONEY,
    KIND_TABLET,
    KIND_TAKEN,
    NotEnoughNuces,
)
from .store import LaresStore
from .tablets import TabletError, get_adapter

SERVICE_GIVE = "give"
SERVICE_TAKE = "take"
SERVICE_PAY_OUT = "pay_out"
SERVICE_RELEASE = "release"
SERVICE_STOP_TABLET = "stop_tablet"
SERVICE_LOCK_TABLET = "lock_tablet"
SERVICE_UNLOCK_TABLET = "unlock_tablet"
# Two actions and no toggle: the caller says which state it wants, so a wrong
# idea of the current one never turns a lock into an unlock.
_LOCK_SERVICES = {SERVICE_LOCK_TABLET: True, SERVICE_UNLOCK_TABLET: False}

ATTR_DEVICE_ID = "device_id"
ATTR_NUCES = "nuces"

# Why a release or a stop was refused, besides the reasons of the tablet
# (tablets.TabletError); each is a translation key and an error code.
NO_TABLET = "no_tablet"
RELEASE_RUNNING = "release_running"
NOT_BOOKED = "time_given_not_booked"

# After the time has arrived the booking goes to the store loaded *now*: a
# settings change reloads the entry while Google works. Wait this long for it.
STORE_WAIT = 10.0
STORE_POLL = 0.5

# Children with a release waiting or under way, for this Home Assistant run:
# not in the store, because an entry reload must not forget one that still
# waits.
_RELEASES_RUNNING = f"{DOMAIN}_releases_running"
# One lock per tablet for release, stop, lock and unlock, in hass.data for the
# same reason: a release during an unlock would still read the tablet as
# locked false and send a bonus that opens it (docs/upstream.md).
_TABLET_TURNS = f"{DOMAIN}_tablet_turns"


USE_OFF = "use_off"
DAILY_LIMIT = "daily_limit"
# The store or the child was gone when the turn came; nothing was sent.
NOT_LOADED = "not_loaded"
NO_CHILD = "no_child"


class ReleaseRefused(Exception):
    """A use, a release or a stop did not happen (or not completely); see
    ``reason``, and ``placeholders`` for the numbers its text names."""

    def __init__(self, reason: str, placeholders: dict[str, str] | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.placeholders = placeholders


def whole_nuces(value: Any) -> int:
    """A positive whole number; 3.0 from a number field is fine, 2.5 is not."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise vol.Invalid("Nuces must be a whole number")
    if value != int(value):
        raise vol.Invalid("Nuces must be a whole number")
    if value < 1:
        raise vol.Invalid("Nuces must be 1 or more")
    return int(value)


SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_DEVICE_ID): cv.string,
        vol.Required(ATTR_NUCES): whole_nuces,
    }
)
STOP_SCHEMA = vol.Schema({vol.Required(ATTR_DEVICE_ID): cv.string})


def _loaded_store(hass: HomeAssistant) -> LaresStore:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="not_loaded"
        )
    return entries[0].runtime_data


def _child_id(hass: HomeAssistant, store: LaresStore, device_id: str) -> str:
    device = dr.async_get(hass).async_get(device_id)
    if device is not None:
        for domain, identifier in device.identifiers:
            if domain == DOMAIN and identifier in store.family.children:
                return identifier
    raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_child")


async def _current_store(hass: HomeAssistant) -> LaresStore | None:
    """The store that is loaded now, waiting a few seconds for a reload."""
    deadline = hass.loop.time() + STORE_WAIT
    while True:
        entries = hass.config_entries.async_loaded_entries(DOMAIN)
        if entries:
            return entries[0].runtime_data
        remaining = deadline - hass.loop.time()
        if remaining <= 0:
            return None
        await asyncio.sleep(min(STORE_POLL, remaining))


async def async_book_use(
    store: LaresStore, user: str | None, child_id: str, use: str, nuces: int
) -> dict[str, Any]:
    """Give, take or pay out for a parent; shared by the actions and the page.

    Checks the user again, so no caller can forget it. Raises ``Unauthorized``
    for anybody but a parent, ``ReleaseRefused`` for a pay out while pocket
    money is off and ``NotEnoughNuces`` for one the balance does not cover.
    """
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(permission=use)
    # The value now; the booking keeps it, whatever the rules say later.
    money = store.rules.money
    if use == SERVICE_GIVE:
        await store.async_book(child_id, nuces, KIND_GIVEN, user=user)
    elif use == SERVICE_TAKE:
        await store.async_book(child_id, -nuces, KIND_TAKEN, user=user)
    else:
        if not store.rules.pocket_money:
            raise ReleaseRefused(USE_OFF)
        await store.async_book(
            child_id, -nuces, KIND_POCKET_MONEY, user=user, value=money
        )
    result: dict[str, Any] = {
        "nuces": nuces,
        "balance": store.ledger.balance(child_id),
    }
    if use == SERVICE_PAY_OUT:
        result["money"] = round(nuces * money, 2)
        result["value"] = money
    return result


def _check_limit(store: LaresStore, child_id: str, minutes: int) -> None:
    """Refuse a release beyond the limit of the day, saying what is left.

    Counts what was released by the bookings of the local day, so a stopped
    tablet gives nothing back (ADR-0003).
    """
    limit = store.rules.tablet_limit
    if limit is None:
        return
    released = store.ledger.tablet_minutes(
        child_id, dt_util.now().date(), dt_util.get_default_time_zone()
    )
    left = max(int(limit - released), 0)
    if minutes > left:
        raise ReleaseRefused(
            DAILY_LIMIT,
            {
                "minutes_left": str(left),
                "nuces_left": str(left // store.rules.minutes),
            },
        )


def _check_release(store: LaresStore, child_id: str, nuces: int) -> tuple[int, int]:
    """Refuse a release the rules or the balance do not allow now; else the
    value of a Nux, which the booking keeps, and the minutes to give."""
    if not store.rules.tablet:
        raise ReleaseRefused(USE_OFF)
    # Checked before the tablet gets anything, and booked again afterwards.
    if store.ledger.balance(child_id) < nuces:
        raise NotEnoughNuces(f"{nuces} needed")
    value = store.rules.minutes
    minutes = nuces * value
    _check_limit(store, child_id, minutes)
    return value, minutes


def _tablet_of(store: LaresStore, child_id: str) -> str:
    tablet = store.family.children[child_id].tablet
    if tablet is None:
        raise ReleaseRefused(NO_TABLET)
    return tablet


@callback
def _announce(hass: HomeAssistant) -> None:
    """Send the view to open pages now. A tablet changes without a booking,
    so no store listener does it, and the next minute would show old values."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if entries:
        async_dispatcher_send(hass, SIGNAL_FAMILY_CHANGED, entries[0].runtime_data)


@asynccontextmanager
async def _tablet_turn(
    hass: HomeAssistant, user: str, child_id: str, tablet: str, permission: str
) -> AsyncIterator[tuple[LaresStore, str]]:
    """Wait for the turn of the tablet; then the store and the tablet as they
    are now, checked again, because the wait can take minutes.

    Only one of release, stop, lock and unlock talks to a tablet at a time.
    A cancelled wait gives the turn back. Open pages are told afterwards in
    every case, as the tablet may have changed even when something failed.
    """
    turns: dict[str, asyncio.Lock] = hass.data.setdefault(_TABLET_TURNS, {})
    try:
        while True:
            lock = turns.setdefault(tablet, asyncio.Lock())
            await lock.acquire()
            try:
                # The store loaded now, after a reload during the wait.
                store = await _current_store(hass)
                if store is None:
                    raise ReleaseRefused(NOT_LOADED)
                if not store.family.is_parent(user):
                    raise Unauthorized(permission=permission)
                if child_id not in store.family.children:
                    raise ReleaseRefused(NO_CHILD)
                current = _tablet_of(store, child_id)
            except BaseException:
                lock.release()
                raise
            if current == tablet:
                break
            # The child was given another tablet meanwhile: wait for that one.
            lock.release()
            tablet = current
        try:
            yield store, tablet
        finally:
            lock.release()
    finally:
        _announce(hass)


async def async_release(
    hass: HomeAssistant, store: LaresStore, user: str | None, child_id: str, nuces: int
) -> dict[str, Any]:
    """Nuces as tablet time, in the order of ADR-0005; shared with the page.

    The time first, then the booking: nothing is booked unless the tablet
    reports more time than before. One release per child at a time, and it
    waits for whatever else happens on the tablet; another child is not held
    up. Raises ``Unauthorized`` for anybody but a parent, ``NotEnoughNuces``
    and ``ReleaseRefused``.
    """
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(permission=SERVICE_RELEASE)
    if not store.rules.tablet:
        raise ReleaseRefused(USE_OFF)
    tablet = _tablet_of(store, child_id)
    running: set[str] = hass.data.setdefault(_RELEASES_RUNNING, set())
    if child_id in running:
        # A double tap never books twice, also while the first one waits.
        raise ReleaseRefused(RELEASE_RUNNING)
    # Cheap checks to answer at once; all of them count again once it is the
    # tablet's turn.
    _check_release(store, child_id, nuces)

    running.add(child_id)
    try:
        async with _tablet_turn(hass, user, child_id, tablet, SERVICE_RELEASE) as (
            store,
            tablet,
        ):
            # The rules and the balance now, before the tablet gets anything.
            value, minutes = _check_release(store, child_id, nuces)
            try:
                reading = await get_adapter(hass).async_add_time(hass, tablet, minutes)
            except TabletError as err:
                raise ReleaseRefused(err.reason) from err
            # Not the store from before the wait: a reload may have replaced
            # it, and a booking in the old one would be overwritten by the new.
            store = await _current_store(hass)
            if store is None or child_id not in store.family.children:
                raise ReleaseRefused(NOT_BOOKED)
            try:
                await store.async_book(
                    child_id, -nuces, KIND_TABLET, user=user, value=value
                )
            except NotEnoughNuces as err:
                # Paid out or spent while Google was busy. The time stays:
                # what happens on a tablet never changes the account
                # afterwards, and the mistake is in favour of the child
                # (ADR-0003, ADR-0005).
                raise ReleaseRefused(NOT_BOOKED) from err
    finally:
        running.discard(child_id)
    return {
        "nuces": nuces,
        "minutes": minutes,
        "balance": store.ledger.balance(child_id),
        "time_left": reading.time_left,
        "ends_at": reading.ends_at.isoformat() if reading.ends_at else None,
    }


async def async_stop_tablet(
    hass: HomeAssistant, store: LaresStore, user: str | None, child_id: str
) -> dict[str, Any]:
    """End all time on the child's tablet; the account stays as it is.

    ``stopped`` is whether the tablet already reports it; False is accepted
    but not seen yet.
    """
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(permission=SERVICE_STOP_TABLET)
    tablet = _tablet_of(store, child_id)
    async with _tablet_turn(hass, user, child_id, tablet, SERVICE_STOP_TABLET) as (
        _store,
        tablet,
    ):
        try:
            stopped = await get_adapter(hass).async_stop(hass, tablet)
        except TabletError as err:
            raise ReleaseRefused(err.reason) from err
    return {"stopped": stopped}


async def async_set_tablet_lock(
    hass: HomeAssistant,
    store: LaresStore,
    user: str | None,
    child_id: str,
    locked: bool,
) -> dict[str, Any]:
    """Lock or unlock the child's tablet; the account and the time stay.

    Answers once the tablet reports the new state. Raises ``Unauthorized``
    for anybody but a parent and ``ReleaseRefused`` when it did not happen.
    """
    service = SERVICE_LOCK_TABLET if locked else SERVICE_UNLOCK_TABLET
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(permission=service)
    tablet = _tablet_of(store, child_id)
    # Waits for the turn and is not refused: afterwards the adapter reads the
    # lock state fresh, so an unlock after an unlock finds the tablet open.
    async with _tablet_turn(hass, user, child_id, tablet, service) as (
        _store,
        tablet,
    ):
        try:
            reading = await get_adapter(hass).async_set_locked(hass, tablet, locked)
        except TabletError as err:
            raise ReleaseRefused(err.reason) from err
    return {"locked": reading.locked}


async def _async_handle(hass: HomeAssistant, call: ServiceCall) -> ServiceResponse:
    store = _loaded_store(hass)
    user = call.context.user_id
    # Before anything else (ADR-0004); a missing user is nobody's.
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(context=call.context, permission=call.service)

    child_id = _child_id(hass, store, call.data[ATTR_DEVICE_ID])
    if call.service == SERVICE_STOP_TABLET:
        try:
            await async_stop_tablet(hass, store, user, child_id)
        except ReleaseRefused as err:
            raise _refused(err) from None
        return None
    if call.service in _LOCK_SERVICES:
        try:
            await async_set_tablet_lock(
                hass, store, user, child_id, _LOCK_SERVICES[call.service]
            )
        except ReleaseRefused as err:
            raise _refused(err) from None
        return None
    nuces: int = call.data[ATTR_NUCES]

    try:
        if call.service == SERVICE_RELEASE:
            result = await async_release(hass, store, user, child_id, nuces)
        else:
            result = await async_book_use(store, user, child_id, call.service, nuces)
    except ReleaseRefused as err:
        raise _refused(err) from None
    except NotEnoughNuces:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="not_enough_nuces",
            translation_placeholders={
                "needed": str(nuces),
                "available": str(max(store.ledger.balance(child_id), 0)),
            },
        ) from None
    return result if call.service in (SERVICE_PAY_OUT, SERVICE_RELEASE) else None


def _refused(err: ReleaseRefused) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key=err.reason,
        translation_placeholders=err.placeholders,
    )


@callback
def async_setup_actions(hass: HomeAssistant) -> None:
    """Register the actions, once per Home Assistant run."""

    async def handle(call: ServiceCall) -> ServiceResponse:
        return await _async_handle(hass, call)

    for name, schema, response in (
        (SERVICE_GIVE, SCHEMA, SupportsResponse.NONE),
        (SERVICE_TAKE, SCHEMA, SupportsResponse.NONE),
        (SERVICE_PAY_OUT, SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_RELEASE, SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_STOP_TABLET, STOP_SCHEMA, SupportsResponse.NONE),
        (SERVICE_LOCK_TABLET, STOP_SCHEMA, SupportsResponse.NONE),
        (SERVICE_UNLOCK_TABLET, STOP_SCHEMA, SupportsResponse.NONE),
    ):
        hass.services.async_register(
            DOMAIN, name, handle, schema=schema, supports_response=response
        )
