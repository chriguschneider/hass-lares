"""Diagnostics are downloadable and leak no secret or location."""

from __future__ import annotations

import json

from homeassistant.components.diagnostics import REDACTED
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.const import CONF_API_KEY, CONF_LATITUDE, CONF_LONGITUDE
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.components.diagnostics import (
    get_diagnostics_for_config_entry,
)

from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)

SECRET = "s3cr3t-api-key"


async def test_diagnostics_redact_secrets_and_location(
    hass: HomeAssistant,
    hass_client,
    config_entry: MockConfigEntry,
    mock_upstream,
) -> None:
    hass.config_entries.async_update_entry(
        config_entry,
        data={
            **config_entry.data,
            CONF_API_KEY: SECRET,
            CONF_LATITUDE: 46.948,
            CONF_LONGITUDE: 7.447,
        },
    )
    assert await hass.config_entries.async_setup(config_entry.entry_id)
    await hass.async_block_till_done()

    result = await get_diagnostics_for_config_entry(hass, hass_client, config_entry)

    data = result["entry"]["data"]
    assert data[CONF_API_KEY] == REDACTED
    assert data[CONF_LATITUDE] == REDACTED
    assert data[CONF_LONGITUDE] == REDACTED
    dumped = json.dumps(result)
    assert SECRET not in dumped
    assert "46.948" not in dumped
    assert "coordinator" in result


async def test_diagnostics_hold_no_names_or_user_ids(
    hass: HomeAssistant, hass_client, mock_upstream
) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: ["robin-id"]},
        subentries_data=[
            ConfigSubentryData(
                data={CONF_USER_ID: "alex-id", CONF_NUCES_PER_DAY: 6},
                subentry_type=SUBENTRY_CHILD,
                title="Alex",
                unique_id=None,
            )
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    result = await get_diagnostics_for_config_entry(hass, hass_client, entry)

    assert result["entry"]["options"][CONF_PARENTS] == REDACTED
    assert result["family"] == {
        "parent_count": 1,
        "child_count": 1,
        "children_with_user": 1,
        "nuces_per_day": [6],
    }
    dumped = json.dumps(result)
    assert "robin-id" not in dumped
    assert "alex-id" not in dumped
    assert "Alex" not in dumped
