"""Tablets behind a small interface (ADR-0005).

Nothing outside an adapter knows which integration controls a tablet. This
slice reads only; adding time and stopping come later. Every value a tablet
cannot give right now is ``None`` (unknown), never 0: "no time left" and "we
do not know" lead to different decisions.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Protocol

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

# Tests (and later slices) put a fake adapter here; see ``get_adapter``.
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
    screen_time_today: int | None = None
    """Minutes of screen time today."""
    next_bedtime: datetime | None = None
    locked: bool | None = None


UNKNOWN = TabletReading()


class TabletAdapter(Protocol):
    """What Lares asks of a way to control tablets."""

    def available(self, hass: HomeAssistant) -> bool:
        """Whether the integration behind the adapter is set up."""

    def tablets(self, hass: HomeAssistant) -> list[Tablet]:
        """The tablets a child can be given, empty when not available."""

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        """The values of one tablet now; ``UNKNOWN`` when it is gone."""


def get_adapter(hass: HomeAssistant) -> TabletAdapter:
    """The adapter in use: Family Link unless a test put another one in."""
    adapter = hass.data.get(DATA_ADAPTER)
    if adapter is not None:
        return adapter
    from .family_link import FamilyLinkAdapter

    return FamilyLinkAdapter()
