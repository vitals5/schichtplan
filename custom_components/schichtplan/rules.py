"""Resolve app rules for the HA presence horizon, in local civil time."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from functools import lru_cache
import json
from typing import Any
from zoneinfo import ZoneInfo

from .engine import _parse_description_payload, _parse_event_boundary

DAY = timedelta(days=1)


@lru_cache(maxsize=64)
def _holidays(year: int, region: str) -> set[date]:
    """German national and state holidays, matching the planner's regions."""
    # Gregorian computus (Meeus/Jones/Butcher).
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    length = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * length) // 451
    month, day = divmod(h + length - 7 * m + 114, 31)
    easter = date(year, month, day + 1)
    result = {easter + offset * DAY for offset in (-2, 1, 39, 50)}
    fixed = {
        (1, 1): None, (5, 1): None, (10, 3): None, (12, 25): None, (12, 26): None,
        (1, 6): ("BW", "BY", "ST"),
        (3, 8): ("BE", "MV"),
        (8, 15): ("SL", "BY"),
        (9, 20): ("TH",),
        (10, 31): ("NI", "BB", "MV", "SN", "ST", "TH", "HB", "HH", "SH"),
        (11, 1): ("BW", "BY", "NW", "RP", "SL"),
    }
    for (month, day), regions in fixed.items():
        if regions is None or region in regions:
            result.add(date(year, month, day))
    if region == "BB":
        result.update((easter, easter + 49 * DAY))
    if region in ("BW", "BY", "HE", "NW", "RP", "SL"):
        result.add(easter + 60 * DAY)
    if region == "SN":
        latest = date(year, 11, 22)
        result.add(latest - ((latest.weekday() - 2) % 7) * DAY)
    return result


def _dates(rule: dict, first: date, last: date, region: str, mode: str):
    start = date.fromisoformat(rule["startDate"])
    recurrence = rule.get("recurrence")
    excluded = set(rule.get("exdates") or [])
    if not recurrence:
        if first <= start <= last and start.isoformat() not in excluded:
            yield start
        return
    anchor = date.fromisoformat(recurrence.get("anchor") or rule["startDate"])
    interval = max(1, int(recurrence["interval"]))
    if recurrence.get("until"):
        last = min(last, date.fromisoformat(recurrence["until"]))
    check_end = (
        mode == "end_day" and rule.get("type") != "absence"
        and rule.get("startTime") and rule.get("endTime")
        and rule["endTime"] <= rule["startTime"]
    )
    current = max(start, first)
    while current <= last:
        days = (current - anchor).days
        if recurrence["frequency"] == "weekly":
            matches = days // 7 % interval == 0 and current.isoweekday() % 7 in (
                recurrence.get("byWeekday") or [start.isoweekday() % 7]
            )
        else:
            matches = days % interval == 0
        holiday_date = current + DAY if check_end else current
        if matches and current.isoformat() not in excluded and not (
            recurrence.get("skipHolidays") and holiday_date in _holidays(holiday_date.year, region)
        ):
            yield current
        current += DAY


def project_agenda(
    config: dict, agenda: dict[str, list[dict[str, Any]]],
    first: date, last: date, tz: ZoneInfo,
) -> dict[str, list[dict[str, Any]]]:
    """Keep the original calendar cache intact, even for suppressed shifts."""
    profiles = {p["id"]: p for p in config.get("profiles", [])}
    result = dict(agenda)
    for person in config.get("persons", []):
        cal = person.get("calendarEntityId")
        if not cal:
            continue
        mode = (person.get("workConfig") or {}).get("nightShiftBoundaryMode", "start_day")
        absent = set()
        events = []
        for event in agenda.get(cal, []):
            start, _ = _parse_event_boundary(event.get("start"), tz)
            payload = _parse_description_payload(event.get("description"))
            category = profiles.get(payload.get("profileId"), {}).get("category")
            absence = bool(category and category != "work")
            if start and absence:
                end, _ = _parse_event_boundary(event.get("end"), tz)
                current = max(first, start.date())
                while current <= last and (current == start.date() or (end and current < end.date())):
                    absent.add(current)
                    current += DAY
            events.append((event, start.date() if start else None, absence))

        for rule in config.get("rules", []):
            if rule.get("personId") != person.get("id"):
                continue
            profile = profiles.get(rule.get("profileId"), {})
            absence = rule.get("type") == "absence"
            try:
                for day in _dates(rule, first, last, config.get("holidayRegion", "BUND"), mode):
                    if rule.get("startTime"):
                        begin = time.fromisoformat(rule["startTime"])
                        finish = time.fromisoformat(rule["endTime"])
                        end_day = day + DAY if finish <= begin else day
                        raw_start = datetime.combine(day, begin, tz).isoformat()
                        raw_end = datetime.combine(end_day, finish, tz).isoformat()
                    else:
                        raw_start, raw_end = day.isoformat(), (day + DAY).isoformat()
                    event = {
                        "summary": rule["title"], "start": raw_start, "end": raw_end,
                        "description": json.dumps({
                            "schema": 1,
                            "isHomePresence": profile.get("isHomePresence", absence),
                            "commuteBeforeMin": profile.get("commuteBeforeMin", 0),
                            "commuteAfterMin": profile.get("commuteAfterMin", 0),
                        }),
                    }
                    if absence:
                        absent.add(day)
                    events.append((event, day, absence))
            except (KeyError, ValueError, TypeError):
                continue
        result[cal] = [event for event, day, absence in events if absence or day not in absent]
    return result
