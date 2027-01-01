"""The Lares integration, with a page of its own in the sidebar."""

from __future__ import annotations

from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.typing import ConfigType

from .access import Family
from .actions import async_setup_actions
from .const import CONF_SHOW_PAGE, DEFAULT_SHOW_PAGE
from .page import (
    async_announce_store,
    async_register_page,
    async_setup_commands,
    async_unregister_page,
)
from .store import LaresConfigEntry, LaresStore

# Sensors only: a number, button, switch or select would let every signed-in
# user change an account (ADR-0004).
PLATFORMS: list[Platform] = [Platform.SENSOR]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the actions and the page's commands (they check the user)."""
    async_setup_actions(hass)
    async_setup_commands(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> bool:
    """Set up Lares from a config entry."""
    # Changing the option reloads the entry, so the page comes and goes
    # without a restart. Removed only when it is ours: a taken address
    # belongs to somebody else.
    if entry.options.get(CONF_SHOW_PAGE, DEFAULT_SHOW_PAGE) and (
        await async_register_page(hass)
    ):
        entry.async_on_unload(lambda: async_unregister_page(hass))

    # A child added, changed or removed reloads the entry (update listener),
    # so the store always works with the family as it is now.
    store = LaresStore(hass, Family.from_entry(entry))
    await store.async_load()
    entry.async_on_unload(store.async_unload)
    entry.runtime_data = store

    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    # Last, so an open page only hears of an entry that is fully set up.
    entry.async_on_unload(async_announce_store(hass, store))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> bool:
    """Unload a config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> None:
    """Lares is removed: delete the accounts and their bookings."""
    await LaresStore(hass, Family.from_entry(entry)).async_remove()


async def _async_update_listener(hass: HomeAssistant, entry: LaresConfigEntry) -> None:
    """Reload the entry so changed options take effect."""
    await hass.config_entries.async_reload(entry.entry_id)
