"""Who is a parent, whose child a user is, and who sees whom (ADR-0004).

The answers come from the config entry only: parents are in its options,
children are its subentries. Being an administrator of Home Assistant makes
nobody a parent, and a call without a user is nobody's.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING

from .const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_TABLET,
    CONF_USER_ID,
    DEFAULT_NUCES_PER_DAY,
    SUBENTRY_CHILD,
)

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry


@dataclass(frozen=True)
class Child:
    """One child; ``child_id`` is the subentry ID and survives a rename."""

    child_id: str
    name: str
    user_id: str | None
    nuces_per_day: int
    tablet: str | None = None


@dataclass(frozen=True)
class Family:
    """Parents and children of one config entry."""

    parents: frozenset[str]
    children: Mapping[str, Child]

    @classmethod
    def from_entry(cls, entry: ConfigEntry) -> Family:
        children = {
            subentry_id: Child(
                child_id=subentry_id,
                name=subentry.title,
                user_id=subentry.data.get(CONF_USER_ID) or None,
                nuces_per_day=subentry.data.get(
                    CONF_NUCES_PER_DAY, DEFAULT_NUCES_PER_DAY
                ),
                tablet=subentry.data.get(CONF_TABLET) or None,
            )
            for subentry_id, subentry in entry.subentries.items()
            if subentry.subentry_type == SUBENTRY_CHILD
        }
        return cls(
            parents=frozenset(entry.options.get(CONF_PARENTS, ())),
            children=children,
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
