"""Binary sensor platform for SchichtPlan."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
    BinarySensorEntityDescription,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, VERSION
from .coordinator import SchichtPlanCoordinator
from .engine import Stage2Evaluation


@dataclass(frozen=True, kw_only=True)
class SchichtPlanBinarySensorDescription(BinarySensorEntityDescription):
    """Describe a SchichtPlan binary sensor."""

    value_fn: Callable[[Stage2Evaluation], bool]
    icon_fn: Callable[[Stage2Evaluation], str] | None = None
    attrs_fn: Callable[[Stage2Evaluation], dict[str, Any]] | None = None


BINARY_SENSOR_DESCRIPTIONS: tuple[SchichtPlanBinarySensorDescription, ...] = (
    SchichtPlanBinarySensorDescription(
        key="house_planned_empty",
        translation_key="house_planned_empty",
        value_fn=lambda d: d.is_planned_empty_now,
        icon_fn=lambda d: (
            "mdi:home-export-outline" if d.is_planned_empty_now else "mdi:home-account"
        ),
        attrs_fn=lambda d: {
            "empty_windows": [w.to_dict() for w in d.upcoming_windows],
            "next_departure": d.next_departure.isoformat() if d.next_departure else None,
            "next_return": d.next_return.isoformat() if d.next_return else None,
            "current_or_next_duration_min": d.current_or_next_duration_min,
            "is_current_vacation": d.is_current_vacation,
            "planned_away_calendars": d.planned_away_calendars,
            "planned_home_calendars": d.planned_home_calendars,
            "updated_at": d.evaluated_at.isoformat(),
        },
    ),
    SchichtPlanBinarySensorDescription(
        key="anyone_real_home",
        translation_key="anyone_real_home",
        device_class=BinarySensorDeviceClass.OCCUPANCY,
        value_fn=lambda d: d.is_anyone_real_home,
        icon_fn=lambda d: "mdi:home-check" if d.is_anyone_real_home else "mdi:home-off-outline",
        attrs_fn=lambda d: {
            "real_home_persons": d.real_home_persons,
            "real_away_persons": d.real_away_persons,
        },
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up SchichtPlan binary sensors from a config entry."""
    coordinator: SchichtPlanCoordinator = entry.runtime_data.coordinator
    async_add_entities(
        SchichtPlanBinarySensor(coordinator, entry, description)
        for description in BINARY_SENSOR_DESCRIPTIONS
    )


class SchichtPlanBinarySensor(
    CoordinatorEntity[SchichtPlanCoordinator], BinarySensorEntity
):
    """Binary sensor backed by SchichtPlanCoordinator."""

    _attr_has_entity_name = True
    entity_description: SchichtPlanBinarySensorDescription

    def __init__(
        self,
        coordinator: SchichtPlanCoordinator,
        entry: ConfigEntry,
        description: SchichtPlanBinarySensorDescription,
    ) -> None:
        super().__init__(coordinator)
        self.entity_description = description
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
    def is_on(self) -> bool | None:
        if self.coordinator.data is None:
            return None
        return self.entity_description.value_fn(self.coordinator.data)

    @property
    def icon(self) -> str | None:
        if self.coordinator.data is not None and self.entity_description.icon_fn:
            return self.entity_description.icon_fn(self.coordinator.data)
        return super().icon

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        if self.coordinator.data is None or self.entity_description.attrs_fn is None:
            return None
        return self.entity_description.attrs_fn(self.coordinator.data)
