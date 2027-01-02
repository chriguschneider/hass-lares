"""Commands of the setup on the page: the users, the parents (#83) and the
children (#84).

Listing the users and choosing the parents is for a parent, and for an
administrator while no chosen parent is an active user (``access == "setup"``,
ADR-0004). Adding, changing and removing children, and listing the tablets,
is for parents only. Every command checks the caller first. User IDs appear
only in these commands and in ``lares/setup``: never in another view, a log or
an error message.
"""

from __future__ import annotations

import asyncio
from types import MappingProxyType
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState, ConfigSubentry
from homeassistant.core import HomeAssistant, callback

from . import actions
from .access import Family, async_access, async_check_child, is_choosable, is_color
from .const import (
    CONF_COLOR,
    CONF_NAME,
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_PLAIN,
    CONF_SETUP_DONE,
    CONF_SETUP_STEP,
    CONF_TABLET,
    CONF_TABLETS,
    CONF_USER_ID,
    CONF_WAITING,
    DEFAULT_NUCES_PER_DAY,
    DOMAIN,
    SETUP_STEPS,
    SUBENTRY_CHILD,
)
from .rules import Rules
from .store import LaresStore
from .tablets import get_adapter

ERR_NO_PARENT = "no_parent"
ERR_UNKNOWN_USER = "unknown_user"
ERR_PARENT_IS_CHILD = "parent_is_child"
ERR_NOT_LOADED = "not_loaded"

# How often to look whether Lares is loaded again after a reload; the limit
# of the wait is actions.STORE_WAIT.
RELOAD_POLL = 0.05

# English for callers without texts; the page shows its own text per code.
_CHILD_ERRORS = {
    "no_name": "Enter a name",
    "not_whole": "Only whole Nuces, zero or more",
    "unknown_user": "No such user",
    "child_is_parent": "This user is a parent and cannot be a child as well",
    "user_taken": "This user belongs to another child already",
    "unknown_tablet": "No such tablet",
    "tablet_taken": "This tablet belongs to another child already",
}


@callback
def _announce(entry: Any, store: LaresStore) -> None:
    """Take what changed in place, at once; the next command must see it."""
    store.async_set_rules(Family.from_entry(entry), Rules.from_entry(entry))


@callback
def async_setup_setup_commands(hass: HomeAssistant) -> None:
    """Register the commands, once per Home Assistant run."""
    websocket_api.async_register_command(hass, ws_setup_users)
    websocket_api.async_register_command(hass, ws_setup_parents)
    websocket_api.async_register_command(hass, ws_setup_tablets)
    websocket_api.async_register_command(hass, ws_setup_child_add)
    websocket_api.async_register_command(hass, ws_setup_child_save)
    websocket_api.async_register_command(hass, ws_setup_child_remove)
    websocket_api.async_register_command(hass, ws_setup_step)
    websocket_api.async_register_command(hass, ws_setup_finish)
    websocket_api.async_register_command(hass, ws_setup_humour)


def _loaded(hass: HomeAssistant):
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return (entries[0], entries[0].runtime_data) if entries else (None, None)


async def _allowed_store(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict
) -> tuple[Any, LaresStore] | None:
    """The entry and store when the caller may set up, else an error sent."""
    entry, store = _loaded(hass)
    # Before anything else; without a loaded entry nobody may.
    if store is None or await async_access(
        hass, store.family, connection.user.id
    ) not in ("parent", "setup"):
        connection.send_error(
            msg["id"],
            websocket_api.ERR_UNAUTHORIZED,
            "Only a parent, or an administrator while there is none, can do this",
        )
        return None
    return entry, store


