"""Who is a parent, whose child a user is, who sees whom (ADR-0004 table)."""

from __future__ import annotations

import pytest
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lares.access import Family
from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)

ROBIN = "robin-id"  # parent
ALEX = "alex-id"  # assigned to a child
ADMIN = "admin-id"  # administrator of Home Assistant, not a parent
WALL = "wall-id"  # any other user, e.g. a wall tablet


def _child(title: str, user_id: str | None) -> ConfigSubentryData:
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 6},
        subentry_type=SUBENTRY_CHILD,
        title=title,
        unique_id=None,
    )


@pytest.fixture
def family(hass: HomeAssistant) -> Family:
    entry = MockConfigEntry(
        domain=DOMAIN,
        options={CONF_PARENTS: [ROBIN]},
        subentries_data=[_child("Alex", ALEX), _child("Sam", None)],
    )
    entry.add_to_hass(hass)
    return Family.from_entry(entry)


def _names(children) -> list[str]:
    return sorted(child.name for child in children)


def test_parent(family: Family) -> None:
    assert family.is_parent(ROBIN)
    assert family.child_of(ROBIN) is None
    assert _names(family.visible_children(ROBIN)) == ["Alex", "Sam"]


def test_child(family: Family) -> None:
    assert not family.is_parent(ALEX)
    assert family.child_of(ALEX).name == "Alex"
    assert _names(family.visible_children(ALEX)) == ["Alex"]


@pytest.mark.parametrize("user_id", [ADMIN, WALL])
def test_anybody_else(family: Family, user_id: str) -> None:
    # Being an administrator alone does not make anybody a parent.
    assert not family.is_parent(user_id)
    assert family.child_of(user_id) is None
    assert family.access(user_id) == "none"
    assert family.visible_children(user_id) == []


def test_no_user(family: Family) -> None:
    assert not family.is_parent(None)
    # Sam has no user: a call without one must not become Sam.
    assert family.child_of(None) is None
    assert family.access(None) == "none"
    assert family.visible_children(None) == []


def test_access(family: Family) -> None:
    assert family.access(ROBIN) == "parent"
    assert family.access(ALEX) == "child"


def test_other_subentry_types_are_no_children(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN,
        options={CONF_PARENTS: [ROBIN]},
        subentries_data=[
            ConfigSubentryData(
                data={}, subentry_type="tablet", title="Tablet", unique_id=None
            )
        ],
    )
    entry.add_to_hass(hass)
    assert Family.from_entry(entry).children == {}
