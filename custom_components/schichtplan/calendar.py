"""Native Home Assistant CalendarEntity platform for SchichtPlan."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta
import logging
from typing import Any
from zoneinfo import ZoneInfo

from homeassistant.components.calendar import (
    CalendarEntity,
    CalendarEntityFeature,
    CalendarEvent,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from .calendar_store import (
    SchichtPlanCalendarStore,
    filter_events_in_range,
    pick_current_or_next_event,
)
from .const import DOMAIN, EVENT_CALENDARS_UPDATED, VERSION
from .coordinator import SchichtPlanCoordinator

_LOGGER = logging.getLogger(__name__)


def _parse_iso_dt(raw: str, tz: ZoneInfo) -> datetime:
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    parsed = datetime.fromisoformat(cleaned)
    return parsed.replace(tzinfo=tz) if parsed.tzinfo is None else parsed.astimezone(tz)


def _record_to_calendar_event(rec: dict[str, Any], tz: ZoneInfo) -> CalendarEvent:
    if rec.get("all_day"):
        sd = date.fromisoformat(str(rec["start"])[:10])
        ed = date.fromisoformat(str(rec["end"])[:10])
        if ed <= sd:
            ed = sd + timedelta(days=1)
        return CalendarEvent(
            start=sd,
            end=ed,
            summary=str(rec.get("summary") or ""),
            description=rec.get("description"),
            location=rec.get("location"),
            uid=str(rec.get("uid") or ""),
        )

    start_dt = _parse_iso_dt(str(rec["start"]), tz)
    end_dt = _parse_iso_dt(str(rec["end"]), tz)
    return CalendarEvent(
        start=start_dt,
        end=end_dt,
        summary=str(rec.get("summary") or ""),
        description=rec.get("description"),
        location=rec.get("location"),
        uid=str(rec.get("uid") or ""),
    )


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up SchichtPlan-managed calendars for a config entry."""
    manager: SchichtPlanCalendarManager = entry.runtime_data.calendar_manager
    await manager.async_setup_platform(async_add_entities)


class SchichtPlanCalendarEntity(CalendarEntity):
    """Writable local Home Assistant Calendar entity managed by SchichtPlan."""

    _attr_has_entity_name = False
    _attr_should_poll = False
    _attr_supported_features = (
        CalendarEntityFeature.CREATE_EVENT
        | CalendarEntityFeature.DELETE_EVENT
        | CalendarEntityFeature.UPDATE_EVENT
    )

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry,
        coordinator: SchichtPlanCoordinator,
        calendar_store: SchichtPlanCalendarStore,
        record: dict[str, Any],
    ) -> None:
        self._hass = hass
        self._entry = entry
        self._coordinator = coordinator
        self._calendar_store = calendar_store
        self._calendar_id = str(record["id"])
        self._attr_unique_id = f"{entry.entry_id}_calendar_{self._calendar_id}"
        self._attr_name = str(record["name"])
        color = record.get("color")
        if isinstance(color, str) and color.startswith("#") and len(color) == 7:
            self._attr_initial_color = color
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="SchichtPlan",
            manufacturer="SchichtPlan",
            model="Haushalt & Präsenz-Engine",
            sw_version=VERSION,
            entry_type=DeviceEntryType.SERVICE,
        )
        self._event: CalendarEvent | None = None
        self._added_event = asyncio.Event()

    def _get_timezone(self) -> ZoneInfo:
        tz_name = str(
            self._coordinator.store.config.get("timeZone")
            or self._hass.config.time_zone
            or "Europe/Berlin"
        )
        try:
            return ZoneInfo(tz_name)
        except Exception:  # noqa: BLE001
            return ZoneInfo("Europe/Berlin")

    def _refresh_current_event(self) -> None:
        tz = self._get_timezone()
        now_dt = dt_util.now(tz)
        events = self._calendar_store.model.get_events_list(self._calendar_id)
        picked = pick_current_or_next_event(events, now_dt, tz)
        self._event = _record_to_calendar_event(picked, tz) if picked else None

    @property
    def event(self) -> CalendarEvent | None:
        """Return the current or next upcoming event."""
        return self._event

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if self.entity_id:
            await self._calendar_store.async_set_entity_id(
                self._calendar_id, self.entity_id
            )
        self._refresh_current_event()
        self.async_write_ha_state()
        self._added_event.set()

    async def async_wait_added(self, timeout: float = 5.0) -> None:
        await asyncio.wait_for(self._added_event.wait(), timeout=timeout)

    async def async_update(self) -> None:
        """Update current/next event state."""
        self._refresh_current_event()

    async def async_get_events(
        self,
        hass: HomeAssistant,
        start_date: datetime,
        end_date: datetime,
    ) -> list[CalendarEvent]:
        """Return events overlapping [start_date, end_date)."""
        tz = self._get_timezone()
        events = self._calendar_store.model.get_events_list(self._calendar_id)
        filtered = filter_events_in_range(events, start_date, end_date, tz)
        return [_record_to_calendar_event(ev, tz) for ev in filtered]

    async def _after_mutation(self) -> None:
        self._refresh_current_event()
        self.async_write_ha_state()
        if hasattr(self, "async_update_event_listeners"):
            self.async_update_event_listeners()
        self._hass.async_create_task(self._coordinator.async_request_refresh())

    async def async_create_event(self, **kwargs: Any) -> None:
        """Create a new shift or absence event."""
        tz = self._get_timezone()
        try:
            await self._calendar_store.async_create_event(self._calendar_id, kwargs, tz)
        except ValueError as err:
            raise HomeAssistantError(str(err)) from err
        await self._after_mutation()

    async def async_update_event(
        self,
        uid: str,
        event: dict[str, Any],
        recurrence_id: str | None = None,
        recurrence_range: str | None = None,
    ) -> None:
        """Update an existing event identified by UID."""
        tz = self._get_timezone()
        try:
            await self._calendar_store.async_update_event(
                self._calendar_id, uid, event, tz
            )
        except ValueError as err:
            raise HomeAssistantError(str(err)) from err
        await self._after_mutation()

    async def async_delete_event(
        self,
        uid: str,
        recurrence_id: str | None = None,
        recurrence_range: str | None = None,
    ) -> None:
        """Delete an event identified by UID."""
        deleted = await self._calendar_store.async_delete_event(self._calendar_id, uid)
        if not deleted:
            raise HomeAssistantError(f"Termin mit UID {uid} nicht gefunden.")
        await self._after_mutation()


