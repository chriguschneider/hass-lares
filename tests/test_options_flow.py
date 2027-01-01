"""Options: the parents change and are taken in place (#83)."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.lares.const import CONF_PARENTS, CONF_SHOW_PAGE


async def test_options_update_in_place(
    hass: HomeAssistant, config_entry: MockConfigEntry, users, mock_upstream
) -> None:
    assert await hass.config_entries.async_setup(config_entry.entry_id)
    await hass.async_block_till_done()
    before = config_entry.runtime_data

    result = await hass.config_entries.options.async_init(config_entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "init"

    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.robin.id, users.kim.id]}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()

    # The page stays shown unless a parent hides it.
    assert config_entry.options == {
        CONF_PARENTS: [users.robin.id, users.kim.id],
        CONF_SHOW_PAGE: True,
    }
    # Taken in place: the same store, so open pages keep their view.
    assert config_entry.state is ConfigEntryState.LOADED
    assert config_entry.runtime_data is before
    assert before.family.is_parent(users.kim.id)


async def test_options_refuse_no_parent(
    hass: HomeAssistant, config_entry: MockConfigEntry, users, mock_upstream
) -> None:
    assert await hass.config_entries.async_setup(config_entry.entry_id)
    await hass.async_block_till_done()

    result = await hass.config_entries.options.async_init(config_entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: []}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {CONF_PARENTS: "no_parent"}
    assert config_entry.options == {CONF_PARENTS: ["robin-id"]}
