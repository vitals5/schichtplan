"""Persistent JSON storage for SchichtPlan inside Home Assistant .storage."""

from __future__ import annotations

from copy import deepcopy
import re
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import (
    CONF_CALENDARS,
    CONF_FORECAST_HORIZON_HOURS,
    CONF_MIN_SETBACK_MIN,
    CONF_PERSONS,
    CONF_PREHEAT_LEAD_MIN,
    CONF_REFRESH_INTERVAL_MIN,
    CONF_VACATION_HOURS,
    DEFAULT_FORECAST_HORIZON_HOURS,
    DEFAULT_MIN_SETBACK_MIN,
    DEFAULT_PREHEAT_LEAD_MIN,
    DEFAULT_REFRESH_INTERVAL_MIN,
    DEFAULT_VACATION_HOURS,
    STORAGE_KEY,
    STORAGE_VERSION,
)
from .engine import HeatingSettings

PERSON_COLOR_SWATCHES: list[str] = [
    "#2563EB",
    "#0F766E",
    "#D97706",
    "#E11D48",
    "#059669",
    "#0284C7",
]

DEFAULT_PROFILES: list[dict[str, Any]] = [
    {
        "id": "early",
        "name": "Frühschicht",
        "shortCode": "F",
        "color": "#2563EB",
        "isAllDay": False,
        "startTime": "06:00",
        "endTime": "14:00",
        "isNightShift": False,
        "commuteBeforeMin": 25,
        "commuteAfterMin": 25,
        "isHomePresence": False,
        "category": "work",
        "breakMin": 0,
    },
    {
        "id": "late",
        "name": "Spätschicht",
        "shortCode": "S",
        "color": "#D97706",
        "isAllDay": False,
        "startTime": "14:00",
        "endTime": "22:00",
        "isNightShift": False,
        "commuteBeforeMin": 25,
        "commuteAfterMin": 25,
        "isHomePresence": False,
        "category": "work",
        "breakMin": 0,
    },
    {
        "id": "night",
        "name": "Nachtschicht",
        "shortCode": "N",
        "color": "#0F766E",
        "isAllDay": False,
        "startTime": "22:00",
        "endTime": "06:00",
        "isNightShift": True,
        "commuteBeforeMin": 25,
        "commuteAfterMin": 25,
        "isHomePresence": False,
        "category": "work",
        "breakMin": 0,
    },
    {
        "id": "homeoffice",
        "name": "Homeoffice",
        "shortCode": "HO",
        "color": "#059669",
        "isAllDay": False,
        "startTime": "08:30",
        "endTime": "17:00",
        "isNightShift": False,
        "commuteBeforeMin": 0,
        "commuteAfterMin": 0,
        "isHomePresence": True,
        "category": "work",
        "breakMin": 30,
    },
    {
        "id": "vacation_away",
        "name": "Urlaub (abwesend)",
        "shortCode": "U",
        "color": "#E11D48",
        "isAllDay": True,
        "isNightShift": False,
        "commuteBeforeMin": 0,
        "commuteAfterMin": 0,
        "isHomePresence": False,
        "category": "vacation",
        "breakMin": 0,
        "vacationWeight": 1,
    },
    {
        "id": "vacation_home",
        "name": "Urlaub (zu Hause)",
        "shortCode": "UH",
        "color": "#0284C7",
        "isAllDay": True,
        "isNightShift": False,
        "commuteBeforeMin": 0,
        "commuteAfterMin": 0,
        "isHomePresence": True,
        "category": "vacation",
        "breakMin": 0,
        "vacationWeight": 1,
    },
    {
        "id": "off",
        "name": "Frei",
        "shortCode": "FR",
        "color": "#64748B",
        "isAllDay": True,
        "isNightShift": False,
        "commuteBeforeMin": 0,
        "commuteAfterMin": 0,
        "isHomePresence": True,
        "category": "off",
        "breakMin": 0,
    },
    {
        "id": "sick",
        "name": "Krank",
        "shortCode": "K",
        "color": "#DC2626",
        "isAllDay": True,
        "isNightShift": False,
        "commuteBeforeMin": 0,
        "commuteAfterMin": 0,
        "isHomePresence": True,
        "category": "sick",
        "breakMin": 0,
    },
]

