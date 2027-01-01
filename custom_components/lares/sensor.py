"""The balance of every child, read only (ADR-0004: no entity changes anything).

One device per child, tied to the child's subentry, so removing the child
removes its device and sensor. The state is the balance and nothing else:
bookings stay off the state machine and out of the recorder.
"""

from __future__ import annotations

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .access import Child
from .const import DOMAIN
from .store import LaresConfigEntry, LaresStore

UNIT_NUCES = "Nuces"

# Nothing to poll and no parallel updates: the store pushes every change.
PARALLEL_UPDATES = 0


async def async_setup_entry(
    hass: HomeAssistant,
    entry: LaresConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    store = entry.runtime_data
    for child in store.family.children.values():
        async_add_entities(
            [BalanceSensor(store, child)], config_subentry_id=child.child_id
        )


class BalanceSensor(SensorEntity):
    """How many Nuces a child has."""

    _attr_has_entity_name = True
    _attr_translation_key = "balance"
    _attr_native_unit_of_measurement = UNIT_NUCES
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_suggested_display_precision = 0
    _attr_should_poll = False

    def __init__(self, store: LaresStore, child: Child) -> None:
        self._store = store
        self._child_id = child.child_id
        self._attr_unique_id = f"{child.child_id}_balance"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, child.child_id)},
            name=child.name,
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> int:
        return self._store.ledger.balance(self._child_id)

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._store.async_add_listener(self._changed))

    @callback
    def _changed(self) -> None:
        self.async_write_ha_state()
