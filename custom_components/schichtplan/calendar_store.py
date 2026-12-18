"""Persistent storage & pure-Python event model for SchichtPlan-managed HA calendars."""

from __future__ import annotations

from copy import deepcopy
from datetime import date, datetime, time, timedelta
import re
from typing import TYPE_CHECKING, Any
import uuid
from zoneinfo import ZoneInfo

from .const import CALENDARS_STORAGE_KEY, CALENDARS_STORAGE_VERSION

try:
    from homeassistant.helpers.storage import Store
except ImportError:  # pragma: no cover - pure Python unit test fallback
    Store = None  # type: ignore[assignment,misc]

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

CALENDAR_COLOR_PALETTE: list[str] = [
    "#2563EB",
    "#0F766E",
    "#D97706",
    "#E11D48",
    "#059669",
    "#0284C7",
]

_UMLAUT_MAP = str.maketrans(
    {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "ß": "ss",
    }
)


def slugify_calendar_name(name: str) -> str:
    """Convert a calendar display name into an ASCII slug suitable for entity IDs."""
    normalized = name.strip().lower().translate(_UMLAUT_MAP)
    slug = re.sub(r"[^a-z0-9]+", "_", normalized).strip("_")
    return slug or "kalender"


def parse_calendar_names_csv(raw: str | None) -> list[str]:
    """Parse comma- or newline-separated calendar names and deduplicate case-insensitively."""
    if not raw:
        return []
    seen: set[str] = set()
    result: list[str] = []
    for part in re.split(r"[\r\n,]+", str(raw)):
        cleaned = part.strip()
        if not cleaned:
            continue
        key = cleaned.lower()
        if key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result


def _normalize_color(color: str | None, index: int = 0) -> str:
    if isinstance(color, str):
        candidate = color.strip()
        if re.fullmatch(r"#[0-9a-fA-F]{6}", candidate):
            return candidate.upper()
    return CALENDAR_COLOR_PALETTE[index % len(CALENDAR_COLOR_PALETTE)]


def _coerce_datetime(value: datetime | date | str, tz: ZoneInfo) -> datetime:
    if isinstance(value, datetime):
        return value.replace(tzinfo=tz) if value.tzinfo is None else value.astimezone(tz)
    if isinstance(value, date):
        return datetime.combine(value, time.min, tzinfo=tz)
    raw = str(value).strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    if "T" in raw or " " in raw:
        parsed = datetime.fromisoformat(raw.replace(" ", "T"))
        return parsed.replace(tzinfo=tz) if parsed.tzinfo is None else parsed.astimezone(tz)
    parsed_date = date.fromisoformat(raw[:10])
    return datetime.combine(parsed_date, time.min, tzinfo=tz)


def _coerce_date(value: datetime | date | str, tz: ZoneInfo) -> date:
    if isinstance(value, datetime):
        return value.astimezone(tz).date() if value.tzinfo else value.date()
    if isinstance(value, date):
        return value
    raw = str(value).strip()
    if "T" in raw:
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        dt_val = datetime.fromisoformat(raw)
        return dt_val.astimezone(tz).date() if dt_val.tzinfo else dt_val.date()
    return date.fromisoformat(raw[:10])


def _is_timed_value(value: datetime | date | str | None) -> bool:
    if isinstance(value, datetime):
        return True
    if isinstance(value, date):
        return False
    if isinstance(value, str):
        return "T" in value or " " in value.strip()
    return False


def normalize_event_bounds(
    dtstart: datetime | date | str | None,
    dtend: datetime | date | str | None,
    tz: ZoneInfo,
) -> tuple[str, str, bool]:
    """Normalize start/end into `(start_str, end_str, is_all_day)`."""
    if dtstart is None:
        raise ValueError("Startdatum oder Startzeit (dtstart) fehlt.")

    is_timed = _is_timed_value(dtstart) or _is_timed_value(dtend)
    if is_timed:
        start_dt = _coerce_datetime(dtstart, tz)
        if dtend is None:
            end_dt = start_dt + timedelta(hours=1)
        else:
            end_dt = _coerce_datetime(dtend, tz)
        if end_dt < start_dt:
            end_dt = start_dt
        return start_dt.isoformat(), end_dt.isoformat(), False

    start_d = _coerce_date(dtstart, tz)
    end_d = _coerce_date(dtend, tz) if dtend is not None else start_d + timedelta(days=1)
    if end_d <= start_d:
        end_d = start_d + timedelta(days=1)
    return start_d.isoformat(), end_d.isoformat(), True


