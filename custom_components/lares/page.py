"""The page in the sidebar (ADR-0006) and its websocket commands (ADR-0004).

Registered with ``panel_custom`` on every setup and removed on every unload,
so the page comes and goes with the entry and its option without a restart.
Dashboards do not load it. The one exception is the small icon set of the
sidebar entry, added with ``add_extra_js_url`` together with the page: the
sidebar is drawn before any panel module is loaded.

The commands are registered once per Home Assistant run, not per entry: a
changed parent or child reloads the entry, and an open page must get the new
view instead of losing its subscription. The server decides what a user sees.
No ID of a parent leaves it, only their names, and only to a parent. The user
IDs of the children go to a parent in the setup alone (#84); the IDs of their
devices go to a parent in the setup and in the view, because a command names
the device (ADR-0009), never to a child.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import asdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)
from homeassistant.helpers.event import (
    TrackStates,
    async_track_state_change_filtered,
    async_track_time_interval,
)
from homeassistant.util import dt as dt_util

from .access import Family, async_access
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
from .const import (
    DOMAIN,
    MAX_MINUTES,
    MIN_NUX_MINUTES,
    SIGNAL_FAMILY_CHANGED,
)
from .ledger import (
    KIND_DAILY,
    KIND_GIVEN,
    KIND_POCKET_MONEY,
    KIND_TABLET,
    KIND_TAKEN,
    NotEnoughNuces,
)
from .rules import Rules
from .sidebar import ws_sidebar
from .statistics import PERIODS, async_screen_week, async_statistics, window
from .store import LaresStore
from .tablets import App, AppsReading, TabletReading, get_adapter

_LOGGER = logging.getLogger(__name__)

ERR_NOT_LOADED = "not_loaded"
ERR_NOT_ENOUGH_NUCES = "not_enough_nuces"

PAGE_URL_PATH = DOMAIN
PAGE_ELEMENT = "lares-page"
PAGE_FILENAME = "lares-page.js"
PAGE_TITLE = "Lares"
# Defined by ICONS_FILENAME, window.customIcons["lares"].
PAGE_ICON = f"{DOMAIN}:{DOMAIN}"
ICONS_FILENAME = "lares-icons.js"
FRONTEND_DIR = Path(__file__).parent / "frontend"
# Not below /lares: the frontend answers every path whose first segment is a
# panel with its index page, which would shadow the files.
STATIC_URL_BASE = f"/{DOMAIN}_static"
_STATIC_PATHS = f"{DOMAIN}_page_static_paths"
_ICONS_URL = f"{DOMAIN}_page_icons_url"
# Tablet values change without a booking; Family Link polls them about once a
# minute (docs/upstream.md, "Cadence and limits"), so an open page gets the
# view again as often.
TABLET_REFRESH = timedelta(minutes=1)
# Without a value from any tablet for this long, the connection is a problem.
CONNECTION_STALE = timedelta(minutes=15)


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
    """Serve frontend/, add the icon set and the page; False when the address
    is taken, and then without the icon set."""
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

    # Before the panel, so an open frontend has the set when it draws the
    # entry; the module redraws it when it comes later all the same.
    icons_url = f"{base}/{ICONS_FILENAME}"
    frontend.add_extra_js_url(hass, icons_url)
    hass.data[_ICONS_URL] = icons_url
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
        _remove_icons(hass)
        return False
    return True


@callback
def _remove_icons(hass: HomeAssistant) -> None:
    if (icons_url := hass.data.pop(_ICONS_URL, None)) is not None:
        frontend.remove_extra_js_url(hass, icons_url)


@callback
def async_unregister_page(hass: HomeAssistant) -> None:
    """Remove the page and its icon set. Only called when it was ours."""
    frontend.async_remove_panel(hass, PAGE_URL_PATH, warn_if_unknown=False)
    _remove_icons(hass)


# -- commands ---------------------------------------------------------------


@callback
def async_setup_commands(hass: HomeAssistant) -> None:
    """Register the commands of the page, once per Home Assistant run."""
    websocket_api.async_register_command(hass, ws_family)
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_bookings)
    websocket_api.async_register_command(hass, ws_week)
    websocket_api.async_register_command(hass, ws_apps)
    websocket_api.async_register_command(hass, ws_screen_week)
    websocket_api.async_register_command(hass, ws_statistics)
    websocket_api.async_register_command(hass, ws_book)
    websocket_api.async_register_command(hass, ws_rules)
    websocket_api.async_register_command(hass, ws_setup)
    websocket_api.async_register_command(hass, ws_release)
    websocket_api.async_register_command(hass, ws_stop_tablet)
    websocket_api.async_register_command(hass, ws_lock_tablet)
    websocket_api.async_register_command(hass, ws_unlock_tablet)
    # Open to every signed-in user, about themselves only (#94).
    websocket_api.async_register_command(hass, ws_sidebar)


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
        "length": reading.length,
        "screen_time_today": reading.screen_time_today,
        "bedtime": _iso(reading.next_bedtime),
        "locked": reading.locked,
    }


def _device_view(hass: HomeAssistant, device_id: str, parent: bool) -> dict[str, Any]:
    """One device of a child: its name and values; the ID only for a parent,
    who names it in a command (ADR-0009). A device that is gone keeps its
    place, with ``name`` None and unknown values."""
    adapter = get_adapter(hass)
    view: dict[str, Any] = {
        "name": adapter.name(hass, device_id),
        **_tablet_view(adapter.read(hass, device_id)),
    }
    if parent:
        view["id"] = device_id
    return view


def _safe_picture(value: Any) -> str | None:
    """Only a path of Home Assistant or an http(s) address: no ``javascript:``,
    and no ``//host`` (or ``/\\host``), which a browser takes for another host."""
    if not isinstance(value, str):
        return None
    if value.startswith("/"):
        return None if value[1:2] in ("/", "\\") else value
    if value.startswith(("http://", "https://")):
        return value
    return None


