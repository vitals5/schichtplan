"""WebSocket API commands for the embedded SchichtPlan sidebar panel and external PWA."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant

from .const import DOMAIN, EVENT_CONFIG_UPDATED

_WS_REGISTERED_KEY = f"{DOMAIN}_ws_registered"


def _get_loaded_entry(hass: HomeAssistant) -> ConfigEntry | None:
    for entry in hass.config_entries.async_entries(DOMAIN):
        if (
            entry.state is ConfigEntryState.LOADED
            and getattr(entry, "runtime_data", None) is not None
        ):
            return entry
    return None


def async_register_websocket_handlers(hass: HomeAssistant) -> None:
    """Register SchichtPlan WebSocket commands once per HA instance."""
    if hass.data.get(_WS_REGISTERED_KEY):
        return
    websocket_api.async_register_command(hass, ws_get_config)
    websocket_api.async_register_command(hass, ws_save_config)
    websocket_api.async_register_command(hass, ws_get_status)
    websocket_api.async_register_command(hass, ws_refresh)
    websocket_api.async_register_command(hass, ws_list_calendars)
    websocket_api.async_register_command(hass, ws_create_calendar)
    websocket_api.async_register_command(hass, ws_delete_calendar)
    hass.data[_WS_REGISTERED_KEY] = True


@websocket_api.websocket_command({vol.Required("type"): "schichtplan/get_config"})
@websocket_api.async_response
async def ws_get_config(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return persisted SchichtPlan configuration for the active config entry."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    store = entry.runtime_data.store
    connection.send_result(msg["id"], {"config": store.config})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "schichtplan/save_config",
        vol.Required("config"): dict,
    }
)
@websocket_api.async_response
async def ws_save_config(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Save updated SchichtPlan configuration and refresh sensors."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    store = entry.runtime_data.store
    coordinator = entry.runtime_data.coordinator
    saved = await store.async_save(msg["config"])
    await coordinator.async_refresh_listeners_and_data()
    hass.bus.async_fire(EVENT_CONFIG_UPDATED, {"source": "websocket"})
    connection.send_result(msg["id"], {"config": saved})


@websocket_api.websocket_command({vol.Required("type"): "schichtplan/get_status"})
@websocket_api.async_response
async def ws_get_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return current Stage 2 occupancy evaluation & threshold settings."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    coordinator = entry.runtime_data.coordinator
    store = entry.runtime_data.store
    data = coordinator.data
    settings = store.get_heating_settings(entry)
    connection.send_result(
        msg["id"],
        {
            "status": data.to_dict() if data is not None else None,
            "settings": {
                "minSetbackDurationMin": settings.min_setback_duration_min,
                "preheatLeadMin": settings.preheat_lead_min,
                "vacationThresholdHours": settings.vacation_threshold_hours,
                "forecastHorizonHours": settings.forecast_horizon_hours,
            },
        },
    )


@websocket_api.websocket_command({vol.Required("type"): "schichtplan/refresh"})
@websocket_api.async_response
async def ws_refresh(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Immediately re-query calendar events and re-evaluate presence sensors."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    coordinator = entry.runtime_data.coordinator
    await coordinator.async_request_refresh()
    data = coordinator.data
    connection.send_result(
        msg["id"],
        {"status": data.to_dict() if data is not None else None},
    )


@websocket_api.websocket_command({vol.Required("type"): "schichtplan/list_calendars"})
@websocket_api.async_response
async def ws_list_calendars(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """List calendars created and managed directly by SchichtPlan."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    manager = entry.runtime_data.calendar_manager
    connection.send_result(msg["id"], {"calendars": manager.list_calendars()})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "schichtplan/create_calendar",
        vol.Required("name"): str,
        vol.Optional("color"): vol.Any(str, None),
    }
)
@websocket_api.async_response
async def ws_create_calendar(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Create a new writable Home Assistant calendar managed by SchichtPlan."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    manager = entry.runtime_data.calendar_manager
    coordinator = entry.runtime_data.coordinator
    try:
        created = await manager.async_create_calendar(msg["name"], msg.get("color"))
    except (ValueError, RuntimeError) as err:
        connection.send_error(msg["id"], "calendar_error", str(err))
        return

    await coordinator.async_refresh_listeners_and_data()
    connection.send_result(msg["id"], {"calendar": created})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "schichtplan/delete_calendar",
        vol.Optional("entity_id"): str,
        vol.Optional("calendar_id"): str,
    }
)
@websocket_api.async_response
async def ws_delete_calendar(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Delete a calendar managed by SchichtPlan."""
    entry = _get_loaded_entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "SchichtPlan integration not loaded")
        return

    identifier = msg.get("entity_id") or msg.get("calendar_id") or ""
    if not str(identifier).strip():
        connection.send_error(
            msg["id"], "invalid_format", "Bitte entity_id oder calendar_id angeben."
        )
        return

    manager = entry.runtime_data.calendar_manager
    coordinator = entry.runtime_data.coordinator
    try:
        result = await manager.async_delete_calendar(str(identifier))
    except (ValueError, RuntimeError) as err:
        connection.send_error(msg["id"], "calendar_error", str(err))
        return

    await coordinator.async_refresh_listeners_and_data()
    connection.send_result(msg["id"], result)