def event_record_to_bounds(rec: dict[str, Any], tz: ZoneInfo) -> tuple[datetime, datetime]:
    """Convert a stored calendar event dict into tz-aware `(start_dt, end_dt)` bounds."""
    if rec.get("all_day"):
        sd = date.fromisoformat(str(rec["start"])[:10])
        ed = date.fromisoformat(str(rec["end"])[:10])
        if ed <= sd:
            ed = sd + timedelta(days=1)
        return datetime.combine(sd, time.min, tzinfo=tz), datetime.combine(ed, time.min, tzinfo=tz)

    start_dt = _coerce_datetime(str(rec["start"]), tz)
    end_dt = _coerce_datetime(str(rec["end"]), tz)
    return start_dt, end_dt


def filter_events_in_range(
    events: list[dict[str, Any]],
    start_dt: datetime,
    end_dt: datetime,
    tz: ZoneInfo,
) -> list[dict[str, Any]]:
    """Return events overlapping `[start_dt, end_dt)` using exclusive HA range boundaries."""
    s_bound = start_dt.replace(tzinfo=tz) if start_dt.tzinfo is None else start_dt.astimezone(tz)
    e_bound = end_dt.replace(tzinfo=tz) if end_dt.tzinfo is None else end_dt.astimezone(tz)

    matches: list[tuple[datetime, datetime, str, dict[str, Any]]] = []
    for ev in events:
        ev_s, ev_e = event_record_to_bounds(ev, tz)
        if ev_e > s_bound and ev_s < e_bound:
            matches.append((ev_s, ev_e, str(ev.get("summary") or ""), ev))

    matches.sort(key=lambda item: (item[0], item[1], item[2]))
    return [deepcopy(item[3]) for item in matches]


def pick_current_or_next_event(
    events: list[dict[str, Any]],
    now_dt: datetime,
    tz: ZoneInfo,
) -> dict[str, Any] | None:
    """Pick the active event or earliest upcoming event relative to `now_dt`."""
    now_aware = now_dt.replace(tzinfo=tz) if now_dt.tzinfo is None else now_dt.astimezone(tz)
    upcoming: list[tuple[datetime, datetime, dict[str, Any]]] = []
    for ev in events:
        ev_s, ev_e = event_record_to_bounds(ev, tz)
        if ev_e > now_aware:
            upcoming.append((ev_s, ev_e, ev))
    if not upcoming:
        return None
    upcoming.sort(key=lambda item: (item[0], item[1]))
    return deepcopy(upcoming[0][2])


def record_to_api_event_dict(rec: dict[str, Any]) -> dict[str, Any]:
    """Convert a stored calendar record dict into HA REST RawHACalendarEvent shape."""
    all_day = bool(rec.get("all_day"))
    raw_start = str(rec.get("start") or "")
    raw_end = str(rec.get("end") or "")
    if all_day:
        start_d_str = raw_start[:10]
        end_d_str = raw_end[:10]
        if end_d_str <= start_d_str:
            end_d_str = (date.fromisoformat(start_d_str) + timedelta(days=1)).isoformat()
        start_obj: dict[str, str] = {"date": start_d_str}
        end_obj: dict[str, str] = {"date": end_d_str}
    else:
        start_obj = {"dateTime": raw_start}
        end_obj = {"dateTime": raw_end or raw_start}

    payload: dict[str, Any] = {
        "summary": str(rec.get("summary") or ""),
        "start": start_obj,
        "end": end_obj,
    }
    if rec.get("description") is not None:
        payload["description"] = str(rec["description"])
    if rec.get("location") is not None:
        payload["location"] = str(rec["location"])
    if rec.get("uid"):
        payload["uid"] = str(rec["uid"])
    if rec.get("recurrence_id"):
        payload["recurrence_id"] = str(rec["recurrence_id"])
    return payload


def _encode_event_bound(val: Any) -> dict[str, str]:
    if isinstance(val, dict):
        if "dateTime" in val:
            return {"dateTime": str(val["dateTime"])}
        if "date" in val:
            return {"date": str(val["date"])[:10]}
    if isinstance(val, datetime):
        return {"dateTime": val.isoformat()}
    if isinstance(val, date):
        return {"date": val.isoformat()}
    raw = str(val or "").strip()
    if "T" in raw or " " in raw:
        return {"dateTime": raw}
    return {"date": raw[:10]}