def _person_keys(state: State | None) -> tuple[Any, Any]:
    """The only two attributes of a person Lares reads; nothing else, and
    never its location (ADR-0009)."""
    if state is None:
        return (None, None)
    return (state.attributes.get("user_id"), state.attributes.get("entity_picture"))


def _picture(hass: HomeAssistant, user_id: str) -> str | None:
    """The picture of the person of this user, read when the view is built and
    never stored; without a person or a picture, ``None``."""
    for state in hass.states.async_all("person"):
        if state.attributes.get("user_id") == user_id:
            return _safe_picture(state.attributes.get("entity_picture"))
    return None


async def async_family_view(
    hass: HomeAssistant, store: LaresStore, user_id: str
) -> dict[str, Any]:
    """What this user sees: children, the worth of a Nux, whether a parent.

    The colour of a child is the stored one, else its place in the whole
    family, so a child sees itself in the same colour as its parents see it.
    """
    family = store.family
    access = await async_access(hass, family, user_id)
    if access in ("none", "setup"):
        user = await hass.auth.async_get_user(user_id)
        return {
            "access": access,
            "parent": False,
            "children": [],
            "admin": user is not None and user.is_admin,
        }
    rules = store.rules
    parent = family.is_parent(user_id)
    adapter = get_adapter(hass)
    children = []
    for child in family.visible_children(user_id):
        item: dict[str, Any] = {
            "id": child.child_id,
            "name": child.name,
            "balance": store.ledger.balance(child.child_id),
            "color": family.view_color(child.child_id),
            "nuces_per_day": child.nuces_per_day,
        }
        if (
            child.user_id is not None
            and (picture := _picture(hass, child.user_id)) is not None
        ):
            item["picture"] = picture
        # Only with a tablet: the page leaves its values out, not empty.
        if child.tablets:
            # The first, until the page reads ``tablets`` (ADR-0009).
            item["tablet"] = _tablet_view(adapter.read(hass, child.tablets[0]))
            item["tablets"] = [
                _device_view(hass, device_id, parent) for device_id in child.tablets
            ]
        children.append(item)
    view: dict[str, Any] = {
        "access": access,
        "parent": parent,
        "children": children,
        "nux": {
            "minutes": rules.minutes,
            "money": rules.money,
            "currency": hass.config.currency,
        },
        "plain": family.plain,
        "rules": {
            "tablet": rules.tablet,
            "pocket_money": rules.pocket_money,
            "tablet_limit": rules.tablet_limit,
        },
    }
    if parent:
        view["parents"] = await _parent_names(hass, family)
        # Only for parents: Today names it under Needs you.
        view["connection_problem"] = _connection(hass, family)["problem"]
        view["setup"] = {
            "done": family.setup_done,
            "step": family.setup_step,
            "waiting": len(family.waiting),
        }
    return view


async def _parent_names(hass: HomeAssistant, family: Family) -> list[str]:
    names = []
    for parent_id in sorted(family.parents):
        user = await hass.auth.async_get_user(parent_id)
        if user is not None and user.name:
            names.append(user.name)
    return sorted(names)


