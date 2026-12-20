"""Unit tests for SchichtPlan custom component engine, metadata, icons, and translations."""

from __future__ import annotations

from datetime import datetime
import importlib.util
import json
from pathlib import Path
import py_compile
import sys
import types
import unittest
from zoneinfo import ZoneInfo

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
COMP_DIR = ROOT / "custom_components" / "schichtplan"
BERLIN = ZoneInfo("Europe/Berlin")


def _load_engine_module():
    pkg_parent = types.ModuleType("custom_components")
    pkg_parent.__path__ = [str(ROOT / "custom_components")]
    pkg_comp = types.ModuleType("custom_components.schichtplan")
    pkg_comp.__path__ = [str(COMP_DIR)]
    sys.modules.setdefault("custom_components", pkg_parent)
    sys.modules["custom_components.schichtplan"] = pkg_comp

    const_spec = importlib.util.spec_from_file_location(
        "custom_components.schichtplan.const", COMP_DIR / "const.py"
    )
    assert const_spec and const_spec.loader
    const_mod = importlib.util.module_from_spec(const_spec)
    sys.modules["custom_components.schichtplan.const"] = const_mod
    const_spec.loader.exec_module(const_mod)

    eng_spec = importlib.util.spec_from_file_location(
        "custom_components.schichtplan.engine", COMP_DIR / "engine.py"
    )
    assert eng_spec and eng_spec.loader
    eng_mod = importlib.util.module_from_spec(eng_spec)
    sys.modules["custom_components.schichtplan.engine"] = eng_mod
    eng_spec.loader.exec_module(eng_mod)
    return eng_mod


ENGINE = _load_engine_module()
HeatingSettings = ENGINE.HeatingSettings
evaluate_household_presence = ENGINE.evaluate_household_presence


