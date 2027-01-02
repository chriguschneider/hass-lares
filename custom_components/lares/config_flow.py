"""Config flow, options and child subentries for Lares.

Setup may ask for the parents; without one an administrator chooses them on
the page (ADR-0004, ADR-0008). Children
are subentries of type ``child``; the subentry ID is the child's ID, so a
rename keeps the account. Parents stay in the options, where only
administrators of Home Assistant can change them.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    ConfigSubentryFlow,
    OptionsFlow,
    SubentryFlowResult,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.selector import (
    BooleanSelector,
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
)

from .access import Family, async_check_child, is_choosable
from .const import (
    CONF_COLOR,
    CONF_NAME,
    CONF_NUCES_PER_DAY,
    CONF_PARENTS,
    CONF_SETUP_DONE,
    CONF_SHOW_PAGE,
    CONF_TABLETS,
    CONF_USER_ID,
    CONF_WAITING,
    DEFAULT_NUCES_PER_DAY,
    DEFAULT_SHOW_PAGE,
    DOMAIN,
    SUBENTRY_CHILD,
)
from .tablets import get_adapter


async def _user_options(hass: HomeAssistant) -> list[SelectOptionDict]:
    """People who can sign in: active users that are not system-generated."""
    users = await hass.auth.async_get_users()
    return [
        SelectOptionDict(value=user.id, label=user.name or user.id)
        for user in users
        if is_choosable(user)
    ]


def _parents_schema(
    options: list[SelectOptionDict],
    current: list[str] | None = None,
    *,
    required: bool = True,
) -> vol.Schema:
    # The form of the frontend fills a required select that has no default with
    # its first option, which would make the first user a parent unasked. An
    # empty list is no choice; where it is refused, it is refused with
    # no_parent. Setup does not require one: the page asks (ADR-0008).
    marker = vol.Required if required else vol.Optional
    key = marker(CONF_PARENTS, default=list(current or []))
    return vol.Schema(
        {
            key: SelectSelector(
                SelectSelectorConfig(
                    options=options, multiple=True, mode=SelectSelectorMode.DROPDOWN
                )
            )
        }
    )


class LaresConfigFlow(ConfigFlow, domain=DOMAIN):
    """Set up Lares; the parents may be chosen now or on the page."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            parents = list(user_input.get(CONF_PARENTS) or [])
            return self.async_create_entry(
                title="Lares",
                data={},
                # A new installation sees the first start on the page.
                options={CONF_PARENTS: parents, CONF_SETUP_DONE: False},
            )
        return self.async_show_form(
            step_id="user",
            data_schema=_parents_schema(await _user_options(self.hass), required=False),
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        """Return the options flow."""
        return LaresOptionsFlow()

    @classmethod
    @callback
    def async_get_supported_subentry_types(
        cls, config_entry: ConfigEntry
    ) -> dict[str, type[ConfigSubentryFlow]]:
        """Children are subentries."""
        return {SUBENTRY_CHILD: ChildSubentryFlow}


class LaresOptionsFlow(OptionsFlow):
    """Change the parents and the page; the update listener reloads the entry."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        current = list(self.config_entry.options.get(CONF_PARENTS, []))
        show_page = self.config_entry.options.get(CONF_SHOW_PAGE, DEFAULT_SHOW_PAGE)
        if user_input is not None:
            show_page = bool(user_input.get(CONF_SHOW_PAGE, show_page))
            parents = list(user_input.get(CONF_PARENTS) or [])
            family = Family.from_entry(self.config_entry)
            if not parents:
                errors[CONF_PARENTS] = "no_parent"
            elif any(family.assigned(user_id) for user_id in parents):
                errors[CONF_PARENTS] = "parent_is_child"
            else:
                return self.async_create_entry(
                    data={
                        **self.config_entry.options,
                        CONF_PARENTS: parents,
                        CONF_SHOW_PAGE: show_page,
                    }
                )
            current = parents
        user_options = await _user_options(self.hass)
        # Only what is offered may be chosen; a parent who is gone is dropped
        # from the suggestion, the others stay.
        offered = {option["value"] for option in user_options}
        current = [user_id for user_id in current if user_id in offered]
        schema = _parents_schema(user_options, current).extend(
            {vol.Required(CONF_SHOW_PAGE, default=show_page): BooleanSelector()}
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)


class ChildSubentryFlow(ConfigSubentryFlow):
    """Add or change a child."""

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> SubentryFlowResult:
        return await self._async_step_child("user", None, user_input)

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> SubentryFlowResult:
        return await self._async_step_child(
            "reconfigure", self._reconfigure_subentry_id, user_input
        )

    async def _async_step_child(
        self,
        step_id: str,
        child_id: str | None,
        user_input: dict[str, Any] | None,
    ) -> SubentryFlowResult:
        entry = self._get_entry()
        family = Family.from_entry(entry)
        errors: dict[str, str] = {}

        if child_id is None:
            current: dict[str, Any] = {
                CONF_NUCES_PER_DAY: DEFAULT_NUCES_PER_DAY,
            }
        else:
            child = family.children.get(child_id) or family.waiting[child_id]
            current = {
                CONF_NAME: child.name,
                CONF_USER_ID: child.user_id,
                CONF_NUCES_PER_DAY: child.nuces_per_day,
                CONF_TABLETS: list(child.tablets),
            }

        # Without a tablet integration there is nothing to choose, and the
        # field stays out of the form (ADR-0002, ADR-0005).
        tablets = [
            SelectOptionDict(value=tablet.device_id, label=tablet.name)
            for tablet in get_adapter(self.hass).tablets(self.hass)
        ]
        if tablets:
            for stored_tablet in current.get(CONF_TABLETS, []):
                if stored_tablet in {option["value"] for option in tablets}:
                    continue
                # Offered too, so saving does not drop a device unasked.
                device = dr.async_get(self.hass).async_get(stored_tablet)
                label = (device.name_by_user or device.name) if device else None
                tablets.append(
                    SelectOptionDict(value=stored_tablet, label=label or stored_tablet)
                )

        if user_input is not None:
            name = str(user_input.get(CONF_NAME, "")).strip()
            user_id = user_input.get(CONF_USER_ID) or None
            nuces = user_input[CONF_NUCES_PER_DAY]
            # Devices chosen before keep their place while the integration
            # behind them is away; clearing the field removes them.
            chosen = (
                tuple(dict.fromkeys(user_input.get(CONF_TABLETS) or []))
                if tablets
                else tuple(current.get(CONF_TABLETS, []))
            )
            # The same check as the setup on the page (#84).
            error = await async_check_child(
                self.hass,
                family,
                child_id,
                name=name,
                user_id=user_id,
                nuces_per_day=nuces,
                tablets=chosen,
            )
            if error is not None:
                field, code = error
                errors[field] = code
            else:
                data: dict[str, Any] = {
                    CONF_USER_ID: user_id,
                    CONF_NUCES_PER_DAY: int(nuces),
                }
                if chosen:
                    data[CONF_TABLETS] = list(chosen)
                if child_id is None:
                    # No colour field here: a new child gets one as on the page.
                    data[CONF_COLOR] = family.free_color()
                    return self.async_create_entry(title=name, data=data)
                subentry = entry.subentries[child_id]
                if (color := subentry.data.get(CONF_COLOR)) is not None:
                    data[CONF_COLOR] = color
                # The dialog never makes a child wait, and keeps one waiting.
                if subentry.data.get(CONF_WAITING):
                    data[CONF_WAITING] = True
                return self.async_update_and_abort(
                    entry, subentry, title=name, data=data
                )
            # A cleared field is missing from the input, so it is set explicitly.
            current = {
                **current,
                **user_input,
                CONF_USER_ID: user_id,
                CONF_TABLETS: list(chosen),
            }

        user_options = await _user_options(self.hass)
        # A user who is gone or switched off is not suggested: the selector
        # would refuse the whole form.
        user_id_key = (
            vol.Optional(CONF_USER_ID, description={"suggested_value": uid})
            if (uid := current.get(CONF_USER_ID))
            in {option["value"] for option in user_options}
            else vol.Optional(CONF_USER_ID)
        )
        schema = vol.Schema(
            {
                vol.Required(
                    CONF_NAME, default=current.get(CONF_NAME, vol.UNDEFINED)
                ): TextSelector(),
                user_id_key: SelectSelector(
                    SelectSelectorConfig(
                        options=user_options,
                        mode=SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Required(
                    CONF_NUCES_PER_DAY, default=current[CONF_NUCES_PER_DAY]
                ): NumberSelector(
                    NumberSelectorConfig(min=0, step=1, mode=NumberSelectorMode.BOX)
                ),
            }
        )
        if tablets:
            offered = {option["value"] for option in tablets}
            tablet_key = vol.Optional(
                CONF_TABLETS,
                description={
                    "suggested_value": [
                        tid for tid in current.get(CONF_TABLETS, []) if tid in offered
                    ]
                },
            )
            schema = schema.extend(
                {
                    tablet_key: SelectSelector(
                        SelectSelectorConfig(
                            options=tablets,
                            multiple=True,
                            mode=SelectSelectorMode.DROPDOWN,
                        )
                    )
                }
            )
        return self.async_show_form(step_id=step_id, data_schema=schema, errors=errors)
