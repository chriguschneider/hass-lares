"""Actions for parents: give, take and pay out Nuces (ADR-0003, ADR-0004).

Every action looks at ``context.user_id`` before it looks at anything else, and
only a parent gets through. Nobody else changes a balance: not a child, not an
administrator who is no parent, not a call without a user.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
    callback,
)
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr

from .const import DOMAIN, NUX_MONEY_VALUE
from .ledger import KIND_GIVEN, KIND_POCKET_MONEY, KIND_TAKEN, NotEnoughNuces
from .store import LaresStore

SERVICE_GIVE = "give"
SERVICE_TAKE = "take"
SERVICE_PAY_OUT = "pay_out"

ATTR_DEVICE_ID = "device_id"
ATTR_NUCES = "nuces"


def whole_nuces(value: Any) -> int:
    """A positive whole number; 3.0 from a number field is fine, 2.5 is not."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise vol.Invalid("Nuces must be a whole number")
    if value != int(value):
        raise vol.Invalid("Nuces must be a whole number")
    if value < 1:
        raise vol.Invalid("Nuces must be 1 or more")
    return int(value)


SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_DEVICE_ID): cv.string,
        vol.Required(ATTR_NUCES): whole_nuces,
    }
)


def _loaded_store(hass: HomeAssistant) -> LaresStore:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="not_loaded"
        )
    return entries[0].runtime_data


def _child_id(hass: HomeAssistant, store: LaresStore, device_id: str) -> str:
    device = dr.async_get(hass).async_get(device_id)
    if device is not None:
        for domain, identifier in device.identifiers:
            if domain == DOMAIN and identifier in store.family.children:
                return identifier
    raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_child")


async def async_book_use(
    store: LaresStore, user: str | None, child_id: str, use: str, nuces: int
) -> dict[str, Any]:
    """Give, take or pay out for a parent; shared by the actions and the page.

    Checks the user again, so no caller can forget it. Raises ``Unauthorized``
    for anybody but a parent and ``NotEnoughNuces`` for a pay out the balance
    does not cover.
    """
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(permission=use)
    if use == SERVICE_GIVE:
        await store.async_book(child_id, nuces, KIND_GIVEN, user=user)
    elif use == SERVICE_TAKE:
        await store.async_book(child_id, -nuces, KIND_TAKEN, user=user)
    else:
        await store.async_book(
            child_id, -nuces, KIND_POCKET_MONEY, user=user, value=NUX_MONEY_VALUE
        )
    result: dict[str, Any] = {
        "nuces": nuces,
        "balance": store.ledger.balance(child_id),
    }
    if use == SERVICE_PAY_OUT:
        result["money"] = round(nuces * NUX_MONEY_VALUE, 2)
        result["value"] = NUX_MONEY_VALUE
    return result


async def _async_handle(hass: HomeAssistant, call: ServiceCall) -> ServiceResponse:
    store = _loaded_store(hass)
    user = call.context.user_id
    # Before anything else (ADR-0004); a missing user is nobody's.
    if user is None or not store.family.is_parent(user):
        raise Unauthorized(context=call.context, permission=call.service)

    child_id = _child_id(hass, store, call.data[ATTR_DEVICE_ID])
    nuces: int = call.data[ATTR_NUCES]

    try:
        result = await async_book_use(store, user, child_id, call.service, nuces)
    except NotEnoughNuces:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="not_enough_nuces",
            translation_placeholders={
                "needed": str(nuces),
                "available": str(max(store.ledger.balance(child_id), 0)),
            },
        ) from None
    return result if call.service == SERVICE_PAY_OUT else None


@callback
def async_setup_actions(hass: HomeAssistant) -> None:
    """Register the three actions, once per Home Assistant run."""

    async def handle(call: ServiceCall) -> ServiceResponse:
        return await _async_handle(hass, call)

    for name, response in (
        (SERVICE_GIVE, SupportsResponse.NONE),
        (SERVICE_TAKE, SupportsResponse.NONE),
        (SERVICE_PAY_OUT, SupportsResponse.OPTIONAL),
    ):
        hass.services.async_register(
            DOMAIN, name, handle, schema=SCHEMA, supports_response=response
        )
