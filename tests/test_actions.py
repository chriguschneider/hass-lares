"""The actions for parents: only a parent gets through (ADR-0004)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import voluptuous as vol
import yaml
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.config_entries import ConfigSubentryData
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import device_registry as dr
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser

from custom_components.lares.const import (
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_USER_ID,
    DOMAIN,
    NUX_MONEY_VALUE,
    SUBENTRY_CHILD,
)
from custom_components.lares.store import LaresStore

from .conftest import Users


def _child(child_id: str, name: str, user_id: str | None) -> ConfigSubentryData:
    return ConfigSubentryData(
        data={CONF_USER_ID: user_id, CONF_NUCES_PER_DAY: 0},
        subentry_id=child_id,
        subentry_type=SUBENTRY_CHILD,
        title=name,
        unique_id=None,
    )


@pytest.fixture
async def store(hass: HomeAssistant, users: Users) -> LaresStore:
    """Robin and Kim are parents, Alex and Sam children; Alex has 10 Nuces."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Lares",
        options={CONF_PARENTS: [users.robin.id, users.kim.id]},
        subentries_data=[
            _child("alex", "Alex", users.alex.id),
            _child("sam", "Sam", users.sam.id),
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store: LaresStore = entry.runtime_data
    await store.async_book("alex", 10, "given", user=users.robin.id)
    return store


def _device_id(hass: HomeAssistant, child_id: str) -> str:
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    device = dr.async_get(hass).async_get_device_by_identifier(
        (DOMAIN, child_id), entry.entry_id
    )
    assert device is not None
    return device.id


async def _call(
    hass: HomeAssistant,
    service: str,
    user: MockUser | None,
    nuces: int = 3,
    child: str = "alex",
) -> Any:
    return await hass.services.async_call(
        DOMAIN,
        service,
        {"device_id": _device_id(hass, child), "nuces": nuces},
        blocking=True,
        context=Context(user_id=user.id if user else None),
        return_response=service == "pay_out",
    )


@pytest.mark.parametrize(
    ("service", "delta", "kind"),
    [("give", 3, "given"), ("take", -3, "taken"), ("pay_out", -3, "pocket_money")],
)
async def test_parent_books_with_their_user(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    service: str,
    delta: int,
    kind: str,
) -> None:
    await _call(hass, service, users.kim)
    assert store.ledger.balance("alex") == 10 + delta
    assert store.ledger.balance("sam") == 0
    booking = store.ledger.bookings[-1]
    assert booking["user"] == users.kim.id
    assert booking["kind"] == kind
    assert booking["amount"] == delta
    assert booking["child"] == "alex"


@pytest.mark.parametrize("service", ["give", "take", "pay_out"])
@pytest.mark.parametrize("who", ["alex", "sam", "admin", "none"])
async def test_everybody_else_is_refused(
    hass: HomeAssistant,
    store: LaresStore,
    users: Users,
    service: str,
    who: str,
) -> None:
    admin = await hass.auth.async_create_user("Admin", group_ids=[GROUP_ID_ADMIN])
    user = {"alex": users.alex, "sam": users.sam, "admin": admin, "none": None}[who]
    bookings = list(store.ledger.bookings)
    with pytest.raises(Unauthorized):
        await _call(hass, service, user)
    assert store.ledger.balance("alex") == 10
    assert store.ledger.bookings == bookings


async def test_pay_out_books_money_and_returns_it(
    hass: HomeAssistant, store: LaresStore, users: Users
) -> None:
    response = await _call(hass, "pay_out", users.robin, nuces=4)
    assert response == {
        "nuces": 4,
        "money": 1.0,
        "value": NUX_MONEY_VALUE,
        "balance": 6,
    }
    assert store.ledger.bookings[-1]["value"] == NUX_MONEY_VALUE


async def test_pay_out_more_than_there_is_is_refused(
    hass: HomeAssistant, store: LaresStore, users: Users
) -> None:
    bookings = list(store.ledger.bookings)
    with pytest.raises(ServiceValidationError, match="11 Nuces needed, but only 10"):
        await _call(hass, "pay_out", users.robin, nuces=11)
    assert store.ledger.balance("alex") == 10
    assert store.ledger.bookings == bookings


async def test_take_may_go_below_zero(
    hass: HomeAssistant, store: LaresStore, users: Users
) -> None:
    await _call(hass, "take", users.robin, nuces=15)
    assert store.ledger.balance("alex") == -5


@pytest.mark.parametrize("nuces", [0, -1, 2.5, True, "x"])
async def test_only_whole_positive_nuces(
    hass: HomeAssistant, store: LaresStore, users: Users, nuces: Any
) -> None:
    with pytest.raises(vol.Invalid, match="Nuces"):
        await _call(hass, "give", users.robin, nuces=nuces)
    assert store.ledger.balance("alex") == 10


async def test_a_whole_float_from_the_number_field_is_fine(
    hass: HomeAssistant, store: LaresStore, users: Users
) -> None:
    await _call(hass, "give", users.robin, nuces=2.0)
    assert store.ledger.balance("alex") == 12


async def test_not_a_child_device_is_refused(
    hass: HomeAssistant, store: LaresStore, users: Users
) -> None:
    with pytest.raises(ServiceValidationError, match="device of a child"):
        await hass.services.async_call(
            DOMAIN,
            "give",
            {"device_id": "nope", "nuces": 1},
            blocking=True,
            context=Context(user_id=users.robin.id),
        )


@pytest.mark.parametrize("service", ["give", "take", "pay_out"])
async def test_an_account_use_names_no_tablet(
    hass: HomeAssistant, store: LaresStore, users: Users, service: str
) -> None:
    with pytest.raises(vol.Invalid):
        await hass.services.async_call(
            DOMAIN,
            service,
            {"device_id": _device_id(hass, "alex"), "nuces": 1, "tablet": "x"},
            blocking=True,
            context=Context(user_id=users.robin.id),
        )
    assert store.ledger.balance("alex") == 10


def test_the_tablet_field_offers_only_family_link_devices() -> None:
    """Optional, and the dialog offers the devices of Family Link only; the
    one place outside the adapter that names it (ADR-0009)."""
    path = Path(__file__).parent.parent / "custom_components/lares/services.yaml"
    services = yaml.safe_load(path.read_text(encoding="utf-8"))
    for service in ("release", "stop_tablet", "lock_tablet", "unlock_tablet"):
        field = services[service]["fields"]["tablet"]
        assert field["required"] is False
        assert field["selector"] == {"device": {"integration": "familylink"}}
    for service in ("give", "take", "pay_out"):
        assert "tablet" not in services[service]["fields"]
