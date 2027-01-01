"""Commands of the setup on the page: list the users, choose the parents (#83).

For a parent, and for an administrator while no chosen parent is an active
user (``access == "setup"``, ADR-0004). Every command checks the caller first.
User IDs appear only in these two commands: never in the view, a log or an
error message.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .access import Family, async_access
from .const import CONF_PARENTS, DOMAIN
from .rules import Rules
from .store import LaresStore

ERR_NO_PARENT = "no_parent"
ERR_UNKNOWN_USER = "unknown_user"
ERR_PARENT_IS_CHILD = "parent_is_child"


@callback
def async_setup_setup_commands(hass: HomeAssistant) -> None:
    """Register the commands, once per Home Assistant run."""
    websocket_api.async_register_command(hass, ws_setup_users)
    websocket_api.async_register_command(hass, ws_setup_parents)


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


def _is_choosable(user: Any) -> bool:
    return user is not None and user.is_active and not user.system_generated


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
        if not _is_choosable(user):
            continue
        child = family.child_of(user.id)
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
        if not _is_choosable(await hass.auth.async_get_user(user_id)):
            connection.send_error(msg["id"], ERR_UNKNOWN_USER, "No such user")
            return
    if any(store.family.child_of(user_id) for user_id in parents):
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
