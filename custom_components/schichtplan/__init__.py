"""The SchichtPlan Home Assistant integration."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv, entity_registry as er

from .calendar import SchichtPlanCalendarManager
from .calendar_store import SchichtPlanCalendarStore, parse_calendar_names_csv
from .const import (
    CONF_CALENDARS,
    CONF_CREATE_CALENDARS,
    CONF_SHOW_SIDEBAR,
    CONF_SIDEBAR_TITLE,
    DEFAULT_SHOW_SIDEBAR,
    DEFAULT_SIDEBAR_TITLE,
    DOMAIN,
    SERVICE_CREATE_CALENDAR,
    SERVICE_DELETE_CALENDAR,
)
from .coordinator import SchichtPlanCoordinator
from .panel import async_register_schichtplan_panel, async_unregister_schichtplan_panel
from .storage import SchichtPlanStore, sync_entry_tracked_entities
from .websocket import async_register_websocket_handlers

SENSOR_PLATFORMS: list[Platform] = [
    Platform.BINARY_SENSOR,
    Platform.SENSOR,
    Platform.NUMBER,
]
PLATFORMS: list[Platform] = [Platform.CALENDAR, *SENSOR_PLATFORMS]

CREATE_CALENDAR_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("color"): cv.string,
    }
)

DELETE_CALENDAR_SCHEMA = vol.Schema(
    {
        vol.Required("entity_id"): cv.string,
    }
)


@dataclass(slots=True)
class SchichtPlanRuntimeData:
    """Runtime objects attached to a loaded SchichtPlan config entry."""

    store: SchichtPlanStore
    coordinator: SchichtPlanCoordinator
    calendar_store: SchichtPlanCalendarStore
    calendar_manager: SchichtPlanCalendarManager
    skip_reload_count: int = 0


def _get_loaded_entry(hass: HomeAssistant) -> ConfigEntry | None:
    for entry in hass.config_entries.async_entries(DOMAIN):
        if (
            entry.state is ConfigEntryState.LOADED
            and getattr(entry, "runtime_data", None) is not None
        ):
            return entry
    return None


def _register_services(hass: HomeAssistant) -> None:
    async def _handle_create_calendar(call: ServiceCall) -> None:
        entry = _get_loaded_entry(hass)
        if entry is None:
            raise HomeAssistantError("SchichtPlan-Integration ist nicht geladen.")
        manager = entry.runtime_data.calendar_manager
        try:
            await manager.async_create_calendar(
                str(call.data["name"]),
                call.data.get("color"),
            )
        except ValueError as err:
            raise HomeAssistantError(str(err)) from err

    async def _handle_delete_calendar(call: ServiceCall) -> None:
        entry = _get_loaded_entry(hass)
        if entry is None:
            raise HomeAssistantError("SchichtPlan-Integration ist nicht geladen.")
        manager = entry.runtime_data.calendar_manager
        try:
            result = await manager.async_delete_calendar(str(call.data["entity_id"]))
        except ValueError as err:
            raise HomeAssistantError(str(err)) from err
        if result.get("entityId"):
            await entry.runtime_data.store.async_remove_calendar(str(result["entityId"]))
            sync_entry_tracked_entities(
                hass,
                entry,
                calendars=entry.runtime_data.store.get_tracked_calendar_ids(entry),
            )
        await entry.runtime_data.coordinator.async_refresh_listeners_and_data()

    if not hass.services.has_service(DOMAIN, SERVICE_CREATE_CALENDAR):
        hass.services.async_register(
            DOMAIN,
            SERVICE_CREATE_CALENDAR,
            _handle_create_calendar,
            schema=CREATE_CALENDAR_SCHEMA,
        )
    if not hass.services.has_service(DOMAIN, SERVICE_DELETE_CALENDAR):
        hass.services.async_register(
            DOMAIN,
            SERVICE_DELETE_CALENDAR,
            _handle_delete_calendar,
            schema=DELETE_CALENDAR_SCHEMA,
        )


def _unregister_services_if_unused(hass: HomeAssistant, unloading_entry_id: str) -> None:
    remaining = [
        e
        for e in hass.config_entries.async_entries(DOMAIN)
        if e.entry_id != unloading_entry_id and e.state is ConfigEntryState.LOADED
    ]
    if remaining:
        return
    if hass.services.has_service(DOMAIN, SERVICE_CREATE_CALENDAR):
        hass.services.async_remove(DOMAIN, SERVICE_CREATE_CALENDAR)
    if hass.services.has_service(DOMAIN, SERVICE_DELETE_CALENDAR):
        hass.services.async_remove(DOMAIN, SERVICE_DELETE_CALENDAR)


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
    calendar_store = SchichtPlanCalendarStore(hass)
    await calendar_store.async_load()
    managed_cal_ids = {
        str(c.get("entityId") or "").strip().lower()
        for c in calendar_store.list_calendars()
        if c.get("entityId")
    }

    store = SchichtPlanStore(hass)
    await store.async_load(entry)
    await store.async_sync_from_entry(entry, managed_calendar_ids=managed_cal_ids)

    coordinator = SchichtPlanCoordinator(hass, entry, store)
    calendar_manager = SchichtPlanCalendarManager(hass, entry, coordinator, calendar_store)

    entry.runtime_data = SchichtPlanRuntimeData(
        store=store,
        coordinator=coordinator,
        calendar_store=calendar_store,
        calendar_manager=calendar_manager,
    )

    # Set up calendar entities first so any newly configured calendars exist before evaluation
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.CALENDAR])

    raw_new_cals = entry.options.get(
        CONF_CREATE_CALENDARS, entry.data.get(CONF_CREATE_CALENDARS, "")
    )
    new_cal_names = parse_calendar_names_csv(str(raw_new_cals or ""))
    created_entity_ids: list[str] = []
    for name in new_cal_names:
        created = await calendar_manager.async_create_calendar(
            name, skip_if_name_exists=True
        )
        if created.get("entityId"):
            created_entity_ids.append(str(created["entityId"]))

    if created_entity_ids:
        await store.async_ensure_calendars_tracked(entry, created_entity_ids)

    # Clear one-shot create_calendars input so deleted calendars stay deleted across reloads
    if raw_new_cals or created_entity_ids:
        new_data = dict(entry.data)
        new_options = dict(entry.options)
        changed = False
        if CONF_CREATE_CALENDARS in new_data:
            new_data.pop(CONF_CREATE_CALENDARS, None)
            changed = True
        if CONF_CREATE_CALENDARS in new_options:
            new_options.pop(CONF_CREATE_CALENDARS, None)
            changed = True
        if created_entity_ids:
            target_key = CONF_CALENDARS
            base_cals = list(new_options.get(target_key, new_data.get(target_key, [])))
            for eid in created_entity_ids:
                if eid not in base_cals:
                    base_cals.append(eid)
            if new_options:
                new_options[target_key] = base_cals
            else:
                new_data[target_key] = base_cals
            changed = True
        if changed:
            hass.config_entries.async_update_entry(
                entry, data=new_data, options=new_options
            )

    await coordinator.async_config_entry_first_refresh()
    coordinator.async_start_listeners()

    async_register_websocket_handlers(hass)
    _register_services(hass)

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
    await hass.config_entries.async_forward_entry_setups(entry, SENSOR_PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(async_reload_entry))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a SchichtPlan config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    runtime_data: SchichtPlanRuntimeData | None = getattr(entry, "runtime_data", None)
    if runtime_data is not None:
        runtime_data.coordinator.async_stop_listeners()
    _unregister_services_if_unused(hass, entry.entry_id)
    async_unregister_schichtplan_panel(hass)
    return unload_ok


async def async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Reload SchichtPlan when options are updated (skipping internal entity syncs)."""
    runtime_data: SchichtPlanRuntimeData | None = getattr(entry, "runtime_data", None)
    if runtime_data is not None and runtime_data.skip_reload_count > 0:
        runtime_data.skip_reload_count -= 1
        return
    await hass.config_entries.async_reload(entry.entry_id)
