"""The Lares integration, with a page of its own in the sidebar."""

from __future__ import annotations

import asyncio
from typing import Any

from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.typing import ConfigType

from .access import Family
from .actions import async_setup_actions
from .const import (
    CONF_PARENTS,
    CONF_PLAIN,
    CONF_SETUP_DONE,
    CONF_SETUP_STEP,
    CONF_SHOW_PAGE,
    CONF_WAITING,
    DEFAULT_SHOW_PAGE,
    RULE_OPTIONS,
)
from .page import (
    async_announce_store,
    async_register_page,
    async_setup_commands,
    async_unregister_page,
)
from .rules import Rules
from .setup_commands import async_setup_setup_commands
from .sidebar import async_remove_sidebar, async_setup_sidebar
from .store import LaresConfigEntry, LaresStore
from .usage import UsageRecorder

# Sensors only: a number, button, switch or select would let every signed-in
# user change an account (ADR-0004).
PLATFORMS: list[Platform] = [Platform.SENSOR]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the actions and the page's commands (they check the user)."""
    async_setup_actions(hass)
    async_setup_commands(hass)
    async_setup_setup_commands(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> bool:
    """Set up Lares from a config entry."""
    # Changing the option reloads the entry, so the page comes and goes
    # without a restart. Removed only when it is ours: a taken address
    # belongs to somebody else.
    page_shown = entry.options.get(CONF_SHOW_PAGE, DEFAULT_SHOW_PAGE) and (
        await async_register_page(hass)
    )
    if page_shown:
        entry.async_on_unload(lambda: async_unregister_page(hass))

    # A child added, renamed or removed reloads the entry (update listener);
    # anything else of the family is taken in place, so the store always
    # works with the family as it is now. The key is read with the family, so
    # both describe the same moment (#165).
    setup = _setup_key(entry)
    store = LaresStore(hass, Family.from_entry(entry), Rules.from_entry(entry))
    await store.async_load()
    entry.async_on_unload(store.async_unload)
    entry.runtime_data = store
    # After the store: it works with the family as it is now. Never fails the
    # setup; without readable kept app times nothing is recorded (ADR-0010).
    usage = UsageRecorder(hass, lambda: store.family)
    await usage.async_load()
    entry.async_on_unload(usage.async_unload)
    store.usage = usage

    # Several changes at once (finishing the setup) start one listener task
    # each; only the first may reload. A change that arrives after the setup
    # has read the entry reaches the new listener and reloads again.
    reloading = False

    async def _async_update_listener(
        hass: HomeAssistant, entry: LaresConfigEntry
    ) -> None:
        # The rules, the parents and what a child has change on the page, and
        # an open page must not lose its view for that: they are taken in place.
        # Anything else reloads the entry, so changed options take effect.
        nonlocal reloading
        if _setup_key(entry) == setup:
            entry.runtime_data.async_set_rules(
                Family.from_entry(entry), Rules.from_entry(entry)
            )
            return
        if reloading:
            return
        reloading = True
        # Listener tasks start eagerly, and when nothing in unload and setup
        # has to wait, the whole reload runs inside the first change, before
        # the caller made the others: the new setup would read a family that
        # is not complete and reload for the next change (#165). One yield
        # lets the caller finish its changes first.
        await asyncio.sleep(0)
        await hass.config_entries.async_reload(entry.entry_id)

    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    # A change while the store and the app times loaded had no listener to
    # hear it: take it now. Changes nothing when the entry is as it was read.
    # Not a task of the entry, like the update listeners: unloading waits for
    # those, and this one may be the reload itself.
    hass.async_create_task(
        _async_update_listener(hass, entry), f"lares catch-up {entry.entry_id}"
    )
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    # Before the announcement, which makes the first sync (#94). Only while the
    # page is ours: otherwise nothing is hidden, and what is hidden stays.
    entry.async_on_unload(await async_setup_sidebar(hass, bool(page_shown)))
    # Last, so an open page only hears of an entry that is fully set up.
    entry.async_on_unload(async_announce_store(hass, store))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> bool:
    """Unload a config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> None:
    """Lares is removed: delete the accounts, their bookings and the kept app
    times, and take the
    entry back into every sidebar it was hidden from."""
    await LaresStore(hass, Family.from_entry(entry)).async_remove()
    await UsageRecorder(hass, lambda: Family.from_entry(entry)).async_remove()
    await async_remove_sidebar(hass)


def _setup_key(entry: LaresConfigEntry) -> tuple[dict[str, Any], dict[str, Any]]:
    """Everything of the entry that the rules and the parents do not cover."""
    options = {
        k: v
        for k, v in entry.options.items()
        if k not in RULE_OPTIONS
        and k not in (CONF_PARENTS, CONF_PLAIN, CONF_SETUP_DONE, CONF_SETUP_STEP)
    }
    # Saving the dialog writes the default explicitly; that is no change.
    options.setdefault(CONF_SHOW_PAGE, DEFAULT_SHOW_PAGE)
    # Devices and sensors follow the children and their names, so adding,
    # removing and renaming reload. User, tablet, colour and Nuces per day
    # live in the family of the store only and are taken in place (#84).
    children = {
        subentry_id: (subentry.subentry_type, subentry.title)
        for subentry_id, subentry in entry.subentries.items()
        # A waiting child has no device and no sensor, so it never reloads.
        if not subentry.data.get(CONF_WAITING)
    }
    return options, children
