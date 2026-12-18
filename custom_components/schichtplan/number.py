"""Number platform for adjustable SchichtPlan presence thresholds."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from homeassistant.components.number import NumberEntity, NumberEntityDescription, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, VERSION
from .coordinator import SchichtPlanCoordinator
from .engine import HeatingSettings


@dataclass(frozen=True, kw_only=True)
class SchichtPlanNumberDescription(NumberEntityDescription):
    """Describe an editable SchichtPlan threshold entity."""

    storage_field: str
    get_fn: Callable[[HeatingSettings], float]


NUMBER_DESCRIPTIONS: tuple[SchichtPlanNumberDescription, ...] = (
    SchichtPlanNumberDescription(
        key="min_absence_duration",
        translation_key="min_absence_duration",
        entity_category=EntityCategory.CONFIG,
        mode=NumberMode.BOX,
        native_min_value=15,
        native_max_value=480,
        native_step=5,
        native_unit_of_measurement=UnitOfTime.MINUTES,
        icon="mdi:timer-sand",
        storage_field="minSetbackDurationMin",
        get_fn=lambda s: float(s.min_setback_duration_min),
    ),
    SchichtPlanNumberDescription(
        key="return_lead_time",
        translation_key="return_lead_time",
        entity_category=EntityCategory.CONFIG,
        mode=NumberMode.BOX,
        native_min_value=0,
        native_max_value=240,
        native_step=5,
        native_unit_of_measurement=UnitOfTime.MINUTES,
        icon="mdi:clock-start",
        storage_field="preheatLeadMin",
        get_fn=lambda s: float(s.preheat_lead_min),
    ),
    SchichtPlanNumberDescription(
        key="vacation_threshold",
        translation_key="vacation_threshold",
        entity_category=EntityCategory.CONFIG,
        mode=NumberMode.BOX,
        native_min_value=4,
        native_max_value=168,
        native_step=1,
        native_unit_of_measurement=UnitOfTime.HOURS,
        icon="mdi:beach",
        storage_field="vacationThresholdHours",
        get_fn=lambda s: float(s.vacation_threshold_hours),
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up SchichtPlan threshold numbers from a config entry."""
    coordinator: SchichtPlanCoordinator = entry.runtime_data.coordinator
    async_add_entities(
        SchichtPlanNumber(coordinator, entry, description)
        for description in NUMBER_DESCRIPTIONS
    )


class SchichtPlanNumber(CoordinatorEntity[SchichtPlanCoordinator], NumberEntity):
    """Number entity synced with SchichtPlan storage and coordinator."""

    _attr_has_entity_name = True
    entity_description: SchichtPlanNumberDescription

    def __init__(
        self,
        coordinator: SchichtPlanCoordinator,
        entry: ConfigEntry,
        description: SchichtPlanNumberDescription,
    ) -> None:
        super().__init__(coordinator)
        self.entity_description = description
        self._entry = entry
        self._attr_unique_id = f"{entry.entry_id}_{description.key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="SchichtPlan",
            manufacturer="SchichtPlan",
            model="Haushalt & Präsenz-Engine",
            sw_version=VERSION,
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> float:
        settings = self.coordinator.store.get_heating_settings(self._entry)
        return self.entity_description.get_fn(settings)

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.store.async_update_heating_field(
            self.entity_description.storage_field, int(round(value))
        )
        self.coordinator.async_reevaluate_cached()
        self.async_write_ha_state()
