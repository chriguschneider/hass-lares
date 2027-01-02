"""Tablets behind a small interface (ADR-0005).

Nothing outside an adapter knows which integration controls a tablet. Every
value a tablet cannot give right now is ``None`` (unknown), never 0: "no time
left" and "we do not know" lead to different decisions.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Protocol

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant, State

# Tests put a fake adapter here; see ``get_adapter``.
DATA_ADAPTER = "lares_tablet_adapter"


@dataclass(frozen=True)
class Tablet:
    """A tablet a child can be given; ``device_id`` is what is stored."""

    device_id: str
    name: str


@dataclass(frozen=True)
class TabletReading:
    """What a tablet reports now. ``None`` is unknown."""

    time_left: int | None = None
    """Minutes left: the bonus while one runs, else the rest of the daily limit.

    Unknown without a daily limit and without a bonus."""
    ends_at: datetime | None = None
    """When the bonus runs out; unknown without a bonus (a daily limit runs by
    use and has no end by the clock)."""
    length: int | None = None
    """Minutes the running bonus was given with, so the page can show the
    share left; unknown without a bonus."""
    screen_time_today: int | None = None
    """Minutes of screen time today."""
    next_bedtime: datetime | None = None
    locked: bool | None = None


UNKNOWN = TabletReading()


@dataclass(frozen=True)
class App:
    """An app used today, as the page shows it. Never logged (ADR-0002); only
    ``usage.py`` keeps app times, from ``UsedApp`` (ADR-0010)."""

    name: str
    minutes: int
    """Whole minutes, at least 1: an app in the list was used."""
    always_allowed: bool


@dataclass(frozen=True)
class AppsReading:
    """The apps of a child today, most used first."""

    apps: tuple[App, ...]
    truncated: bool = False
    """The tablet's list was cut, so it may miss apps."""


@dataclass(frozen=True)
class UsedApp:
    """An app one device used today, as ``usage.py`` keeps it (ADR-0010).

    Never logged, never in diagnostics (ADR-0002)."""

    package: str
    name: str
    minutes: float
    """Above 0, one decimal."""


# Why adding time, stopping or locking failed; the same words are the error
# codes of the page and the translation keys of the actions.
TIME_LEFT_UNKNOWN = "time_left_unknown"
TABLET_REFUSED = "tablet_refused"
NO_MORE_TIME = "no_more_time"
TABLET_LOCKED = "tablet_locked"
LOCK_UNKNOWN = "lock_unknown"
LOCK_NOT_CONFIRMED = "lock_not_confirmed"
# An unlock also lifts the daily limit (docs/upstream.md), so the adapter puts
# it back; these say why an unlock did not happen or did not stay.
LIMIT_UNKNOWN = "limit_unknown"
UNLOCK_IN_BEDTIME = "unlock_in_bedtime"
BEDTIME_UNKNOWN = "bedtime_unknown"
LIMIT_NOT_SET = "limit_not_set"
MAYBE_OPEN = "maybe_open"


class TabletError(Exception):
    """Adding time, stopping or locking did not work; ``reason`` says why."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class TabletAdapter(Protocol):
    """What Lares asks of a way to control tablets."""

    def available(self, hass: HomeAssistant) -> bool:
        """Whether the integration behind the adapter is set up."""

    def tablets(self, hass: HomeAssistant) -> list[Tablet]:
        """The tablets a child can be given, empty when not available."""

    def name(self, hass: HomeAssistant, device_id: str) -> str | None:
        """The name of one tablet as Home Assistant shows it; ``None`` when
        it is gone."""

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        """The values of one tablet now; ``UNKNOWN`` when it is gone."""

    def last_value(self, hass: HomeAssistant) -> datetime | None:
        """When any tablet last reported a value; ``None`` when none has."""

    def apps(self, hass: HomeAssistant, device_id: str) -> AppsReading | None:
        """The apps used today; ``None`` (unknown, not "none") when the tablet
        does not say, so the page never shows 0 minutes for it."""

    def usage_devices(self, hass: HomeAssistant, device_id: str) -> dict[str, str]:
        """Every device of the account of ``device_id`` (itself included) that
        reports its screen time, mapped to the entity ID of that sensor; empty
        when there is none (ADR-0010)."""

    def screen_time_entity(self, hass: HomeAssistant, device_id: str) -> str | None:
        """The entity ID of the screen time sensor of this device alone, whose
        statistics hold its days; ``None`` when it has none (ADR-0010)."""

    def device_apps(self, hass: HomeAssistant, state: State) -> list[UsedApp] | None:
        """The apps of a state of a sensor of ``usage_devices``; ``None`` when
        it does not say."""

    def always_allowed(self, hass: HomeAssistant, device_id: str) -> set[str] | None:
        """The packages always allowed on the account of ``device_id``;
        ``None`` when unknown."""

    async def async_add_time(
        self, hass: HomeAssistant, device_id: str, minutes: int
    ) -> TabletReading:
        """Give ``minutes`` more without interrupting the tablet (ADR-0005).

        Returns only once the tablet reports more time left than before, with
        that reading; raises ``TabletError`` otherwise. Never books anything.
        """

    async def async_stop(self, hass: HomeAssistant, device_id: str) -> bool:
        """End all time given; raises ``TabletError`` when refused.

        True once the tablet reports that no time given runs any more, False
        when it did not say so within a short wait: the stop was accepted,
        but nobody may claim that it has arrived.
        """

    async def async_set_locked(
        self, hass: HomeAssistant, device_id: str, locked: bool
    ) -> TabletReading:
        """Lock or unlock; nothing is sent when the tablet already is so.

        Returns only once the tablet reports the new state, with that reading;
        raises ``TabletError`` otherwise. Never touches the account. Locking
        ends the time that runs; unlocking never opens more than the lock had
        closed.
        """


def get_adapter(hass: HomeAssistant) -> TabletAdapter:
    """The adapter in use: Family Link unless a test put another one in."""
    adapter = hass.data.get(DATA_ADAPTER)
    if adapter is not None:
        return adapter
    from .family_link import FamilyLinkAdapter

    return FamilyLinkAdapter()
