"""Setup asks for the parents; children are subentries (ADR-0004)."""

from __future__ import annotations

import pytest
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType, InvalidData
from homeassistant.helpers.selector import SelectSelector

from custom_components.lares.access import Family
from custom_components.lares.const import (
    CONF_NAME,
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_SETUP_DONE,
    CONF_TABLET,
    CONF_TABLETS,
    CONF_USER_ID,
    DEFAULT_NUCES_PER_DAY,
    DOMAIN,
    SUBENTRY_CHILD,
)


async def _setup(hass: HomeAssistant, parents: list[str]) -> ConfigEntry:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_PARENTS: parents}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    return result["result"]


async def _add_child(hass: HomeAssistant, entry: ConfigEntry, user_input: dict):
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_CHILD),
        context={"source": config_entries.SOURCE_USER},
    )
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], user_input
    )
    await hass.async_block_till_done()
    return result


async def _change_child(
    hass: HomeAssistant, entry: ConfigEntry, child_id: str, user_input: dict
):
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_CHILD),
        context={"source": config_entries.SOURCE_RECONFIGURE, "subentry_id": child_id},
    )
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "reconfigure"
    result = await hass.config_entries.subentries.async_configure(
        result["flow_id"], user_input
    )
    await hass.async_block_till_done()
    return result


def _offered(schema, key: str) -> list[str]:
    for marker, selector in schema.schema.items():
        if marker == key:
            return [option["value"] for option in selector.config["options"]]
    raise AssertionError(f"{key} not in the form")


async def test_user_flow_creates_entry_with_parents(hass: HomeAssistant, users) -> None:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "user"

    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.robin.id, users.kim.id]}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Lares"
    assert result["options"] == {
        CONF_PARENTS: [users.robin.id, users.kim.id],
        CONF_SETUP_DONE: False,
    }


async def test_lares_is_added_without_a_parent(hass: HomeAssistant, users) -> None:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_PARENTS: []}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["options"] == {CONF_PARENTS: [], CONF_SETUP_DONE: False}
    # Also with the field left out altogether.
    await hass.config_entries.async_remove(result["result"].entry_id)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["options"] == {CONF_PARENTS: [], CONF_SETUP_DONE: False}


async def test_only_active_people_are_offered(hass: HomeAssistant, users) -> None:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    offered = _offered(result["data_schema"], CONF_PARENTS)
    assert {users.robin.id, users.kim.id, users.alex.id, users.sam.id} <= set(offered)
    assert users.inactive.id not in offered
    assert users.system.id not in offered

    # The selector refuses a user that was not offered.
    with pytest.raises(InvalidData):
        await hass.config_entries.flow.async_configure(
            result["flow_id"], {CONF_PARENTS: [users.system.id]}
        )


def _defaults(schema) -> dict:
    return {str(marker): marker.default for marker in schema.schema}


def _suggested(schema, key: str):
    for marker in schema.schema:
        if marker == key:
            return (marker.description or {}).get("suggested_value")
    raise AssertionError(f"{key} not in the form")


async def test_child_whose_user_is_gone_can_be_saved(
    hass: HomeAssistant, users
) -> None:
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_USER_ID: users.alex.id})
    (child_id,) = entry.subentries

    await hass.auth.async_remove_user(users.alex)
    result = await _child_form(hass, entry, child_id)
    assert _suggested(result["data_schema"], CONF_USER_ID) is None

    result = await _change_child(hass, entry, child_id, {CONF_NAME: "Alex"})
    assert result["reason"] == "reconfigure_successful"
    assert Family.from_entry(entry).children[child_id].user_id is None


async def test_parent_who_is_gone_is_not_suggested(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id, users.kim.id])
    await hass.auth.async_remove_user(users.kim)

    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert _defaults(result["data_schema"])[CONF_PARENTS]() == [users.robin.id]
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.robin.id]}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY


async def test_stored_tablet_stays_while_others_are_offered(
    hass: HomeAssistant, users, tablets
) -> None:
    tablets.add("tablet-1", "Blue tablet")
    tablets.add("tablet-2", "Green tablet")
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_TABLETS: ["tablet-1"]})
    (child_id,) = entry.subentries

    del tablets.devices["tablet-1"]
    result = await _child_form(hass, entry, child_id)
    assert _offered(result["data_schema"], CONF_TABLETS) == ["tablet-2", "tablet-1"]
    assert _suggested(result["data_schema"], CONF_TABLETS) == ["tablet-1"]

    # A new name alone does not drop the tablet.
    result = await _change_child(
        hass, entry, child_id, {CONF_NAME: "Alexa", CONF_TABLETS: ["tablet-1"]}
    )
    assert result["reason"] == "reconfigure_successful"
    assert Family.from_entry(entry).children[child_id].tablets == ("tablet-1",)


async def test_cleared_fields_stay_cleared_after_an_error(
    hass: HomeAssistant, users, tablets
) -> None:
    tablets.add("tablet-1", "Blue tablet")
    entry = await _setup(hass, [users.robin.id])
    await _add_child(
        hass,
        entry,
        {CONF_NAME: "Alex", CONF_USER_ID: users.alex.id, CONF_TABLETS: ["tablet-1"]},
    )
    (child_id,) = entry.subentries

    result = await _change_child(hass, entry, child_id, {CONF_NAME: " "})
    assert result["errors"] == {CONF_NAME: "no_name"}
    assert _suggested(result["data_schema"], CONF_USER_ID) is None
    assert _suggested(result["data_schema"], CONF_TABLETS) == []


def _assert_no_choice_filled_in(schema) -> None:
    """A required select without a default gets its first option from the UI."""
    for marker, selector in schema.schema.items():
        if isinstance(marker, vol.Required) and isinstance(selector, SelectSelector):
            assert marker.default is not vol.UNDEFINED, f"{marker} has no default"


async def test_setup_preselects_nobody(hass: HomeAssistant, users) -> None:
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    _assert_no_choice_filled_in(result["data_schema"])
    assert _defaults(result["data_schema"])[CONF_PARENTS]() == []

    (marker,) = [m for m in result["data_schema"].schema if m == CONF_PARENTS]
    assert isinstance(marker, vol.Optional)


async def test_options_show_the_parents_who_are_set(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])
    result = await hass.config_entries.options.async_init(entry.entry_id)
    _assert_no_choice_filled_in(result["data_schema"])
    assert _defaults(result["data_schema"])[CONF_PARENTS]() == [users.robin.id]


async def test_child_form_preselects_no_user(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_CHILD),
        context={"source": config_entries.SOURCE_USER},
    )
    _assert_no_choice_filled_in(result["data_schema"])
    (marker,) = [m for m in result["data_schema"].schema if m == CONF_USER_ID]
    assert isinstance(marker, vol.Optional)
    assert marker.default is vol.UNDEFINED
    assert not marker.description


async def test_second_entry_is_refused(hass: HomeAssistant, users) -> None:
    await _setup(hass, [users.robin.id])

    second = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert second["type"] is FlowResultType.ABORT
    assert second["reason"] == "single_instance_allowed"


async def test_child_is_added_changed_and_removed(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])

    result = await _add_child(
        hass, entry, {CONF_NAME: " Alex ", CONF_USER_ID: users.alex.id}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    (child_id,) = entry.subentries
    child = Family.from_entry(entry).children[child_id]
    assert child.name == "Alex"
    assert child.user_id == users.alex.id
    assert child.nuces_per_day == DEFAULT_NUCES_PER_DAY

    result = await _change_child(
        hass,
        entry,
        child_id,
        {CONF_NAME: "Alexandra", CONF_USER_ID: users.alex.id, CONF_NUCES_PER_DAY: 4},
    )
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "reconfigure_successful"
    # A rename keeps the ID, so the account stays with the child.
    child = Family.from_entry(entry).children[child_id]
    assert child.child_id == child_id
    assert child.name == "Alexandra"
    assert child.nuces_per_day == 4

    assert hass.config_entries.async_remove_subentry(entry, child_id)
    await hass.async_block_till_done()
    assert Family.from_entry(entry).children == {}


async def test_child_without_user(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])

    result = await _add_child(hass, entry, {CONF_NAME: "Mia", CONF_NUCES_PER_DAY: 0})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    (child,) = Family.from_entry(entry).children.values()
    assert child.user_id is None
    assert child.nuces_per_day == 0


