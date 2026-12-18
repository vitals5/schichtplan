"""Pure Python presence & occupancy evaluation engine for SchichtPlan."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
import json
from typing import Any
from zoneinfo import ZoneInfo

from .const import (
    CONFIG_SENTINEL_SUMMARY,
    DEFAULT_FORECAST_HORIZON_HOURS,
    DEFAULT_MIN_SETBACK_MIN,
    DEFAULT_PREHEAT_LEAD_MIN,
    DEFAULT_VACATION_HOURS,
    STATUS_ABWESEND,
    STATUS_ANWESEND,
    STATUS_RUECKKEHR_BALD,
    STATUS_URLAUB_ABWESEND,
)


@dataclass(slots=True)
class HeatingSettings:
    """Threshold configuration governing presence state transitions."""

    min_setback_duration_min: int = DEFAULT_MIN_SETBACK_MIN
    preheat_lead_min: int = DEFAULT_PREHEAT_LEAD_MIN
    vacation_threshold_hours: int = DEFAULT_VACATION_HOURS
    forecast_horizon_hours: int = DEFAULT_FORECAST_HORIZON_HOURS


@dataclass(slots=True)
class EmptyPhaseWindow:
    """A merged interval during which the entire household is planned away."""

    start: datetime
    end: datetime
    duration_min: int
    is_active_now: bool
    is_vacation: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
            "duration_min": self.duration_min,
            "is_active_now": self.is_active_now,
            "is_vacation": self.is_vacation,
        }


@dataclass(slots=True)
class Stage2Evaluation:
    """Complete household occupancy forecast and presence status snapshot."""

    evaluated_at: datetime
    is_planned_empty_now: bool
    is_anyone_real_home: bool
    real_presence_override_active: bool
    presence_status: str
    presence_reason: str
    next_departure: datetime | None
    next_return: datetime | None
    minutes_until_departure: int | None
    minutes_until_return: int | None
    current_or_next_duration_min: int
    is_current_vacation: bool
    upcoming_windows: list[EmptyPhaseWindow] = field(default_factory=list)
    planned_away_calendars: list[str] = field(default_factory=list)
    planned_home_calendars: list[str] = field(default_factory=list)
    real_home_persons: list[str] = field(default_factory=list)
    real_away_persons: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "evaluated_at": self.evaluated_at.isoformat(),
            "is_planned_empty_now": self.is_planned_empty_now,
            "is_anyone_real_home": self.is_anyone_real_home,
            "real_presence_override_active": self.real_presence_override_active,
            "presence_status": self.presence_status,
            "presence_reason": self.presence_reason,
            "next_departure": self.next_departure.isoformat() if self.next_departure else None,
            "next_return": self.next_return.isoformat() if self.next_return else None,
            "minutes_until_departure": self.minutes_until_departure,
            "minutes_until_return": self.minutes_until_return,
            "current_or_next_duration_min": self.current_or_next_duration_min,
            "is_current_vacation": self.is_current_vacation,
            "upcoming_windows": [w.to_dict() for w in self.upcoming_windows],
            "planned_away_calendars": self.planned_away_calendars,
            "planned_home_calendars": self.planned_home_calendars,
            "real_home_persons": self.real_home_persons,
            "real_away_persons": self.real_away_persons,
        }


@dataclass(slots=True)
class _CalendarHorizonData:
    away_intervals: list[tuple[float, float]]
    home_intervals: list[tuple[float, float]]
    vac_intervals: list[tuple[float, float]]
    is_away_now: bool
    is_home_now: bool


def _coerce_bool(val: Any, default: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    if isinstance(val, str):
        low = val.strip().lower()
        if low in ("true", "1", "yes", "on"):
            return True
        if low in ("false", "0", "no", "off"):
            return False
    return default


def _coerce_int(val: Any, default: int = 0) -> int:
    try:
        return int(round(float(val)))
    except (TypeError, ValueError):
        return default


def _parse_description_payload(description: Any) -> dict[str, Any]:
    if not isinstance(description, str):
        return {}
    trimmed = description.strip()
    if not (trimmed.startswith("{") and trimmed.endswith("}") and '"schema"' in trimmed):
        return {}
    try:
        parsed = json.loads(trimmed)
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) and "schema" in parsed else {}


def _parse_event_boundary(raw: Any, tz: ZoneInfo) -> tuple[datetime | None, bool]:
    """Parse event start/end from HA calendar.get_events payload.

    Returns `(aware_datetime, is_all_day)`.
    """
    if raw is None:
        return None, False

    if isinstance(raw, dict):
        if "date" in raw and isinstance(raw["date"], str):
            return _parse_event_boundary(raw["date"], tz)
        if "dateTime" in raw and isinstance(raw["dateTime"], str):
            return _parse_event_boundary(raw["dateTime"], tz)
        return None, False

    if isinstance(raw, datetime):
        if raw.tzinfo is None:
            return raw.replace(tzinfo=tz), False
        return raw.astimezone(tz), False

    if isinstance(raw, date):
        return datetime.combine(raw, time.min, tzinfo=tz), True

    if isinstance(raw, str):
        s = raw.strip()
        if not s:
            return None, False
        if len(s) == 10 and s[4] == "-" and s[7] == "-":
            try:
                d = date.fromisoformat(s)
            except ValueError:
                return None, False
            return datetime.combine(d, time.min, tzinfo=tz), True
        iso_str = f"{s[:-1]}+00:00" if s.endswith("Z") else s
        try:
            dt = datetime.fromisoformat(iso_str)
        except ValueError:
            return None, False
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=tz)
        else:
            dt = dt.astimezone(tz)
        return dt, False

    return None, False


def _in_any_interval(ts: float, intervals: list[tuple[float, float]]) -> bool:
    for s, e in intervals:
        if s <= ts < e:
            return True
    return False


def _build_calendar_horizon(
    now_ts: float,
    lookback_ts: float,
    horizon_end_ts: float,
    events: list[dict[str, Any]],
    tz: ZoneInfo,
) -> _CalendarHorizonData:
    away_intervals: list[tuple[float, float]] = []
    home_intervals: list[tuple[float, float]] = []
    vac_intervals: list[tuple[float, float]] = []
    is_away_now = False
    is_home_now = False

    for ev in events:
        if not isinstance(ev, dict):
            continue
        summary = str(ev.get("summary") or "")
        if summary == CONFIG_SENTINEL_SUMMARY:
            continue

        start_dt, start_all_day = _parse_event_boundary(ev.get("start"), tz)
        end_dt, end_all_day = _parse_event_boundary(ev.get("end"), tz)
        if start_dt is None or end_dt is None:
            continue

        raw_start_ts = start_dt.timestamp()
        raw_end_ts = end_dt.timestamp()
        if raw_end_ts <= raw_start_ts:
            continue

        is_all_day = start_all_day or end_all_day
        payload = _parse_description_payload(ev.get("description"))
        is_home = _coerce_bool(payload.get("isHomePresence"), False)

        if is_home:
            if raw_start_ts <= now_ts < raw_end_ts:
                is_home_now = True
            cs = max(lookback_ts, raw_start_ts)
            ce = min(horizon_end_ts, raw_end_ts)
            if ce > cs:
                home_intervals.append((cs, ce))
        else:
            if is_all_day:
                start_off_sec = 0
                end_off_sec = 0
            else:
                default_before = -_coerce_int(payload.get("commuteBeforeMin"), 0)
                default_after = _coerce_int(payload.get("commuteAfterMin"), 0)
                start_off_sec = _coerce_int(
                    payload.get("plannedAwayStartOffsetMin"), default_before
                ) * 60
                end_off_sec = _coerce_int(
                    payload.get("plannedAwayEndOffsetMin"), default_after
                ) * 60

            eff_start_ts = raw_start_ts + start_off_sec
            eff_end_ts = raw_end_ts + end_off_sec
            if eff_start_ts <= now_ts < eff_end_ts:
                is_away_now = True

            cs = max(lookback_ts, eff_start_ts)
            ce = min(horizon_end_ts, eff_end_ts)
            if ce > cs:
                away_intervals.append((cs, ce))
                if is_all_day:
                    vac_intervals.append((cs, ce))

    return _CalendarHorizonData(
        away_intervals=away_intervals,
        home_intervals=home_intervals,
        vac_intervals=vac_intervals,
        is_away_now=is_away_now,
        is_home_now=is_home_now,
    )


def evaluate_household_presence(
    now: datetime,
    calendar_ids: list[str],
    agenda: dict[str, list[dict[str, Any]]],
    real_person_states: dict[str, str],
    settings: HeatingSettings,
    tz: ZoneInfo,
) -> Stage2Evaluation:
    """Evaluate continuous lookahead occupancy & presence status across calendars."""
    now_local = now.replace(tzinfo=tz) if now.tzinfo is None else now.astimezone(tz)
    now_ts = now_local.timestamp()
    lookback_hours = max(24, settings.vacation_threshold_hours)
    lookback_ts = now_ts - lookback_hours * 3600.0
    horizon_end_ts = now_ts + max(1, settings.forecast_horizon_hours) * 3600.0

    real_home_persons = [pid for pid, st in real_person_states.items() if st == "home"]
    real_away_persons = [pid for pid, st in real_person_states.items() if st != "home"]
    is_anyone_real_home = len(real_home_persons) > 0

    if not calendar_ids:
        reason = (
            "Mindestens eine Person ist real zu Hause (person.* = home)"
            if is_anyone_real_home
            else "Keine Schicht-Kalender konfiguriert"
        )
        return Stage2Evaluation(
            evaluated_at=now_local,
            is_planned_empty_now=False,
            is_anyone_real_home=is_anyone_real_home,
            real_presence_override_active=False,
            presence_status=STATUS_ANWESEND,
            presence_reason=reason,
            next_departure=None,
            next_return=None,
            minutes_until_departure=None,
            minutes_until_return=None,
            current_or_next_duration_min=0,
            is_current_vacation=False,
            upcoming_windows=[],
            planned_away_calendars=[],
            planned_home_calendars=[],
            real_home_persons=real_home_persons,
            real_away_persons=real_away_persons,
        )

    per_cal: list[_CalendarHorizonData] = []
    planned_away_calendars: list[str] = []
    planned_home_calendars: list[str] = []
    point_set: set[float] = {lookback_ts, now_ts, horizon_end_ts}

    for cal_id in calendar_ids:
        cal_data = _build_calendar_horizon(
            now_ts=now_ts,
            lookback_ts=lookback_ts,
            horizon_end_ts=horizon_end_ts,
            events=agenda.get(cal_id, []),
            tz=tz,
        )
        per_cal.append(cal_data)
        if cal_data.is_home_now:
            planned_home_calendars.append(cal_id)
        elif cal_data.is_away_now:
            planned_away_calendars.append(cal_id)

        for s, e in cal_data.away_intervals:
            point_set.add(s)
            point_set.add(e)
        for s, e in cal_data.home_intervals:
            point_set.add(s)
            point_set.add(e)
        for s, e in cal_data.vac_intervals:
            point_set.add(s)
            point_set.add(e)

    pts = sorted(point_set)
    # Merged segments: [start_ts, end_ts, is_all_vacation]
    merged_raw: list[list[Any]] = []

    for i in range(len(pts) - 1):
        a = pts[i]
        b = pts[i + 1]
        if b - a < 1.0:
            continue
        mid = (a + b) / 2.0

        all_away = True
        all_vac = True
        for cal in per_cal:
            in_away = _in_any_interval(mid, cal.away_intervals)
            in_home = _in_any_interval(mid, cal.home_intervals)
            if not in_away or in_home:
                all_away = False
                all_vac = False
                break
            if not _in_any_interval(mid, cal.vac_intervals):
                all_vac = False

        if all_away:
            if merged_raw and abs(merged_raw[-1][1] - a) < 1.0:
                merged_raw[-1][1] = b
                merged_raw[-1][2] = bool(merged_raw[-1][2] and all_vac)
            else:
                merged_raw.append([a, b, all_vac])

    upcoming_windows: list[EmptyPhaseWindow] = []
    for seg_start, seg_end, is_vac in merged_raw:
        if seg_end > now_ts and (seg_end - seg_start) >= 60.0:
            start_dt = datetime.fromtimestamp(seg_start, tz=tz)
            end_dt = datetime.fromtimestamp(seg_end, tz=tz)
            dur_min = int(round((seg_end - seg_start) / 60.0))
            upcoming_windows.append(
                EmptyPhaseWindow(
                    start=start_dt,
                    end=end_dt,
                    duration_min=dur_min,
                    is_active_now=(seg_start <= now_ts < seg_end),
                    is_vacation=bool(is_vac),
                )
            )

    active_window = next((w for w in upcoming_windows if w.is_active_now), None)
    next_window = next((w for w in upcoming_windows if w.start.timestamp() > now_ts), None)

    is_planned_empty_now = active_window is not None
    next_departure = None if active_window else (next_window.start if next_window else None)
    next_return = (
        active_window.end
        if active_window
        else (next_window.end if next_window else None)
    )
    current_or_next_duration_min = (
        active_window.duration_min
        if active_window
        else (next_window.duration_min if next_window else 0)
    )
    minutes_until_departure = (
        max(0, int(round((next_window.start.timestamp() - now_ts) / 60.0)))
        if (active_window is None and next_window is not None)
        else None
    )
    minutes_until_return = (
        max(0, int(round((active_window.end.timestamp() - now_ts) / 60.0)))
        if active_window is not None
        else None
    )
    is_current_vacation = active_window.is_vacation if active_window else False

    real_presence_override_active = is_anyone_real_home and is_planned_empty_now

    if is_anyone_real_home:
        presence_status = STATUS_ANWESEND
        presence_reason = (
            "Reale Anwesenheit überstimmt Planung (mind. 1 person.* = home)"
            if is_planned_empty_now
            else "Mindestens eine Person ist real zu Hause (person.* = home)"
        )
    elif active_window is None:
        presence_status = STATUS_ANWESEND
        presence_reason = "Mindestens eine Person ist laut Schichtplan zu Hause"
    elif active_window.duration_min < settings.min_setback_duration_min:
        presence_status = STATUS_ANWESEND
        presence_reason = (
            f"Kurze Leerphase ({active_window.duration_min} Min. < "
            f"{settings.min_setback_duration_min} Min. Schwelle) → bleibt anwesend"
        )
    elif (
        settings.preheat_lead_min > 0
        and minutes_until_return is not None
        and minutes_until_return <= settings.preheat_lead_min
    ):
        presence_status = STATUS_RUECKKEHR_BALD
        presence_reason = (
            f"Geplante Rückkehr in {minutes_until_return} Min. "
            f"(≤ {settings.preheat_lead_min} Min. Vorlaufzeit)"
        )
    elif (
        active_window.is_vacation
        or active_window.duration_min >= settings.vacation_threshold_hours * 60
    ):
        presence_status = STATUS_URLAUB_ABWESEND
        presence_reason = (
            f"Längere Abwesenheit / Urlaub (≥ {settings.vacation_threshold_hours} Std.)"
        )
    else:
        presence_status = STATUS_ABWESEND
        presence_reason = (
            f"Haus geplant leer (Gesamtdauer {active_window.duration_min} Min., "
            f"Rückkehr in {minutes_until_return} Min.)"
        )

    return Stage2Evaluation(
        evaluated_at=now_local,
        is_planned_empty_now=is_planned_empty_now,
        is_anyone_real_home=is_anyone_real_home,
        real_presence_override_active=real_presence_override_active,
        presence_status=presence_status,
        presence_reason=presence_reason,
        next_departure=next_departure,
        next_return=next_return,
        minutes_until_departure=minutes_until_departure,
        minutes_until_return=minutes_until_return,
        current_or_next_duration_min=current_or_next_duration_min,
        is_current_vacation=is_current_vacation,
        upcoming_windows=upcoming_windows,
        planned_away_calendars=planned_away_calendars,
        planned_home_calendars=planned_home_calendars,
        real_home_persons=real_home_persons,
        real_away_persons=real_away_persons,
    )