class SchichtPlanCalendarManager:
    """Coordinates dynamic runtime creation & deletion of SchichtPlan calendars."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry,
        coordinator: SchichtPlanCoordinator,
        calendar_store: SchichtPlanCalendarStore,
    ) -> None:
        self._hass = hass
        self._entry = entry
        self._coordinator = coordinator
        self._calendar_store = calendar_store
        self._async_add_entities: AddEntitiesCallback | None = None
        self._entities: dict[str, SchichtPlanCalendarEntity] = {}

    async def async_setup_platform(self, async_add_entities: AddEntitiesCallback) -> None:
        self._async_add_entities = async_add_entities
        initial_entities: list[SchichtPlanCalendarEntity] = []
        for cal_id, record in self._calendar_store.model.calendars.items():
            if cal_id in self._entities:
                continue
            entity = SchichtPlanCalendarEntity(
                self._hass, self._entry, self._coordinator, self._calendar_store, record
            )
            self._entities[cal_id] = entity
            initial_entities.append(entity)
        if initial_entities:
            async_add_entities(initial_entities)

    def list_calendars(self) -> list[dict[str, Any]]:
        items = self._calendar_store.list_calendars()
        for item in items:
            ent = self._entities.get(str(item["id"]))
            if ent is not None and ent.entity_id:
                item["entityId"] = ent.entity_id
        return items

    async def async_create_calendar(
        self,
        name: str,
        color: str | None = None,
        *,
        skip_if_name_exists: bool = False,
    ) -> dict[str, Any]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("Kalendername darf nicht leer sein.")

        if skip_if_name_exists:
            existing = self._calendar_store.model.find_by_name(clean_name)
            if existing is not None:
                ent = self._entities.get(str(existing["id"]))
                entity_id = (
                    ent.entity_id
                    if ent is not None and ent.entity_id
                    else str(existing["entity_id"])
                )
                return {
                    "id": existing["id"],
                    "entityId": entity_id,
                    "name": existing["name"],
                    "color": existing["color"],
                    "managed": True,
                    "supportedFeatures": 7,
                }

        if self._async_add_entities is None:
            raise RuntimeError("Kalender-Plattform ist noch nicht bereit.")

        record = await self._calendar_store.async_create_calendar(clean_name, color)
        cal_id = str(record["id"])
        entity = SchichtPlanCalendarEntity(
            self._hass, self._entry, self._coordinator, self._calendar_store, record
        )
        self._entities[cal_id] = entity
        self._async_add_entities([entity])

        try:
            await entity.async_wait_added(timeout=5.0)
        except TimeoutError:
            _LOGGER.warning("Timed out waiting for %s entity registration", cal_id)

        entity_id = entity.entity_id or str(record["entity_id"])
        if entity.entity_id:
            await self._calendar_store.async_set_entity_id(cal_id, entity.entity_id)

        self._hass.bus.async_fire(
            EVENT_CALENDARS_UPDATED,
            {"action": "created", "entity_id": entity_id, "name": record["name"]},
        )

        return {
            "id": cal_id,
            "entityId": entity_id,
            "name": record["name"],
            "color": record["color"],
            "managed": True,
            "supportedFeatures": 7,
        }

    async def async_delete_calendar(self, identifier: str) -> dict[str, Any]:
        rec = self._calendar_store.get_record(identifier)
        if rec is None:
            raise ValueError(f"Verwalteter Kalender nicht gefunden: {identifier}")

        cal_id = str(rec["id"])
        entity = self._entities.pop(cal_id, None)
        target_entity_id = (
            entity.entity_id
            if entity is not None and entity.entity_id
            else str(rec.get("entity_id") or "")
        )

        if entity is not None:
            await entity.async_remove(force_remove=True)

        ent_reg = er.async_get(self._hass)
        reg_eid = ent_reg.async_get_entity_id(
            "calendar", DOMAIN, f"{self._entry.entry_id}_calendar_{cal_id}"
        )
        if reg_eid:
            ent_reg.async_remove(reg_eid)
        elif target_entity_id and ent_reg.async_get(target_entity_id):
            ent_reg.async_remove(target_entity_id)

        removed = await self._calendar_store.async_delete_calendar(cal_id)
        final_entity_id = target_entity_id or str(removed["entityId"])

        self._hass.bus.async_fire(
            EVENT_CALENDARS_UPDATED,
            {"action": "deleted", "entity_id": final_entity_id},
        )
        return {
            "deleted": True,
            "id": removed["id"],
            "entityId": final_entity_id,
        }
