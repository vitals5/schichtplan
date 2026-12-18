"""Sensor platform for SchichtPlan."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import (
    DOMAIN,
    PRESENCE_STATUS_OPTIONS,
    STATUS_ABWESEND,
    STATUS_ANWESEND,
    STATUS_RUECKKEHR_BALD,
    STATUS_URLAUB_ABWESEND,
    VERSION,
)
from .coordinator import SchichtPlanCoordinator
from .engine import Stage2Evaluation


def _status_icon(data: Stage2Evaluation) -> str:
    if data.presence_status == STATUS_ANWESEND:
        return "mdi:home-account"
    if data.presence_status == STATUS_RUECKKEHR_BALD:
        return "mdi:home-clock"
    if data.presence_status == STATUS_URLAUB_ABWESEND:
        return "mdi:airplane"
    if data.presence_status == STATUS_ABWESEND:
        return "mdi:home-export-outline"
    return "mdi:home-account"


@dataclass(frozen=True, kw_only=True)
class SchichtPlanSensorDescription(SensorEntityDescription):
    """Describe a SchichtPlan sensor."""

    value_fn: Callable[[Stage2Evaluation], Any]
    icon_fn: Callable[[Stage2Evaluation], str] | None = None
    attrs_fn: Callable[[Stage2Evaluation, SchichtPlanCoordinator], dict[str, Any]] | None = None


SENSOR_DESCRIPTIONS: tuple[SchichtPlanSensorDescription, ...] = (
    SchichtPlanSensorDescription(
        key="presence_status",
        translation_key="presence_status",
        device_class=SensorDeviceClass.ENUM,
        options=PRESENCE_STATUS_OPTIONS,
        value_fn=lambda d: d.presence_status,
        icon_fn=_status_icon,
        attrs_fn=lambda d, coord: {
            "grund": d.presence_reason,
            "reale_anwesenheit_override": d.real_presence_override_active,
            "minuten_bis_abfahrt": d.minutes_until_departure,
            "minuten_bis_rueckkehr": d.minutes_until_return,
            "leerphase_dauer_min": d.current_or_next_duration_min,
            "naechste_abfahrt": d.next_departure.isoformat() if d.next_departure else None,
            "naechste_rueckkehr": d.next_return.isoformat() if d.next_return else None,
            "min_abwesenheitsdauer_min": coord.store.get_heating_settings(
                coord.entry
            ).min_setback_duration_min,
            "vorlaufzeit_min": coord.store.get_heating_settings(
                coord.entry
            ).preheat_lead_min,
            "urlaub_schwelle_std": coord.store.get_heating_settings(
                coord.entry
            ).vacation_threshold_hours,
        },
    ),
    SchichtPlanSensorDescription(
        key="next_departure",
        translation_key="next_departure",
        device_class=SensorDeviceClass.TIMESTAMP,
        icon="mdi:car-arrow-right",
        value_fn=lambda d: d.next_departure,
    ),
    SchichtPlanSensorDescription(
        key="next_return",
        translation_key="next_return",
        device_class=SensorDeviceClass.TIMESTAMP,
        icon="mdi:home-import-outline",
        value_fn=lambda d: d.next_return,
    ),
    SchichtPlanSensorDescription(
        key="empty_phase_duration",
        translation_key="empty_phase_duration",
        device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:clock-outline",
        value_fn=lambda d: d.current_or_next_duration_min,
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up SchichtPlan sensors from a config entry."""
    coordinator: SchichtPlanCoordinator = entry.runtime_data.coordinator
    async_add_entities(
        SchichtPlanSensor(coordinator, entry, description)
        for description in SENSOR_DESCRIPTIONS
    )


class SchichtPlanSensor(CoordinatorEntity[SchichtPlanCoordinator], SensorEntity):
    """Sensor backed by SchichtPlanCoordinator."""

    _attr_has_entity_name = True
    entity_description: SchichtPlanSensorDescription

    def __init__(
        self,
        coordinator: SchichtPlanCoordinator,
        entry: ConfigEntry,
        description: SchichtPlanSensorDescription,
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
    def native_value(self) -> Any:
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
        return self.entity_description.attrs_fn(self.coordinator.data, self.coordinator)
