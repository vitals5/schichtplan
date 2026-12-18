"""The SchichtPlan Home Assistant integration."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .const import (
    CONF_SHOW_SIDEBAR,
    CONF_SIDEBAR_TITLE,
    DEFAULT_SHOW_SIDEBAR,
    DEFAULT_SIDEBAR_TITLE,
    DOMAIN,
)
from .coordinator import SchichtPlanCoordinator
from .panel import async_register_schichtplan_panel, async_unregister_schichtplan_panel
from .storage import SchichtPlanStore
from .websocket import async_register_websocket_handlers

PLATFORMS: list[Platform] = [
    Platform.BINARY_SENSOR,
    Platform.SENSOR,
    Platform.NUMBER,
]


@dataclass(slots=True)
class SchichtPlanRuntimeData:
    """Runtime objects attached to a loaded SchichtPlan config entry."""

    store: SchichtPlanStore
    coordinator: SchichtPlanCoordinator


def _migrate_legacy_entities(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Migrate v1.0.x heating-named entities to neutral v1.1.0 entity IDs."""
    ent_reg = er.async_get(hass)
    migrations = (
        (
            "sensor",
            f"{entry.entry_id}_heating_comfort_status",
            f"{entry.entry_id}_presence_status",
            "sensor.schichtplan_presence_status",
        ),
        (
            "number",
            f"{entry.entry_id}_min_setback_duration",
            f"{entry.entry_id}_min_absence_duration",
            "number.schichtplan_min_absence_duration",
        ),
        (
            "number",
            f"{entry.entry_id}_preheat_lead_time",
            f"{entry.entry_id}_return_lead_time",
            "number.schichtplan_return_lead_time",
        ),
    )

    for platform, old_uid, new_uid, new_entity_id in migrations:
        old_eid = ent_reg.async_get_entity_id(platform, DOMAIN, old_uid)
        if not old_eid:
            continue
        existing_new_eid = ent_reg.async_get_entity_id(platform, DOMAIN, new_uid)
        if existing_new_eid:
            ent_reg.async_remove(old_eid)
        else:
            kwargs: dict[str, Any] = {"new_unique_id": new_uid}
            if ent_reg.async_get(new_entity_id) is None:
                kwargs["new_entity_id"] = new_entity_id
            ent_reg.async_update_entity(old_eid, **kwargs)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up SchichtPlan from a config entry."""
    store = SchichtPlanStore(hass)
    await store.async_load(entry)
    await store.async_sync_from_entry(entry)

    coordinator = SchichtPlanCoordinator(hass, entry, store)
    await coordinator.async_config_entry_first_refresh()
    coordinator.async_start_listeners()

    entry.runtime_data = SchichtPlanRuntimeData(store=store, coordinator=coordinator)

    async_register_websocket_handlers(hass)

    show_sidebar = entry.options.get(
        CONF_SHOW_SIDEBAR, entry.data.get(CONF_SHOW_SIDEBAR, DEFAULT_SHOW_SIDEBAR)
    )
    sidebar_title = entry.options.get(
        CONF_SIDEBAR_TITLE, entry.data.get(CONF_SIDEBAR_TITLE, DEFAULT_SIDEBAR_TITLE)
    )
    if show_sidebar:
        await async_register_schichtplan_panel(hass, str(sidebar_title))
    else:
        async_unregister_schichtplan_panel(hass)

    _migrate_legacy_entities(hass, entry)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(async_reload_entry))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a SchichtPlan config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    runtime_data: SchichtPlanRuntimeData | None = getattr(entry, "runtime_data", None)
    if runtime_data is not None:
        runtime_data.coordinator.async_stop_listeners()
    async_unregister_schichtplan_panel(hass)
    return unload_ok


async def async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Reload SchichtPlan when options are updated."""
    await hass.config_entries.async_reload(entry.entry_id)
