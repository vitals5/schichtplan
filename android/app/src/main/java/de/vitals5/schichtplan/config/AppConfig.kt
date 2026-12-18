package de.vitals5.schichtplan.config

import java.net.URI
import java.net.URISyntaxException
import java.net.URLEncoder

enum class UrlValidationError {
    EMPTY,
    NOT_HTTPS,
    INVALID_FORMAT,
    MISSING_HOST,
}

sealed class UrlValidationResult {
    data class Valid(val normalizedUrl: String) : UrlValidationResult()
    data class Invalid(val reason: UrlValidationError) : UrlValidationResult()
}

data class AppConfig(
    val haBaseUrl: String,
    val panelPath: String,
    val launchMode: LaunchMode,
    val companionServerName: String = "",
) {
    fun buildSubpanelUrl(): String = buildSubpanelUrl(haBaseUrl, panelPath)

    fun buildCompanionDeepLink(): String = buildCompanionDeepLink(panelPath, companionServerName)

    companion object {
        const val DEFAULT_PANEL_PATH = "/schichtplan"

        fun normalizeBaseUrl(raw: String): String {
            return raw.trim().trimEnd('/')
        }

        fun validateHttpsBaseUrl(raw: String): UrlValidationResult {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) {
                return UrlValidationResult.Invalid(UrlValidationError.EMPTY)
            }
            if (trimmed.any { it.isWhitespace() }) {
                return UrlValidationResult.Invalid(UrlValidationError.INVALID_FORMAT)
            }
            if (trimmed.startsWith("https://", ignoreCase = true)) {
                val afterScheme = trimmed.substring("https://".length)
                if (afterScheme.isEmpty() || afterScheme.startsWith("/")) {
                    return UrlValidationResult.Invalid(UrlValidationError.MISSING_HOST)
                }
            }

            val uri = try {
                URI(trimmed)
            } catch (_: URISyntaxException) {
                return UrlValidationResult.Invalid(UrlValidationError.INVALID_FORMAT)
            }

            val scheme = uri.scheme?.lowercase()
            if (scheme == null) {
                return UrlValidationResult.Invalid(UrlValidationError.NOT_HTTPS)
            }
            if (scheme != "https") {
                return UrlValidationResult.Invalid(UrlValidationError.NOT_HTTPS)
            }

            val host = uri.host?.trim()
            val authority = uri.rawAuthority?.trim()
            if (host.isNullOrEmpty() || authority.isNullOrEmpty()) {
                return UrlValidationResult.Invalid(UrlValidationError.MISSING_HOST)
            }
            if (!uri.rawUserInfo.isNullOrEmpty() || !uri.rawQuery.isNullOrEmpty() || !uri.rawFragment.isNullOrEmpty()) {
                return UrlValidationResult.Invalid(UrlValidationError.INVALID_FORMAT)
            }

            val cleanPath = uri.rawPath?.trimEnd('/') ?: ""
            val normalized = "$scheme://$authority$cleanPath"
            return UrlValidationResult.Valid(normalized)
        }

        fun normalizePanelPath(raw: String): String {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return DEFAULT_PANEL_PATH
            val strippedQuery = trimmed.substringBefore('?').substringBefore('#').trim()
            if (strippedQuery.isEmpty() || strippedQuery == "/") return DEFAULT_PANEL_PATH
            val collapsed = strippedQuery.replace(Regex("/+"), "/")
            val withLeadingSlash = if (collapsed.startsWith("/")) collapsed else "/$collapsed"
            return if (withLeadingSlash.length > 1) {
                withLeadingSlash.trimEnd('/')
            } else {
                DEFAULT_PANEL_PATH
            }
        }

        fun buildSubpanelUrl(baseUrl: String, panelPath: String): String {
            val cleanBase = normalizeBaseUrl(baseUrl)
            val cleanPath = normalizePanelPath(panelPath)
            return "$cleanBase$cleanPath"
        }

        fun buildCompanionDeepLink(panelPath: String, serverName: String = ""): String {
            val slug = normalizePanelPath(panelPath).removePrefix("/")
            val base = "homeassistant://navigate/$slug"
            val trimmedServer = serverName.trim()
            if (trimmedServer.isEmpty()) return base
            val encodedServer = URLEncoder.encode(trimmedServer, "UTF-8").replace("+", "%20")
            return "$base?server=$encodedServer"
        }
    }
}