DEFAULT_ROTATION_PATTERNS: list[dict[str, Any]] = [
    {
        "id": "mo_fr_early",
        "name": "Mo–Fr Früh (5+2)",
        "sequence": ["early", "early", "early", "early", "early", None, None],
    },
    {
        "id": "conti_8",
        "name": "Kontischicht (F-F-S-S-N-N-Frei-Frei)",
        "sequence": ["early", "early", "late", "late", "night", "night", "off", "off"],
    },
    {
        "id": "weekly_fs",
        "name": "Wochenwechsel Früh / Spät",
        "sequence": [
            "early",
            "early",
            "early",
            "early",
            "early",
            None,
            None,
            "late",
            "late",
            "late",
            "late",
            "late",
            None,
            None,
        ],
    },
]


def _derive_display_name(hass: HomeAssistant, entity_id: str) -> str:
    state = hass.states.get(entity_id)
    if state is not None and state.name:
        return state.name
    slug = entity_id.split(".", 1)[-1]
    slug = re.sub(r"^schicht_", "", slug)
    return slug.replace("_", " ").strip().title() or entity_id


def _derive_initials(name: str) -> str:
    parts = [p for p in re.split(r"[\s_-]+", name.strip()) if p]
    if len(parts) >= 2:
        return (parts[0][0] + parts[1][0]).upper()
    cleaned = re.sub(r"[^A-Za-z0-9ÄÖÜäöü]", "", name)
    return (cleaned[:2] or "SP").upper()


def _slug_id(calendar_entity_id: str, existing_ids: set[str]) -> str:
    base = calendar_entity_id.split(".", 1)[-1]
    base = re.sub(r"^schicht_", "", base)
    base = re.sub(r"[^a-z0-9_]+", "_", base.lower()).strip("_") or "person"
    candidate = base
    idx = 2
    while candidate in existing_ids:
        candidate = f"{base}_{idx}"
        idx += 1
    existing_ids.add(candidate)
    return candidate


def _match_person_entity(
    hass: HomeAssistant,
    calendar_entity_id: str,
    candidate_persons: list[str],
    used_persons: set[str],
) -> str | None:
    cal_slug = re.sub(r"^schicht_", "", calendar_entity_id.split(".", 1)[-1].lower())
    cal_name = _derive_display_name(hass, calendar_entity_id).lower()

    for pid in candidate_persons:
        if pid in used_persons:
            continue
        p_slug = pid.split(".", 1)[-1].lower()
        p_name = _derive_display_name(hass, pid).lower()
        if p_slug == cal_slug or p_slug in cal_slug or cal_slug in p_slug:
            used_persons.add(pid)
            return pid
        if p_name and (p_name in cal_name or cal_name in p_name):
            used_persons.add(pid)
            return pid

    return None


def _build_persons_from_entry(
    hass: HomeAssistant,
    calendar_ids: list[str],
    person_ids: list[str],
) -> list[dict[str, Any]]:
    used_ids: set[str] = set()
    used_persons: set[str] = set()
    paired: dict[str, str | None] = {}

    # First pass: semantic match between calendar.* and person.*
    for cal_id in calendar_ids:
        paired[cal_id] = _match_person_entity(hass, cal_id, person_ids, used_persons)

    # Second pass: fallback order pairing for remaining unmatched entities
    remaining_persons = [pid for pid in person_ids if pid not in used_persons]
    for cal_id in calendar_ids:
        if paired[cal_id] is None and remaining_persons:
            paired[cal_id] = remaining_persons.pop(0)

    persons: list[dict[str, Any]] = []
    for idx, cal_id in enumerate(calendar_ids):
        pid = paired.get(cal_id)
        name = (
            _derive_display_name(hass, pid)
            if pid
            else _derive_display_name(hass, cal_id)
        )
        persons.append(
            {
                "id": _slug_id(cal_id, used_ids),
                "name": name,
                "initials": _derive_initials(name),
                "color": PERSON_COLOR_SWATCHES[idx % len(PERSON_COLOR_SWATCHES)],
                "calendarEntityId": cal_id,
                **({"personEntityId": pid} if pid else {}),
                "defaultCommuteBeforeMin": 25,
                "defaultCommuteAfterMin": 25,
            }
        )
    return persons


