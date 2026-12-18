package de.vitals5.schichtplan.webview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationPolicyTest {

    private val baseUrl = "https://ha.example.de"

    @Test
    fun decideNavigation_allowsSameOriginHttpsIncludingImplicitPort() {
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://ha.example.de/schichtplan",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://HA.EXAMPLE.DE:443/auth/authorize?client_id=test",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = false,
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "about:blank",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = false,
            ),
        )
    }

    @Test
    fun decideNavigation_blocksHttpAndLocalSchemes() {
        val blocked = listOf(
            "http://ha.example.de/schichtplan",
            "http://192.168.178.10:8123/schichtplan",
            "file:///android_asset/test.html",
            "javascript:alert(1)",
            "content://com.example.provider/doc",
            "data:text/html,<h1>Hi</h1>",
        )
        for (url in blocked) {
            assertEquals(
                "Expected $url to be blocked",
                NavigationDecision.BLOCK_INSECURE,
                NavigationPolicy.decideNavigation(url, baseUrl, isRedirect = false, hasUserGesture = true),
            )
        }
    }

    @Test
    fun decideNavigation_routesExternalHttpsLinksOutAndAuthFlowsIn() {
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://github.com/vitals5/schichtplan",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://sso.custom-domain.de/login",
                configuredBaseUrl = baseUrl,
                isRedirect = true,
                hasUserGesture = false,
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://myteam.cloudflareaccess.com/cdn-cgi/access/login",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://auth.example.org/realms/home/protocol/openid-connect/auth?client_id=ha",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
            ),
        )
    }

    @Test
    fun decideNavigation_routesExternalSchemes() {
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_SCHEME,
            NavigationPolicy.decideNavigation(
                targetUrl = "mailto:support@example.de",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
            ),
        )
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_SCHEME,
            NavigationPolicy.decideNavigation(
                targetUrl = "homeassistant://navigate/schichtplan",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
            ),
        )
    }

    @Test
    fun shouldSkipHistoryUrl_identifiesAuthAndBlankHops() {
        assertTrue(NavigationPolicy.shouldSkipHistoryUrl(null))
        assertTrue(NavigationPolicy.shouldSkipHistoryUrl("about:blank"))
        assertTrue(NavigationPolicy.shouldSkipHistoryUrl("https://ha.example.de/auth/authorize?response_type=code"))
        assertTrue(NavigationPolicy.shouldSkipHistoryUrl("https://ha.example.de/schichtplan?auth_callback=1&code=123"))
        assertFalse(NavigationPolicy.shouldSkipHistoryUrl("https://ha.example.de/schichtplan"))
    }

    @Test
    fun isSameOrigin_checksSchemeHostAndEffectivePort() {
        assertTrue(NavigationPolicy.isSameOrigin("https://ha.example.de/schichtplan", "https://ha.example.de"))
        assertTrue(NavigationPolicy.isSameOrigin("https://ha.example.de:443/x", "https://ha.example.de"))
        assertFalse(NavigationPolicy.isSameOrigin("https://ha.example.de:8443/x", "https://ha.example.de"))
        assertFalse(NavigationPolicy.isSameOrigin("http://ha.example.de/x", "https://ha.example.de"))
    }

    @Test
    fun decideNavigation_opensStandalonePwaLinkInExternalBrowserOnUserTap() {
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://ha.example.de/schichtplan-app/",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
                configuredPanelPath = "/schichtplan",
            ),
        )
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://ha.example.de/schichtplan-app",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
                configuredPanelPath = "/schichtplan",
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://ha.example.de/schichtplan-app/",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = true,
                configuredPanelPath = "/schichtplan-app",
            ),
        )
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            NavigationPolicy.decideNavigation(
                targetUrl = "https://ha.example.de/schichtplan-app/",
                configuredBaseUrl = baseUrl,
                isRedirect = false,
                hasUserGesture = false,
                configuredPanelPath = "/schichtplan",
            ),
        )
    }
}