def _parent_store(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict
) -> tuple[Any, LaresStore] | None:
    """The entry and store when a parent asks, else an error sent. An
    administrator while there is no parent is not enough: children are the
    parents' to set up."""
    entry, store = _loaded(hass)
    # Before anything else; without a loaded entry nobody is a parent, and
    # that includes the time of a reload.
    if store is None or not store.family.is_parent(connection.user.id):
        connection.send_error(
            msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only a parent can do this"
        )
        return None
    return entry, store


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/setup/users"})
@websocket_api.async_response
async def ws_setup_users(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The users who can be parents, with their role in the family."""
    if (allowed := await _allowed_store(hass, connection, msg)) is None:
        return
    family = allowed[1].family
    users = []
    for user in await hass.auth.async_get_users():
        if not is_choosable(user):
            continue
        child = family.assigned(user.id)
        role = "parent" if family.is_parent(user.id) else "child" if child else None
        users.append(
            {
                "id": user.id,
                "name": user.name or user.id,
                "role": role,
                "child": child.child_id if child else None,
                "you": user.id == connection.user.id,
            }
        )
    users.sort(key=lambda item: item["name"].casefold())
    connection.send_result(msg["id"], {"users": users})


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/setup/parents", vol.Required("parents"): [str]}
)
@websocket_api.async_response
async def ws_setup_parents(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Replace the parents. Everything is checked before anything is stored."""
    if (allowed := await _allowed_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    # Without duplicates, in the order given.
    parents = list(dict.fromkeys(msg["parents"]))
    if not parents:
        connection.send_error(msg["id"], ERR_NO_PARENT, "Choose at least one parent")
        return
    for user_id in parents:
        if not is_choosable(await hass.auth.async_get_user(user_id)):
            connection.send_error(msg["id"], ERR_UNKNOWN_USER, "No such user")
            return
    if any(store.family.assigned(user_id) for user_id in parents):
        connection.send_error(
            msg["id"], ERR_PARENT_IS_CHILD, "A user of a child cannot be a parent"
        )
        return
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_PARENTS: parents}
    )
    # At once, not only when the update listener runs: the next command of
    # this caller must already see the new parents.
    store.async_set_rules(Family.from_entry(entry), Rules.from_entry(entry))
    connection.send_result(
        msg["id"],
        {"access": await async_access(hass, store.family, connection.user.id)},
    )


# -- the children (#84) ---------------------------------------------------------


def _nuces(value: Any) -> float:
    """A number; whether it is whole and not negative is the check's
    (``not_whole``), so the dialog and the commands refuse the same."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise vol.Invalid("Nuces per day must be a number")
    return value


def _color(value: Any) -> int:
    if not is_color(value):
        raise vol.Invalid("color must be a whole number from 0 to 9")
    return value


def _msg_tablets(msg: dict[str, Any], current: tuple[str, ...]) -> tuple[str, ...]:
    """The devices of a command: ``tablets``, the old ``tablet`` as a list of
    one (None empties it), else what the child has. Duplicates go, order stays."""
    if CONF_TABLETS in msg:
        chosen = msg[CONF_TABLETS]
    elif CONF_TABLET in msg:
        chosen = [msg[CONF_TABLET]] if msg[CONF_TABLET] else []
    else:
        return current
    return tuple(dict.fromkeys(item for item in chosen if item))


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/setup/tablets"})
@websocket_api.async_response
async def ws_setup_tablets(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The tablets a child can be given, with the child that has one; empty
    without a tablet integration (ADR-0005)."""
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    owners = {
        tablet: child.child_id
        for child in allowed[1].family.children.values()
        for tablet in child.tablets
    }
    connection.send_result(
        msg["id"],
        {
            "tablets": [
                {
                    "id": tablet.device_id,
                    "name": tablet.name,
                    "child": owners.get(tablet.device_id),
                }
                for tablet in get_adapter(hass).tablets(hass)
            ]
        },
    )


async def _async_refused(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    family: Family,
    child_id: str | None,
    **fields: Any,
) -> bool:
    """Send the error of the check, if any; True when one was sent."""
    error = await async_check_child(hass, family, child_id, **fields)
    if error is None:
        return False
    code = error[1]
    connection.send_error(msg["id"], code, _CHILD_ERRORS[code])
    return True


