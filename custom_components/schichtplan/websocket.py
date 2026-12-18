"""WebSocket API commands for the embedded SchichtPlan sidebar panel and external PWA."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.components.calendar import CalendarEntity

try:
    from homeassistant.components.calendar.const import (
        DATA_COMPONENT as CALENDAR_DATA_COMPONENT,
    )
except ImportError:  # pragma: no cover
    CALENDAR_DATA_COMPONENT = "calendar"

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .calendar_store import (
    filter_events_in_range,
    record_to_api_event_dict,
    serialize_calendar_event,
)
from .const import CONF_PERSONS, DOMAIN, EVENT_CONFIG_UPDATED
from .storage import _normalize_entity_list, sync_entry_tracked_entities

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
    websocket_api.async_register_command(hass, ws_get_events)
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
    old_store_persons = {
        str(p.get("personEntityId") or "").strip().lower()
        for p in store.config.get("persons", [])
        if isinstance(p, dict) and str(p.get("personEntityId") or "").strip()
    }
    saved = await store.async_save(msg["config"])
    new_cals = store.get_tracked_calendar_ids(entry)
    new_store_persons = [
        str(p.get("personEntityId") or "").strip()
        for p in saved.get("persons", [])
        if isinstance(p, dict)
        and str(p.get("personEntityId") or "").strip().lower().startswith("person.")
    ]
    new_store_persons_lower = {p.lower() for p in new_store_persons}
    removed_persons = old_store_persons - new_store_persons_lower
    raw_entry_persons = entry.options.get(
        CONF_PERSONS, entry.data.get(CONF_PERSONS, [])
    )
    merged_entry_persons = [
        pid
        for pid in _normalize_entity_list(raw_entry_persons, "person.")
        if pid.lower() not in removed_persons
    ]
    seen_persons_lower = {pid.lower() for pid in merged_entry_persons}
    for pid in new_store_persons:
        low = pid.lower()
        if low not in seen_persons_lower:
            seen_persons_lower.add(low)
            merged_entry_persons.append(pid)
    sync_entry_tracked_entities(
        hass, entry, calendars=new_cals, persons=merged_entry_persons
    )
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

    if result.get("entityId"):
        await entry.runtime_data.store.async_remove_calendar(str(result["entityId"]))
        sync_entry_tracked_entities(
            hass,
            entry,
            calendars=entry.runtime_data.store.get_tracked_calendar_ids(entry),
        )
    await coordinator.async_refresh_listeners_and_data()
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "schichtplan/get_events",
        vol.Required("entity_id"): str,
        vol.Required("start"): str,
        vol.Required("end"): str,
    }
)
@websocket_api.async_response
async def ws_get_events(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return calendar events over WebSocket (fallback when REST /api/calendars fails)."""
    entity_id = str(msg["entity_id"]).strip().lower()
    if not entity_id.startswith("calendar."):
        connection.send_error(
            msg["id"],
            "invalid_format",
            f"Ungültige Kalender-Entität '{entity_id}' (erwartet calendar.*).",
        )
        return

    if not connection.user.permissions.check_entity(entity_id, POLICY_READ):
        connection.send_error(
            msg["id"],
            "unauthorized",
            f"Kein Lesezugriff auf {entity_id}.",
        )
        return

    def _parse_iso(raw: str) -> datetime | None:
        cleaned = raw.strip()
        parsed = dt_util.parse_datetime(cleaned)
        if parsed is None:
            if cleaned.endswith("Z"):
                cleaned = cleaned[:-1] + "+00:00"
            try:
                parsed = datetime.fromisoformat(cleaned)
            except ValueError:
                return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt_util.DEFAULT_TIME_ZONE)
        return dt_util.as_local(parsed)

    start_dt = _parse_iso(str(msg["start"]))
    end_dt = _parse_iso(str(msg["end"]))
    if start_dt is None or end_dt is None or start_dt > end_dt:
        connection.send_error(
            msg["id"],
            "invalid_format",
            "Ungültiger Zeitraum (start / end).",
        )
        return

    # 1. Resolve directly from HA calendar EntityComponent
    component = hass.data.get(CALENDAR_DATA_COMPONENT) or hass.data.get("calendar")
    entity = (
        component.get_entity(entity_id)
        if component is not None and hasattr(component, "get_entity")
        else None
    )
    if isinstance(entity, CalendarEntity):
        try:
            events = await entity.async_get_events(hass, start_dt, end_dt)
        except Exception as err:  # noqa: BLE001
            connection.send_error(
                msg["id"],
                "calendar_error",
                f"Fehler beim Lesen von '{entity_id}': {err}",
            )
            return
        connection.send_result(
            msg["id"],
            {
                "events": [serialize_calendar_event(ev) for ev in events],
                "entity_id": entity_id,
            },
        )
        return

    # 2. Check SchichtPlan's own calendar store by entity_id or slug
    entry = _get_loaded_entry(hass)
    if entry is not None:
        cal_store = entry.runtime_data.calendar_store
        rec = cal_store.get_record(entity_id)
        if rec is not None:
            tz_name = str(
                entry.runtime_data.store.config.get("timeZone")
                or hass.config.time_zone
                or "Europe/Berlin"
            )
            try:
                tz = ZoneInfo(tz_name)
            except Exception:  # noqa: BLE001
                tz = ZoneInfo("Europe/Berlin")
            filtered = filter_events_in_range(
                list(rec.get("events", [])), start_dt, end_dt, tz
            )
            connection.send_result(
                msg["id"],
                {
                    "events": [record_to_api_event_dict(ev) for ev in filtered],
                    "entity_id": str(rec.get("entity_id") or entity_id),
                },
            )
            return

    # 3. Fallback: if entity state exists in HA, query calendar.get_events service
    if hass.states.get(entity_id) is not None:
        try:
            resp = await hass.services.async_call(
                "calendar",
                "get_events",
                {
                    "start_date_time": start_dt.isoformat(),
                    "end_date_time": end_dt.isoformat(),
                },
                target={"entity_id": [entity_id]},
                blocking=True,
                return_response=True,
            )
            raw_list = (
                list((resp.get(entity_id) or {}).get("events", []))
                if isinstance(resp, dict)
                else []
            )
            connection.send_result(
                msg["id"],
                {
                    "events": [serialize_calendar_event(ev) for ev in raw_list],
                    "entity_id": entity_id,
                },
            )
            return
        except Exception:  # noqa: BLE001
            pass

    connection.send_error(
        msg["id"],
        "entity_not_found",
        f"Kalender-Entität '{entity_id}' wurde in Home Assistant nicht gefunden (gelöscht, umbenannt oder deaktiviert).",
    )
