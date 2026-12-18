"""Sidebar panel and same-origin standalone PWA registration for SchichtPlan."""

from __future__ import annotations

import contextlib
import mimetypes
from pathlib import Path
from typing import Any

from aiohttp import web
from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.core import HomeAssistant

from .const import (
    DEFAULT_SIDEBAR_TITLE,
    DOMAIN,
    OFFICIAL_PWA_ORIGINS,
    PANEL_WEBCOMPONENT,
    PWA_OAUTH_TOKEN_PATH,
    PWA_URL_PATH,
    STATIC_URL_PATH,
    VERSION,
)

_STATIC_REGISTERED_KEY = f"{DOMAIN}_static_registered"
_PWA_VIEWS_REGISTERED_KEY = f"{DOMAIN}_pwa_views_registered"
_PWA_REGISTERED_VIEWS_KEY = f"{DOMAIN}_pwa_registered_views"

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


def resolve_allowed_cors_origin(request: web.Request) -> str | None:
    """Return allowed CORS origin, '' if no Origin header is present, or None if denied."""
    raw = request.headers.get("Origin")
    if not raw:
        return ""
    origin = raw.strip().rstrip("/")
    if not origin:
        return ""
    if origin in OFFICIAL_PWA_ORIGINS:
        return origin
    scheme = getattr(request, "scheme", "")
    host = getattr(request, "host", "")
    if host and (origin == f"{scheme}://{host}" or origin == f"https://{host}"):
        return origin
    return None


def _apply_cors_headers(headers: dict[str, str] | Any, origin: str) -> None:
    if not origin:
        return
    headers["Access-Control-Allow-Origin"] = origin
    existing_vary = headers.get("Vary", "")
    vary_parts = [part.strip() for part in existing_vary.split(",") if part.strip()]
    if "Origin" not in vary_parts:
        vary_parts.append("Origin")
        headers["Vary"] = ", ".join(vary_parts)


def _find_ha_token_handler(app: Any) -> Any:
    """Locate Home Assistant's native POST /auth/token route handler."""
    router = getattr(app, "router", None)
    if router is None:
        return None
    named = None
    if hasattr(router, "get"):
        named = router.get("api:auth:token")
    if named is not None:
        for route in named:
            if getattr(route, "method", "").upper() == "POST":
                return route.handler
    if hasattr(router, "resources"):
        for resource in router.resources():
            if getattr(resource, "canonical", None) == "/auth/token":
                for route in resource:
                    if getattr(route, "method", "").upper() == "POST":
                        return route.handler
    return None


class SchichtPlanOAuthTokenView(HomeAssistantView):
    """Zero-config CORS proxy delegating OAuth2 token requests to HA's /auth/token."""

    url = PWA_OAUTH_TOKEN_PATH
    name = "schichtplan:pwa_oauth_token"
    requires_auth = False

    def register(
        self,
        hass: HomeAssistant,
        app: web.Application,
        router: web.UrlDispatcher,
    ) -> list[Any]:
        """Register POST & OPTIONS directly without HA's aiohttp_cors wrapper.

        This view enforces its own strict origin allowlist (`OFFICIAL_PWA_ORIGINS`
        plus same-origin) and serves its own `OPTIONS` preflight handler. Calling
        HA's `allow_cors` / `aiohttp_cors` on a resource that already defines an
        `OPTIONS` route raises `ValueError: ... already has OPTIONS handler`
        whenever `http.cors_allowed_origins` is configured.
        """
        from homeassistant.helpers.http import request_handler_factory

        extra_urls = getattr(self, "extra_urls", ()) or ()
        urls = [self.url, *extra_urls]
        routes: list[Any] = []
        for method in ("post", "options"):
            handler = getattr(self, method, None)
            if handler is None:
                continue
            wrapped = request_handler_factory(hass, self, handler)
            routes.extend(router.add_route(method, url, wrapped) for url in urls)
        return routes

    async def options(self, request: web.Request) -> web.Response:
        origin = resolve_allowed_cors_origin(request)
        if origin is None:
            return web.Response(status=403, text="Origin not allowed")
        headers: dict[str, str] = {
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "86400",
        }
        _apply_cors_headers(headers, origin)
        return web.Response(status=204, headers=headers)

    async def post(self, request: web.Request) -> web.StreamResponse:
        origin = resolve_allowed_cors_origin(request)
        if origin is None:
            return web.Response(status=403, text="Origin not allowed")

        form = await request.post()
        grant_type = str(form.get("grant_type") or "").strip()
        action = str(form.get("action") or "").strip()
        if grant_type not in ("authorization_code", "refresh_token") and action != "revoke":
            resp = web.Response(status=400, text="Unsupported OAuth request")
            _apply_cors_headers(resp.headers, origin)
            return resp

        if (
            grant_type in ("authorization_code", "refresh_token")
            and origin in OFFICIAL_PWA_ORIGINS
        ):
            client_id = str(form.get("client_id") or "").strip().rstrip("/")
            if client_id != origin:
                resp = web.Response(status=403, text="Invalid client_id for origin")
                _apply_cors_headers(resp.headers, origin)
                return resp

        handler = _find_ha_token_handler(request.app)
        if handler is None:
            resp = web.Response(status=503, text="Home Assistant token endpoint unavailable")
            _apply_cors_headers(resp.headers, origin)
            return resp

        try:
            resp = await handler(request)
        except web.HTTPException as exc:
            _apply_cors_headers(exc.headers, origin)
            raise
        _apply_cors_headers(resp.headers, origin)
        return resp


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
        registered: set[str] = hass.data.setdefault(_PWA_REGISTERED_VIEWS_KEY, set())
        views = (
            SchichtPlanOAuthTokenView(),
            SchichtPlanPwaRedirectView(),
            SchichtPlanPwaIndexView(dist_dir),
            SchichtPlanPwaAssetView(dist_dir),
        )
        for view in views:
            if view.name in registered:
                continue
            hass.http.register_view(view)
            registered.add(view.name)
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
