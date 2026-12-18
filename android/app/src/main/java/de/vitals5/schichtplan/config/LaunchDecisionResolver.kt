package de.vitals5.schichtplan.config

enum class StartupRoute {
    SHOW_SETUP_FIRST_RUN,
    LAUNCH_COMPANION,
    LAUNCH_WEBVIEW,
    SHOW_CONNECTION_ERROR,
}

object LaunchDecisionResolver {

    fun resolve(
        hasSavedConfig: Boolean,
        defaultHaBaseUrl: String,
        config: AppConfig,
        lastRoute: LastConnectionRoute,
        isCompanionInstalled: Boolean,
    ): StartupRoute {
        val hasValidSavedUrl = AppConfig.validateHttpsBaseUrl(config.haBaseUrl) is UrlValidationResult.Valid

        if (!hasSavedConfig) {
            val hasValidDefaultUrl = AppConfig.validateHttpsBaseUrl(defaultHaBaseUrl) is UrlValidationResult.Valid
            if (!hasValidDefaultUrl) {
                return StartupRoute.SHOW_SETUP_FIRST_RUN
            }
            return if (config.launchMode == LaunchMode.COMPANION_WITH_FALLBACK && isCompanionInstalled) {
                StartupRoute.LAUNCH_COMPANION
            } else {
                StartupRoute.LAUNCH_WEBVIEW
            }
        }

        return when (lastRoute) {
            LastConnectionRoute.COMPANION -> {
                when {
                    isCompanionInstalled -> StartupRoute.LAUNCH_COMPANION
                    hasValidSavedUrl -> StartupRoute.LAUNCH_WEBVIEW
                    else -> StartupRoute.SHOW_CONNECTION_ERROR
                }
            }
            LastConnectionRoute.WEBVIEW -> {
                when {
                    hasValidSavedUrl -> StartupRoute.LAUNCH_WEBVIEW
                    config.launchMode == LaunchMode.COMPANION_WITH_FALLBACK && isCompanionInstalled -> {
                        StartupRoute.LAUNCH_COMPANION
                    }
                    else -> StartupRoute.SHOW_CONNECTION_ERROR
                }
            }
            LastConnectionRoute.NONE -> {
                when {
                    config.launchMode == LaunchMode.COMPANION_WITH_FALLBACK && isCompanionInstalled -> {
                        StartupRoute.LAUNCH_COMPANION
                    }
                    hasValidSavedUrl -> StartupRoute.LAUNCH_WEBVIEW
                    else -> StartupRoute.SHOW_CONNECTION_ERROR
                }
            }
        }
    }
}
