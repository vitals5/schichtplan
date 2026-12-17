#!/usr/bin/env python3
"""End-to-end YAML & Jinja2 verification for homeassistant/packages/schichtplan_presence.yaml."""

from __future__ import annotations

import ast
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import jinja2.nativetypes
import yaml

BERLIN = ZoneInfo("Europe/Berlin")
ROOT = Path(__file__).resolve().parent.parent
YAML_PATH = ROOT / "homeassistant" / "packages" / "schichtplan_presence.yaml"


def ha_as_datetime(val: Any, default: Any = None) -> datetime | Any:
    if val is None or val in ("none", "None", "unknown", "unavailable", ""):
        return default
    if isinstance(val, datetime):
        return val
    if isinstance(val, (int, float)):
        return datetime.fromtimestamp(float(val), tz=timezone.utc)
    s = str(val).strip()
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        pass
    try:
        return datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return default


def ha_as_local(dt: Any) -> datetime | None:
    if dt is None:
        return None
    if not isinstance(dt, datetime):
        dt = ha_as_datetime(dt)
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=BERLIN)
    return dt.astimezone(BERLIN)


def ha_as_timestamp(val: Any, default: Any = None) -> float | Any:
    if val is None or val in ("none", "None", "unknown", "unavailable", ""):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    dt = val if isinstance(val, datetime) else ha_as_datetime(val)
    if dt is None:
        return default
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=BERLIN)
    return dt.timestamp()


def ha_from_json(val: Any, default: Any = None) -> Any:
    try:
        return json.loads(val)
    except Exception:
        return default


