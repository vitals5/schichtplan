package de.vitals5.schichtplan.config

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppConfigTest {

    @Test
    fun validateHttpsBaseUrl_acceptsValidUrlsAndNormalizesTrailingSlash() {
        val plain = AppConfig.validateHttpsBaseUrl("https://ha.example.de/")
        assertEquals(UrlValidationResult.Valid("https://ha.example.de"), plain)

        val withPort = AppConfig.validateHttpsBaseUrl("  HTTPS://ha.example.de:8443/// ")
        assertEquals(UrlValidationResult.Valid("https://ha.example.de:8443"), withPort)

        val withSubpath = AppConfig.validateHttpsBaseUrl("https://proxy.example.de/ha/")
        assertEquals(UrlValidationResult.Valid("https://proxy.example.de/ha"), withSubpath)
    }

    @Test
    fun validateHttpsBaseUrl_rejectsInsecureOrMalformedUrls() {
        assertEquals(
            UrlValidationResult.Invalid(UrlValidationError.EMPTY),
            AppConfig.validateHttpsBaseUrl("   "),
        )
        assertEquals(
            UrlValidationResult.Invalid(UrlValidationError.NOT_HTTPS),
            AppConfig.validateHttpsBaseUrl("http://homeassistant.local:8123"),
        )
        assertEquals(
            UrlValidationResult.Invalid(UrlValidationError.NOT_HTTPS),
            AppConfig.validateHttpsBaseUrl("ha.example.de"),
        )
        assertEquals(
            UrlValidationResult.Invalid(UrlValidationError.MISSING_HOST),
            AppConfig.validateHttpsBaseUrl("https://"),
        )
        assertEquals(
            UrlValidationResult.Invalid(UrlValidationError.INVALID_FORMAT),
            AppConfig.validateHttpsBaseUrl("https://user:pass@ha.example.de"),
        )
        assertEquals(
            UrlValidationResult.Invalid(UrlValidationError.INVALID_FORMAT),
            AppConfig.validateHttpsBaseUrl("https://ha.example.de?foo=bar"),
        )
        assertTrue(
            AppConfig.validateHttpsBaseUrl("https://ha example.de") is UrlValidationResult.Invalid,
        )
    }

    @Test
    fun normalizePanelPath_handlesSlashesAndDefaults() {
        assertEquals("/schichtplan", AppConfig.normalizePanelPath(""))
        assertEquals("/schichtplan", AppConfig.normalizePanelPath("/"))
        assertEquals("/schichtplan", AppConfig.normalizePanelPath("schichtplan"))
        assertEquals("/schichtplan", AppConfig.normalizePanelPath("///schichtplan///"))
        assertEquals("/lovelace/0", AppConfig.normalizePanelPath("lovelace/0/?foo=1"))
    }

    @Test
    fun buildSubpanelUrl_combinesNormalizedBaseAndPath() {
        val url = AppConfig.buildSubpanelUrl("https://ha.example.de/", "schichtplan")
        assertEquals("https://ha.example.de/schichtplan", url)
    }

    @Test
    fun buildCompanionDeepLink_formatsSlugAndOptionalServer() {
        assertEquals(
            "homeassistant://navigate/schichtplan",
            AppConfig.buildCompanionDeepLink("/schichtplan"),
        )
        assertEquals(
            "homeassistant://navigate/schichtplan?server=Mein%20Zuhause",
            AppConfig.buildCompanionDeepLink("/schichtplan", "Mein Zuhause"),
        )
        assertEquals(
            "homeassistant://navigate/schichtplan?server=default",
            AppConfig.buildCompanionDeepLink("schichtplan/", " default "),
        )
    }

    @Test
    fun launchModeFromString_defaultsToWebViewOnly() {
        assertEquals(LaunchMode.COMPANION_WITH_FALLBACK, LaunchMode.fromString("companion_with_fallback"))
        assertEquals(LaunchMode.COMPANION_WITH_FALLBACK, LaunchMode.fromString("COMPANION_WITH_FALLBACK"))
        assertEquals(LaunchMode.WEBVIEW_ONLY, LaunchMode.fromString("WEBVIEW_ONLY"))
        assertEquals(LaunchMode.WEBVIEW_ONLY, LaunchMode.fromString(null))
        assertEquals(LaunchMode.WEBVIEW_ONLY, LaunchMode.fromString("unknown"))
    }
}
