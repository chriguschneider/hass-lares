"""The page in the sidebar (ADR-0006) and its websocket commands (ADR-0004).

Registered with ``panel_custom`` on every setup and removed on every unload,
so the page comes and goes with the entry and its option without a restart.
Dashboards do not load it: nothing is added with ``add_extra_js_url``.

The commands are registered once per Home Assistant run, not per entry: a
changed parent or child reloads the entry, and an open page must get the new
view instead of losing its subscription. The server decides what a user sees;
no user ID leaves it, only the names of parents, and only to a parent.
"""

from __future__ import annotations

import hashlib
import logging
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)
from homeassistant.helpers.event import async_track_time_interval

from .actions import (
    SERVICE_GIVE,
    SERVICE_PAY_OUT,
    SERVICE_TAKE,
    ReleaseRefused,
    async_book_use,
    async_release,
    async_set_tablet_lock,
    async_stop_tablet,
    whole_nuces,
)
from .const import DOMAIN, NUX_MONEY_VALUE, NUX_TABLET_MINUTES
from .ledger import NotEnoughNuces
from .store import LaresStore
from .tablets import TabletReading, get_adapter

_LOGGER = logging.getLogger(__name__)

# Sent with the store after every change and after setup, with None when the
# entry is unloaded.
SIGNAL_FAMILY_CHANGED = f"{DOMAIN}_family_changed"
ERR_NOT_LOADED = "not_loaded"
ERR_NOT_ENOUGH_NUCES = "not_enough_nuces"

PAGE_URL_PATH = DOMAIN
PAGE_ELEMENT = "lares-page"
PAGE_FILENAME = "lares-page.js"
PAGE_TITLE = "Lares"
PAGE_ICON = "mdi:account-child-circle"
FRONTEND_DIR = Path(__file__).parent / "frontend"
# Not below /lares: the frontend answers every path whose first segment is a
# panel with its index page, which would shadow the files.
STATIC_URL_BASE = f"/{DOMAIN}_static"
_STATIC_PATHS = f"{DOMAIN}_page_static_paths"
# Tablet values change without a booking; Family Link polls them about once a
# minute (docs/upstream.md, "Cadence and limits"), so an open page gets the
# view again as often.
TABLET_REFRESH = timedelta(minutes=1)


def fingerprint(directory: Path) -> str:
    """A short hash over the names and content of every file below directory.

    The files are served from a folder of this name, so after an update all
    modules change together and no browser mixes a cached old one in.
    """
    digest = hashlib.sha256()
    for path in sorted(p for p in directory.rglob("*") if p.is_file()):
        digest.update(path.relative_to(directory).as_posix().encode())
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()[:12]


async def async_register_page(hass: HomeAssistant) -> bool:
    """Serve frontend/ and add the page; False when the address is taken."""
    fp = await hass.async_add_executor_job(fingerprint, FRONTEND_DIR)
    base = f"{STATIC_URL_BASE}/{fp}"
    # HA cannot unregister a static path and registering one twice raises:
    # each folder is added once per HA run.
    registered: set[str] = hass.data.setdefault(_STATIC_PATHS, set())
    if base not in registered:
        await hass.http.async_register_static_paths(
            # The name changes with the content, so caching is safe.
            [StaticPathConfig(base, str(FRONTEND_DIR), cache_headers=True)]
        )
        registered.add(base)

    try:
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=PAGE_URL_PATH,
            webcomponent_name=PAGE_ELEMENT,
            sidebar_title=PAGE_TITLE,
            sidebar_icon=PAGE_ICON,
            module_url=f"{base}/{PAGE_FILENAME}",
            embed_iframe=False,
            require_admin=False,
        )
    except ValueError:
        _LOGGER.warning(
            "The address /%s is taken by another panel; Lares works without its page",
            PAGE_URL_PATH,
        )
        return False
    return True


@callback
def async_unregister_page(hass: HomeAssistant) -> None:
    """Remove the page. Only called when it was ours."""
    frontend.async_remove_panel(hass, PAGE_URL_PATH, warn_if_unknown=False)


# -- commands ---------------------------------------------------------------


@callback
def async_setup_commands(hass: HomeAssistant) -> None:
    """Register the commands of the page, once per Home Assistant run."""
    websocket_api.async_register_command(hass, ws_family)
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_book)
    websocket_api.async_register_command(hass, ws_release)
    websocket_api.async_register_command(hass, ws_stop_tablet)
    websocket_api.async_register_command(hass, ws_lock_tablet)
    websocket_api.async_register_command(hass, ws_unlock_tablet)