def serialize_calendar_event(event: Any) -> dict[str, Any]:
    """Serialize a HA CalendarEvent object or service dict to RawHACalendarEvent shape."""
    if isinstance(event, dict):
        raw_start = event.get("start")
        raw_end = event.get("end")
        summary = event.get("summary")
        description = event.get("description")
        location = event.get("location")
        uid = event.get("uid")
        recurrence_id = event.get("recurrence_id")
    else:
        raw_start = getattr(event, "start", None)
        raw_end = getattr(event, "end", None)
        summary = getattr(event, "summary", "")
        description = getattr(event, "description", None)
        location = getattr(event, "location", None)
        uid = getattr(event, "uid", None)
        recurrence_id = getattr(event, "recurrence_id", None)

    payload: dict[str, Any] = {
        "summary": str(summary or ""),
        "start": _encode_event_bound(raw_start),
        "end": _encode_event_bound(raw_end),
    }
    if description is not None:
        payload["description"] = str(description)
    if location is not None:
        payload["location"] = str(location)
    if uid:
        payload["uid"] = str(uid)
    if recurrence_id:
        payload["recurrence_id"] = str(recurrence_id)
    return payload


class CalendarDataModel:
    """Pure in-memory container for SchichtPlan-managed calendars and their events."""

    def __init__(self, raw: dict[str, Any] | None = None) -> None:
        self.calendars: dict[str, dict[str, Any]] = {}
        if raw is not None:
            self.load_dict(raw)

    def load_dict(self, raw: dict[str, Any] | None) -> None:
        self.calendars = {}
        if not isinstance(raw, dict):
            return
        raw_cals = raw.get("calendars")
        if not isinstance(raw_cals, dict):
            return
        for cal_id, rec in raw_cals.items():
            if not isinstance(cal_id, str) or not isinstance(rec, dict):
                continue
            name = str(rec.get("name") or cal_id).strip() or cal_id
            events = [
                deepcopy(ev)
                for ev in rec.get("events", [])
                if isinstance(ev, dict) and ev.get("uid") and ev.get("start") and ev.get("end")
            ]
            self.calendars[cal_id] = {
                "id": cal_id,
                "name": name,
                "color": _normalize_color(rec.get("color"), len(self.calendars)),
                "entity_id": str(rec.get("entity_id") or f"calendar.{cal_id}"),
                "events": events,
            }

    def to_dict(self) -> dict[str, Any]:
        return {"calendars": deepcopy(self.calendars)}

    def find_by_name(self, name: str) -> dict[str, Any] | None:
        target = name.strip().lower()
        if not target:
            return None
        for rec in self.calendars.values():
            if str(rec.get("name", "")).strip().lower() == target:
                return rec
        return None

    def find_calendar(self, identifier: str) -> dict[str, Any] | None:
        clean = identifier.strip()
        if not clean:
            return None
        if clean in self.calendars:
            return self.calendars[clean]
        for rec in self.calendars.values():
            if rec.get("entity_id") == clean:
                return rec
        return None

    def list_calendars(self) -> list[dict[str, Any]]:
        return [
            {
                "id": rec["id"],
                "entityId": rec["entity_id"],
                "name": rec["name"],
                "color": rec["color"],
                "managed": True,
                "supportedFeatures": 7,
            }
            for rec in self.calendars.values()
        ]

    def create_calendar(self, name: str, color: str | None = None) -> dict[str, Any]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("Kalendername darf nicht leer sein.")

        base_slug = slugify_calendar_name(clean_name)
        existing_entity_ids = {str(r.get("entity_id")) for r in self.calendars.values()}
        candidate_id = base_slug
        suffix = 2
        while (
            candidate_id in self.calendars
            or f"calendar.{candidate_id}" in existing_entity_ids
        ):
            candidate_id = f"{base_slug}_{suffix}"
            suffix += 1

        record = {
            "id": candidate_id,
            "name": clean_name,
            "color": _normalize_color(color, len(self.calendars)),
            "entity_id": f"calendar.{candidate_id}",
            "events": [],
        }
        self.calendars[candidate_id] = record
        return deepcopy(record)

    def get_or_create_calendar(
        self, name: str, color: str | None = None
    ) -> tuple[dict[str, Any], bool]:
        existing = self.find_by_name(name)
        if existing is not None:
            return deepcopy(existing), False
        return self.create_calendar(name, color), True

    def set_entity_id(self, cal_id: str, entity_id: str) -> None:
        if cal_id in self.calendars and entity_id.startswith("calendar."):
            self.calendars[cal_id]["entity_id"] = entity_id

    def delete_calendar(self, identifier: str) -> dict[str, Any]:
        rec = self.find_calendar(identifier)
        if rec is None:
            raise ValueError(f"Verwalteter Kalender nicht gefunden: {identifier}")
        cal_id = str(rec["id"])
        removed = self.calendars.pop(cal_id)
        return {
            "id": cal_id,
            "entityId": removed["entity_id"],
            "name": removed["name"],
        }

    def get_events_list(self, cal_id: str) -> list[dict[str, Any]]:
        rec = self.calendars.get(cal_id)
        return rec["events"] if rec is not None else []

    def create_event(
        self, cal_id: str, data: dict[str, Any], tz: ZoneInfo
    ) -> dict[str, Any]:
        rec = self.calendars.get(cal_id)
        if rec is None:
            raise ValueError(f"Kalender nicht gefunden: {cal_id}")
        dtstart = data.get("dtstart") if data.get("dtstart") is not None else data.get("start")
        dtend = data.get("dtend") if data.get("dtend") is not None else data.get("end")
        start_str, end_str, all_day = normalize_event_bounds(dtstart, dtend, tz)
        uid = str(data.get("uid") or uuid.uuid4().hex)
        ev = {
            "uid": uid,
            "summary": str(data.get("summary") or "").strip(),
            "start": start_str,
            "end": end_str,
            "all_day": all_day,
            "description": (
                str(data["description"]) if data.get("description") is not None else None
            ),
            "location": str(data["location"]) if data.get("location") is not None else None,
        }
        rec["events"].append(ev)
        return deepcopy(ev)

    def update_event(
        self,
        cal_id: str,
        uid: str,
        event_data: dict[str, Any],
        tz: ZoneInfo,
    ) -> dict[str, Any]:
        rec = self.calendars.get(cal_id)
        if rec is None:
            raise ValueError(f"Kalender nicht gefunden: {cal_id}")
        target: dict[str, Any] | None = None
        for ev in rec["events"]:
            if ev.get("uid") == uid:
                target = ev
                break
        if target is None:
            raise ValueError(f"Termin mit UID {uid} nicht gefunden.")

        raw_start = event_data.get("dtstart", target["start"])
        raw_end = event_data.get("dtend", target["end"])
        start_str, end_str, all_day = normalize_event_bounds(raw_start, raw_end, tz)
        target["start"] = start_str
        target["end"] = end_str
        target["all_day"] = all_day
        if "summary" in event_data:
            target["summary"] = str(event_data.get("summary") or "").strip()
        if "description" in event_data:
            desc = event_data.get("description")
            target["description"] = str(desc) if desc is not None else None
        if "location" in event_data:
            loc = event_data.get("location")
            target["location"] = str(loc) if loc is not None else None
        return deepcopy(target)

    def delete_event(self, cal_id: str, uid: str) -> bool:
        rec = self.calendars.get(cal_id)
        if rec is None:
            return False
        before = len(rec["events"])
        rec["events"] = [ev for ev in rec["events"] if ev.get("uid") != uid]
        return len(rec["events"]) < before


