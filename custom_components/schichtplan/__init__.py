"""The SchichtPlan Home Assistant integration."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant

from .const import CONF_SHOW_SIDEBAR, CONF_SIDEBAR_TITLE, DEFAULT_SHOW_SIDEBAR, DEFAULT_SIDEBAR_TITLE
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
