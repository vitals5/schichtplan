package de.vitals5.schichtplan.config

import android.annotation.SuppressLint
import android.content.Context
import de.vitals5.schichtplan.BuildConfig

class ConfigRepository(context: Context) {

    private val prefs = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE,
    )

    fun hasSavedConfig(): Boolean = prefs.getBoolean(KEY_SETUP_COMPLETED, false)

    fun loadLastSuccessfulRoute(): LastConnectionRoute {
        return LastConnectionRoute.fromString(prefs.getString(KEY_LAST_CONNECTION_ROUTE, null))
    }

    fun load(): AppConfig {
        val defaultBaseUrl = AppConfig.normalizeBaseUrl(BuildConfig.DEFAULT_HA_BASE_URL)
        val defaultPath = AppConfig.normalizePanelPath(BuildConfig.DEFAULT_PANEL_PATH)
        val defaultMode = LaunchMode.fromString(BuildConfig.DEFAULT_LAUNCH_MODE)

        if (!hasSavedConfig()) {
            return AppConfig(
                haBaseUrl = defaultBaseUrl,
                panelPath = defaultPath,
                launchMode = defaultMode,
                companionServerName = "",
            )
        }

        val storedUrl = prefs.getString(KEY_HA_BASE_URL, defaultBaseUrl).orEmpty()
        val storedPath = prefs.getString(KEY_PANEL_PATH, defaultPath).orEmpty()
        val storedMode = prefs.getString(KEY_LAUNCH_MODE, defaultMode.name)
        val storedServer = prefs.getString(KEY_COMPANION_SERVER_NAME, "").orEmpty()

        return AppConfig(
            haBaseUrl = AppConfig.normalizeBaseUrl(storedUrl),
            panelPath = AppConfig.normalizePanelPath(storedPath),
            launchMode = LaunchMode.fromString(storedMode),
            companionServerName = storedServer.trim(),
        )
    }

    // Synchronous commit ensures saved route survives immediate task handoff / finishAndRemoveTask().
    @SuppressLint("ApplySharedPref")
    fun save(config: AppConfig, lastRoute: LastConnectionRoute? = null) {
        val normalizedUrl = if (config.haBaseUrl.isBlank()) {
            ""
        } else {
            when (val validation = AppConfig.validateHttpsBaseUrl(config.haBaseUrl)) {
                is UrlValidationResult.Valid -> validation.normalizedUrl
                is UrlValidationResult.Invalid -> AppConfig.normalizeBaseUrl(config.haBaseUrl)
            }
        }
        val normalizedPath = AppConfig.normalizePanelPath(config.panelPath)

        prefs.edit().apply {
            putString(KEY_HA_BASE_URL, normalizedUrl)
            putString(KEY_PANEL_PATH, normalizedPath)
            putString(KEY_LAUNCH_MODE, config.launchMode.name)
            putString(KEY_COMPANION_SERVER_NAME, config.companionServerName.trim())
            putBoolean(KEY_SETUP_COMPLETED, true)
            if (lastRoute != null) {
                putString(KEY_LAST_CONNECTION_ROUTE, lastRoute.name)
            }
        }.commit()
    }

    // Synchronous commit ensures last working route is persisted before launching external app.
    @SuppressLint("ApplySharedPref")
    fun recordLastSuccessfulRoute(route: LastConnectionRoute) {
        if (loadLastSuccessfulRoute() == route) return
        prefs.edit()
            .putString(KEY_LAST_CONNECTION_ROUTE, route.name)
            .commit()
    }

    fun resolveStartupRoute(isCompanionInstalled: Boolean): StartupRoute {
        return LaunchDecisionResolver.resolve(
            hasSavedConfig = hasSavedConfig(),
            defaultHaBaseUrl = BuildConfig.DEFAULT_HA_BASE_URL,
            config = load(),
            lastRoute = loadLastSuccessfulRoute(),
            isCompanionInstalled = isCompanionInstalled,
        )
    }

    fun hasShownQuickMenuHint(): Boolean = prefs.getBoolean(KEY_QUICK_MENU_HINT_SHOWN, false)

    fun markQuickMenuHintShown() {
        prefs.edit().putBoolean(KEY_QUICK_MENU_HINT_SHOWN, true).apply()
    }

    companion object {
        private const val PREFS_NAME = "schichtplan_app_prefs"
        private const val KEY_HA_BASE_URL = "ha_base_url"
        private const val KEY_PANEL_PATH = "panel_path"
        private const val KEY_LAUNCH_MODE = "launch_mode"
        private const val KEY_COMPANION_SERVER_NAME = "companion_server_name"
        private const val KEY_LAST_CONNECTION_ROUTE = "last_connection_route"
        private const val KEY_SETUP_COMPLETED = "setup_completed"
        private const val KEY_QUICK_MENU_HINT_SHOWN = "quick_menu_hint_shown"
    }
}
