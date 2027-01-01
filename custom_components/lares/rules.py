"""The rules of the family: what a Nux is worth, the uses, the daily limit.

Kept in the options of the config entry; the Nuces per day of a child stay in
its subentry, where the config flow changes them too. Only the page changes
the rules, for parents only (ADR-0004). A new value applies to later bookings:
every booking keeps the value it was made with (ADR-0003).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from .const import (
    CONF_NUX_MINUTES,
    CONF_NUX_MONEY,
    CONF_TABLET_LIMIT,
    CONF_USE_POCKET_MONEY,
    CONF_USE_TABLET,
    NUX_MONEY_VALUE,
    NUX_TABLET_MINUTES,
)

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry


@dataclass(frozen=True)
class Rules:
    """The rules now; the defaults are those of ADR-0003."""

    minutes: int = NUX_TABLET_MINUTES
    money: float = NUX_MONEY_VALUE
    tablet: bool = True
    pocket_money: bool = True
    tablet_limit: int | None = None

    @classmethod
    def from_options(cls, options: Mapping[str, Any]) -> Rules:
        return cls(
            minutes=options.get(CONF_NUX_MINUTES, NUX_TABLET_MINUTES),
            money=options.get(CONF_NUX_MONEY, NUX_MONEY_VALUE),
            tablet=options.get(CONF_USE_TABLET, True),
            pocket_money=options.get(CONF_USE_POCKET_MONEY, True),
            tablet_limit=options.get(CONF_TABLET_LIMIT),
        )

    @classmethod
    def from_entry(cls, entry: ConfigEntry) -> Rules:
        return cls.from_options(entry.options)

    def to_options(self) -> dict[str, Any]:
        return {
            CONF_NUX_MINUTES: self.minutes,
            CONF_NUX_MONEY: self.money,
            CONF_USE_TABLET: self.tablet,
            CONF_USE_POCKET_MONEY: self.pocket_money,
            CONF_TABLET_LIMIT: self.tablet_limit,
        }