async def test_user_of_a_child_can_be_removed(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_USER_ID: users.alex.id})
    (child_id,) = entry.subentries

    result = await _change_child(
        hass, entry, child_id, {CONF_NAME: "Alex", CONF_NUCES_PER_DAY: 6}
    )
    assert result["type"] is FlowResultType.ABORT
    assert Family.from_entry(entry).children[child_id].user_id is None


async def test_one_user_cannot_belong_to_two_children(
    hass: HomeAssistant, users
) -> None:
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_USER_ID: users.alex.id})
    await _add_child(hass, entry, {CONF_NAME: "Sam", CONF_USER_ID: users.sam.id})

    result = await _add_child(
        hass, entry, {CONF_NAME: "Mia", CONF_USER_ID: users.alex.id}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {CONF_USER_ID: "user_taken"}

    sam = Family.from_entry(entry).child_of(users.sam.id)
    result = await _change_child(
        hass, entry, sam.child_id, {CONF_NAME: "Sam", CONF_USER_ID: users.alex.id}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {CONF_USER_ID: "user_taken"}
    assert len(entry.subentries) == 2


async def test_parent_cannot_be_a_child(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])

    result = await _add_child(
        hass, entry, {CONF_NAME: "Alex", CONF_USER_ID: users.robin.id}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {CONF_USER_ID: "child_is_parent"}
    assert not entry.subentries


async def test_child_cannot_be_made_a_parent(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_USER_ID: users.alex.id})

    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.robin.id, users.alex.id]}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {CONF_PARENTS: "parent_is_child"}
    assert entry.options[CONF_PARENTS] == [users.robin.id]


@pytest.mark.parametrize(
    ("user_input", "errors"),
    [
        ({CONF_NAME: "  "}, {CONF_NAME: "no_name"}),
        (
            {CONF_NAME: "Alex", CONF_NUCES_PER_DAY: 2.5},
            {CONF_NUCES_PER_DAY: "not_whole"},
        ),
    ],
)
async def test_child_form_errors(
    hass: HomeAssistant, users, user_input: dict, errors: dict
) -> None:
    entry = await _setup(hass, [users.robin.id])
    result = await _add_child(hass, entry, user_input)
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == errors
    assert not entry.subentries


async def test_negative_nuces_are_refused(hass: HomeAssistant, users) -> None:
    entry = await _setup(hass, [users.robin.id])
    with pytest.raises(InvalidData):
        await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_NUCES_PER_DAY: -1})
    assert not entry.subentries


async def _child_form(hass: HomeAssistant, entry: ConfigEntry, child_id=None):
    context = (
        {"source": config_entries.SOURCE_USER}
        if child_id is None
        else {"source": config_entries.SOURCE_RECONFIGURE, "subentry_id": child_id}
    )
    return await hass.config_entries.subentries.async_init(
        (entry.entry_id, SUBENTRY_CHILD), context=context
    )


async def test_no_tablet_offered_without_tablets(hass: HomeAssistant, users) -> None:
    # Nothing but Home Assistant: the real adapter finds no tablet integration.
    entry = await _setup(hass, [users.robin.id])
    result = await _child_form(hass, entry)
    assert CONF_TABLETS not in result["data_schema"].schema

    result = await _add_child(hass, entry, {CONF_NAME: "Alex"})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    (child,) = Family.from_entry(entry).children.values()
    assert child.tablets == ()


