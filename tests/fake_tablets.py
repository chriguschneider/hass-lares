"""A fake tablet adapter (ADR-0005: tests never use a real tablet).

Install it with the ``tablets`` fixture of ``tests/conftest.py``; later slices
add behaviour here (adding time, stopping) rather than patching the real one.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from homeassistant.core import HomeAssistant

from custom_components.lares.tablets import UNKNOWN, Tablet, TabletReading


@dataclass
class FakeTablets:
    """Tablets that answer what the test put in."""

    connected: bool = True
    devices: dict[str, Tablet] = field(default_factory=dict)
    readings: dict[str, TabletReading] = field(default_factory=dict)

    def add(
        self, device_id: str, name: str, reading: TabletReading = UNKNOWN
    ) -> Tablet:
        tablet = Tablet(device_id=device_id, name=name)
        self.devices[device_id] = tablet
        self.readings[device_id] = reading
        return tablet

    def available(self, hass: HomeAssistant) -> bool:
        return self.connected

    def tablets(self, hass: HomeAssistant) -> list[Tablet]:
        return list(self.devices.values()) if self.connected else []

    def read(self, hass: HomeAssistant, device_id: str) -> TabletReading:
        if not self.connected:
            return UNKNOWN
        return self.readings.get(device_id, UNKNOWN)
