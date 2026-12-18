"""Constants for the SchichtPlan Home Assistant integration."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "schichtplan"
VERSION: Final = "1.11.0"

STATIC_URL_PATH: Final = "/schichtplan_static"
PWA_URL_PATH: Final = "/schichtplan-app"
PWA_OAUTH_TOKEN_PATH: Final = f"{PWA_URL_PATH}/oauth/token"
OFFICIAL_PWA_ORIGINS: Final[tuple[str, ...]] = (
    "https://schichtplan.vs-net.uk",
    "https://vitals5.github.io",
)
PANEL_WEBCOMPONENT: Final = "schichtplan-panel"

STORAGE_KEY: Final = "schichtplan.config"
STORAGE_VERSION: Final = 1

CALENDARS_STORAGE_KEY: Final = "schichtplan.calendars"
CALENDARS_STORAGE_VERSION: Final = 1

EVENT_CONFIG_UPDATED: Final = f"{DOMAIN}_config_updated"
EVENT_CALENDARS_UPDATED: Final = f"{DOMAIN}_calendars_updated"

CONFIG_SENTINEL_SUMMARY: Final = "__SCHICHTPLAN_PWA_CONFIG__"

SERVICE_CREATE_CALENDAR: Final = "create_calendar"
SERVICE_DELETE_CALENDAR: Final = "delete_calendar"

CONF_CALENDARS: Final = "calendars"
CONF_CREATE_CALENDARS: Final = "create_calendars"
CONF_PERSONS: Final = "persons"
CONF_MIN_SETBACK_MIN: Final = "min_setback_duration_min"
CONF_PREHEAT_LEAD_MIN: Final = "preheat_lead_min"
CONF_VACATION_HOURS: Final = "vacation_threshold_hours"
CONF_FORECAST_HORIZON_HOURS: Final = "forecast_horizon_hours"
CONF_REFRESH_INTERVAL_MIN: Final = "refresh_interval_min"
CONF_SHOW_SIDEBAR: Final = "show_sidebar"
CONF_SIDEBAR_TITLE: Final = "sidebar_title"

DEFAULT_MIN_SETBACK_MIN: Final = 90
DEFAULT_PREHEAT_LEAD_MIN: Final = 60
DEFAULT_VACATION_HOURS: Final = 24
DEFAULT_FORECAST_HORIZON_HOURS: Final = 72
DEFAULT_REFRESH_INTERVAL_MIN: Final = 5
DEFAULT_SHOW_SIDEBAR: Final = True
DEFAULT_SIDEBAR_TITLE: Final = "SchichtPlan"

STATUS_ANWESEND: Final = "Anwesend"
STATUS_ABWESEND: Final = "Abwesend"
STATUS_RUECKKEHR_BALD: Final = "Rueckkehr_bald"
STATUS_URLAUB_ABWESEND: Final = "Urlaub_abwesend"

PRESENCE_STATUS_OPTIONS: Final[list[str]] = [
    STATUS_ANWESEND,
    STATUS_ABWESEND,
    STATUS_RUECKKEHR_BALD,
    STATUS_URLAUB_ABWESEND,
]