def _normalize_entity_list(raw: Any, prefix: str) -> list[str]:
    if not isinstance(raw, (list, tuple, set)):
        return []
    seen: set[str] = set()
    result: list[str] = []
    for item in raw:
        cleaned = str(item or "").strip()
        low = cleaned.lower()
        if not low.startswith(prefix) or low in seen:
            continue
        seen.add(low)
        result.append(cleaned)
    return result


def _entity_exists_in_ha(
    hass: HomeAssistant,
    entity_id: str,
    managed_calendar_ids: set[str] | None = None,
) -> bool:
    cleaned = entity_id.strip()
    low = cleaned.lower()
    if not low:
        return False
    if managed_calendar_ids and low in managed_calendar_ids:
        return True
    states = getattr(hass, "states", None)
    if states is not None and hasattr(states, "get"):
        if states.get(cleaned) is not None or (low != cleaned and states.get(low) is not None):
            return True
    try:
        from homeassistant.helpers import entity_registry as er

        ent_reg = er.async_get(hass)
        if ent_reg is not None and ent_reg.async_get(cleaned) is not None:
            return True
    except Exception:  # noqa: BLE001
        pass
    return False


def sync_entry_tracked_entities(
    hass: HomeAssistant,
    entry: ConfigEntry,
    *,
    calendars: list[str] | None = None,
    persons: list[str] | None = None,
) -> bool:
    """Keep entry.data/entry.options tracked entity lists in sync without reloading."""
    new_data = dict(entry.data)
    new_options = dict(entry.options)

    if calendars is not None:
        norm_cals = _normalize_entity_list(calendars, "calendar.")
        if new_options:
            new_options[CONF_CALENDARS] = norm_cals
            if CONF_CALENDARS in new_data:
                new_data[CONF_CALENDARS] = norm_cals
        else:
            new_data[CONF_CALENDARS] = norm_cals

    if persons is not None:
        norm_persons = _normalize_entity_list(persons, "person.")
        if new_options:
            new_options[CONF_PERSONS] = norm_persons
            if CONF_PERSONS in new_data:
                new_data[CONF_PERSONS] = norm_persons
        else:
            new_data[CONF_PERSONS] = norm_persons

    if new_data == dict(entry.data) and new_options == dict(entry.options):
        return False

    runtime_data = getattr(entry, "runtime_data", None)
    bumped_skip = False
    if runtime_data is not None and hasattr(runtime_data, "skip_reload_count"):
        runtime_data.skip_reload_count += 1
        bumped_skip = True

    changed = hass.config_entries.async_update_entry(
        entry, data=new_data, options=new_options
    )
    if changed is False and bumped_skip and runtime_data is not None:
        runtime_data.skip_reload_count = max(0, runtime_data.skip_reload_count - 1)
    return bool(changed)


def _entry_val(entry: ConfigEntry, key: str, default: Any) -> Any:
    if key in entry.options:
        return entry.options[key]
    if key in entry.data:
        return entry.data[key]
    return default


