package de.vitals5.schichtplan.config

enum class LaunchMode {
    COMPANION_WITH_FALLBACK,
    WEBVIEW_ONLY,
    ;

    companion object {
        fun fromString(raw: String?): LaunchMode {
            return when (raw?.trim()?.uppercase()) {
                WEBVIEW_ONLY.name -> WEBVIEW_ONLY
                else -> COMPANION_WITH_FALLBACK
            }
        }
    }
}
