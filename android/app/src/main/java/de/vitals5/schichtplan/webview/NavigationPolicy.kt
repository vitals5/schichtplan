package de.vitals5.schichtplan.webview

import java.net.URI
import java.net.URISyntaxException

enum class NavigationDecision {
    ALLOW_IN_WEBVIEW,
    OPEN_EXTERNAL_BROWSER,
    OPEN_EXTERNAL_SCHEME,
    BLOCK_INSECURE,
}

object NavigationPolicy {

    private val BLOCKED_SCHEMES = setOf("file", "content", "javascript", "data", "http")
    private val EXTERNAL_DIRECT_SCHEMES = setOf("mailto", "tel", "sms", "homeassistant")
    private val KNOWN_AUTH_HOST_SUFFIXES = listOf(
        "cloudflareaccess.com",
        "auth0.com",
        "login.microsoftonline.com",
        "accounts.google.com",
        "okta.com",
        "oktapreview.com",
        "onelogin.com",
        "appleid.apple.com",
        "duosecurity.com",
    )
    private val AUTH_PATH_SEGMENTS = listOf(
        "/auth/",
        "/oauth",
        "/authorize",
        "/openid",
        "/oidc",
        "/saml",
        "/sso",
        "/cdn-cgi/access",
        "/realms/",
        "/login/oauth",
    )
    private val AUTH_QUERY_MARKERS = listOf(
        "client_id=",
        "redirect_uri=",
        "response_type=code",
        "samlrequest=",
    )

    fun decideNavigation(
        targetUrl: String,
        configuredBaseUrl: String,
        isRedirect: Boolean,
        hasUserGesture: Boolean,
        configuredPanelPath: String = "/schichtplan",
    ): NavigationDecision {
        val trimmed = targetUrl.trim()
        if (trimmed.isEmpty()) return NavigationDecision.BLOCK_INSECURE
        if (trimmed.equals("about:blank", ignoreCase = true)) {
            return NavigationDecision.ALLOW_IN_WEBVIEW
        }

        val targetUri = parseUri(trimmed) ?: return NavigationDecision.BLOCK_INSECURE
        val scheme = targetUri.scheme?.lowercase() ?: return NavigationDecision.BLOCK_INSECURE

        if (scheme == "about") return NavigationDecision.BLOCK_INSECURE
        if (scheme in BLOCKED_SCHEMES) return NavigationDecision.BLOCK_INSECURE
        if (scheme in EXTERNAL_DIRECT_SCHEMES) return NavigationDecision.OPEN_EXTERNAL_SCHEME
        if (scheme != "https") return NavigationDecision.OPEN_EXTERNAL_SCHEME

        if (isSameOriginUri(targetUri, parseUri(configuredBaseUrl))) {
            if (
                hasUserGesture &&
                isStandalonePwaPath(targetUri.rawPath) &&
                !isStandalonePwaPath(configuredPanelPath)
            ) {
                return NavigationDecision.OPEN_EXTERNAL_BROWSER
            }
            return NavigationDecision.ALLOW_IN_WEBVIEW
        }

        if (isRedirect || isAuthFlowUrl(targetUri) || (!hasUserGesture && isAuthFlowUrl(targetUri))) {
            return NavigationDecision.ALLOW_IN_WEBVIEW
        }

        return NavigationDecision.OPEN_EXTERNAL_BROWSER
    }

    fun isSameOrigin(urlA: String?, urlB: String?): Boolean {
        if (urlA.isNullOrBlank() || urlB.isNullOrBlank()) return false
        return isSameOriginUri(parseUri(urlA.trim()), parseUri(urlB.trim()))
    }

    fun isAuthFlowUrl(uri: URI): Boolean {
        val host = uri.host?.lowercase().orEmpty()
        if (KNOWN_AUTH_HOST_SUFFIXES.any { suffix -> host == suffix || host.endsWith(".$suffix") }) {
            return true
        }
        val path = uri.rawPath?.lowercase().orEmpty()
        if (AUTH_PATH_SEGMENTS.any { marker -> path.contains(marker) }) {
            return true
        }
        val query = uri.rawQuery?.lowercase().orEmpty()
        return AUTH_QUERY_MARKERS.any { marker -> query.contains(marker) }
    }

    fun shouldSkipHistoryUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return true
        val trimmed = url.trim()
        if (trimmed.equals("about:blank", ignoreCase = true)) return true
        val uri = parseUri(trimmed) ?: return false
        val path = uri.rawPath?.lowercase().orEmpty()
        val query = uri.rawQuery?.lowercase().orEmpty()
        return path.startsWith("/auth/authorize") || query.contains("auth_callback=1")
    }

    private fun isStandalonePwaPath(rawPath: String?): Boolean {
        val path = rawPath?.trim()?.lowercase().orEmpty()
        return path == "/schichtplan-app" || path.startsWith("/schichtplan-app/")
    }

    private fun isSameOriginUri(a: URI?, b: URI?): Boolean {
        if (a == null || b == null) return false
        val schemeA = a.scheme?.lowercase() ?: return false
        val schemeB = b.scheme?.lowercase() ?: return false
        val hostA = a.host?.lowercase() ?: return false
        val hostB = b.host?.lowercase() ?: return false
        if (schemeA != schemeB || hostA != hostB) return false
        return effectivePort(a) == effectivePort(b)
    }

    private fun effectivePort(uri: URI): Int {
        if (uri.port != -1) return uri.port
        return when (uri.scheme?.lowercase()) {
            "https" -> 443
            "http" -> 80
            else -> -1
        }
    }

    private fun parseUri(raw: String): URI? {
        return try {
            URI(raw)
        } catch (_: URISyntaxException) {
            null
        }
    }
}