def _connection(hass: HomeAssistant, family: Family) -> dict[str, Any]:
    """The tablets connection: how many tablets, when one last gave a value.

    A problem when any child has any tablet and no value came for
    ``CONNECTION_STALE``, or none at all, or the connection is not set up.
    """
    adapter = get_adapter(hass)
    available = adapter.available(hass)
    last_value = adapter.last_value(hass) if available else None
    used = any(child.tablets for child in family.children.values())
    silent = last_value is None or dt_util.utcnow() - last_value > CONNECTION_STALE
    return {
        "available": available,
        "tablets": len(adapter.tablets(hass)) if available else 0,
        "last_value": _iso(last_value),
        "problem": used and (not available or silent),
    }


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

    @callback
    def person_changed(event: Event[EventStateChangedData]) -> None:
        # Only a new picture or another user; a change of location is none.
        data = event.data
        if _person_keys(data["old_state"]) == _person_keys(data["new_state"]):
            return
        if (store := _loaded_store(hass)) is not None:
            changed(store)

    remove = async_dispatcher_connect(hass, SIGNAL_FAMILY_CHANGED, changed)
    remove_tick = async_track_time_interval(hass, tick, TABLET_REFRESH)
    remove_persons = async_track_state_change_filtered(
        hass, TrackStates(False, set(), {"person"}), person_changed
    )

    @callback
    def unsubscribe() -> None:
        state["open"] = False
        remove()
        remove_tick()
        remove_persons.async_remove()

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
    except ReleaseRefused as err:
        _send_refused(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


# -- the rules --------------------------------------------------------------


def _money(value: Any) -> float:
    """Money a Nux is worth: more than 0, in cents."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise vol.Invalid("money must be a number")
    money = round(float(value), 2)
    if money < 0.01:
        raise vol.Invalid("money must be at least 0.01")
    return money


def _whole(low: int, high: int | None = None) -> vol.All:
    """A whole number in a range; 3.0 from a number field is fine, 2.5 is not."""

    def check(value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise vol.Invalid("must be a whole number")
        if value != int(value):
            raise vol.Invalid("must be a whole number")
        return int(value)

    return vol.All(check, vol.Range(min=low, max=high))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/rules",
        vol.Optional("minutes"): _whole(MIN_NUX_MINUTES, MAX_MINUTES),
        vol.Optional("money"): _money,
        vol.Optional("tablet"): bool,
        vol.Optional("pocket_money"): bool,
        # None is no limit.
        vol.Optional("tablet_limit"): vol.Any(None, _whole(1, MAX_MINUTES)),
    }
)
@websocket_api.async_response
async def ws_rules(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Change the rules for everybody, for parents only (ADR-0004).

    Balances and bookings stay as they are; a new value applies to later
    bookings (ADR-0003). Nuces per day belong to a child: setup/child/save.
    """
    store = _loaded_store(hass)
    # Before anything else; without a loaded entry nobody is a parent.
    if store is None or not store.family.is_parent(connection.user.id):
        connection.send_error(
            msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only a parent can do this"
        )
        return
    entry = hass.config_entries.async_loaded_entries(DOMAIN)[0]
    rules = store.rules
    changed = Rules(
        minutes=msg.get("minutes", rules.minutes),
        money=msg.get("money", rules.money),
        tablet=msg.get("tablet", rules.tablet),
        pocket_money=msg.get("pocket_money", rules.pocket_money),
        tablet_limit=msg.get("tablet_limit", rules.tablet_limit),
    )
    if changed != rules:
        hass.config_entries.async_update_entry(
            entry, options={**entry.options, **changed.to_options()}
        )
    # At once, not only when the update listener runs: the next booking of
    # this parent must already see the new value.
    store.async_set_rules(Family.from_entry(entry), Rules.from_entry(entry))
    connection.send_result(msg["id"], asdict(store.rules))


# -- setup ------------------------------------------------------------------


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/setup"})
@websocket_api.async_response
async def ws_setup(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Who may do what and how the tablets connection is, for parents only
    (ADR-0004). Read only; setup_commands.py changes it. The user and tablet
    IDs of the children go to parents for the setup, never an ID of a parent.
    """
    store = _loaded_store(hass)
    # Before anything else; without a loaded entry nobody is a parent.
    if store is None or not store.family.is_parent(connection.user.id):
        connection.send_error(
            msg["id"], websocket_api.ERR_UNAUTHORIZED, "Only a parent can do this"
        )
        return
    family = store.family
    connection.send_result(
        msg["id"],
        {
            "parents": await _parent_names(hass, family),
            "children": [
                {
                    "id": child.child_id,
                    "name": child.name,
                    "own_user": child.user_id is not None,
                    "user_id": child.user_id,
                    "tablet": child.tablet,
                    "tablets": list(child.tablets),
                    "nuces_per_day": child.nuces_per_day,
                    "color": family.shown_color(child.child_id),
                    "waiting": False,
                }
                for child in family.children.values()
            ]
            + [
                {
                    "id": child.child_id,
                    "name": child.name,
                    "own_user": child.user_id is not None,
                    "user_id": child.user_id,
                    "tablet": child.tablet,
                    "tablets": list(child.tablets),
                    "nuces_per_day": child.nuces_per_day,
                    "color": child.color if child.color is not None else 0,
                    "waiting": True,
                }
                for child in family.waiting.values()
            ],
            # The link to the settings is for administrators only.
            "admin": connection.user.is_admin,
            "connection": _connection(hass, family),
        },
    )


# -- the bookings -----------------------------------------------------------

BOOKINGS_PAGE = 50
BOOKINGS_PAGE_MAX = 200


def _local_day(time: str) -> date:
    return dt_util.as_local(datetime.fromisoformat(time)).date()


async def _who(hass: HomeAssistant, user_id: str, parent: bool) -> dict[str, Any]:
    """Who made a booking; a name only for a parent, never an ID."""
    user = await hass.auth.async_get_user(user_id)
    if user is None:
        return {"former": True}
    if parent and user.name:
        return {"name": user.name}
    return {}


def _visible_bookings(
    store: LaresStore, user_id: str, child_id: str | None
) -> list[dict[str, Any]]:
    """The bookings this user may see, of one child when asked for."""
    visible = {child.child_id for child in store.family.visible_children(user_id)}
    if child_id is not None:
        visible &= {child_id}
    return [b for b in store.ledger.bookings if b["child"] in visible]


def _entries(bookings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Newest first; the daily Nuces of one day are one entry for all children."""
    daily: dict[date, dict[str, Any]] = {}
    entries: list[dict[str, Any]] = []
    for booking in bookings:
        line = {"child": booking["child"], "amount": booking["amount"]}
        if booking["kind"] == KIND_DAILY:
            day = _local_day(booking["time"])
            entry = daily.get(day)
            if entry is None:
                entry = daily[day] = {
                    "id": f"daily:{day.isoformat()}",
                    "time": booking["time"],
                    "kind": KIND_DAILY,
                    "lines": [],
                    "value": None,
                    "user": None,
                }
                entries.append(entry)
            entry["time"] = max(entry["time"], booking["time"])
            entry["lines"].append(line)
            continue
        entries.append(
            {
                "id": booking["id"],
                "time": booking["time"],
                "kind": booking["kind"],
                "lines": [line],
                "value": booking["value"],
                "user": booking["user"],
            }
        )
    entries.sort(key=lambda e: (e["time"], e["id"]), reverse=True)
    return entries


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/bookings",
        vol.Optional("child"): str,
        # Where the last page ended: its "cursor".
        vol.Optional("before"): str,
        # The last local day included, so that a past period shows its own.
        vol.Optional("until"): cv.date,
        vol.Optional("limit", default=BOOKINGS_PAGE): vol.All(
            int, vol.Range(min=1, max=BOOKINGS_PAGE_MAX)
        ),
    }
)
@websocket_api.async_response
async def ws_bookings(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """One page of bookings, newest first, of the children this user may see.

    Read only. A child gets its own bookings whatever it asks for; naming a
    child it may not see is "not found".
    """
    store = _loaded_store(hass)
    if store is None:
        connection.send_error(msg["id"], ERR_NOT_LOADED, "Lares is not loaded")
        return
    user_id = connection.user.id
    if store.family.access(user_id) == "none":
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Not allowed")
        return
    child_id = msg.get("child")
    family = store.family
    if child_id is not None and child_id not in {
        child.child_id for child in family.visible_children(user_id)
    }:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "No such child")
        return
    entries = _entries(_visible_bookings(store, user_id, child_id))
    cursor = None
    if (until := msg.get("until")) is not None:
        entries = [e for e in entries if _local_day(e["time"]) <= until]
    if (before := msg.get("before")) is not None:
        entries = [e for e in entries if _cursor(e) < before]
    more = len(entries) > msg["limit"]
    entries = entries[: msg["limit"]]
    if entries:
        cursor = _cursor(entries[-1])
    parent = family.is_parent(user_id)
    names: dict[str, dict[str, Any]] = {}
    items = []
    for entry in entries:
        who = None
        if entry["user"] is not None:
            if entry["user"] not in names:
                names[entry["user"]] = await _who(hass, entry["user"], parent)
            who = names[entry["user"]]
        items.append(
            {
                "id": entry["id"],
                "time": entry["time"],
                "kind": entry["kind"],
                "lines": entry["lines"],
                "value": entry["value"],
                "by": who,
            }
        )
    connection.send_result(
        msg["id"], {"bookings": items, "more": more, "cursor": cursor}
    )