class SchichtPlanStore:
    """Manages persistent frontend & Stage-2 configuration inside HA .storage."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._config: dict[str, Any] | None = None

    @property
    def config(self) -> dict[str, Any]:
        return self._config if self._config is not None else {}

    def _build_default_config(self, entry: ConfigEntry) -> dict[str, Any]:
        calendar_ids = _normalize_entity_list(_entry_val(entry, CONF_CALENDARS, []), "calendar.")
        person_ids = _normalize_entity_list(_entry_val(entry, CONF_PERSONS, []), "person.")
        persons = _build_persons_from_entry(self._hass, calendar_ids, person_ids)
        tz_name = str(self._hass.config.time_zone or "Europe/Berlin")

        return {
            "version": 1,
            "timeZone": tz_name,
            "profiles": deepcopy(DEFAULT_PROFILES),
            "persons": persons,
            "overlays": [],
            "rotationPatterns": deepcopy(DEFAULT_ROTATION_PATTERNS),
            "configSyncEntityId": calendar_ids[0] if calendar_ids else "",
            "heating": {
                "minSetbackDurationMin": int(
                    _entry_val(entry, CONF_MIN_SETBACK_MIN, DEFAULT_MIN_SETBACK_MIN)
                ),
                "preheatLeadMin": int(
                    _entry_val(entry, CONF_PREHEAT_LEAD_MIN, DEFAULT_PREHEAT_LEAD_MIN)
                ),
                "vacationThresholdHours": int(
                    _entry_val(entry, CONF_VACATION_HOURS, DEFAULT_VACATION_HOURS)
                ),
                "forecastHorizonHours": int(
                    _entry_val(
                        entry, CONF_FORECAST_HORIZON_HOURS, DEFAULT_FORECAST_HORIZON_HOURS
                    )
                ),
                "refreshIntervalMin": int(
                    _entry_val(
                        entry, CONF_REFRESH_INTERVAL_MIN, DEFAULT_REFRESH_INTERVAL_MIN
                    )
                ),
                "comfortTempC": 21.0,
                "setbackTempC": 18.0,
                "vacationTempC": 15.5,
                "climateEntities": [],
            },
        }

    async def async_load(self, entry: ConfigEntry) -> dict[str, Any]:
        raw = await self._store.async_load()
        if not isinstance(raw, dict) or not raw.get("profiles"):
            self._config = self._build_default_config(entry)
            await self._store.async_save(self._config)
            return deepcopy(self._config)

        merged = self._build_default_config(entry)
        merged["timeZone"] = str(raw.get("timeZone") or self._hass.config.time_zone or "Europe/Berlin")
        if isinstance(raw.get("profiles"), list) and raw["profiles"]:
            merged["profiles"] = deepcopy(raw["profiles"])
        if isinstance(raw.get("persons"), list):
            merged["persons"] = deepcopy(raw["persons"])
        if isinstance(raw.get("overlays"), list):
            merged["overlays"] = deepcopy(raw["overlays"])
        if isinstance(raw.get("rules"), list):
            merged["rules"] = deepcopy(raw["rules"])
        if isinstance(raw.get("holidayRegion"), str):
            merged["holidayRegion"] = raw["holidayRegion"]
        if isinstance(raw.get("rotationPatterns"), list) and raw["rotationPatterns"]:
            merged["rotationPatterns"] = deepcopy(raw["rotationPatterns"])
        if isinstance(raw.get("configSyncEntityId"), str):
            merged["configSyncEntityId"] = raw["configSyncEntityId"]
        if isinstance(raw.get("heating"), dict):
            merged["heating"] = {**merged["heating"], **raw["heating"]}

        self._config = merged
        return deepcopy(self._config)

    async def async_apply_options(
        self, entry: ConfigEntry, options: dict[str, Any]
    ) -> dict[str, Any]:
        """Authoritatively apply OptionsFlow selections, removing deselected calendars/persons."""
        if self._config is None:
            await self.async_load(entry)
        assert self._config is not None

        cfg = deepcopy(self._config)
        heating = cfg.setdefault("heating", {})
        heating["minSetbackDurationMin"] = int(
            options.get(
                CONF_MIN_SETBACK_MIN,
                heating.get(
                    "minSetbackDurationMin",
                    _entry_val(entry, CONF_MIN_SETBACK_MIN, DEFAULT_MIN_SETBACK_MIN),
                ),
            )
        )
        heating["preheatLeadMin"] = int(
            options.get(
                CONF_PREHEAT_LEAD_MIN,
                heating.get(
                    "preheatLeadMin",
                    _entry_val(entry, CONF_PREHEAT_LEAD_MIN, DEFAULT_PREHEAT_LEAD_MIN),
                ),
            )
        )
        heating["vacationThresholdHours"] = int(
            options.get(
                CONF_VACATION_HOURS,
                heating.get(
                    "vacationThresholdHours",
                    _entry_val(entry, CONF_VACATION_HOURS, DEFAULT_VACATION_HOURS),
                ),
            )
        )
        heating["forecastHorizonHours"] = int(
            options.get(
                CONF_FORECAST_HORIZON_HOURS,
                heating.get(
                    "forecastHorizonHours",
                    _entry_val(
                        entry,
                        CONF_FORECAST_HORIZON_HOURS,
                        DEFAULT_FORECAST_HORIZON_HOURS,
                    ),
                ),
            )
        )
        if CONF_REFRESH_INTERVAL_MIN in options:
            heating["refreshIntervalMin"] = int(options[CONF_REFRESH_INTERVAL_MIN])

        selected_cals = _normalize_entity_list(options.get(CONF_CALENDARS, []), "calendar.")
        selected_cal_set = {c.lower() for c in selected_cals}
        selected_persons = _normalize_entity_list(options.get(CONF_PERSONS, []), "person.")
        selected_person_set = {p.lower() for p in selected_persons}

        kept_persons: list[dict[str, Any]] = []
        kept_cals_lower: set[str] = set()
        used_person_ids_lower: set[str] = set()

        for raw_person in cfg.get("persons", []):
            if not isinstance(raw_person, dict):
                continue
            cal_id = str(raw_person.get("calendarEntityId") or "").strip()
            if not cal_id or cal_id.lower() not in selected_cal_set:
                continue
            person = deepcopy(raw_person)
            pid = str(person.get("personEntityId") or "").strip()
            if pid and pid.lower() not in selected_person_set:
                person.pop("personEntityId", None)
            elif pid:
                used_person_ids_lower.add(pid.lower())
            kept_persons.append(person)
            kept_cals_lower.add(cal_id.lower())

        missing_cals = [c for c in selected_cals if c.lower() not in kept_cals_lower]
        if missing_cals:
            available_pids = [
                pid for pid in selected_persons if pid.lower() not in used_person_ids_lower
            ]
            additions = _build_persons_from_entry(self._hass, missing_cals, available_pids)
            existing_ids = {str(p.get("id")) for p in kept_persons if isinstance(p, dict)}
            start_color_idx = len(kept_persons)
            for offset, add_person in enumerate(additions):
                pid_key = add_person["id"]
                if pid_key in existing_ids:
                    pid_key = _slug_id(add_person["calendarEntityId"], existing_ids)
                else:
                    existing_ids.add(pid_key)
                add_person["id"] = pid_key
                add_person["color"] = PERSON_COLOR_SWATCHES[
                    (start_color_idx + offset) % len(PERSON_COLOR_SWATCHES)
                ]
                mapped_pid = str(add_person.get("personEntityId") or "").strip()
                if mapped_pid:
                    used_person_ids_lower.add(mapped_pid.lower())
                kept_persons.append(add_person)

        remaining_pids = [
            pid for pid in selected_persons if pid.lower() not in used_person_ids_lower
        ]
        if remaining_pids:
            used_for_match: set[str] = set()
            for person in kept_persons:
                if person.get("personEntityId"):
                    continue
                matched = _match_person_entity(
                    self._hass,
                    str(person.get("calendarEntityId") or ""),
                    remaining_pids,
                    used_for_match,
                )
                if matched:
                    person["personEntityId"] = matched
                    used_person_ids_lower.add(matched.lower())
            leftover = [
                pid for pid in remaining_pids if pid.lower() not in used_person_ids_lower
            ]
            for person in kept_persons:
                if not leftover:
                    break
                if person.get("personEntityId"):
                    continue
                person["personEntityId"] = leftover.pop(0)

        sync_id = str(cfg.get("configSyncEntityId") or "").strip()
        if sync_id.lower() not in selected_cal_set:
            cfg["configSyncEntityId"] = selected_cals[0] if selected_cals else ""

        cfg["persons"] = kept_persons
        self._config = cfg
        await self._store.async_save(self._config)
        return deepcopy(self._config)

    async def async_remove_calendar(self, entity_id: str) -> dict[str, Any]:
        """Remove any person mapping referencing a deleted calendar entity."""
        if self._config is None:
            return {}
        target = entity_id.strip().lower()
        if not target:
            return deepcopy(self._config)

        cfg = deepcopy(self._config)
        orig_persons = list(cfg.get("persons", []))
        kept_persons = [
            p
            for p in orig_persons
            if not (
                isinstance(p, dict)
                and str(p.get("calendarEntityId") or "").strip().lower() == target
            )
        ]
        sync_id = str(cfg.get("configSyncEntityId") or "").strip()
        sync_changed = sync_id.lower() == target
        if len(kept_persons) == len(orig_persons) and not sync_changed:
            return deepcopy(self._config)

        cfg["persons"] = kept_persons
        if sync_changed:
            first_cal = next(
                (
                    str(p.get("calendarEntityId") or "").strip()
                    for p in kept_persons
                    if isinstance(p, dict)
                    and str(p.get("calendarEntityId") or "").strip().startswith("calendar.")
                ),
                "",
            )
            cfg["configSyncEntityId"] = first_cal

        self._config = cfg
        await self._store.async_save(self._config)
        return deepcopy(self._config)

    async def async_sync_from_entry(
        self,
        entry: ConfigEntry,
        *,
        managed_calendar_ids: set[str] | None = None,
    ) -> dict[str, Any]:
        """Synchronize threshold settings, add missing entry calendars, and prune stale ghosts."""
        if self._config is None:
            await self.async_load(entry)
        assert self._config is not None

        cfg = deepcopy(self._config)
        heating = cfg.setdefault("heating", {})
        heating["minSetbackDurationMin"] = int(
            _entry_val(entry, CONF_MIN_SETBACK_MIN, heating.get("minSetbackDurationMin", DEFAULT_MIN_SETBACK_MIN))
        )
        heating["preheatLeadMin"] = int(
            _entry_val(entry, CONF_PREHEAT_LEAD_MIN, heating.get("preheatLeadMin", DEFAULT_PREHEAT_LEAD_MIN))
        )
        heating["vacationThresholdHours"] = int(
            _entry_val(entry, CONF_VACATION_HOURS, heating.get("vacationThresholdHours", DEFAULT_VACATION_HOURS))
        )
        heating["forecastHorizonHours"] = int(
            _entry_val(
                entry,
                CONF_FORECAST_HORIZON_HOURS,
                heating.get("forecastHorizonHours", DEFAULT_FORECAST_HORIZON_HOURS),
            )
        )
        heating["refreshIntervalMin"] = int(
            _entry_val(
                entry,
                CONF_REFRESH_INTERVAL_MIN,
                heating.get("refreshIntervalMin", DEFAULT_REFRESH_INTERVAL_MIN),
            )
        )

        # Preserve existing person entries, prune ghost calendars removed from options, add new ones
        entry_calendars = _normalize_entity_list(_entry_val(entry, CONF_CALENDARS, []), "calendar.")
        entry_persons = _normalize_entity_list(_entry_val(entry, CONF_PERSONS, []), "person.")

        existing_persons: list[dict[str, Any]] = list(cfg.get("persons", []))
        pruned_any = False
        if CONF_CALENDARS in entry.options:
            entry_cal_set = {c.lower() for c in entry_calendars}
            managed_set = {
                str(c).strip().lower() for c in (managed_calendar_ids or set()) if str(c).strip()
            }
            filtered_persons: list[dict[str, Any]] = []
            for p in existing_persons:
                if not isinstance(p, dict):
                    continue
                cal_id = str(p.get("calendarEntityId") or "").strip()
                if (
                    cal_id
                    and cal_id.lower() not in entry_cal_set
                    and not _entity_exists_in_ha(self._hass, cal_id, managed_set)
                ):
                    pruned_any = True
                    continue
                filtered_persons.append(p)
            existing_persons = filtered_persons

        existing_cals_lower = {
            str(p.get("calendarEntityId") or "").strip().lower()
            for p in existing_persons
            if isinstance(p, dict) and str(p.get("calendarEntityId") or "").strip()
        }
        missing_cals = [c for c in entry_calendars if c.lower() not in existing_cals_lower]
        if missing_cals:
            existing_person_ids_lower = {
                str(p.get("personEntityId") or "").strip().lower()
                for p in existing_persons
                if isinstance(p, dict) and str(p.get("personEntityId") or "").strip()
            }
            available_pids = [
                pid for pid in entry_persons if pid.lower() not in existing_person_ids_lower
            ]
            additions = _build_persons_from_entry(self._hass, missing_cals, available_pids)
            existing_ids = {str(p.get("id")) for p in existing_persons if isinstance(p, dict)}
            start_color_idx = len(existing_persons)
            for offset, add_person in enumerate(additions):
                pid = add_person["id"]
                if pid in existing_ids:
                    pid = _slug_id(add_person["calendarEntityId"], existing_ids)
                else:
                    existing_ids.add(pid)
                add_person["id"] = pid
                add_person["color"] = PERSON_COLOR_SWATCHES[
                    (start_color_idx + offset) % len(PERSON_COLOR_SWATCHES)
                ]
                existing_persons.append(add_person)

        if pruned_any:
            remaining_cals_lower = {
                str(p.get("calendarEntityId") or "").strip().lower()
                for p in existing_persons
                if isinstance(p, dict) and str(p.get("calendarEntityId") or "").strip()
            }
            sync_id = str(cfg.get("configSyncEntityId") or "").strip()
            if sync_id and sync_id.lower() not in remaining_cals_lower:
                first_cal = next(
                    (
                        str(p.get("calendarEntityId") or "").strip()
                        for p in existing_persons
                        if isinstance(p, dict)
                        and str(p.get("calendarEntityId") or "").strip().startswith("calendar.")
                    ),
                    "",
                )
                cfg["configSyncEntityId"] = first_cal

        cfg["persons"] = existing_persons
        self._config = cfg
        await self._store.async_save(self._config)
        return deepcopy(self._config)

    async def async_ensure_calendars_tracked(
        self, entry: ConfigEntry, calendar_ids: list[str]
    ) -> dict[str, Any]:
        """Add newly created calendar entities as persons in store if not yet mapped."""
        if self._config is None:
            await self.async_load(entry)
        assert self._config is not None

        cfg = deepcopy(self._config)
        existing_persons: list[dict[str, Any]] = list(cfg.get("persons", []))
        existing_cals_lower = {
            str(p.get("calendarEntityId") or "").strip().lower()
            for p in existing_persons
            if isinstance(p, dict) and str(p.get("calendarEntityId") or "").strip()
        }
        missing = [
            c.strip()
            for c in calendar_ids
            if c.strip().lower().startswith("calendar.")
            and c.strip().lower() not in existing_cals_lower
        ]
        if not missing:
            return cfg

        additions = _build_persons_from_entry(self._hass, missing, [])
        existing_ids = {str(p.get("id")) for p in existing_persons if isinstance(p, dict)}
        start_color_idx = len(existing_persons)
        for offset, add_person in enumerate(additions):
            pid = add_person["id"]
            if pid in existing_ids:
                pid = _slug_id(add_person["calendarEntityId"], existing_ids)
            else:
                existing_ids.add(pid)
            add_person["id"] = pid
            add_person["color"] = PERSON_COLOR_SWATCHES[
                (start_color_idx + offset) % len(PERSON_COLOR_SWATCHES)
            ]
            existing_persons.append(add_person)

        cfg["persons"] = existing_persons
        self._config = cfg
        await self._store.async_save(self._config)
        return deepcopy(self._config)

    async def async_save(self, next_config: dict[str, Any]) -> dict[str, Any]:
        """Persist updated configuration coming from the Sidebar Panel / WebSocket API."""
        sanitized = deepcopy(next_config)
        sanitized.setdefault("version", 1)
        sanitized.setdefault("timeZone", str(self._hass.config.time_zone or "Europe/Berlin"))
        sanitized.setdefault("profiles", deepcopy(DEFAULT_PROFILES))
        sanitized.setdefault("persons", [])
        sanitized.setdefault("overlays", [])
        sanitized.setdefault("rotationPatterns", deepcopy(DEFAULT_ROTATION_PATTERNS))
        self._config = sanitized
        await self._store.async_save(self._config)
        return deepcopy(self._config)

    async def async_update_heating_field(self, field: str, value: int) -> None:
        """Update a single heating threshold field in storage (from number entities)."""
        if self._config is None:
            return
        heating = self._config.setdefault("heating", {})
        heating[field] = int(value)
        await self._store.async_save(self._config)

    def get_heating_settings(self, entry: ConfigEntry) -> HeatingSettings:
        heating = (self._config or {}).get("heating", {})
        return HeatingSettings(
            min_setback_duration_min=int(
                heating.get(
                    "minSetbackDurationMin",
                    _entry_val(entry, CONF_MIN_SETBACK_MIN, DEFAULT_MIN_SETBACK_MIN),
                )
            ),
            preheat_lead_min=int(
                heating.get(
                    "preheatLeadMin",
                    _entry_val(entry, CONF_PREHEAT_LEAD_MIN, DEFAULT_PREHEAT_LEAD_MIN),
                )
            ),
            vacation_threshold_hours=int(
                heating.get(
                    "vacationThresholdHours",
                    _entry_val(entry, CONF_VACATION_HOURS, DEFAULT_VACATION_HOURS),
                )
            ),
            forecast_horizon_hours=int(
                heating.get(
                    "forecastHorizonHours",
                    _entry_val(
                        entry, CONF_FORECAST_HORIZON_HOURS, DEFAULT_FORECAST_HORIZON_HOURS
                    ),
                )
            ),
        )

    def get_tracked_calendar_ids(self, entry: ConfigEntry) -> list[str]:
        if self._config is None:
            return _normalize_entity_list(_entry_val(entry, CONF_CALENDARS, []), "calendar.")
        seen: set[str] = set()
        result: list[str] = []
        for p in self._config.get("persons", []):
            if isinstance(p, dict):
                cal = str(p.get("calendarEntityId") or "").strip()
                low = cal.lower()
                if low.startswith("calendar.") and low not in seen:
                    seen.add(low)
                    result.append(cal)
        return result

    def get_tracked_person_ids(self, entry: ConfigEntry) -> list[str]:
        seen: set[str] = set()
        result: list[str] = []
        for p in (self._config or {}).get("persons", []):
            if isinstance(p, dict):
                pid = str(p.get("personEntityId") or "").strip()
                low = pid.lower()
                if low.startswith("person.") and low not in seen:
                    seen.add(low)
                    result.append(pid)
        for pid in _entry_val(entry, CONF_PERSONS, []):
            pid_str = str(pid).strip()
            low = pid_str.lower()
            if low.startswith("person.") and low not in seen:
                seen.add(low)
                result.append(pid_str)
        return result