async def test_child_gets_a_tablet(hass: HomeAssistant, users, tablets) -> None:
    tablets.add("tablet-1", "Blue tablet")
    tablets.add("tablet-2", "Green tablet")
    entry = await _setup(hass, [users.robin.id])
    result = await _child_form(hass, entry)
    assert _offered(result["data_schema"], CONF_TABLETS) == ["tablet-1", "tablet-2"]

    result = await _add_child(
        hass, entry, {CONF_NAME: "Alex", CONF_TABLETS: ["tablet-1"]}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    (child_id,) = entry.subentries
    assert Family.from_entry(entry).children[child_id].tablets == ("tablet-1",)

    # Cleared in the form, the tablet is gone.
    result = await _change_child(hass, entry, child_id, {CONF_NAME: "Alex"})
    assert result["reason"] == "reconfigure_successful"
    assert Family.from_entry(entry).children[child_id].tablets == ()


async def test_one_tablet_cannot_belong_to_two_children(
    hass: HomeAssistant, users, tablets
) -> None:
    tablets.add("tablet-1", "Blue tablet")
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_TABLETS: ["tablet-1"]})

    result = await _add_child(
        hass, entry, {CONF_NAME: "Sam", CONF_TABLETS: ["tablet-1"]}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {CONF_TABLETS: "tablet_taken"}
    assert len(entry.subentries) == 1

    # The child that has it may keep it.
    (child_id,) = entry.subentries
    result = await _change_child(
        hass, entry, child_id, {CONF_NAME: "Alex", CONF_TABLETS: ["tablet-1"]}
    )
    assert result["reason"] == "reconfigure_successful"


async def test_tablet_is_kept_while_the_integration_is_away(
    hass: HomeAssistant, users, tablets
) -> None:
    tablets.add("tablet-1", "Blue tablet")
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex", CONF_TABLETS: ["tablet-1"]})
    (child_id,) = entry.subentries

    tablets.connected = False
    result = await _child_form(hass, entry, child_id)
    assert CONF_TABLETS not in result["data_schema"].schema
    result = await _change_child(
        hass, entry, child_id, {CONF_NAME: "Alex", CONF_NUCES_PER_DAY: 3}
    )
    assert result["reason"] == "reconfigure_successful"
    child = Family.from_entry(entry).children[child_id]
    assert child.tablets == ("tablet-1",)
    assert child.nuces_per_day == 3


async def test_a_child_gets_two_devices_and_keeps_the_rest(
    hass: HomeAssistant, users, tablets
) -> None:
    tablets.add("tablet-1", "Blue tablet")
    tablets.add("tablet-2", "Green tablet")
    entry = await _setup(hass, [users.robin.id])
    result = await _add_child(
        hass,
        entry,
        {
            CONF_NAME: "Alex",
            CONF_USER_ID: users.alex.id,
            CONF_TABLETS: ["tablet-1", "tablet-1"],
        },
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    (child_id,) = entry.subentries
    assert entry.subentries[child_id].data[CONF_TABLETS] == ["tablet-1"]
    color = entry.subentries[child_id].data["color"]

    result = await _change_child(
        hass,
        entry,
        child_id,
        {
            CONF_NAME: "Alex",
            CONF_USER_ID: users.alex.id,
            CONF_TABLETS: ["tablet-1", "tablet-2"],
        },
    )
    assert result["reason"] == "reconfigure_successful"
    data = entry.subentries[child_id].data
    assert data[CONF_TABLETS] == ["tablet-1", "tablet-2"]
    assert CONF_TABLET not in data
    assert data["color"] == color
    assert Family.from_entry(entry).children[child_id].tablet == "tablet-1"


async def test_a_child_with_only_the_old_field_has_one_device(
    hass: HomeAssistant, users, tablets
) -> None:
    tablets.add("tablet-1", "Blue tablet")
    tablets.add("tablet-2", "Green tablet")
    entry = await _setup(hass, [users.robin.id])
    await _add_child(hass, entry, {CONF_NAME: "Alex"})
    (child_id,) = entry.subentries
    subentry = entry.subentries[child_id]
    hass.config_entries.async_update_subentry(
        entry, subentry, data={**subentry.data, CONF_TABLET: "tablet-1"}
    )
    await hass.async_block_till_done()
    assert Family.from_entry(entry).children[child_id].tablets == ("tablet-1",)

    result = await _child_form(hass, entry, child_id)
    assert _suggested(result["data_schema"], CONF_TABLETS) == ["tablet-1"]
    await _change_child(
        hass,
        entry,
        child_id,
        {CONF_NAME: "Alex", CONF_TABLETS: ["tablet-1", "tablet-2"]},
    )
    data = entry.subentries[child_id].data
    assert CONF_TABLET not in data
    assert data[CONF_TABLETS] == ["tablet-1", "tablet-2"]