@callback
def async_announce_store(hass: HomeAssistant, store: LaresStore) -> CALLBACK_TYPE:
    """Tell open pages about this store now and after every change.

    Returns the callback for unload, which also tells them it is gone.
    """
    remove = store.async_add_listener(
        lambda: async_dispatcher_send(hass, SIGNAL_FAMILY_CHANGED, store)
    )
    async_dispatcher_send(hass, SIGNAL_FAMILY_CHANGED, store)

    @callback
    def unload() -> None:
        remove()
        async_dispatcher_send(hass, SIGNAL_FAMILY_CHANGED, None)

    return unload


def _loaded_store(hass: HomeAssistant) -> LaresStore | None:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return entries[0].runtime_data if entries else None


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def _tablet_view(reading: TabletReading) -> dict[str, Any]:
    """What the page shows of a tablet; ``None`` is unknown, never 0."""
    return {
        "time_left": reading.time_left,
        "ends_at": _iso(reading.ends_at),
        "screen_time_today": reading.screen_time_today,
        "bedtime": _iso(reading.next_bedtime),
        "locked": reading.locked,
    }


async def async_family_view(
    hass: HomeAssistant, store: LaresStore, user_id: str
) -> dict[str, Any]:
    """What this user sees: children, the worth of a Nux, whether a parent.

    The colour of a child is its place in the whole family, so a child sees
    itself in the same colour as its parents see it.
    """
    family = store.family
    colours = {child_id: index for index, child_id in enumerate(family.children)}
    parent = family.is_parent(user_id)
    adapter = get_adapter(hass)
    children = []
    for child in family.visible_children(user_id):
        item: dict[str, Any] = {
            "id": child.child_id,
            "name": child.name,
            "balance": store.ledger.balance(child.child_id),
            "color": colours[child.child_id],
        }
        # Only with a tablet: the page leaves its values out, not empty.
        if child.tablet is not None:
            item["tablet"] = _tablet_view(adapter.read(hass, child.tablet))
        children.append(item)
    view: dict[str, Any] = {
        "parent": parent,
        "children": children,
        "nux": {
            "minutes": NUX_TABLET_MINUTES,
            "money": NUX_MONEY_VALUE,
            "currency": hass.config.currency,
        },
    }
    if parent:
        names = []
        for parent_id in sorted(family.parents):
            user = await hass.auth.async_get_user(parent_id)
            if user is not None and user.name:
                names.append(user.name)
        view["parents"] = sorted(names)
    return view


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/family"})
@websocket_api.async_response
async def ws_family(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The view of the user who asks."""
    store = _loaded_store(hass)
    if store is None:
        connection.send_error(msg["id"], ERR_NOT_LOADED, "Lares is not loaded")
        return
    connection.send_result(
        msg["id"], await async_family_view(hass, store, connection.user.id)
    )


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@callback
def ws_subscribe(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The view now, after every change and every minute; ``None`` while Lares
    is not loaded.

    The view is worked out again for every change, so somebody who stops
    being a parent or a child gets the new one with the next message.
    """
    msg_id = msg["id"]
    user_id = connection.user.id
    # Only the newest change is sent: a slower older one must not overwrite it.
    state = {"latest": 0, "open": True}

    async def send(store: LaresStore | None, number: int) -> None:
        view = None if store is None else await async_family_view(hass, store, user_id)
        if state["open"] and number == state["latest"]:
            connection.send_message(websocket_api.event_message(msg_id, view))

    @callback
    def changed(store: LaresStore | None) -> None:
        state["latest"] += 1
        hass.async_create_task(send(store, state["latest"]), eager_start=True)

    @callback
    def tick(_now: datetime) -> None:
        # Only while loaded: an unload sent None already, once is enough.
        if (store := _loaded_store(hass)) is not None:
            changed(store)

    remove = async_dispatcher_connect(hass, SIGNAL_FAMILY_CHANGED, changed)
    remove_tick = async_track_time_interval(hass, tick, TABLET_REFRESH)

    @callback
    def unsubscribe() -> None:
        state["open"] = False
        remove()
        remove_tick()

    connection.subscriptions[msg_id] = unsubscribe
    connection.send_result(msg_id)
    changed(_loaded_store(hass))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/book",
        vol.Required("child"): str,
        vol.Required("use"): vol.In([SERVICE_GIVE, SERVICE_TAKE, SERVICE_PAY_OUT]),
        vol.Required("nuces"): whole_nuces,
    }
)
@websocket_api.async_response
async def ws_book(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Give, take or pay out, for parents only (ADR-0004)."""
    if (store := _parent_store(hass, connection, msg)) is None:
        return
    user_id = connection.user.id
    child_id = msg["child"]
    try:
        result = await async_book_use(
            store, user_id, child_id, msg["use"], msg["nuces"]
        )
    except NotEnoughNuces:
        connection.send_error(
            msg["id"],
            ERR_NOT_ENOUGH_NUCES,
            f"{msg['nuces']} Nuces needed, but only "
            f"{max(store.ledger.balance(child_id), 0)} there",
        )
        return
    connection.send_result(msg["id"], result)


def _parent_store(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict
) -> LaresStore | None:
    """The store when a parent asks about a known child, else an error sent."""
    store = _loaded_store(hass)
    # Before anything else; without a loaded entry nobody is a parent.
    if store is None or not store.family.is_parent(connection.user.id):
        connection.send_error(
            msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only a parent can do this"
        )
        return None
    if msg["child"] not in store.family.children:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "No such child")
        return None
    return store


# English for the log and for callers without texts; the page shows its own
# text for each code.
_REFUSED = {
    "no_tablet": "This child has no tablet",
    "release_running": "Time for this child is being released already",
    "time_left_unknown": "The tablet does not say how much time is left",
    "tablet_refused": "The tablet did not accept it",
    "no_more_time": "The tablet showed no more time after 90 seconds",
    "tablet_locked": "The tablet is locked",
    "time_given_not_booked": "The time was given, but the Nuces were not booked",
    "lock_unknown": "The tablet does not say whether it is locked",
    "lock_not_confirmed": "The tablet did not report the new state after 90 seconds",
}


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/release",
        vol.Required("child"): str,
        vol.Required("nuces"): whole_nuces,
    }
)
@websocket_api.async_response
async def ws_release(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Nuces as tablet time, for parents only (ADR-0004, ADR-0005).

    Answers only once the time is there or the release failed, which takes as
    long as Google does; the page shows that it is under way.
    """
    if (store := _parent_store(hass, connection, msg)) is None:
        return
    child_id = msg["child"]
    try:
        result = await async_release(
            hass, store, connection.user.id, child_id, msg["nuces"]
        )
    except NotEnoughNuces:
        connection.send_error(
            msg["id"],
            ERR_NOT_ENOUGH_NUCES,
            f"{msg['nuces']} Nuces needed, but only "
            f"{max(store.ledger.balance(child_id), 0)} there",
        )
        return
    except ReleaseRefused as err:
        connection.send_error(msg["id"], err.reason, _REFUSED[err.reason])
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/stop_tablet", vol.Required("child"): str}
)
@websocket_api.async_response
async def ws_stop_tablet(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """End all time on the child's tablet, for parents only; no booking."""
    if (store := _parent_store(hass, connection, msg)) is None:
        return
    try:
        await async_stop_tablet(hass, store, connection.user.id, msg["child"])
    except ReleaseRefused as err:
        connection.send_error(msg["id"], err.reason, _REFUSED[err.reason])
        return
    connection.send_result(msg["id"])


async def _async_set_lock(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    locked: bool,
) -> None:
    if (store := _parent_store(hass, connection, msg)) is None:
        return
    try:
        result = await async_set_tablet_lock(
            hass, store, connection.user.id, msg["child"], locked
        )
    except ReleaseRefused as err:
        connection.send_error(msg["id"], err.reason, _REFUSED[err.reason])
        return
    # No booking tells open pages about it, so the new state is sent here
    # rather than with the next minute.
    if (current := _loaded_store(hass)) is not None:
        async_dispatcher_send(hass, SIGNAL_FAMILY_CHANGED, current)
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/lock_tablet", vol.Required("child"): str}
)
@websocket_api.async_response
async def ws_lock_tablet(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Lock the child's tablet, for parents only; answers once it is locked."""
    await _async_set_lock(hass, connection, msg, True)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/unlock_tablet", vol.Required("child"): str}
)
@websocket_api.async_response
async def ws_unlock_tablet(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Unlock the child's tablet, for parents only; answers once it is so."""
    await _async_set_lock(hass, connection, msg, False)