async def _async_reloaded(hass: HomeAssistant, entry: Any, before: LaresStore) -> bool:
    """Wait until the update listener has loaded Lares again.

    The changes of a subentry are callbacks that only start the listener as a
    task; the answer waits for the new store, so the caller's next command is
    not refused with ``unauthorized`` during the reload. False after
    ``STORE_WAIT``: the change stays stored all the same.
    """
    deadline = hass.loop.time() + actions.STORE_WAIT
    while True:
        if (
            entry.state is ConfigEntryState.LOADED
            and entry.runtime_data is not before
            and not entry.setup_lock.locked()
        ):
            return True
        remaining = deadline - hass.loop.time()
        if remaining <= 0:
            return False
        await asyncio.sleep(min(RELOAD_POLL, remaining))


async def _async_answer_after_reload(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    entry: Any,
    before: LaresStore,
    result: dict[str, Any],
) -> None:
    if await _async_reloaded(hass, entry, before):
        connection.send_result(msg["id"], result)
        return
    # The only error after which something is stored.
    connection.send_error(
        msg["id"], ERR_NOT_LOADED, "Stored, but Lares did not load again in time"
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/setup/child/add",
        vol.Required(CONF_NAME): str,
        vol.Optional(CONF_USER_ID): vol.Any(None, str),
        vol.Optional(CONF_NUCES_PER_DAY, default=DEFAULT_NUCES_PER_DAY): _nuces,
        # The old field replaces the list; both at once are refused.
        vol.Exclusive(CONF_TABLET, "devices"): vol.Any(None, str),
        vol.Exclusive(CONF_TABLETS, "devices"): [str],
        vol.Optional(CONF_COLOR): _color,
        # Waits for the end of the setup: no account until then (#85).
        vol.Optional(CONF_WAITING, default=False): bool,
    }
)
@websocket_api.async_response
async def ws_setup_child_add(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Add a child; answers once Lares is loaded with it."""
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    family = Family.from_entry(entry)
    name = msg[CONF_NAME].strip()
    user_id = msg.get(CONF_USER_ID) or None
    tablets = _msg_tablets(msg, ())
    nuces = msg[CONF_NUCES_PER_DAY]
    if await _async_refused(
        hass,
        connection,
        msg,
        family,
        None,
        name=name,
        user_id=user_id,
        nuces_per_day=nuces,
        tablets=tablets,
    ):
        return
    data: dict[str, Any] = {
        CONF_USER_ID: user_id,
        CONF_NUCES_PER_DAY: int(nuces),
        CONF_COLOR: msg.get(CONF_COLOR, family.free_color()),
    }
    if tablets:
        data[CONF_TABLETS] = list(tablets)
    if msg[CONF_WAITING]:
        data[CONF_WAITING] = True
    subentry = ConfigSubentry(
        data=MappingProxyType(data),
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )
    hass.config_entries.async_add_subentry(entry, subentry)
    if msg[CONF_WAITING]:
        # No reload: a waiting child has no device and no sensor.
        _announce(entry, store)
        connection.send_result(msg["id"], {"child": subentry.subentry_id})
        return
    await _async_answer_after_reload(
        hass, connection, msg, entry, store, {"child": subentry.subentry_id}
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/setup/child/save",
        vol.Required("child"): str,
        vol.Optional(CONF_NAME): str,
        # None clears them; a field that is missing stays as it is.
        vol.Optional(CONF_USER_ID): vol.Any(None, str),
        vol.Optional(CONF_NUCES_PER_DAY): _nuces,
        vol.Exclusive(CONF_TABLET, "devices"): vol.Any(None, str),
        vol.Exclusive(CONF_TABLETS, "devices"): [str],
        vol.Optional(CONF_COLOR): _color,
    }
)
@websocket_api.async_response
async def ws_setup_child_save(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Change a child. Only a new name reloads Lares; the rest is taken in
    place, and the account stays with the child either way."""
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    family = Family.from_entry(entry)
    child_id = msg["child"]
    child = family.children.get(child_id) or family.waiting.get(child_id)
    if child is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "No such child")
        return
    name = msg[CONF_NAME].strip() if CONF_NAME in msg else child.name
    user_id = (msg[CONF_USER_ID] or None) if CONF_USER_ID in msg else child.user_id
    tablets = _msg_tablets(msg, child.tablets)
    nuces = msg.get(CONF_NUCES_PER_DAY, child.nuces_per_day)
    if await _async_refused(
        hass,
        connection,
        msg,
        family,
        child_id,
        name=name,
        user_id=user_id,
        nuces_per_day=nuces,
        tablets=tablets,
    ):
        return
    subentry = entry.subentries[child_id]
    data = {
        **subentry.data,
        CONF_USER_ID: user_id,
        CONF_NUCES_PER_DAY: int(nuces),
    }
    data.pop(CONF_TABLET, None)
    if tablets:
        data[CONF_TABLETS] = list(tablets)
    else:
        data.pop(CONF_TABLETS, None)
    if CONF_COLOR in msg:
        data[CONF_COLOR] = msg[CONF_COLOR]
    renamed = name != subentry.title
    changed = hass.config_entries.async_update_subentry(
        entry, subentry, title=name, data=data
    )
    result = {"child": child_id}
    # A waiting child has no device that carries the name: no reload.
    if changed and renamed and child_id in family.children:
        await _async_answer_after_reload(hass, connection, msg, entry, store, result)
        return
    # At once, not only when the update listener runs: the next command must
    # already see the new user or tablet.
    _announce(entry, store)
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/setup/child/remove", vol.Required("child"): str}
)
@websocket_api.async_response
async def ws_setup_child_remove(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Remove a child with its account, bookings, device and sensor, as when
    it is removed in Home Assistant. Nothing is sent to its tablet."""
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    child_id = msg["child"]
    family = Family.from_entry(entry)
    if child_id not in family.children and child_id not in family.waiting:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "No such child")
        return
    # Also clears the device and the sensor; the reload closes the account.
    hass.config_entries.async_remove_subentry(entry, child_id)
    if child_id in family.waiting:
        _announce(entry, store)
        connection.send_result(msg["id"], {})
        return
    await _async_answer_after_reload(hass, connection, msg, entry, store, {})


# -- the end of the setup (#85) -------------------------------------------------


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/setup/step",
        vol.Required("step"): vol.All(int, vol.Range(min=1, max=SETUP_STEPS)),
    }
)
@websocket_api.async_response
async def ws_setup_step(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Store where the steps stand, so parents can go on on another device.
    Nothing is reloaded."""
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_SETUP_STEP: msg["step"]}
    )
    _announce(entry, store)
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/setup/finish", vol.Optional("child"): str}
)
@websocket_api.async_response
async def ws_setup_finish(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """A waiting child starts, or all do and the setup is done.

    The first daily Nuces are booked when Lares loads again; the answer comes
    then, with the children that started. Calling it again changes nothing.
    """
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    family = Family.from_entry(entry)
    if "child" in msg:
        child_id = msg["child"]
        if child_id not in family.waiting and child_id not in family.children:
            connection.send_error(
                msg["id"], websocket_api.ERR_NOT_FOUND, "No such child"
            )
            return
        starting = [child_id] if child_id in family.waiting else []
    else:
        starting = list(family.waiting)
        if not family.setup_done:
            hass.config_entries.async_update_entry(
                entry, options={**entry.options, CONF_SETUP_DONE: True}
            )
    for child_id in starting:
        subentry = entry.subentries[child_id]
        hass.config_entries.async_update_subentry(
            entry,
            subentry,
            data={k: v for k, v in subentry.data.items() if k != CONF_WAITING},
        )
    result = {"children": starting}
    if starting:
        await _async_answer_after_reload(hass, connection, msg, entry, store, result)
        return
    _announce(entry, store)
    connection.send_result(msg["id"], result)


# -- humour (#93) ---------------------------------------------------------------


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/setup/humour", vol.Required("plain"): bool}
)
@websocket_api.async_response
async def ws_setup_humour(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Switch the jokes of the page off (``plain``) or on, for the household.
    Nothing is reloaded: only texts change."""
    if (allowed := _parent_store(hass, connection, msg)) is None:
        return
    entry, store = allowed
    hass.config_entries.async_update_entry(
        entry, options={**entry.options, CONF_PLAIN: msg["plain"]}
    )
    _announce(entry, store)
    connection.send_result(msg["id"], {})
