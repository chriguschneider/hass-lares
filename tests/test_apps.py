"""The apps of today come from ``lares/statistics`` (ADR-0010, #136); the
old command and the adapter's reading of the account are gone (#167)."""

from __future__ import annotations

from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import CLIENT_ID

from .conftest import Users


async def test_nothing_answers_lares_apps_any_more(
    hass: HomeAssistant, users: Users, hass_ws_client
) -> None:
    """The page reads the apps from ``lares/statistics`` (ADR-0010, #136)."""
    from custom_components.lares.page import async_setup_commands

    async_setup_commands(hass)
    refresh = await hass.auth.async_create_refresh_token(users.robin, CLIENT_ID)
    client = await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))
    await client.send_json_auto_id({"type": "lares/apps"})
    answer = await client.receive_json()
    assert not answer["success"]
    assert answer["error"]["code"] == "unknown_command"
