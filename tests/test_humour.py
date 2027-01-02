"""The switch that ends the jokes of the page (#93, ADR-0008)."""

from __future__ import annotations

from typing import Any

import pytest
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import (
    CLIENT_ID,
    MockConfigEntry,
    MockUser,
)

from custom_components.lares.access import Family
from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_PLAIN,
    CONF_USER_ID,
    DOMAIN,
    SUBENTRY_CHILD,
)

from .conftest import Users


async def _make(hass: HomeAssistant, users: Users, options=None) -> MockConfigEntry:
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id], **(options or {})},
        subentries_data=[
            ConfigSubentryData(
                data={CONF_USER_ID: users.alex.id, CONF_NUCES_PER_DAY: 4},
                subentry_id="alex",
                subentry_type=SUBENTRY_CHILD,
                title="Alex",
                unique_id=None,
            )
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _client(hass: HomeAssistant, hass_ws_client, user: MockUser):
    refresh = await hass.auth.async_create_refresh_token(user, CLIENT_ID)
    return await hass_ws_client(hass, hass.auth.async_create_access_token(refresh))


async def _send(client, **msg: Any) -> dict[str, Any]:
    await client.send_json_auto_id(msg)
    return await client.receive_json()


async def test_a_parent_switches_it_without_a_reload(
    hass: HomeAssistant, hass_ws_client, users: Users
) -> None:
    entry = await _make(hass, users)
    store = entry.runtime_data
    parent = await _client(hass, hass_ws_client, users.robin)
    child = await _client(hass, hass_ws_client, users.alex)
    # Missing means false, for a parent and for a child.
    for client in (parent, child):
        assert (await _send(client, type="lares/family"))["result"]["plain"] is False

    await parent.send_json_auto_id({"type": "lares/subscribe"})
    first = [await parent.receive_json(), await parent.receive_json()]
    assert {m["type"] for m in first} == {"result", "event"}

    await parent.send_json_auto_id({"type": "lares/setup/humour", "plain": True})
    seen = [await parent.receive_json(), await parent.receive_json()]
    assert any(m["type"] == "result" and m.get("success") for m in seen)
    # An open page gets it.
    assert any(m["type"] == "event" and m["event"]["plain"] is True for m in seen)
    assert entry.options[CONF_PLAIN] is True
    assert entry.runtime_data is store  # no reload
    for client in (parent, child):
        assert (await _send(client, type="lares/family"))["result"]["plain"] is True

    await parent.send_json_auto_id({"type": "lares/setup/humour", "plain": False})
    seen = [await parent.receive_json(), await parent.receive_json()]
    assert any(m["type"] == "result" and m.get("success") for m in seen)
    assert entry.options[CONF_PLAIN] is False


async def test_it_survives_a_restart_and_the_options_dialog(
    hass: HomeAssistant, hass_ws_client, users: Users
) -> None:
    entry = await _make(hass, users)
    parent = await _client(hass, hass_ws_client, users.robin)
    assert (await _send(parent, type="lares/setup/humour", plain=True))["success"]

    result = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_PARENTS: [users.robin.id], "show_page": True}
    )
    await hass.async_block_till_done()
    assert entry.options[CONF_PLAIN] is True

    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert Family.from_entry(entry).plain is True
    assert (await _send(parent, type="lares/family"))["result"]["plain"] is True


@pytest.mark.parametrize("who", ["alex", "admin", "wall"])
async def test_nobody_but_a_parent_switches_it(
    hass: HomeAssistant, hass_ws_client, users: Users, who: str
) -> None:
    entry = await _make(hass, users)
    if who == "alex":
        user = users.alex
    else:
        user = MockUser(name=who, is_owner=who == "admin").add_to_hass(hass)
    client = await _client(hass, hass_ws_client, user)
    answer = await _send(client, type="lares/setup/humour", plain=True)
    assert answer["error"]["code"] == "unauthorized"
    assert CONF_PLAIN not in entry.options


async def test_a_stored_value_that_is_no_bool_is_not_plain(
    hass: HomeAssistant, users: Users
) -> None:
    entry = await _make(hass, users, {CONF_PLAIN: "yes"})
    assert entry.runtime_data.family.plain is False
