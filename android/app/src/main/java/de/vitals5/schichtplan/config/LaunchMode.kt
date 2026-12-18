package de.vitals5.schichtplan.config

enum class LaunchMode {
    COMPANION_WITH_FALLBACK,
    WEBVIEW_ONLY,
    ;

    companion object {
        fun fromString(raw: String?): LaunchMode {
            return when (raw?.trim()?.uppercase()) {
                COMPANION_WITH_FALLBACK.name -> COMPANION_WITH_FALLBACK
                else -> WEBVIEW_ONLY
            }
        }
    }
}
