"""The entry in the sidebar, only for whom the page is (ADR-0008, #94).

Who has ``access`` ``none`` does not need *Lares* in the sidebar, so Lares
puts its panel into ``hiddenPanels`` of that user: the list that *Edit
sidebar* writes too (docs/upstream.md, *The sidebar of a user*). This is
comfort, not protection and no public interface: the address still opens,
and the lock is ``access``.

Lares keeps per user what it did (``lares.sidebar``), so it hides once and
takes out only its own entry:

- ``ours``: Lares put the entry into the list. ``False`` when the user had
  hidden it already; then Lares never takes it out.
- ``created``: the server had no list before, so an empty one is removed
  again.

While the server has no list for a user, the browser uses its own, and a list
written on the server would cover it. Then Lares waits until that browser has
sent its list (``lares/sidebar``, from ``lares-icons.js``).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Callable
from typing import Any

import voluptuous as vol
from homeassistant.auth import EVENT_USER_ADDED, EVENT_USER_REMOVED, EVENT_USER_UPDATED
from homeassistant.components import websocket_api
from homeassistant.components.frontend.storage import async_user_store
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.storage import Store

from .access import async_access
from .const import DOMAIN, SIGNAL_FAMILY_CHANGED

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.sidebar"
STORAGE_VERSION = 1
# page.PAGE_URL_PATH, the name of the panel in hiddenPanels; not imported, as
# page.py registers the command of this module.
PANEL = DOMAIN
# The key of the frontend in the user store and its list (docs/upstream.md).
SIDEBAR_KEY = "sidebar"
HIDDEN_KEY = "hiddenPanels"
# The most pages a browser may say it hides; a sidebar has far fewer.
MAX_KNOWN = 200
DATA_SIDEBAR = f"{DOMAIN}_sidebar"


class Sidebar:
    """What Lares did to the sidebars, and the one sync that matches them."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self.marks: dict[str, dict[str, bool]] = {}
        self.loaded = False
        # lares.sidebar could not be read: no sidebar is changed in this run.
        self.broken = False
        # While the page is ours; without it nothing is hidden or shown.
        self.active = False
        self.family_store: Any = None
        # Per user whether the last sync wanted the entry hidden, so a sync
        # without a change reads and writes nothing.
        self._done: dict[str, bool] = {}
        self._lock = asyncio.Lock()
        self._warned = False

    async def async_load(self) -> None:
        if self.loaded or self.broken:
            return
        try:
            data = await self._store.async_load()
        except Exception:  # noqa: BLE001 - a broken file must never stop setup
            _LOGGER.warning("The sidebar marks of Lares cannot be read; left alone")
            self.broken = True
            return
        marks = (data or {}).get("users", {})
        self.marks = {
            uid: {"ours": bool(m.get("ours")), "created": bool(m.get("created"))}
            for uid, m in marks.items()
            if isinstance(uid, str) and isinstance(m, dict)
        }
        self.loaded = True

    async def _async_save(self) -> None:
        await self._store.async_save({"users": self.marks})

    def _warn(self) -> None:
        # Once, and without a user ID (ADR-0002).
        if not self._warned:
            self._warned = True
            _LOGGER.warning("Lares could not change the sidebar of a user")

    # -- one user -----------------------------------------------------------

    async def _write(self, uid: str, sidebar: dict[str, Any] | None) -> None:
        """Write the sidebar of a user; on failure everything is as before."""
        store = await async_user_store(self.hass, uid)
        had = SIDEBAR_KEY in store.data
        before = store.data.get(SIDEBAR_KEY)
        try:
            await store.async_set_item(SIDEBAR_KEY, sidebar)
        except BaseException:
            if had:
                store.data[SIDEBAR_KEY] = before
            else:
                store.data.pop(SIDEBAR_KEY, None)
            raise

    async def _hide(self, uid: str, known: list[str] | None) -> None:
        if uid in self.marks:
            return  # done once; what the user did since is theirs
        store = await async_user_store(self.hass, uid)
        sidebar = dict(store.data.get(SIDEBAR_KEY) or {})
        old = sidebar.get(HIDDEN_KEY)
        if old is not None and not isinstance(old, list):
            return  # not what the frontend writes: left alone
        if old is None and known is None:
            return  # wait for the browser of this user
        current = list(old if old is not None else known or [])
        if PANEL in current:
            # The user's own choice: never taken out by Lares.
            await self._set_mark(uid, {"ours": False, "created": False})
            return
        await self._set_mark(uid, {"ours": True, "created": old is None})
        sidebar[HIDDEN_KEY] = [*current, PANEL]
        try:
            await self._write(uid, sidebar)
        except BaseException:
            # Without the mark the next sync tries again, also when the file
            # of the marks cannot be written now.
            self.marks.pop(uid, None)
            with contextlib.suppress(Exception):
                await self._async_save()
            raise

    async def _show(self, uid: str) -> None:
        mark = self.marks.get(uid)
        if mark is None:
            return
        if not mark["ours"]:
            await self._set_mark(uid, None)
            return
        store = await async_user_store(self.hass, uid)
        sidebar = dict(store.data.get(SIDEBAR_KEY) or {})
        old = sidebar.get(HIDDEN_KEY)
        if isinstance(old, list):
            sidebar[HIDDEN_KEY] = [p for p in old if p != PANEL]
            if mark["created"] and not sidebar[HIDDEN_KEY]:
                del sidebar[HIDDEN_KEY]
            if sidebar.get(HIDDEN_KEY) != old:
                await self._write(uid, sidebar or None)
        await self._set_mark(uid, None)

    async def _set_mark(self, uid: str, mark: dict[str, bool] | None) -> None:
        """Change the mark of a user and keep it on disk; as before on failure."""
        before = self.marks.get(uid)
        if mark is None:
            self.marks.pop(uid, None)
        else:
            self.marks[uid] = mark
        try:
            await self._async_save()
        except BaseException:
            if before is None:
                self.marks.pop(uid, None)
            else:
                self.marks[uid] = before
            raise

    # -- the sync -----------------------------------------------------------

    async def async_sync(
        self, only: str | None = None, known: list[str] | None = None
    ) -> None:
        """Make the sidebars match ``access``; for one user when ``only``.

        Runs one at a time and any number of times. Never raises.
        """
        async with self._lock:
            if not self.active or not self.loaded or self.family_store is None:
                return
            family = self.family_store.family
            for user in await self.hass.auth.async_get_users():
                if user.system_generated or (only is not None and user.id != only):
                    continue
                hide = await async_access(self.hass, family, user.id) == "none"
                if only is None and self._done.get(user.id) == hide:
                    continue
                try:
                    if hide:
                        await self._hide(user.id, known if only else None)
                    else:
                        await self._show(user.id)
                except Exception:  # noqa: BLE001 - tried again with the next sync
                    self._warn()
                    self._done.pop(user.id, None)
                    continue
                self._done[user.id] = hide

    async def async_user_removed(self, uid: str) -> None:
        """Drop the mark without touching the store of the user, then sync:
        without an active parent the administrators need their entry."""
        async with self._lock:
            self._done.pop(uid, None)
            if self.loaded and uid in self.marks:
                try:
                    await self._set_mark(uid, None)
                except Exception:  # noqa: BLE001
                    self._warn()
        await self.async_sync()

    def start(self, family_store: Any) -> None:
        """The page is ours: syncs may change sidebars again."""
        self.active = True
        # Once per setup every user is looked at again; a booking sends the
        # same store, and must not.
        if family_store is not self.family_store:
            self._done.clear()
        self.family_store = family_store

    def stop(self) -> None:
        self.active = False
        self.family_store = None

    async def async_remove(self) -> None:
        """Lares is removed: show the entry to all it was hidden for by Lares,
        then delete the marks."""
        async with self._lock:
            self.active = False
            await self.async_load()
            if not self.loaded:
                return  # unreadable: no sidebar is changed, the file stays
            for uid in list(self.marks):
                try:
                    if await self.hass.auth.async_get_user(uid) is None:
                        self.marks.pop(uid, None)
                        continue
                    await self._show(uid)
                except Exception:  # noqa: BLE001
                    self._warn()
            try:
                await self._store.async_remove()
            except Exception:  # noqa: BLE001
                self._warn()
            self.marks = {}
            self._done.clear()


