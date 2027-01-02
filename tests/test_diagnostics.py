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
    CONF_TABLET,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)
from custom_components.lares.ledger import KIND_GIVEN, KIND_POCKET_MONEY, KIND_TAKEN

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
    assert "ledger" in result


async def test_diagnostics_hold_counts_and_settings_only(
    hass: HomeAssistant, hass_client, users, mock_upstream
) -> None:
    def child(child_id: str, name: str, user_id: str | None, nuces: int):
        return ConfigSubentryData(
            data={
                CONF_USER_ID: user_id,
                CONF_NUCES_PER_DAY: nuces,
                **({CONF_TABLET: f"tablet-of-{child_id}"} if user_id else {}),
            },
            subentry_id=child_id,
            subentry_type=SUBENTRY_CHILD,
            title=name,
            unique_id=None,
        )

    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id, users.kim.id]},
        subentries_data=[
            child("child-a", "Alex", users.alex.id, 6),
            child("child-s", "Sam", users.sam.id, 4),
            child("child-m", "Mia", None, 3),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store = entry.runtime_data
    await store.async_book("child-a", 3, KIND_GIVEN, user=users.robin.id)
    await store.async_book("child-s", -1, KIND_TAKEN, user=users.kim.id)
    await store.async_book(
        "child-a", -2, KIND_POCKET_MONEY, user=users.kim.id, value=0.5
    )

    result = await get_diagnostics_for_config_entry(hass, hass_client, entry)

    assert result["entry"]["options"][CONF_PARENTS] == REDACTED
    assert result["family"] == {
        "parent_count": 2,
        "child_count": 3,
        "children_with_user": 2,
        "tablet_count": 2,
        "children_with_tablet": 2,
        "nuces_per_day": [3, 4, 6],
    }
    assert result["ledger"] == {
        "account_count": 3,
        # One daily booking each: the day a child starts counts.
        "booking_count": 6,
        "bookings_by_kind": {
            "daily": 3,
            "given": 1,
            "pocket_money": 1,
            "taken": 1,
        },
    }
    # No Family Link here: recording is on, with nothing recorded.
    assert result["usage"] == {
        "recording": True,
        "children_recorded": 0,
        "days_recorded": 0,
    }
    dumped = json.dumps(result)
    for name in ("Alex", "Sam", "Mia", "Robin", "Kim"):
        assert name not in dumped
    for user in (users.robin, users.kim, users.alex, users.sam):
        assert user.id not in dumped
    for child_id in ("child-a", "child-s", "child-m"):
        assert child_id not in dumped
    assert "tablet-of-" not in dumped
