"""Constants for Lares."""

from __future__ import annotations

DOMAIN = "lares"
# Keep in sync with manifest.json (guarded by tests/test_metadata.py).
VERSION = "0.0.1"

# Options (Settings -> Devices & services -> Lares -> Configure): the Home
# Assistant users who are parents (ADR-0004).
CONF_PARENTS = "parents"
# The page in the sidebar is the interface, so it is shown unless hidden
# (ADR-0006).
CONF_SHOW_PAGE = "show_page"
DEFAULT_SHOW_PAGE = True

# A child is a config subentry; its subentry_id is the child's ID and stays
# the same when the child is renamed.
SUBENTRY_CHILD = "child"
CONF_NAME = "name"
CONF_USER_ID = "user_id"
CONF_NUCES_PER_DAY = "nuces_per_day"
DEFAULT_NUCES_PER_DAY = 6
# Optional: the device ID of the child's tablet (ADR-0005).
CONF_TABLET = "tablet"
# Money a Nux is worth, in the currency of Home Assistant (ADR-0003). Not an
# option yet: changing it is a later issue and will replace this constant.
NUX_MONEY_VALUE = 0.25
# Tablet minutes a Nux is worth, the default of ADR-0003. Not an option yet
# either.
NUX_TABLET_MINUTES = 5