def get_sidebar(hass: HomeAssistant) -> Sidebar:
    """The one per Home Assistant run."""
    if (sidebar := hass.data.get(DATA_SIDEBAR)) is None:
        sidebar = hass.data[DATA_SIDEBAR] = Sidebar(hass)
    return sidebar


async def async_setup_sidebar(hass: HomeAssistant, page_shown: bool) -> CALLBACK_TYPE:
    """Follow the family and the users while the entry is loaded.

    Returns the callback for unload. With the page hidden or the address
    taken nothing is hidden, and what is hidden stays.
    """
    sidebar = get_sidebar(hass)
    if not page_shown:
        return lambda: None
    await sidebar.async_load()

    def run(job: Callable[[], Any]) -> None:
        hass.async_create_task(job(), f"{DOMAIN} sidebar", eager_start=False)

    @callback
    def family_changed(store: Any) -> None:
        if store is None:
            return  # the store is gone for a moment: nothing
        sidebar.start(store)
        run(sidebar.async_sync)

    @callback
    def user_changed(event: Event) -> None:
        run(sidebar.async_sync)

    @callback
    def user_removed(event: Event) -> None:
        uid = event.data.get("user_id")
        if isinstance(uid, str):
            run(lambda: sidebar.async_user_removed(uid))

    removers = [
        async_dispatcher_connect(hass, SIGNAL_FAMILY_CHANGED, family_changed),
        hass.bus.async_listen(EVENT_USER_ADDED, user_changed),
        hass.bus.async_listen(EVENT_USER_UPDATED, user_changed),
        hass.bus.async_listen(EVENT_USER_REMOVED, user_removed),
    ]

    @callback
    def unload() -> None:
        sidebar.stop()
        for remove in removers:
            remove()

    return unload


async def async_remove_sidebar(hass: HomeAssistant) -> None:
    """Lares is removed: no trace in any sidebar (async_remove_entry)."""
    await get_sidebar(hass).async_remove()


# -- the command ---------------------------------------------------------------


def _known(value: Any) -> list[str]:
    if not isinstance(value, list) or len(value) > MAX_KNOWN:
        raise vol.Invalid(f"known must be a list of at most {MAX_KNOWN} strings")
    if not all(isinstance(item, str) for item in value):
        raise vol.Invalid("known must be a list of strings")
    return list(value)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/sidebar", vol.Required("known"): _known}
)
@websocket_api.async_response
async def ws_sidebar(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """The hidden pages this browser knows, about the user who sends them only.

    Open to every signed-in user, takes no user ID and answers ``{}`` whatever
    happens, so it says nothing about the family. ``known`` is never stored.
    """
    sidebar = hass.data.get(DATA_SIDEBAR)
    uid = connection.user.id
    if sidebar is not None and sidebar.family_store is not None:
        family = sidebar.family_store.family
        if await async_access(hass, family, uid) == "none":
            await sidebar.async_sync(only=uid, known=msg["known"])
    connection.send_result(msg["id"], {})
