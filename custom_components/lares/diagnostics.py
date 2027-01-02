"""Diagnostics for Lares (Settings -> Devices & services -> ⋮ -> Download diagnostics).

Users attach this file to bug reports, and bug reports are public: every
secret and everything that locates the user is redacted. Add new keys to
``TO_REDACT`` in the same PR that stores them.
"""

from __future__ import annotations

from collections import Counter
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
from .sidebar import get_sidebar
from .store import LaresConfigEntry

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


def _sidebar_counts(hass: HomeAssistant) -> dict[str, Any]:
    sidebar = get_sidebar(hass)
    marks = sidebar.marks.values()
    return {
        "readable": not sidebar.broken,
        "hidden_by_lares": sum(1 for mark in marks if mark["ours"]),
        "hidden_by_user": sum(1 for mark in marks if not mark["ours"]),
    }


def _usage_counts(entry: LaresConfigEntry) -> dict[str, Any]:
    usage = entry.runtime_data.usage
    if usage is None:
        return {"recording": False, "children_recorded": 0, "days_recorded": 0}
    return {
        "recording": usage.enabled,
        "children_recorded": usage.children_recorded,
        "days_recorded": usage.days_recorded,
    }


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: LaresConfigEntry
) -> dict[str, Any]:
    """Return diagnostics for a config entry."""
    ledger = entry.runtime_data.ledger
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
                "tablet_count": sum(
                    len(child.tablets) for child in family.children.values()
                ),
                "children_with_tablet": sum(
                    1 for child in family.children.values() if child.tablet
                ),
                "nuces_per_day": sorted(
                    child.nuces_per_day for child in family.children.values()
                ),
            },
            # Counts only: no balances, no bookings, no child IDs (ADR-0002).
            "ledger": {
                "account_count": len(ledger.accounts),
                "booking_count": len(ledger.bookings),
                "bookings_by_kind": dict(
                    sorted(Counter(b["kind"] for b in ledger.bookings).items())
                ),
            },
            # Counts only: no app, package, device or child ID (ADR-0010).
            "usage": _usage_counts(entry),
            # Counts only: whose sidebar it is stays out (ADR-0002, #94).
            "sidebar": _sidebar_counts(hass),
        },
        TO_REDACT,
    )
