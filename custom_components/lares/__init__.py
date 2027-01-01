"""The Lares integration, with its own dashboard card."""

from __future__ import annotations

from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.typing import ConfigType

from .access import Family
from .actions import async_setup_actions
from .const import DOMAIN, VERSION
from .store import LaresConfigEntry, LaresStore

# Sensors only: a number, button, switch or select would let every signed-in
# user change an account (ADR-0004).
PLATFORMS: list[Platform] = [Platform.SENSOR]

CARD_FILENAME = "lares-card.js"
CARD_URL_BASE = f"/{DOMAIN}/frontend"
# The file is read from disk on every request; ?v= makes browsers fetch it
# again after an update instead of running a cached old card.
CARD_URL = f"{CARD_URL_BASE}/{CARD_FILENAME}?v={VERSION}"
_STATIC_PATH_REGISTERED = f"{DOMAIN}_card_static_path"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the actions for parents (they check the user themselves)."""
    async_setup_actions(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> bool:
    """Set up Lares from a config entry."""
    # Before the ledger is read: if that fails the card still loads instead
    # of "custom element doesn't exist". async_on_unload also runs when setup
    # is retried.
    await _async_register_card(hass)
    entry.async_on_unload(lambda: remove_extra_js_url(hass, CARD_URL))

    # A child added, changed or removed reloads the entry (update listener),
    # so the store always works with the family as it is now.
    store = LaresStore(hass, Family.from_entry(entry))
    await store.async_load()
    entry.async_on_unload(store.async_unload)
    entry.runtime_data = store

    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> bool:
    """Unload a config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: LaresConfigEntry) -> None:
    """Lares is removed: delete the accounts and their bookings."""
    await LaresStore(hass, Family.from_entry(entry)).async_remove()


async def _async_register_card(hass: HomeAssistant) -> None:
    """Serve frontend/ and load the card on every dashboard.

    HA cannot unregister a static path and registering one twice raises, so
    the path is added once per HA run. The module URL is added on every setup
    and removed on every unload, so a reload neither loses nor doubles it.
    """
    if not hass.data.get(_STATIC_PATH_REGISTERED):
        await hass.http.async_register_static_paths(
            [
                StaticPathConfig(
                    CARD_URL_BASE,
                    str(Path(__file__).parent / "frontend"),
                    cache_headers=False,
                )
            ]
        )
        hass.data[_STATIC_PATH_REGISTERED] = True
    add_extra_js_url(hass, CARD_URL)


async def _async_update_listener(hass: HomeAssistant, entry: LaresConfigEntry) -> None:
    """Reload the entry so changed options take effect."""
    await hass.config_entries.async_reload(entry.entry_id)
