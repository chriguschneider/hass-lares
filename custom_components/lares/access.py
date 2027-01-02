"""Who is a parent, whose child a user is, and who sees whom (ADR-0004).

The answers come from the config entry only: parents are in its options,
children are its subentries. Being an administrator of Home Assistant makes
nobody a parent, and a call without a user is nobody's.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from .const import (
    COLORS,
    CONF_COLOR,
    CONF_NAME,
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_PLAIN,
    CONF_SETUP_DONE,
    CONF_SETUP_STEP,
    CONF_TABLET,
    CONF_TABLETS,
    CONF_USER_ID,
    CONF_WAITING,
    DEFAULT_NUCES_PER_DAY,
    SETUP_STEPS,
    SUBENTRY_CHILD,
)
from .tablets import get_adapter

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry
    from homeassistant.core import HomeAssistant


def is_color(value: Any) -> bool:
    """A colour of the page: a whole number from 0 to 9, not a bool."""
    return (
        isinstance(value, int) and not isinstance(value, bool) and 0 <= value < COLORS
    )


@dataclass(frozen=True)
class Child:
    """One child; ``child_id`` is the subentry ID and survives a rename."""

    child_id: str
    name: str
    user_id: str | None
    nuces_per_day: int
    tablets: tuple[str, ...] = ()
    # Stored by the setup; None: the place in the family decides.
    color: int | None = None

    @property
    def tablet(self) -> str | None:
        """The first device, for code that knows only one (ADR-0009)."""
        return self.tablets[0] if self.tablets else None


def stored_tablets(data: Mapping[str, Any]) -> tuple[str, ...]:
    """The devices of a subentry: ``tablets``, else ``tablet`` as one."""
    raw = data.get(CONF_TABLETS)
    if raw is None:
        raw = [data.get(CONF_TABLET)]
    if not isinstance(raw, (list, tuple)):
        return ()
    return tuple(dict.fromkeys(item for item in raw if item and isinstance(item, str)))


@dataclass(frozen=True)
class Family:
    """Parents and children of one config entry."""

    parents: frozenset[str]
    children: Mapping[str, Child]
    # Children that wait for the end of the setup (#85): no account, in no view
    # and no command except the setup.
    waiting: Mapping[str, Child] = field(default_factory=dict)
    setup_done: bool = True
    setup_step: int = 1
    plain: bool = False

    @classmethod
    def from_entry(cls, entry: ConfigEntry) -> Family:
        children: dict[str, Child] = {}
        waiting: dict[str, Child] = {}
        for subentry_id, subentry in entry.subentries.items():
            if subentry.subentry_type != SUBENTRY_CHILD:
                continue
            child = Child(
                child_id=subentry_id,
                name=subentry.title,
                user_id=subentry.data.get(CONF_USER_ID) or None,
                nuces_per_day=subentry.data.get(
                    CONF_NUCES_PER_DAY, DEFAULT_NUCES_PER_DAY
                ),
                tablets=stored_tablets(subentry.data),
                color=(
                    color if is_color(color := subentry.data.get(CONF_COLOR)) else None
                ),
            )
            if subentry.data.get(CONF_WAITING) is True:
                waiting[subentry_id] = child
            else:
                children[subentry_id] = child
        done = entry.options.get(CONF_SETUP_DONE, True)
        step = entry.options.get(CONF_SETUP_STEP, 1)
        return cls(
            parents=frozenset(entry.options.get(CONF_PARENTS, ())),
            children=children,
            waiting=waiting,
            # Unknown stored values fall back to done and step 1.
            plain=entry.options.get(CONF_PLAIN) is True,
            setup_done=done if isinstance(done, bool) else True,
            setup_step=(
                step
                if isinstance(step, int)
                and not isinstance(step, bool)
                and 1 <= step <= SETUP_STEPS
                else 1
            ),
        )

    def is_parent(self, user_id: str | None) -> bool:
        """Only a parent may change something."""
        return user_id is not None and user_id in self.parents

    def child_of(self, user_id: str | None) -> Child | None:
        """The child this user is assigned to, if any."""
        if user_id is None:
            return None
        for child in self.children.values():
            if child.user_id == user_id:
                return child
        return None

    def assigned(self, user_id: str | None) -> Child | None:
        """The child this user is assigned to, waiting or not: a user is taken
        from the day it is chosen, but only a started child gives access."""
        if user_id is None:
            return None
        for child in (*self.children.values(), *self.waiting.values()):
            if child.user_id == user_id:
                return child
        return None

    def access(self, user_id: str | None) -> str:
        """``"parent"``, ``"child"`` or ``"none"``; a parent wins over a child."""
        if self.is_parent(user_id):
            return "parent"
        if self.child_of(user_id) is not None:
            return "child"
        return "none"

    def visible_children(self, user_id: str | None) -> list[Child]:
        """Whom this user sees on the page.

        A parent sees everybody, a child only itself, anybody else (a wall
        tablet, an administrator who is no parent, no user at all) nobody.
        """
        if self.is_parent(user_id):
            return list(self.children.values())
        child = self.child_of(user_id)
        return [child] if child is not None else []

    # -- colours (#84) -----------------------------------------------------

    def view_color(self, child_id: str) -> int:
        """What the view sends: the stored colour, else the place in the family
        (the page takes it modulo its colours)."""
        color = self.children[child_id].color
        return color if color is not None else list(self.children).index(child_id)

    def shown_color(self, child_id: str) -> int:
        """The colour the page shows: the stored one, else the place modulo 10."""
        return self.view_color(child_id) % COLORS

    def free_color(self) -> int:
        """For a new child: the lowest colour no child shows; when all are
        shown, the number of children modulo 10. Duplicates are allowed."""
        shown = {self.shown_color(child_id) for child_id in self.children}
        shown |= {
            child.color for child in self.waiting.values() if child.color is not None
        }
        free = [color for color in range(COLORS) if color not in shown]
        return free[0] if free else (len(self.children) + len(self.waiting)) % COLORS


async def async_access(hass: HomeAssistant, family: Family, user_id: str | None) -> str:
    """``"parent"``, ``"child"``, ``"setup"`` or ``"none"``.

    ``"setup"`` is an administrator who is no child while no chosen parent is an
    active user (none chosen, or all deleted or switched off): somebody has to
    be able to choose the parents. It allows the commands of the setup and
    nothing else. Once one parent is active, an administrator is ``"none"``
    like any other user (ADR-0004).
    """
    access = family.access(user_id)
    if access != "none" or user_id is None:
        return access
    user = await hass.auth.async_get_user(user_id)
    if user is None or not user.is_active or not user.is_admin:
        return access
    for parent_id in family.parents:
        parent = await hass.auth.async_get_user(parent_id)
        if parent is not None and parent.is_active:
            return access
    return "setup"


def is_choosable(user: Any) -> bool:
    """A user who can sign in: there, active and not made by the system."""
    return user is not None and user.is_active and not user.system_generated


async def async_check_child(
    hass: HomeAssistant,
    family: Family,
    child_id: str | None,
    *,
    name: str,
    user_id: str | None,
    nuces_per_day: float,
    tablets: Sequence[str],
) -> tuple[str, str] | None:
    """Why this child may not be stored, as ``(field, code)``; None when it may.

    One check for the dialog and the commands of the setup, so both refuse
    the same. ``child_id`` is None for a new child. A user or tablet that is
    stored for this child already may stay, also while it cannot be chosen
    (the integration behind the tablet is away, the user switched off).
    """
    stored = (
        family.children.get(child_id) or family.waiting.get(child_id)
        if child_id is not None
        else None
    )
    if not name.strip():
        return CONF_NAME, "no_name"
    if (
        not math.isfinite(nuces_per_day)
        or nuces_per_day < 0
        or nuces_per_day != int(nuces_per_day)
    ):
        return CONF_NUCES_PER_DAY, "not_whole"
    if user_id is not None:
        kept = stored is not None and stored.user_id == user_id
        if not kept and not is_choosable(await hass.auth.async_get_user(user_id)):
            return CONF_USER_ID, "unknown_user"
        if family.is_parent(user_id):
            return CONF_USER_ID, "child_is_parent"
        owner = family.assigned(user_id)
        if owner is not None and owner.child_id != child_id:
            return CONF_USER_ID, "user_taken"
    if tablets:
        offered = {known.device_id for known in get_adapter(hass).tablets(hass)}
        held = stored.tablets if stored is not None else ()
        for tablet in tablets:
            if tablet not in held and tablet not in offered:
                return CONF_TABLETS, "unknown_tablet"
            if any(
                tablet in other.tablets and other.child_id != child_id
                for other in (*family.children.values(), *family.waiting.values())
            ):
                return CONF_TABLETS, "tablet_taken"
    return None