def _cursor(entry: dict[str, Any]) -> str:
    return f"{entry['time']}|{entry['id']}"


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/week",
        # ISO weekday the week begins with: 1 is Monday, 7 is Sunday.
        vol.Required("first_day"): vol.All(int, vol.Range(min=1, max=7)),
    }
)
@websocket_api.async_response
async def ws_week(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The current week per child, summed from the bookings the user may see."""
    store = _loaded_store(hass)
    if store is None:
        connection.send_error(msg["id"], ERR_NOT_LOADED, "Lares is not loaded")
        return
    if store.family.access(connection.user.id) == "none":
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Not allowed")
        return
    today = dt_util.now().date()
    start = today - timedelta(days=(today.isoweekday() - msg["first_day"]) % 7)
    end = start + timedelta(days=7)
    children = store.family.visible_children(connection.user.id)
    sums = {
        child.child_id: {"received": 0, "taken": 0, "spent": 0, "paid_out": 0}
        for child in children
    }
    key = {
        KIND_DAILY: ("received", 1),
        KIND_GIVEN: ("received", 1),
        KIND_TAKEN: ("taken", -1),
        KIND_TABLET: ("spent", -1),
        KIND_POCKET_MONEY: ("paid_out", -1),
    }
    for booking in store.ledger.bookings:
        if booking["child"] not in sums:
            continue
        if not start <= _local_day(booking["time"]) < end:
            continue
        name, sign = key[booking["kind"]]
        sums[booking["child"]][name] += sign * booking["amount"]
    connection.send_result(
        msg["id"],
        {
            "start": start.isoformat(),
            "end": (end - timedelta(days=1)).isoformat(),
            "children": [{"child": c, **values} for c, values in sums.items()],
        },
    )


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/screen_week"})
@websocket_api.async_response
async def ws_screen_week(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Screen time of the last seven days per child with devices, of the
    children this user may see only (ADR-0004, ADR-0010). Read only."""
    store = _loaded_store(hass)
    if store is None:
        connection.send_error(msg["id"], ERR_NOT_LOADED, "Lares is not loaded")
        return
    user_id = connection.user.id
    if store.family.access(user_id) in ("none", "setup"):
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Not allowed")
        return
    devices = {
        child.child_id: child.tablets
        for child in store.family.visible_children(user_id)
        if child.tablets
    }
    connection.send_result(msg["id"], await async_screen_week(hass, devices))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/statistics",
        vol.Required("period"): vol.In(PERIODS),
        # 0 is the current period, -1 one step back.
        vol.Required("offset"): vol.All(int, vol.Range(max=0)),
        vol.Optional("child"): str,
    }
)
@websocket_api.async_response
async def ws_statistics(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Screen time, apps and Nuces of a day, week, month or year per child
    this user may see (ADR-0004, ADR-0010, #131, #132). Read only; a child gets
    only itself."""
    store = _loaded_store(hass)
    if store is None:
        connection.send_error(msg["id"], ERR_NOT_LOADED, "Lares is not loaded")
        return
    user_id = connection.user.id
    if await async_access(hass, store.family, user_id) in ("none", "setup"):
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Not allowed")
        return
    children = store.family.visible_children(user_id)
    if "child" in msg:
        children = [child for child in children if child.child_id == msg["child"]]
        if not children:
            connection.send_error(
                msg["id"], websocket_api.ERR_NOT_FOUND, "No such child"
            )
            return
    try:
        win = window(msg["period"], msg["offset"], dt_util.now())
    except ValueError, OverflowError:
        # So far back that the calendar ends.
        connection.send_error(
            msg["id"], websocket_api.ERR_INVALID_FORMAT, "Offset out of range"
        )
        return
    devices = {child.child_id: child.tablets for child in children}
    kept = store.usage.children if store.usage is not None else {}
    connection.send_result(
        msg["id"], await async_statistics(hass, win, devices, kept, store.ledger)
    )


def _app_group(apps: list[App]) -> dict[str, Any]:
    return {
        "minutes": sum(app.minutes for app in apps),
        "apps": [{"name": app.name, "minutes": app.minutes} for app in apps],
    }


def _apps_view(reading: AppsReading | None) -> dict[str, Any] | None:
    """The apps in two groups, each with the sum of its apps; ``None`` when
    the tablet does not say. Computed per request and never kept."""
    if reading is None:
        return None
    return {
        "used": _app_group([a for a in reading.apps if not a.always_allowed]),
        "always_allowed": _app_group([a for a in reading.apps if a.always_allowed]),
        "truncated": reading.truncated,
    }


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/apps"})
@websocket_api.async_response
async def ws_apps(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The apps of today per child with a tablet, of the children this user
    may see only: a child gets its own, whatever the page asks (ADR-0004).
    Read only and never logged; app times are kept by ``usage.py`` alone
    (ADR-0010)."""
    store = _loaded_store(hass)
    if store is None:
        connection.send_error(msg["id"], ERR_NOT_LOADED, "Lares is not loaded")
        return
    if store.family.access(connection.user.id) == "none":
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Not allowed")
        return
    adapter = get_adapter(hass)
    children = [
        {"child": child.child_id, "apps": _apps_view(adapter.apps(hass, child.tablet))}
        for child in store.family.visible_children(connection.user.id)
        if child.tablet is not None
    ]
    connection.send_result(msg["id"], {"children": children})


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
    "wrong_tablet": "This tablet is not one of the child's",
    "release_running": "Time for this child is being released already",
    "time_left_unknown": "The tablet does not say how much time is left",
    "tablet_refused": "The tablet did not accept it",
    "no_more_time": "The tablet showed no more time after 90 seconds",
    "tablet_locked": "The tablet is locked",
    "time_given_not_booked": "The time was given, but the Nuces were not booked",
    "lock_unknown": "The tablet does not say whether it is locked",
    "lock_not_confirmed": "The tablet did not report the new state after 90 seconds",
    "limit_unknown": "The tablet does not say what today's daily limit is",
    "unlock_in_bedtime": "It is bedtime on the tablet",
    "bedtime_unknown": "The tablet does not say whether it is bedtime",
    "not_loaded": "Lares is not loaded",
    "no_child": "This child is not there any more",
    "limit_not_set": "The daily limit could not be set again; locked again",
    "maybe_open": "The daily limit could not be set again and locking again failed",
    "use_off": "This use is switched off in the rules",
    "daily_limit": "Only {minutes_left} minutes of tablet time are left today",
}


def _send_refused(
    connection: websocket_api.ActiveConnection, msg: dict, err: ReleaseRefused
) -> None:
    """The reason as the code; its numbers, if any, for the text of the page."""
    message = _REFUSED[err.reason].format(**(err.placeholders or {}))
    if err.placeholders is None:
        connection.send_error(msg["id"], err.reason, message)
        return
    connection.send_error(
        msg["id"],
        err.reason,
        message,
        translation_key=err.reason,
        translation_domain=DOMAIN,
        translation_placeholders=err.placeholders,
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/release",
        vol.Required("child"): str,
        vol.Required("nuces"): whole_nuces,
        vol.Optional("tablet"): str,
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
            hass, store, connection.user.id, child_id, msg["nuces"], msg.get("tablet")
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
        _send_refused(connection, msg, err)
        return
    # Open pages were told by async_release, also after a failure.
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/stop_tablet",
        vol.Required("child"): str,
        vol.Optional("tablet"): str,
    }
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
        result = await async_stop_tablet(
            hass, store, connection.user.id, msg["child"], msg.get("tablet")
        )
    except ReleaseRefused as err:
        _send_refused(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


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
            hass, store, connection.user.id, msg["child"], locked, msg.get("tablet")
        )
    except ReleaseRefused as err:
        _send_refused(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/lock_tablet",
        vol.Required("child"): str,
        vol.Optional("tablet"): str,
    }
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
    {
        vol.Required("type"): f"{DOMAIN}/unlock_tablet",
        vol.Required("child"): str,
        vol.Optional("tablet"): str,
    }
)
@websocket_api.async_response
async def ws_unlock_tablet(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Unlock the child's tablet, for parents only; answers once it is so."""
    await _async_set_lock(hass, connection, msg, False)
