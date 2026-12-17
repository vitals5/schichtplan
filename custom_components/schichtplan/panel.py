"""Sidebar panel registration for SchichtPlan."""

from __future__ import annotations

import contextlib
from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import (
    DEFAULT_SIDEBAR_TITLE,
    DOMAIN,
    PANEL_WEBCOMPONENT,
    STATIC_URL_PATH,
    VERSION,
)

_STATIC_REGISTERED_KEY = f"{DOMAIN}_static_registered"


async def async_register_schichtplan_panel(
    hass: HomeAssistant, sidebar_title: str = DEFAULT_SIDEBAR_TITLE
) -> None:
    """Register static frontend assets and add SchichtPlan to the HA sidebar."""
    frontend_dir = Path(__file__).resolve().parent / "frontend"

    if not hass.data.get(_STATIC_REGISTERED_KEY):
        await hass.http.async_register_static_paths(
            [
                StaticPathConfig(
                    STATIC_URL_PATH,
                    str(frontend_dir),
                    cache_headers=False,
                )
            ]
        )
        hass.data[_STATIC_REGISTERED_KEY] = True

    await panel_custom.async_register_panel(
        hass,
        webcomponent_name=PANEL_WEBCOMPONENT,
        frontend_url_path=DOMAIN,
        sidebar_title=sidebar_title or DEFAULT_SIDEBAR_TITLE,
        sidebar_icon="mdi:calendar-clock",
        module_url=f"{STATIC_URL_PATH}/schichtplan-panel.js?v={VERSION}",
        embed_iframe=False,
        require_admin=False,
        config={"version": VERSION, "static_url": STATIC_URL_PATH},
    )


def async_unregister_schichtplan_panel(hass: HomeAssistant) -> None:
    """Remove the SchichtPlan sidebar panel when the integration unloads."""
    with contextlib.suppress(Exception):
        frontend.async_remove_panel(hass, DOMAIN)
