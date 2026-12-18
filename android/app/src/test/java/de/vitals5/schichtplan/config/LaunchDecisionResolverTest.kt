package de.vitals5.schichtplan.config

import org.junit.Assert.assertEquals
import org.junit.Test

class LaunchDecisionResolverTest {

    private fun companionConfig(url: String = "") = AppConfig(
        haBaseUrl = url,
        panelPath = "/schichtplan",
        launchMode = LaunchMode.COMPANION_WITH_FALLBACK,
    )

    private fun webViewConfig(url: String = "https://ha.example.de") = AppConfig(
        haBaseUrl = url,
        panelPath = "/schichtplan",
        launchMode = LaunchMode.WEBVIEW_ONLY,
    )

    @Test
    fun freshInstall_withoutDefaultUrl_showsFirstRunSetup() {
        assertEquals(
            StartupRoute.SHOW_SETUP_FIRST_RUN,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = false,
                defaultHaBaseUrl = "",
                config = companionConfig(),
                lastRoute = LastConnectionRoute.NONE,
                isCompanionInstalled = true,
            ),
        )
    }

    @Test
    fun freshInstall_withValidDefaultUrl_launchesDirectly() {
        assertEquals(
            StartupRoute.LAUNCH_WEBVIEW,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = false,
                defaultHaBaseUrl = "https://ha.example.de",
                config = webViewConfig("https://ha.example.de"),
                lastRoute = LastConnectionRoute.NONE,
                isCompanionInstalled = true,
            ),
        )
        assertEquals(
            StartupRoute.LAUNCH_COMPANION,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = false,
                defaultHaBaseUrl = "https://ha.example.de",
                config = companionConfig("https://ha.example.de"),
                lastRoute = LastConnectionRoute.NONE,
                isCompanionInstalled = true,
            ),
        )
        assertEquals(
            StartupRoute.LAUNCH_WEBVIEW,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = false,
                defaultHaBaseUrl = "https://ha.example.de",
                config = companionConfig("https://ha.example.de"),
                lastRoute = LastConnectionRoute.NONE,
                isCompanionInstalled = false,
            ),
        )
    }

    @Test
    fun savedConfig_remembersCompanionRouteEvenWithoutFallbackUrl() {
        assertEquals(
            StartupRoute.LAUNCH_COMPANION,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = companionConfig(""),
                lastRoute = LastConnectionRoute.COMPANION,
                isCompanionInstalled = true,
            ),
        )
    }

    @Test
    fun savedConfig_companionUninstalled_fallsBackToWebViewOrError() {
        assertEquals(
            StartupRoute.LAUNCH_WEBVIEW,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = companionConfig("https://ha.example.de"),
                lastRoute = LastConnectionRoute.COMPANION,
                isCompanionInstalled = false,
            ),
        )
        assertEquals(
            StartupRoute.SHOW_CONNECTION_ERROR,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = companionConfig(""),
                lastRoute = LastConnectionRoute.COMPANION,
                isCompanionInstalled = false,
            ),
        )
    }

    @Test
    fun savedConfig_remembersWebViewRouteEvenWhenCompanionInstalled() {
        assertEquals(
            StartupRoute.LAUNCH_WEBVIEW,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = webViewConfig("https://ha.example.de"),
                lastRoute = LastConnectionRoute.WEBVIEW,
                isCompanionInstalled = true,
            ),
        )
        assertEquals(
            StartupRoute.LAUNCH_WEBVIEW,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = companionConfig("https://ha.example.de"),
                lastRoute = LastConnectionRoute.WEBVIEW,
                isCompanionInstalled = true,
            ),
        )
    }

    @Test
    fun savedConfig_webViewInvalidUrl_recoversToCompanionOrShowsConnectionError() {
        assertEquals(
            StartupRoute.SHOW_CONNECTION_ERROR,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = webViewConfig(""),
                lastRoute = LastConnectionRoute.WEBVIEW,
                isCompanionInstalled = true,
            ),
        )
        assertEquals(
            StartupRoute.LAUNCH_COMPANION,
            LaunchDecisionResolver.resolve(
                hasSavedConfig = true,
                defaultHaBaseUrl = "",
                config = companionConfig(""),
                lastRoute = LastConnectionRoute.WEBVIEW,
                isCompanionInstalled = true,
            ),
        )
    }

    @Test
    fun lastConnectionRouteFromString_parsesSafely() {
        assertEquals(LastConnectionRoute.COMPANION, LastConnectionRoute.fromString("companion"))
        assertEquals(LastConnectionRoute.WEBVIEW, LastConnectionRoute.fromString("WEBVIEW"))
        assertEquals(LastConnectionRoute.NONE, LastConnectionRoute.fromString(null))
        assertEquals(LastConnectionRoute.NONE, LastConnectionRoute.fromString("invalid"))
    }
}