class SchichtPlanCalendarStore:
    """Async Home Assistant Store wrapper around `CalendarDataModel`."""

    def __init__(self, hass: HomeAssistant) -> None:
        if Store is None:
            raise RuntimeError("Home Assistant Store ist in dieser Umgebung nicht verfügbar.")
        self._hass = hass
        self._store: Store[dict[str, Any]] = Store(
            hass, CALENDARS_STORAGE_VERSION, CALENDARS_STORAGE_KEY
        )
        self.model = CalendarDataModel()

    async def async_load(self) -> dict[str, Any]:
        raw = await self._store.async_load()
        self.model.load_dict(raw if isinstance(raw, dict) else None)
        return self.model.to_dict()

    async def async_save(self) -> None:
        await self._store.async_save(self.model.to_dict())

    def list_calendars(self) -> list[dict[str, Any]]:
        return self.model.list_calendars()

    def get_record(self, identifier: str) -> dict[str, Any] | None:
        return self.model.find_calendar(identifier)

    async def async_create_calendar(
        self, name: str, color: str | None = None
    ) -> dict[str, Any]:
        record = self.model.create_calendar(name, color)
        await self.async_save()
        return record

    async def async_set_entity_id(self, cal_id: str, entity_id: str) -> None:
        self.model.set_entity_id(cal_id, entity_id)
        await self.async_save()

    async def async_delete_calendar(self, identifier: str) -> dict[str, Any]:
        removed = self.model.delete_calendar(identifier)
        await self.async_save()
        return removed

    async def async_create_event(
        self, cal_id: str, data: dict[str, Any], tz: ZoneInfo
    ) -> dict[str, Any]:
        ev = self.model.create_event(cal_id, data, tz)
        await self.async_save()
        return ev

    async def async_update_event(
        self, cal_id: str, uid: str, event_data: dict[str, Any], tz: ZoneInfo
    ) -> dict[str, Any]:
        ev = self.model.update_event(cal_id, uid, event_data, tz)
        await self.async_save()
        return ev

    async def async_delete_event(self, cal_id: str, uid: str) -> bool:
        deleted = self.model.delete_event(cal_id, uid)
        if deleted:
            await self.async_save()
        return deleted
