"""Constants for Lares."""

from __future__ import annotations

DOMAIN = "lares"
# Sent with the store after every change and after setup, with None when the
# entry is unloaded; open pages listen for it.
SIGNAL_FAMILY_CHANGED = f"{DOMAIN}_family_changed"
# Keep in sync with manifest.json (guarded by tests/test_metadata.py).
VERSION = "0.1.0-beta.3"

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
# Optional list of device IDs (ADR-0009). Older entries hold ``tablet`` alone;
# it is read as a list of one and dropped on the next write.
CONF_TABLETS = "tablets"
# Optional: the colour of the child on the page, the number childColor() of
# the page takes (#84). Without one the place in the family decides.
CONF_COLOR = "color"
COLORS = 10
# The rules, in the options too; parents change them on the page (in Setup),
# and a change applies to later bookings only (ADR-0003).
CONF_NUX_MINUTES = "nux_minutes"
CONF_NUX_MONEY = "nux_money"
CONF_USE_TABLET = "use_tablet"
CONF_USE_POCKET_MONEY = "use_pocket_money"
# The most tablet minutes a day that can be released for one child; missing
# or None is no limit.
CONF_TABLET_LIMIT = "tablet_limit"
RULE_OPTIONS = frozenset(
    {
        CONF_NUX_MINUTES,
        CONF_NUX_MONEY,
        CONF_USE_TABLET,
        CONF_USE_POCKET_MONEY,
        CONF_TABLET_LIMIT,
    }
)
# Money a Nux is worth by default, in the currency of Home Assistant
# (ADR-0003).
NUX_MONEY_VALUE = 0.25
# Tablet minutes a Nux is worth by default (ADR-0003).
NUX_TABLET_MINUTES = 5
# A release is proven only by *more* time left than before within 90 s
# (ADR-0005), and the time left runs down while Lares waits: below 3 minutes
# a Nux could be used up before it is seen (#16).
MIN_NUX_MINUTES = 3
# Family Link takes 1 to 1440 bonus minutes (docs/upstream.md, "How the
# actions behave"); a day has as many.
MAX_MINUTES = 1440

# A child that waits until the setup is finished (#85): stored in its subentry,
# missing means not waiting. It has no account, sensor or device.
CONF_WAITING = "waiting"
# Where the setup on the page stands, in the options, so parents can go on on
# another device. A missing ``setup_done`` means done: installations that exist
# never see the first start.
CONF_SETUP_DONE = "setup_done"
CONF_SETUP_STEP = "setup_step"
SETUP_STEPS = 4
# No jokes on the page (#93): one household-wide switch in the options, missing
# means false. It changes texts only, so it never reloads.
CONF_PLAIN = "plain"