def make_payload(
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


def key_paths(obj: object, prefix: str = "") -> set[str]:
    if not isinstance(obj, dict):
        return {prefix}
    out: set[str] = set()
    for k, v in obj.items():
        nxt = f"{prefix}.{k}" if prefix else str(k)
        out |= key_paths(v, nxt)
    return out


class SchichtPlanEngineTests(unittest.TestCase):
    def test_night_shift_holiday_at_year_boundary(self) -> None:
        from custom_components.schichtplan.rules import project_agenda
        from datetime import date

        first, last = date(2026, 12, 31), date(2027, 1, 1)
        rule = {
            "personId": "p", "title": "N", "startDate": first.isoformat(),
            "startTime": "22:00", "endTime": "06:00", "type": "shift",
            "recurrence": {"frequency": "daily", "interval": 1, "skipHolidays": True},
        }
        person = {"id": "p", "calendarEntityId": "calendar.p"}
        cfg = {"persons": [person], "rules": [rule]}
        for mode, expected in (("start_day", first), ("split_midnight", first), ("end_day", last)):
            with self.subTest(mode=mode):
                person["workConfig"] = {"nightShiftBoundaryMode": mode}
                events = project_agenda(cfg, {}, first, last, BERLIN)["calendar.p"]
                self.assertEqual(len(events), 1)
                self.assertEqual(events[0]["start"], f"{expected}T22:00:00+01:00")

    def test_rule_agenda(self) -> None:
        from custom_components.schichtplan.rules import project_agenda
        from datetime import date

        first = date(2026, 3, 1)
        last = date(2026, 4, 30)
        night = {
            "personId": "p", "title": "N", "startDate": first.isoformat(),
            "startTime": "22:00", "endTime": "06:00", "type": "shift",
            "recurrence": {"frequency": "weekly", "interval": 3,
                           "byWeekday": [0, 1, 2, 3, 4], "until": "2026-03-26"},
            "exdates": ["2026-03-25"],
        }
        cfg = {
            "persons": [{"id": "p", "calendarEntityId": "calendar.p"}],
            "rules": [night, {"personId": "p", "title": "Urlaub",
                              "startDate": "2026-03-22", "type": "absence"}],
        }
        agenda = project_agenda(cfg, {}, first, last, BERLIN)["calendar.p"]
        self.assertEqual(len(agenda), 9)
        self.assertEqual(agenda[-2]["end"], "2026-03-27T06:00:00+01:00")
        self.assertTrue(json.loads(agenda[-1]["description"])["isHomePresence"])
        self.assertFalse(any(e["start"].startswith("2026-03-22T") for e in agenda))
        night["recurrence"] = {"frequency": "daily", "interval": 1, "skipHolidays": True}
        events = project_agenda(cfg, {}, first, last, BERLIN)["calendar.p"]
        self.assertFalse(any(e["start"].startswith("2026-04-03") for e in events))
        dst = next(e for e in events if e["start"].startswith("2026-03-28"))
        self.assertEqual(dst["end"], "2026-03-29T06:00:00+02:00")

    def test_anwesend_abwesend_rueckkehr_bald(self) -> None:
        early_v = {
            "summary": "F - Frühschicht",
            "start": "2026-12-18T06:00:00+01:00",
            "end": "2026-12-18T14:00:00+01:00",
            "description": make_payload("early", "viktor", "F", 25, 25, False),
        }
        early_a = {
            "summary": "F - Frühschicht",
            "start": "2026-12-18T06:00:00+01:00",
            "end": "2026-12-18T14:00:00+01:00",
            "description": make_payload("early", "anna", "F", 25, 25, False),
        }
        agenda = {
            "calendar.schicht_viktor": [early_v],
            "calendar.schicht_anna": [early_a],
        }
        cals = ["calendar.schicht_viktor", "calendar.schicht_anna"]
        away = {"person.viktor": "not_home", "person.anna": "not_home"}
        settings = HeatingSettings()

        before = evaluate_household_presence(
            datetime(2026, 12, 18, 5, 0, tzinfo=BERLIN),
            cals,
            agenda,
            away,
            settings,
            BERLIN,
        )
        self.assertFalse(before.is_planned_empty_now)
        self.assertEqual(before.presence_status, "Anwesend")
        self.assertEqual(before.minutes_until_departure, 35)
        self.assertEqual(before.current_or_next_duration_min, 530)

        mid = evaluate_household_presence(
            datetime(2026, 12, 18, 10, 0, tzinfo=BERLIN),
            cals,
            agenda,
            away,
            settings,
            BERLIN,
        )
        self.assertTrue(mid.is_planned_empty_now)
        self.assertEqual(mid.presence_status, "Abwesend")
        self.assertEqual(mid.current_or_next_duration_min, 530)

        lead = evaluate_household_presence(
            datetime(2026, 12, 18, 13, 45, tzinfo=BERLIN),
            cals,
            agenda,
            away,
            settings,
            BERLIN,
        )
        self.assertTrue(lead.is_planned_empty_now)
        self.assertEqual(lead.current_or_next_duration_min, 530)
        self.assertEqual(lead.minutes_until_return, 40)
        self.assertEqual(lead.presence_status, "Rueckkehr_bald")

    def test_real_presence_override(self) -> None:
        early = {
            "summary": "F - Frühschicht",
            "start": "2026-12-18T06:00:00+01:00",
            "end": "2026-12-18T14:00:00+01:00",
            "description": make_payload("early", "viktor", "F", 25, 25, False),
        }
        res = evaluate_household_presence(
            datetime(2026, 12, 18, 10, 0, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {"calendar.schicht_viktor": [early], "calendar.schicht_anna": [early]},
            {"person.viktor": "home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertTrue(res.is_planned_empty_now)
        self.assertTrue(res.is_anyone_real_home)
        self.assertTrue(res.real_presence_override_active)
        self.assertEqual(res.presence_status, "Anwesend")

    def test_short_gap_stays_anwesend(self) -> None:
        early = {
            "summary": "F - Frühschicht",
            "start": "2026-12-18T06:00:00+01:00",
            "end": "2026-12-18T14:00:00+01:00",
            "description": make_payload("early", "viktor", "F", 25, 25, False),
        }
        late = {
            "summary": "S - Spätschicht",
            "start": "2026-12-18T14:00:00+01:00",
            "end": "2026-12-18T22:00:00+01:00",
            "description": make_payload("late", "anna", "S", 25, 25, False),
        }
        res = evaluate_household_presence(
            datetime(2026, 12, 18, 13, 50, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {"calendar.schicht_viktor": [early], "calendar.schicht_anna": [late]},
            {"person.viktor": "not_home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertTrue(res.is_planned_empty_now)
        self.assertEqual(res.current_or_next_duration_min, 50)
        self.assertEqual(res.presence_status, "Anwesend")
        self.assertIn("bleibt anwesend", res.presence_reason)

    def test_vacation_vs_mixed_and_sentinel_plaintext(self) -> None:
        vac = {
            "summary": "U - Urlaub",
            "start": "2026-12-20",
            "end": "2026-12-22",
            "description": make_payload("vacation_away", "viktor", "U", 0, 0, False),
        }
        sentinel = {
            "summary": "__SCHICHTPLAN_PWA_CONFIG__",
            "start": "2000-01-01",
            "end": "2000-01-02",
            "description": '{"configSchema":1}',
        }
        plain_shift = {
            "summary": "Frühdienst manuell",
            "start": "2026-12-20T06:00:00+01:00",
            "end": "2026-12-20T14:00:00+01:00",
            "description": "Manueller Termin ohne JSON",
        }
        both_vac = evaluate_household_presence(
            datetime(2026, 12, 20, 12, 0, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {"calendar.schicht_viktor": [vac], "calendar.schicht_anna": [vac]},
            {"person.viktor": "not_home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertEqual(both_vac.presence_status, "Urlaub_abwesend")

        mixed = evaluate_household_presence(
            datetime(2026, 12, 20, 10, 0, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {
                "calendar.schicht_viktor": [vac, sentinel],
                "calendar.schicht_anna": [plain_shift],
            },
            {"person.viktor": "not_home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertTrue(mixed.is_planned_empty_now)
        self.assertEqual(mixed.current_or_next_duration_min, 480)
        self.assertEqual(mixed.presence_status, "Abwesend")

    def test_night_shift_rollover_home_presence_and_dst(self) -> None:
        night = {
            "summary": "N - Nachtschicht",
            "start": "2026-12-18T22:00:00+01:00",
            "end": "2026-12-19T06:00:00+01:00",
            "description": make_payload("night", "viktor", "N", 25, 25, False),
        }
        res = evaluate_household_presence(
            datetime(2026, 12, 19, 2, 30, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {"calendar.schicht_viktor": [night], "calendar.schicht_anna": [night]},
            {"person.viktor": "not_home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertTrue(res.is_planned_empty_now)
        self.assertEqual(res.presence_status, "Abwesend")
        self.assertEqual(res.current_or_next_duration_min, 530)

        # Home-presence override blocks empty house during Dec 18 (23:00 inside Dec 18 all-day)
        home_ev = {
            "summary": "UH - Urlaub (zu Hause)",
            "start": "2026-12-18",
            "end": "2026-12-19",
            "description": make_payload("vacation_home", "anna", "UH", 0, 0, True),
        }
        prot_before_midnight = evaluate_household_presence(
            datetime(2026, 12, 18, 23, 0, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {
                "calendar.schicht_viktor": [night],
                "calendar.schicht_anna": [night, home_ev],
            },
            {"person.viktor": "not_home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertFalse(prot_before_midnight.is_planned_empty_now)
        self.assertEqual(prot_before_midnight.presence_status, "Anwesend")

        # Covering Dec 18-19 keeps 02:30 Dec 19 protected as Anwesend
        home_ev_2d = {
            "summary": "UH - Urlaub (zu Hause)",
            "start": "2026-12-18",
            "end": "2026-12-20",
            "description": make_payload("vacation_home", "anna", "UH", 0, 0, True),
        }
        prot_after_midnight = evaluate_household_presence(
            datetime(2026, 12, 19, 2, 30, tzinfo=BERLIN),
            ["calendar.schicht_viktor", "calendar.schicht_anna"],
            {
                "calendar.schicht_viktor": [night],
                "calendar.schicht_anna": [night, home_ev_2d],
            },
            {"person.viktor": "not_home", "person.anna": "not_home"},
            HeatingSettings(),
            BERLIN,
        )
        self.assertFalse(prot_after_midnight.is_planned_empty_now)
        self.assertEqual(prot_after_midnight.presence_status, "Anwesend")

        # DST spring forward (2027-03-28: 02:00 jumps to 03:00 -> 23h day = 1380 min)
        dst_vac = {
            "summary": "U - Urlaub",
            "start": "2027-03-28",
            "end": "2027-03-29",
            "description": make_payload("vacation_away", "viktor", "U", 0, 0, False),
        }
        dst_res = evaluate_household_presence(
            datetime(2027, 3, 28, 12, 0, tzinfo=BERLIN),
            ["calendar.schicht_viktor"],
            {"calendar.schicht_viktor": [dst_vac]},
            {},
            HeatingSettings(),
            BERLIN,
        )
        self.assertTrue(dst_res.is_planned_empty_now)
        self.assertEqual(dst_res.current_or_next_duration_min, 1380)


class SchichtPlanPackagingTests(unittest.TestCase):
    def test_manifest_hacs_and_translations(self) -> None:
        hacs = json.loads((ROOT / "hacs.json").read_text(encoding="utf-8"))
        self.assertEqual(hacs["name"], "SchichtPlan")

        manifest = json.loads((COMP_DIR / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["domain"], "schichtplan")
        self.assertTrue(manifest["config_flow"])
        self.assertTrue(manifest["single_config_entry"])
        self.assertIn("panel_custom", manifest["dependencies"])

        package_json = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        const_mod = sys.modules["custom_components.schichtplan.const"]
        self.assertEqual(package_json["version"], manifest["version"])
        self.assertEqual(manifest["version"], const_mod.VERSION)

        de_raw = (COMP_DIR / "translations" / "de.json").read_text(encoding="utf-8")
        en_raw = (COMP_DIR / "translations" / "en.json").read_text(encoding="utf-8")
        de = json.loads(de_raw)
        en = json.loads(en_raw)
        self.assertEqual(key_paths(de), key_paths(en))

        def _collect_strings(obj: object) -> list[str]:
            if isinstance(obj, str):
                return [obj]
            if isinstance(obj, dict):
                vals: list[str] = []
                for v in obj.values():
                    vals.extend(_collect_strings(v))
                return vals
            return []

        texts = _collect_strings(de) + _collect_strings(en) + list(key_paths(de.get("entity", {})))
        for txt in texts:
            low = txt.lower()
            for forbidden in ("heiz", "heating", "preheat"):
                self.assertNotIn(forbidden, low)

        self.assertFalse((COMP_DIR / "strings.json").exists())

        with Image.open(COMP_DIR / "brand" / "icon.png") as im:
            self.assertEqual(im.size, (256, 256))
        with Image.open(COMP_DIR / "brand" / "icon@2x.png") as im2:
            self.assertEqual(im2.size, (512, 512))

    def test_python_files_compile(self) -> None:
        py_files = sorted(COMP_DIR.glob("*.py"))
        self.assertGreaterEqual(len(py_files), 10)
        for path in py_files:
            py_compile.compile(str(path), doraise=True)

    def test_services_yaml_exists(self) -> None:
        services_text = (COMP_DIR / "services.yaml").read_text(encoding="utf-8")
        self.assertIn("create_calendar:", services_text)
        self.assertIn("delete_calendar:", services_text)


def _load_calendar_store_module():
    spec = importlib.util.spec_from_file_location(
        "custom_components.schichtplan.calendar_store", COMP_DIR / "calendar_store.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["custom_components.schichtplan.calendar_store"] = mod
    spec.loader.exec_module(mod)
    return mod


CALENDAR_STORE = _load_calendar_store_module()


class SchichtPlanCalendarModelTests(unittest.TestCase):
    def test_slugify_and_csv_parsing(self) -> None:
        self.assertEqual(
            CALENDAR_STORE.slugify_calendar_name("Schicht Jürgen-Müller"),
            "schicht_juergen_mueller",
        )
        self.assertEqual(CALENDAR_STORE.slugify_calendar_name("   "), "kalender")
        self.assertEqual(
            CALENDAR_STORE.parse_calendar_names_csv("Schicht Viktor, schicht viktor\nSchicht Anna"),
            ["Schicht Viktor", "Schicht Anna"],
        )

    def test_calendar_and_event_crud_and_range_filtering(self) -> None:
        model = CALENDAR_STORE.CalendarDataModel()
        cal1 = model.create_calendar("Schicht Viktor", "#2563EB")
        self.assertEqual(cal1["entity_id"], "calendar.schicht_viktor")
        cal_dup = model.create_calendar("Schicht Viktor")
        self.assertEqual(cal_dup["entity_id"], "calendar.schicht_viktor_2")

        # Create timed night shift & single all-day event
        night_ev = model.create_event(
            cal1["id"],
            {
                "summary": "N - Nachtschicht",
                "dtstart": "2026-12-20T22:00:00+01:00",
                "dtend": "2026-12-21T06:00:00+01:00",
                "description": '{"schema":1}',
            },
            BERLIN,
        )
        all_day_ev = model.create_event(
            cal1["id"],
            {
                "summary": "U - Urlaub",
                "dtstart": "2026-12-22",
                "dtend": "2026-12-22",  # must expand to 2026-12-23 exclusive
            },
            BERLIN,
        )
        self.assertFalse(night_ev["all_day"])
        self.assertTrue(all_day_ev["all_day"])
        self.assertEqual(all_day_ev["end"], "2026-12-23")

        # Update event summary and bounds
        updated = model.update_event(
            cal1["id"],
            night_ev["uid"],
            {
                "summary": "S - Spätschicht",
                "dtstart": "2026-12-20T14:00:00+01:00",
                "dtend": "2026-12-20T22:00:00+01:00",
            },
            BERLIN,
        )
        self.assertEqual(updated["summary"], "S - Spätschicht")

        # Range query only matching 2026-12-21..2026-12-22
        in_range = CALENDAR_STORE.filter_events_in_range(
            model.get_events_list(cal1["id"]),
            datetime(2026, 12, 22, 0, 0, tzinfo=BERLIN),
            datetime(2026, 12, 23, 0, 0, tzinfo=BERLIN),
            BERLIN,
        )
        self.assertEqual([e["summary"] for e in in_range], ["U - Urlaub"])

        # Current / next event picker
        nxt = CALENDAR_STORE.pick_current_or_next_event(
            model.get_events_list(cal1["id"]),
            datetime(2026, 12, 20, 12, 0, tzinfo=BERLIN),
            BERLIN,
        )
        self.assertIsNotNone(nxt)
        self.assertEqual(nxt["summary"], "S - Spätschicht")

        # Reload round-trip via to_dict / load_dict
        reloaded = CALENDAR_STORE.CalendarDataModel(model.to_dict())
        self.assertEqual(len(reloaded.list_calendars()), 2)
        self.assertTrue(reloaded.delete_event(cal1["id"], updated["uid"]))
        removed = reloaded.delete_calendar(cal1["entity_id"])
        self.assertEqual(removed["id"], cal1["id"])
        self.assertEqual(len(reloaded.list_calendars()), 1)

    def test_record_and_calendar_event_serialization(self) -> None:
        from types import SimpleNamespace

        timed_rec = {
            "uid": "uid-1",
            "summary": "F - Frühschicht",
            "start": "2026-12-20T06:00:00+01:00",
            "end": "2026-12-20T14:00:00+01:00",
            "all_day": False,
            "description": '{"schema":1}',
        }
        timed_api = CALENDAR_STORE.record_to_api_event_dict(timed_rec)
        self.assertEqual(timed_api["start"], {"dateTime": "2026-12-20T06:00:00+01:00"})
        self.assertEqual(timed_api["end"], {"dateTime": "2026-12-20T14:00:00+01:00"})
        self.assertEqual(timed_api["description"], '{"schema":1}')

        all_day_rec = {
            "uid": "uid-2",
            "summary": "U - Urlaub",
            "start": "2026-12-22",
            "end": "2026-12-22",
            "all_day": True,
        }
        all_day_api = CALENDAR_STORE.record_to_api_event_dict(all_day_rec)
        self.assertEqual(all_day_api["start"], {"date": "2026-12-22"})
        self.assertEqual(all_day_api["end"], {"date": "2026-12-23"})

        ev_timed_obj = SimpleNamespace(
            summary="N - Nachtschicht",
            start=datetime(2026, 12, 21, 22, 0, tzinfo=BERLIN),
            end=datetime(2026, 12, 22, 6, 0, tzinfo=BERLIN),
            description="Nacht",
            location=None,
            uid="uid-3",
            recurrence_id=None,
        )
        ser_timed = CALENDAR_STORE.serialize_calendar_event(ev_timed_obj)
        self.assertEqual(ser_timed["summary"], "N - Nachtschicht")
        self.assertIn("dateTime", ser_timed["start"])
        self.assertEqual(ser_timed["uid"], "uid-3")

        ev_all_day_obj = SimpleNamespace(
            summary="K - Krank",
            start=datetime(2026, 12, 23).date(),
            end=datetime(2026, 12, 24).date(),
            description=None,
            location=None,
            uid="uid-4",
            recurrence_id=None,
        )
        ser_all_day = CALENDAR_STORE.serialize_calendar_event(ev_all_day_obj)
        self.assertEqual(ser_all_day["start"], {"date": "2026-12-23"})
        self.assertEqual(ser_all_day["end"], {"date": "2026-12-24"})

    def test_pwa_panel_routes_and_asset_resolution(self) -> None:
        import tempfile

        aiohttp_mod = types.ModuleType("aiohttp")
        aiohttp_web = types.ModuleType("aiohttp.web")

        class _FakeResponse:
            def __init__(self, status: int = 200, text: str = "", body: bytes = b"", headers=None) -> None:
                self.status = status
                self.text = text
                self.body = body
                self.headers = headers or {}

        class _FakeHTTPFound(Exception):
            def __init__(self, location: str) -> None:
                self.location = location

        aiohttp_web.Response = _FakeResponse
        aiohttp_web.Request = object
        aiohttp_web.StreamResponse = object
        aiohttp_web.HTTPFound = _FakeHTTPFound
        aiohttp_mod.web = aiohttp_web

        ha_mod = types.ModuleType("homeassistant")
        ha_components = types.ModuleType("homeassistant.components")
        ha_frontend = types.ModuleType("homeassistant.components.frontend")
        ha_panel_custom = types.ModuleType("homeassistant.components.panel_custom")
        ha_http = types.ModuleType("homeassistant.components.http")
        ha_core = types.ModuleType("homeassistant.core")

        class _FakeView:
            pass

        class _FakeStaticPathConfig:
            def __init__(self, url_path: str, path: str, cache_headers: bool = True) -> None:
                self.url_path = url_path
                self.path = path
                self.cache_headers = cache_headers

        ha_http.HomeAssistantView = _FakeView
        ha_http.StaticPathConfig = _FakeStaticPathConfig
        ha_core.HomeAssistant = object

        saved_modules = {
            name: sys.modules.get(name)
            for name in (
                "aiohttp",
                "aiohttp.web",
                "homeassistant",
                "homeassistant.components",
                "homeassistant.components.frontend",
                "homeassistant.components.panel_custom",
                "homeassistant.components.http",
                "homeassistant.core",
                "custom_components.schichtplan.panel",
            )
        }
        try:
            sys.modules["aiohttp"] = aiohttp_mod
            sys.modules["aiohttp.web"] = aiohttp_web
            sys.modules["homeassistant"] = ha_mod
            sys.modules["homeassistant.components"] = ha_components
            sys.modules["homeassistant.components.frontend"] = ha_frontend
            sys.modules["homeassistant.components.panel_custom"] = ha_panel_custom
            sys.modules["homeassistant.components.http"] = ha_http
            sys.modules["homeassistant.core"] = ha_core

            panel_spec = importlib.util.spec_from_file_location(
                "custom_components.schichtplan.panel", COMP_DIR / "panel.py"
            )
            assert panel_spec and panel_spec.loader
            panel_mod = importlib.util.module_from_spec(panel_spec)
            sys.modules["custom_components.schichtplan.panel"] = panel_mod
            panel_spec.loader.exec_module(panel_mod)
        finally:
            for name, prev in saved_modules.items():
                if prev is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = prev

        const_mod = sys.modules["custom_components.schichtplan.const"]
        self.assertEqual(const_mod.PWA_URL_PATH, "/schichtplan-app")
        self.assertEqual(panel_mod.SchichtPlanPwaRedirectView.url, "/schichtplan-app")
        self.assertEqual(panel_mod.SchichtPlanPwaIndexView.url, "/schichtplan-app/")
        self.assertEqual(
            panel_mod.SchichtPlanPwaAssetView.url, "/schichtplan-app/{filename:.*}"
        )
        self.assertFalse(panel_mod.SchichtPlanPwaRedirectView.requires_auth)
        self.assertFalse(panel_mod.SchichtPlanPwaIndexView.requires_auth)
        self.assertFalse(panel_mod.SchichtPlanPwaAssetView.requires_auth)

        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            (dist / "assets").mkdir()
            (dist / "index.html").write_text("<html></html>", encoding="utf-8")
            (dist / "manifest.webmanifest").write_text("{}", encoding="utf-8")
            (dist / "sw.js").write_text("// sw", encoding="utf-8")
            (dist / "workbox-1234.js").write_text("// wb", encoding="utf-8")
            (dist / "assets" / "index-abc.js").write_text("console.log(1)", encoding="utf-8")
            (dist / "pwa-192x192.png").write_bytes(b"\x89PNG")

            idx = panel_mod.resolve_pwa_asset(dist, "index.html")
            self.assertIsNotNone(idx)
            self.assertEqual(idx[1], "text/html; charset=utf-8")
            self.assertEqual(idx[2], "no-cache")

            man = panel_mod.resolve_pwa_asset(dist, "manifest.webmanifest")
            self.assertIsNotNone(man)
            self.assertEqual(man[1], "application/manifest+json; charset=utf-8")
            self.assertEqual(man[2], "no-cache")

            sw = panel_mod.resolve_pwa_asset(dist, "sw.js")
            self.assertIsNotNone(sw)
            self.assertEqual(sw[1], "application/javascript; charset=utf-8")
            self.assertEqual(sw[2], "no-cache")
            self.assertEqual(sw[3].get("Service-Worker-Allowed"), "/schichtplan-app/")

            wb = panel_mod.resolve_pwa_asset(dist, "workbox-1234.js")
            self.assertIsNotNone(wb)
            self.assertEqual(wb[2], "no-cache")

            asset = panel_mod.resolve_pwa_asset(dist, "assets/index-abc.js")
            self.assertIsNotNone(asset)
            self.assertEqual(asset[2], "public, max-age=31536000, immutable")

            icon = panel_mod.resolve_pwa_asset(dist, "pwa-192x192.png")
            self.assertIsNotNone(icon)
            self.assertEqual(icon[1], "image/png")
            self.assertEqual(icon[2], "public, max-age=86400")

            # Traversal and invalid paths must be blocked
            self.assertIsNone(panel_mod.resolve_pwa_asset(dist, "../const.py"))
            self.assertIsNone(panel_mod.resolve_pwa_asset(dist, "/etc/passwd"))
            self.assertIsNone(panel_mod.resolve_pwa_asset(dist, "assets/../../secret"))
            self.assertIsNone(panel_mod.resolve_pwa_asset(dist, "a\x00b"))
            self.assertIsNone(panel_mod.resolve_pwa_asset(dist, ""))
            self.assertIsNone(panel_mod.resolve_pwa_asset(dist, "missing.js"))

        # Check built frontend dist contains scoped PWA outputs
        dist_dir = COMP_DIR / "frontend" / "dist"
        self.assertTrue((dist_dir / "index.html").is_file())
        self.assertTrue((dist_dir / "manifest.webmanifest").is_file())
        self.assertTrue((dist_dir / "sw.js").is_file())
        manifest_data = json.loads(
            (dist_dir / "manifest.webmanifest").read_text(encoding="utf-8")
        )
        self.assertEqual(manifest_data.get("id"), "/schichtplan-app/")
        self.assertEqual(manifest_data.get("start_url"), "/schichtplan-app/")
        self.assertEqual(manifest_data.get("scope"), "/schichtplan-app/")
        sw_text = (dist_dir / "sw.js").read_text(encoding="utf-8")
        self.assertIn("skipWaiting", sw_text)
        self.assertIn("clientsClaim", sw_text)

    def test_oauth_token_cors_proxy(self) -> None:
        import asyncio
        from types import SimpleNamespace

        aiohttp_mod = types.ModuleType("aiohttp")
        aiohttp_web = types.ModuleType("aiohttp.web")

        class _FakeHTTPException(Exception):
            def __init__(self, status: int = 400, headers=None) -> None:
                super().__init__(f"HTTP {status}")
                self.status = status
                self.headers = dict(headers or {})

        class _FakeResponse:
            def __init__(
                self, status: int = 200, text: str = "", body: bytes = b"", headers=None
            ) -> None:
                self.status = status
                self.text = text
                self.body = body
                self.headers = dict(headers or {})

        aiohttp_web.Response = _FakeResponse
        aiohttp_web.HTTPException = _FakeHTTPException
        aiohttp_web.Request = object
        aiohttp_web.StreamResponse = object
        aiohttp_web.HTTPFound = Exception
        aiohttp_mod.web = aiohttp_web

        ha_mod = types.ModuleType("homeassistant")
        ha_components = types.ModuleType("homeassistant.components")
        ha_frontend = types.ModuleType("homeassistant.components.frontend")
        ha_panel_custom = types.ModuleType("homeassistant.components.panel_custom")
        ha_http = types.ModuleType("homeassistant.components.http")
        ha_core = types.ModuleType("homeassistant.core")

        class _FakeView:
            pass

        class _FakeStaticPathConfig:
            def __init__(self, url_path: str, path: str, cache_headers: bool = True) -> None:
                self.url_path = url_path
                self.path = path
                self.cache_headers = cache_headers

        ha_http.HomeAssistantView = _FakeView
        ha_http.StaticPathConfig = _FakeStaticPathConfig
        ha_core.HomeAssistant = object

        saved_modules = {
            name: sys.modules.get(name)
            for name in (
                "aiohttp",
                "aiohttp.web",
                "homeassistant",
                "homeassistant.components",
                "homeassistant.components.frontend",
                "homeassistant.components.panel_custom",
                "homeassistant.components.http",
                "homeassistant.core",
                "custom_components.schichtplan.panel",
            )
        }
        try:
            sys.modules["aiohttp"] = aiohttp_mod
            sys.modules["aiohttp.web"] = aiohttp_web
            sys.modules["homeassistant"] = ha_mod
            sys.modules["homeassistant.components"] = ha_components
            sys.modules["homeassistant.components.frontend"] = ha_frontend
            sys.modules["homeassistant.components.panel_custom"] = ha_panel_custom
            sys.modules["homeassistant.components.http"] = ha_http
            sys.modules["homeassistant.core"] = ha_core

            panel_spec = importlib.util.spec_from_file_location(
                "custom_components.schichtplan.panel", COMP_DIR / "panel.py"
            )
            assert panel_spec and panel_spec.loader
            panel_mod = importlib.util.module_from_spec(panel_spec)
            sys.modules["custom_components.schichtplan.panel"] = panel_mod
            panel_spec.loader.exec_module(panel_mod)
        finally:
            for name, prev in saved_modules.items():
                if prev is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = prev

        const_mod = sys.modules["custom_components.schichtplan.const"]
        self.assertEqual(const_mod.PWA_OAUTH_TOKEN_PATH, "/schichtplan-app/oauth/token")
        self.assertEqual(
            panel_mod.SchichtPlanOAuthTokenView.url, "/schichtplan-app/oauth/token"
        )
        self.assertFalse(panel_mod.SchichtPlanOAuthTokenView.requires_auth)

        calls: list[dict[str, str]] = []
        mode = {"behavior": "ok"}

        async def _fake_ha_token_handler(req):
            calls.append(dict(await req.post()))
            if mode["behavior"] == "http_exc":
                raise _FakeHTTPException(status=400)
            return _FakeResponse(status=200, text='{"access_token":"tok"}')

        class _FakeRoute:
            method = "POST"
            handler = staticmethod(_fake_ha_token_handler)

        class _FakeRouter:
            def get(self, name: str):
                return [_FakeRoute()] if name == "api:auth:token" else None

            def resources(self):
                return []

        class _FakeRequest:
            def __init__(self, origin: str | None, form: dict[str, str]) -> None:
                self.headers = {"Origin": origin} if origin is not None else {}
                self.scheme = "https"
                self.host = "ha.example.com"
                self.app = {"hass": SimpleNamespace(), "router": None}
                self.app = SimpleNamespace(router=_FakeRouter())
                self._form = form

            async def post(self):
                return self._form

        view = panel_mod.SchichtPlanOAuthTokenView()

        async def _run() -> None:
            # OPTIONS allowed origins
            for ok_origin in ("https://schichtplan.vs-net.uk", "https://vitals5.github.io"):
                preflight = await view.options(_FakeRequest(ok_origin, {}))
                self.assertEqual(preflight.status, 204)
                self.assertEqual(preflight.headers["Access-Control-Allow-Origin"], ok_origin)
                self.assertIn("Origin", preflight.headers["Vary"])

            # OPTIONS forbidden origin
            denied = await view.options(_FakeRequest("https://evil.example.com", {}))
            self.assertEqual(denied.status, 403)

            # POST client_id mismatch for official origin -> 403
            mismatch = await view.post(
                _FakeRequest(
                    "https://schichtplan.vs-net.uk",
                    {
                        "grant_type": "authorization_code",
                        "code": "abc",
                        "client_id": "https://other.example.com/",
                    },
                )
            )
            self.assertEqual(mismatch.status, 403)
            self.assertEqual(
                mismatch.headers["Access-Control-Allow-Origin"],
                "https://schichtplan.vs-net.uk",
            )

            # POST valid delegation to api:auth:token
            ok_resp = await view.post(
                _FakeRequest(
                    "https://schichtplan.vs-net.uk",
                    {
                        "grant_type": "authorization_code",
                        "code": "abc",
                        "client_id": "https://schichtplan.vs-net.uk/",
                    },
                )
            )
            self.assertEqual(ok_resp.status, 200)
            self.assertEqual(
                ok_resp.headers["Access-Control-Allow-Origin"],
                "https://schichtplan.vs-net.uk",
            )
            self.assertEqual(len(calls), 1)

            # POST revoke allowed without client_id
            rev_resp = await view.post(
                _FakeRequest(
                    "https://schichtplan.vs-net.uk",
                    {"action": "revoke", "token": "ref-1"},
                )
            )
            self.assertEqual(rev_resp.status, 200)
            self.assertEqual(
                rev_resp.headers["Access-Control-Allow-Origin"],
                "https://schichtplan.vs-net.uk",
            )

            # POST HTTPException keeps CORS headers
            mode["behavior"] = "http_exc"
            with self.assertRaises(_FakeHTTPException) as ctx:
                await view.post(
                    _FakeRequest(
                        "https://schichtplan.vs-net.uk",
                        {
                            "grant_type": "refresh_token",
                            "refresh_token": "expired",
                            "client_id": "https://schichtplan.vs-net.uk/",
                        },
                    )
                )
            self.assertEqual(
                ctx.exception.headers["Access-Control-Allow-Origin"],
                "https://schichtplan.vs-net.uk",
            )

        asyncio.run(_run())

    def test_oauth_token_view_register_skips_ha_cors(self) -> None:
        aiohttp_mod = types.ModuleType("aiohttp")
        aiohttp_web = types.ModuleType("aiohttp.web")
        aiohttp_web.Response = object
        aiohttp_web.HTTPException = Exception
        aiohttp_web.Request = object
        aiohttp_web.StreamResponse = object
        aiohttp_web.HTTPFound = Exception
        aiohttp_mod.web = aiohttp_web

        ha_mod = types.ModuleType("homeassistant")
        ha_components = types.ModuleType("homeassistant.components")
        ha_frontend = types.ModuleType("homeassistant.components.frontend")
        ha_panel_custom = types.ModuleType("homeassistant.components.panel_custom")
        ha_http = types.ModuleType("homeassistant.components.http")
        ha_helpers = types.ModuleType("homeassistant.helpers")
        ha_helpers_http = types.ModuleType("homeassistant.helpers.http")
        ha_core = types.ModuleType("homeassistant.core")

        class _FakeView:
            cors_allowed = False
            extra_urls: list[str] = []

            def register(self, hass, app, router):  # pragma: no cover - must be overridden
                raise AssertionError("Base HomeAssistantView.register must not be called")

        class _FakeStaticPathConfig:
            def __init__(self, url_path: str, path: str, cache_headers: bool = True) -> None:
                self.url_path = url_path
                self.path = path
                self.cache_headers = cache_headers

        wrapped_calls: list[str] = []

        def _fake_request_handler_factory(hass, view, handler):
            wrapped_calls.append(getattr(handler, "__name__", "unknown"))
            return handler

        ha_http.HomeAssistantView = _FakeView
        ha_http.StaticPathConfig = _FakeStaticPathConfig
        ha_helpers_http.request_handler_factory = _fake_request_handler_factory
        ha_core.HomeAssistant = object

        mod_names = (
            "aiohttp",
            "aiohttp.web",
            "homeassistant",
            "homeassistant.components",
            "homeassistant.components.frontend",
            "homeassistant.components.panel_custom",
            "homeassistant.components.http",
            "homeassistant.helpers",
            "homeassistant.helpers.http",
            "homeassistant.core",
            "custom_components.schichtplan.panel",
        )
        saved_modules = {name: sys.modules.get(name) for name in mod_names}
        try:
            sys.modules["aiohttp"] = aiohttp_mod
            sys.modules["aiohttp.web"] = aiohttp_web
            sys.modules["homeassistant"] = ha_mod
            sys.modules["homeassistant.components"] = ha_components
            sys.modules["homeassistant.components.frontend"] = ha_frontend
            sys.modules["homeassistant.components.panel_custom"] = ha_panel_custom
            sys.modules["homeassistant.components.http"] = ha_http
            sys.modules["homeassistant.helpers"] = ha_helpers
            sys.modules["homeassistant.helpers.http"] = ha_helpers_http
            sys.modules["homeassistant.core"] = ha_core

            panel_spec = importlib.util.spec_from_file_location(
                "custom_components.schichtplan.panel", COMP_DIR / "panel.py"
            )
            assert panel_spec and panel_spec.loader
            panel_mod = importlib.util.module_from_spec(panel_spec)
            sys.modules["custom_components.schichtplan.panel"] = panel_mod
            panel_spec.loader.exec_module(panel_mod)

            registered_routes: list[tuple[str, str]] = []

            class _FakeRouter:
                def add_route(self, method: str, url: str, handler):
                    registered_routes.append((method.upper(), url))
                    return {"method": method.upper(), "url": url, "handler": handler}

            def _trap_cors(_route):
                raise ValueError("PlainResource /schichtplan-app/oauth/token already has OPTIONS handler")

            fake_app = {
                "allow_all_cors": _trap_cors,
                "allow_configured_cors": _trap_cors,
            }
            routes = panel_mod.SchichtPlanOAuthTokenView().register(
                object(), fake_app, _FakeRouter()
            )
            self.assertEqual(len(routes), 2)
            self.assertEqual(
                registered_routes,
                [
                    ("POST", "/schichtplan-app/oauth/token"),
                    ("OPTIONS", "/schichtplan-app/oauth/token"),
                ],
            )
            self.assertEqual(wrapped_calls, ["post", "options"])
        finally:
            for name, prev in saved_modules.items():
                if prev is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = prev

    def test_store_calendar_removal_and_self_healing(self) -> None:
        import asyncio
        from types import SimpleNamespace

        ha_mod = types.ModuleType("homeassistant")
        ha_config_entries = types.ModuleType("homeassistant.config_entries")
        ha_core = types.ModuleType("homeassistant.core")
        ha_helpers = types.ModuleType("homeassistant.helpers")
        ha_helpers_storage = types.ModuleType("homeassistant.helpers.storage")
        ha_helpers_er = types.ModuleType("homeassistant.helpers.entity_registry")

        store_backing: dict[str, object] = {}

        class _FakeStore:
            def __init__(self, _hass, _version: int, key: str) -> None:
                self._key = key

            async def async_load(self):
                return store_backing.get(self._key)

            async def async_save(self, data) -> None:
                import copy

                store_backing[self._key] = copy.deepcopy(data)

        class _FakeEntityRegistry:
            def async_get(self, _entity_id: str):
                return None

        ha_config_entries.ConfigEntry = object
        ha_core.HomeAssistant = object
        ha_helpers_storage.Store = _FakeStore
        ha_helpers_er.async_get = lambda _hass: _FakeEntityRegistry()

        mod_names = (
            "homeassistant",
            "homeassistant.config_entries",
            "homeassistant.core",
            "homeassistant.helpers",
            "homeassistant.helpers.storage",
            "homeassistant.helpers.entity_registry",
            "custom_components.schichtplan.storage",
        )
        saved_modules = {name: sys.modules.get(name) for name in mod_names}
        try:
            sys.modules["homeassistant"] = ha_mod
            sys.modules["homeassistant.config_entries"] = ha_config_entries
            sys.modules["homeassistant.core"] = ha_core
            sys.modules["homeassistant.helpers"] = ha_helpers
            sys.modules["homeassistant.helpers.storage"] = ha_helpers_storage
            sys.modules["homeassistant.helpers.entity_registry"] = ha_helpers_er

            storage_spec = importlib.util.spec_from_file_location(
                "custom_components.schichtplan.storage", COMP_DIR / "storage.py"
            )
            assert storage_spec and storage_spec.loader
            storage_mod = importlib.util.module_from_spec(storage_spec)
            sys.modules["custom_components.schichtplan.storage"] = storage_mod
            storage_spec.loader.exec_module(storage_mod)

            states_map = {
                "calendar.viktoria": SimpleNamespace(name="Viktoria"),
                "calendar.nicole": SimpleNamespace(name="Nicole"),
                "calendar.ui_extra": SimpleNamespace(name="UI Extra"),
                "person.viktoria": SimpleNamespace(name="Viktoria Steckler"),
                "person.nicole": SimpleNamespace(name="Nicole"),
            }

            class _FakeStates:
                def get(self, entity_id: str):
                    return states_map.get(entity_id)

            class _FakeConfigEntries:
                def async_update_entry(self, entry, *, data=None, options=None):
                    changed = False
                    if data is not None and dict(data) != dict(entry.data):
                        entry.data = dict(data)
                        changed = True
                    if options is not None and dict(options) != dict(entry.options):
                        entry.options = dict(options)
                        changed = True
                    return changed

            hass = SimpleNamespace(
                states=_FakeStates(),
                config=SimpleNamespace(time_zone="Europe/Berlin"),
                config_entries=_FakeConfigEntries(),
            )
            entry = SimpleNamespace(
                data={
                    "calendars": ["calendar.viktoria", "calendar.nicole", "calendar.schichtplan"],
                    "persons": ["person.viktoria", "person.nicole"],
                },
                options={
                    "calendars": ["calendar.viktoria", "calendar.nicole"],
                    "persons": ["person.viktoria"],
                },
                runtime_data=SimpleNamespace(skip_reload_count=0),
            )

            store_backing["schichtplan.config"] = {
                "timeZone": "Europe/Berlin",
                "profiles": [{"id": "early", "name": "Früh"}],
                "persons": [
                    {
                        "id": "viktoria",
                        "name": "Viktoria Custom",
                        "initials": "VK",
                        "color": "#112233",
                        "calendarEntityId": "calendar.viktoria",
                        "personEntityId": "person.viktoria",
                        "workConfig": {"targetHoursPerWeek": 32, "hourlyWage": 24.5},
                    },
                    {
                        "id": "nicole",
                        "name": "Nicole",
                        "initials": "NI",
                        "color": "#445566",
                        "calendarEntityId": "calendar.nicole",
                        "personEntityId": "person.nicole",
                    },
                    {
                        "id": "schichtplan",
                        "name": "Schichtplan",
                        "initials": "SP",
                        "color": "#778899",
                        "calendarEntityId": "calendar.schichtplan",
                    },
                    {
                        "id": "ui_extra",
                        "name": "UI Extra",
                        "initials": "UE",
                        "color": "#059669",
                        "calendarEntityId": "calendar.ui_extra",
                    },
                ],
                "configSyncEntityId": "calendar.schichtplan",
            }

            async def _run() -> None:
                store = storage_mod.SchichtPlanStore(hass)
                await store.async_load(entry)

                # 1. async_sync_from_entry prunes ghost calendar.schichtplan, keeps real calendar.ui_extra
                synced = await store.async_sync_from_entry(entry, managed_calendar_ids=set())
                synced_cals = [p["calendarEntityId"] for p in synced["persons"]]
                self.assertNotIn("calendar.schichtplan", synced_cals)
                self.assertIn("calendar.viktoria", synced_cals)
                self.assertIn("calendar.nicole", synced_cals)
                self.assertIn("calendar.ui_extra", synced_cals)
                self.assertEqual(synced["configSyncEntityId"], "calendar.viktoria")

                # 2. async_apply_options removes deselected calendars/persons and preserves kept workConfig
                applied = await store.async_apply_options(
                    entry,
                    {
                        "calendars": ["calendar.viktoria", "calendar.nicole"],
                        "persons": ["person.viktoria"],
                        "min_setback_duration_min": 60,
                    },
                )
                applied_cals = [p["calendarEntityId"] for p in applied["persons"]]
                self.assertEqual(applied_cals, ["calendar.viktoria", "calendar.nicole"])
                viktoria = applied["persons"][0]
                self.assertEqual(viktoria["name"], "Viktoria Custom")
                self.assertEqual(viktoria["color"], "#112233")
                self.assertEqual(viktoria["workConfig"]["hourlyWage"], 24.5)
                self.assertEqual(viktoria["personEntityId"], "person.viktoria")
                nicole = applied["persons"][1]
                self.assertNotIn("personEntityId", nicole)
                self.assertEqual(applied["heating"]["minSetbackDurationMin"], 60)

                # 3. sync_entry_tracked_entities updates both entry.data & entry.options and bumps skip_reload_count
                changed = storage_mod.sync_entry_tracked_entities(
                    hass,
                    entry,
                    calendars=["calendar.viktoria", "calendar.nicole"],
                    persons=["person.viktoria"],
                )
                self.assertTrue(changed)
                self.assertEqual(
                    entry.data["calendars"], ["calendar.viktoria", "calendar.nicole"]
                )
                self.assertEqual(
                    entry.options["calendars"], ["calendar.viktoria", "calendar.nicole"]
                )
                self.assertEqual(entry.runtime_data.skip_reload_count, 1)

                # 4. async_remove_calendar removes deleted calendar and updates configSyncEntityId
                await store.async_remove_calendar("calendar.viktoria")
                self.assertEqual(
                    store.get_tracked_calendar_ids(entry), ["calendar.nicole"]
                )
                self.assertEqual(store.config["configSyncEntityId"], "calendar.nicole")

                # 5. Explicitly empty persons list does not resurrect entry.data calendars
                await store.async_remove_calendar("calendar.nicole")
                self.assertEqual(store.get_tracked_calendar_ids(entry), [])

            asyncio.run(_run())
        finally:
            for name, prev in saved_modules.items():
                if prev is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = prev


if __name__ == "__main__":
    unittest.main()
