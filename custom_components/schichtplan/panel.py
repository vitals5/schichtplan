"""Sidebar panel and same-origin standalone PWA registration for SchichtPlan."""

from __future__ import annotations

import contextlib
import mimetypes
from pathlib import Path

from aiohttp import web
from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import (
    DEFAULT_SIDEBAR_TITLE,
    DOMAIN,
    PANEL_WEBCOMPONENT,
    PWA_URL_PATH,
    STATIC_URL_PATH,
    VERSION,
)

_STATIC_REGISTERED_KEY = f"{DOMAIN}_static_registered"
_PWA_VIEWS_REGISTERED_KEY = f"{DOMAIN}_pwa_views_registered"

_MIME_TYPES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


def resolve_pwa_asset(
    dist_dir: Path, rel_path: str
) -> tuple[Path, str, str, dict[str, str]] | None:
    """Safely resolve a static asset path under `dist_dir` for the same-origin PWA."""
    if not rel_path or rel_path.startswith("/") or rel_path.startswith("\\"):
        return None
    if "\x00" in rel_path:
        return None

    base = dist_dir.resolve()
    parts = rel_path.split("/")
    if any(part in ("", ".", "..") for part in parts):
        return None

    try:
        candidate = (base / rel_path).resolve()
    except (OSError, ValueError):
        return None

    if not candidate.is_relative_to(base) or not candidate.is_file():
        return None

    suffix = candidate.suffix.lower()
    content_type = _MIME_TYPES.get(suffix)
    if content_type is None:
        guessed, _ = mimetypes.guess_type(candidate.name)
        content_type = guessed or "application/octet-stream"

    name = candidate.name
    is_mutable = (
        name in ("index.html", "sw.js", "manifest.webmanifest")
        or (name.startswith("workbox-") and name.endswith(".js"))
    )
    if is_mutable:
        cache_control = "no-cache"
    elif parts[0] == "assets":
        cache_control = "public, max-age=31536000, immutable"
    else:
        cache_control = "public, max-age=86400"

    extra_headers: dict[str, str] = {}
    if rel_path == "sw.js":
        extra_headers["Service-Worker-Allowed"] = f"{PWA_URL_PATH}/"

    return (candidate, content_type, cache_control, extra_headers)


async def _serve_pwa_file(
    hass: HomeAssistant, dist_dir: Path, rel_path: str
) -> web.Response:
    """Serve a resolved PWA asset without blocking the HA event loop."""
    resolved = resolve_pwa_asset(dist_dir, rel_path)
    if resolved is None:
        return web.Response(status=404, text="Not found")
    file_path, content_type, cache_control, extra_headers = resolved
    body = await hass.async_add_executor_job(file_path.read_bytes)
    headers = {
        "Content-Type": content_type,
        "Cache-Control": cache_control,
        **extra_headers,
    }
    return web.Response(body=body, headers=headers)


class SchichtPlanPwaRedirectView(HomeAssistantView):
    """Redirect `/schichtplan-app` to `/schichtplan-app/` preserving query params."""

    url = PWA_URL_PATH
    name = "schichtplan:pwa_redirect"
    requires_auth = False

    async def get(self, request: web.Request) -> web.StreamResponse:
        qs = f"?{request.query_string}" if request.query_string else ""
        raise web.HTTPFound(location=f"{PWA_URL_PATH}/{qs}")


class SchichtPlanPwaIndexView(HomeAssistantView):
    """Serve the standalone PWA `index.html` at `/schichtplan-app/`."""

    url = f"{PWA_URL_PATH}/"
    name = "schichtplan:pwa_index"
    requires_auth = False

    def __init__(self, dist_dir: Path) -> None:
        self._dist_dir = dist_dir

    async def get(self, request: web.Request) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        return await _serve_pwa_file(hass, self._dist_dir, "index.html")


class SchichtPlanPwaAssetView(HomeAssistantView):
    """Serve standalone PWA manifest, service worker, icons, and hashed assets."""

    url = f"{PWA_URL_PATH}/{{filename:.*}}"
    name = "schichtplan:pwa_asset"
    requires_auth = False

    def __init__(self, dist_dir: Path) -> None:
        self._dist_dir = dist_dir

    async def get(self, request: web.Request, filename: str) -> web.Response:
        hass: HomeAssistant = request.app["hass"]
        target = filename if filename else "index.html"
        return await _serve_pwa_file(hass, self._dist_dir, target)


async def async_register_schichtplan_panel(
    hass: HomeAssistant, sidebar_title: str = DEFAULT_SIDEBAR_TITLE
) -> None:
    """Register static assets, standalone PWA routes, and the HA sidebar panel."""
    frontend_dir = Path(__file__).resolve().parent / "frontend"
    dist_dir = frontend_dir / "dist"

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

    if not hass.data.get(_PWA_VIEWS_REGISTERED_KEY):
        hass.http.register_view(SchichtPlanPwaRedirectView())
        hass.http.register_view(SchichtPlanPwaIndexView(dist_dir))
        hass.http.register_view(SchichtPlanPwaAssetView(dist_dir))
        hass.data[_PWA_VIEWS_REGISTERED_KEY] = True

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
