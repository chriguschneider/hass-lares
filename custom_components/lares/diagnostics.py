"""Diagnostics for Lares (Settings -> Devices & services -> ⋮ -> Download diagnostics).

Users attach this file to bug reports, and bug reports are public: every
secret and everything that locates the user is redacted. Add new keys to
``TO_REDACT`` in the same PR that stores them.
"""

from __future__ import annotations

from dataclasses import asdict, is_dataclass
from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.const import (
    CONF_API_KEY,
    CONF_HOST,
    CONF_LATITUDE,
    CONF_LONGITUDE,
    CONF_PASSWORD,
    CONF_TOKEN,
    CONF_USERNAME,
)
from homeassistant.core import HomeAssistant

from .access import Family
from .const import CONF_PARENTS, CONF_USER_ID, VERSION
from .coordinator import IntegrationConfigEntry

TO_REDACT = {
    CONF_API_KEY,
    CONF_HOST,
    CONF_LATITUDE,
    CONF_LONGITUDE,
    CONF_PASSWORD,
    CONF_TOKEN,
    CONF_USERNAME,
    # User IDs of the family (ADR-0002).
    CONF_PARENTS,
    CONF_USER_ID,
    "serial",
    "serial_number",
    "unique_id",
}


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: IntegrationConfigEntry
) -> dict[str, Any]:
    """Return diagnostics for a config entry."""
    coordinator = entry.runtime_data.coordinator
    data = coordinator.data
    # async_redact_data only walks dicts and lists; a dataclass would slip
    # through unredacted.
    if is_dataclass(data) and not isinstance(data, type):
        data = asdict(data)
    family = Family.from_entry(entry)
    return async_redact_data(
        {
            "version": VERSION,
            "entry": {
                "title": entry.title,
                "unique_id": entry.unique_id,
                "data": dict(entry.data),
                "options": dict(entry.options),
            },
            # Counts and settings only: names and user IDs stay out.
            "family": {
                "parent_count": len(family.parents),
                "child_count": len(family.children),
                "children_with_user": sum(
                    1 for child in family.children.values() if child.user_id
                ),
                "nuces_per_day": sorted(
                    child.nuces_per_day for child in family.children.values()
                ),
            },
            "coordinator": {
                "last_update_success": coordinator.last_update_success,
                "last_exception": (
                    repr(coordinator.last_exception)
                    if coordinator.last_exception
                    else None
                ),
                "update_interval": str(coordinator.update_interval),
                "data": data,
            },
        },
        TO_REDACT,
    )