def ha_bool(val: Any, default: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    s = str(val).strip().lower()
    if s in ("true", "on", "yes", "1"):
        return True
    if s in ("false", "off", "no", "0"):
        return False
    return default


def make_env(now_dt: datetime, state_store: dict[str, dict[str, Any]]) -> jinja2.nativetypes.NativeEnvironment:
    env = jinja2.nativetypes.NativeEnvironment(trim_blocks=True, lstrip_blocks=True)
    env.filters["from_json"] = ha_from_json
    env.filters["bool"] = ha_bool
    env.filters["as_local"] = ha_as_local
    env.filters["as_datetime"] = ha_as_datetime
    env.filters["as_timestamp"] = ha_as_timestamp

    def states(entity_id: str) -> str:
        entry = state_store.get(entity_id)
        if not entry or entry.get("state") is None:
            return "unknown"
        return str(entry["state"])

    def is_state(entity_id: str, expected: Any) -> bool:
        cur = states(entity_id)
        if isinstance(expected, (list, tuple, set)):
            return cur in [str(x) for x in expected]
        return cur == str(expected)

    def state_attr(entity_id: str, attr: str) -> Any:
        entry = state_store.get(entity_id)
        if not entry:
            return None
        return entry.get("attributes", {}).get(attr)

    env.globals.update(
        {
            "now": lambda: now_dt,
            "timedelta": timedelta,
            "as_timestamp": ha_as_timestamp,
            "as_datetime": ha_as_datetime,
            "as_local": ha_as_local,
            "states": states,
            "is_state": is_state,
            "state_attr": state_attr,
        }
    )
    return env


def eval_template(env: jinja2.nativetypes.NativeEnvironment, tmpl: Any, **ctx: Any) -> Any:
    if not isinstance(tmpl, str) or ("{{" not in tmpl and "{%" not in tmpl):
        return tmpl
    rendered = env.from_string(tmpl).render(**ctx)
    if isinstance(rendered, str):
        stripped = rendered.strip()
        if (stripped.startswith("{") and stripped.endswith("}")) or (
            stripped.startswith("[") and stripped.endswith("]")
        ):
            try:
                return ast.literal_eval(stripped)
            except Exception:
                return stripped
        return stripped
    return rendered


def make_shift_json(
    profile_id: str,
    person_id: str,
    short_code: str,
    before_min: int,
    after_min: int,
    is_home: bool = False,
) -> str:
    return json.dumps(
        {
            "schema": 1,
            "profileId": profile_id,
            "personId": person_id,
            "shortCode": short_code,
            "commuteBeforeMin": before_min,
            "commuteAfterMin": after_min,
            "isHomePresence": is_home,
            "plannedAwayStartOffsetMin": 0 if is_home else -before_min,
            "plannedAwayEndOffsetMin": 0 if is_home else after_min,
            "notes": "",
        }
    )


def run_scenario(
    pkg: dict[str, Any],
    name: str,
    now_dt: datetime,
    agenda: dict[str, dict[str, list[dict[str, Any]]]],
    person_states: dict[str, str],
) -> dict[str, Any]:
    state_store: dict[str, dict[str, Any]] = {
        "input_number.schichtplan_min_absenkdauer_min": {
            "state": pkg["input_number"]["schichtplan_min_absenkdauer_min"]["initial"],
            "attributes": {},
        },
        "input_number.schichtplan_vorheizzeit_min": {
            "state": pkg["input_number"]["schichtplan_vorheizzeit_min"]["initial"],
            "attributes": {},
        },
        "input_number.schichtplan_urlaub_schwelle_std": {
            "state": pkg["input_number"]["schichtplan_urlaub_schwelle_std"]["initial"],
            "attributes": {},
        },
        "input_boolean.schichtplan_heizungsautomation_aktiv": {
            "state": "on",
            "attributes": {},
        },
    }
    for pid, st in person_states.items():
        state_store[pid] = {"state": st, "attributes": {}}

    env = make_env(now_dt, state_store)

    layer_a = pkg["template"][0]
    layer_b = pkg["template"][1]

    # Validate calendar.get_events start_date_time template evaluates cleanly
    get_events_action = layer_a["actions"][0]
    start_dt_str = eval_template(env, get_events_action["data"]["start_date_time"])
    datetime.strptime(start_dt_str, "%Y-%m-%d %H:%M:%S")

    # Layer A calc (second item in actions list)
    calc_tmpl = layer_a["actions"][1]["variables"]["calc"]
    calc = eval_template(env, calc_tmpl, agenda=agenda)
    assert isinstance(calc, dict), f"[{name}] calc did not return dict: {type(calc)} {calc!r}"

    # Layer A binary_sensor
    bs_empty = layer_a["binary_sensor"][0]
    empty_raw = eval_template(env, bs_empty["state"], calc=calc)
    empty_attrs = {
        k: eval_template(env, v, calc=calc)
        for k, v in bs_empty.get("attributes", {}).items()
    }
    eval_template(env, bs_empty["icon"], calc=calc)
    state_store[bs_empty["default_entity_id"]] = {
        "state": "on" if ha_bool(empty_raw) else "off",
        "attributes": empty_attrs,
    }

    # Layer A sensors
    for s_cfg in layer_a["sensor"]:
        val = eval_template(env, s_cfg["state"], calc=calc)
        state_store[s_cfg["default_entity_id"]] = {
            "state": "none" if val is None else str(val),
            "attributes": {},
        }

    # Layer B real presence binary_sensor
    bs_real = layer_b["binary_sensor"][0]
    real_raw = eval_template(env, bs_real["state"])
    state_store[bs_real["default_entity_id"]] = {
        "state": "on" if ha_bool(real_raw) else "off",
        "attributes": {},
    }
    eval_template(env, bs_real["icon"])

    # Layer B heating comfort sensor
    s_heat = layer_b["sensor"][0]
    heat_status = str(eval_template(env, s_heat["state"]))
    heat_attrs = {
        k: eval_template(env, v)
        for k, v in s_heat.get("attributes", {}).items()
    }
    eval_template(env, s_heat["icon"])
    state_store[s_heat["default_entity_id"]] = {
        "state": heat_status,
        "attributes": heat_attrs,
    }

    # Evaluate automation temperature template
    auto_temp_tmpl = pkg["automation"][0]["actions"][0]["data"]["temperature"]
    auto_temp = float(eval_template(env, auto_temp_tmpl))

    return {
        "calc": calc,
        "planned_empty": state_store["binary_sensor.schichtplan_haus_geplant_leer"]["state"],
        "real_home": state_store["binary_sensor.schichtplan_jemand_real_zuhause"]["state"],
        "duration_min": int(float(state_store["sensor.schichtplan_leerphase_dauer"]["state"])),
        "heating_status": heat_status,
        "grund": heat_attrs["grund"],
        "override": ha_bool(heat_attrs["reale_anwesenheit_override"]),
        "target_temp": auto_temp,
    }


def main() -> int:
    raw_yaml = YAML_PATH.read_text(encoding="utf-8")
    assert "\t" not in raw_yaml, "YAML package must not contain tab characters"

    pkg = yaml.safe_load(raw_yaml)
    assert isinstance(pkg, dict)
    for key in ("input_number", "input_boolean", "template", "automation"):
        assert key in pkg, f"Missing top-level YAML key: {key}"

    # 1. Both early shift (06:00-14:00 +/- 25m -> 05:35-14:25 CET), eval 10:00 CET -> Absenkung
    early_viktor = {
        "summary": "F - Frühschicht",
        "start": "2026-12-18T06:00:00+01:00",
        "end": "2026-12-18T14:00:00+01:00",
        "description": make_shift_json("early", "viktor", "F", 25, 25, False),
    }
    early_anna = {
        "summary": "F - Frühschicht",
        "start": "2026-12-18T06:00:00+01:00",
        "end": "2026-12-18T14:00:00+01:00",
        "description": make_shift_json("early", "anna", "F", 25, 25, False),
    }

    r1 = run_scenario(
        pkg,
        "Absenkung",
        datetime(2026, 12, 18, 10, 0, tzinfo=BERLIN),
        {
            "calendar.schicht_viktor": {"events": [early_viktor]},
            "calendar.schicht_anna": {"events": [early_anna]},
        },
        {"person.viktor": "not_home", "person.anna": "not_home"},
    )
    assert r1["planned_empty"] == "on"
    assert r1["duration_min"] == 530
    assert r1["heating_status"] == "Absenkung", r1
    assert r1["target_temp"] == 18.0, r1

    # 2. 30 min before return (13:55 CET, return 14:25 CET) -> Wiederaufheizen (duration still 530 >= 90)
    r2 = run_scenario(
        pkg,
        "Wiederaufheizen",
        datetime(2026, 12, 18, 13, 55, tzinfo=BERLIN),
        {
            "calendar.schicht_viktor": {"events": [early_viktor]},
            "calendar.schicht_anna": {"events": [early_anna]},
        },
        {"person.viktor": "not_home", "person.anna": "not_home"},
    )
    assert r2["planned_empty"] == "on"
    assert r2["duration_min"] == 530, r2
    assert r2["heating_status"] == "Wiederaufheizen", r2
    assert r2["target_temp"] == 21.0, r2

    # 3. Real presence override (person.viktor = home) while house is planned empty -> Komfort
    r3 = run_scenario(
        pkg,
        "RealPresenceOverride",
        datetime(2026, 12, 18, 10, 0, tzinfo=BERLIN),
        {
            "calendar.schicht_viktor": {"events": [early_viktor]},
            "calendar.schicht_anna": {"events": [early_anna]},
        },
        {"person.viktor": "home", "person.anna": "not_home"},
    )
    assert r3["planned_empty"] == "on"
    assert r3["real_home"] == "on"
    assert r3["override"] is True, r3
    assert r3["heating_status"] == "Komfort", r3
    assert r3["target_temp"] == 21.0, r3

    # 4. Short gap (60 min < 90 min threshold) -> Durchheizen Komfort
    short_overlap_anna = {
        "summary": "S - Spätschicht",
        "start": "2026-12-18T13:50:00+01:00",
        "end": "2026-12-18T22:00:00+01:00",
        "description": make_shift_json("late", "anna", "S", 25, 25, False),
    }
    # Overlap between viktor (05:35-14:25) and anna (13:25-22:25) is 60 min
    r4 = run_scenario(
        pkg,
        "ShortGapDurchheizen",
        datetime(2026, 12, 18, 13, 45, tzinfo=BERLIN),
        {
            "calendar.schicht_viktor": {"events": [early_viktor]},
            "calendar.schicht_anna": {"events": [short_overlap_anna]},
        },
        {"person.viktor": "not_home", "person.anna": "not_home"},
    )
    assert r4["planned_empty"] == "on"
    assert r4["duration_min"] == 60, r4
    assert r4["heating_status"] == "Komfort", r4
    assert r4["target_temp"] == 21.0, r4

    # 5. Both all-day vacation away (48h: 2026-12-20 .. 2026-12-22 exclusive) -> Urlaub_abwesend
    vac_viktor = {
        "summary": "U - Urlaub abwesend",
        "start": "2026-12-20",
        "end": "2026-12-22",
        "description": make_shift_json("vacation_away", "viktor", "U", 0, 0, False),
    }
    vac_anna = {
        "summary": "U - Urlaub abwesend",
        "start": "2026-12-20",
        "end": "2026-12-22",
        "description": make_shift_json("vacation_away", "anna", "U", 0, 0, False),
    }
    r5 = run_scenario(
        pkg,
        "UrlaubAbwesend",
        datetime(2026, 12, 20, 12, 0, tzinfo=BERLIN),
        {
            "calendar.schicht_viktor": {"events": [vac_viktor]},
            "calendar.schicht_anna": {"events": [vac_anna]},
        },
        {"person.viktor": "not_home", "person.anna": "not_home"},
    )
    assert r5["planned_empty"] == "on"
    assert r5["heating_status"] == "Urlaub_abwesend", r5
    assert r5["target_temp"] == 15.5, r5

    # 6. Mixed: Viktor all-day vacation + sentinel config event, Anna plain-text non-JSON work shift (06:00-14:00)
    sentinel_ev = {
        "summary": "__SCHICHTPLAN_PWA_CONFIG__",
        "start": "2099-12-31",
        "end": "2100-01-01",
        "description": '{"configSchema":1}',
    }
    plain_anna = {
        "summary": "Frühdienst (ohne JSON)",
        "start": "2026-12-20T06:00:00+01:00",
        "end": "2026-12-20T14:00:00+01:00",
        "description": "Manuell in Home Assistant angelegt",
    }
    r6 = run_scenario(
        pkg,
        "MixedSentinelPlaintext",
        datetime(2026, 12, 20, 10, 0, tzinfo=BERLIN),
        {
            "calendar.schicht_viktor": {"events": [vac_viktor, sentinel_ev]},
            "calendar.schicht_anna": {"events": [plain_anna]},
        },
        {"person.viktor": "not_home", "person.anna": "not_home"},
    )
    assert r6["planned_empty"] == "on", r6
    assert r6["duration_min"] == 480, r6
    assert r6["heating_status"] == "Absenkung", r6
    assert r6["target_temp"] == 18.0, r6

    print("ALL 6 HOME ASSISTANT YAML/JINJA2 E2E SCENARIOS PASSED:")
    for idx, res in enumerate([r1, r2, r3, r4, r5, r6], start=1):
        print(
            f"  Scenario {idx}: status={res['heating_status']} "
            f"temp={res['target_temp']}°C dur={res['duration_min']}m "
            f"override={res['override']} grund={res['grund']}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
