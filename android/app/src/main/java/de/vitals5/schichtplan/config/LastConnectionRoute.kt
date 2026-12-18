package de.vitals5.schichtplan.config

enum class LastConnectionRoute {
    NONE,
    COMPANION,
    WEBVIEW,
    ;

    companion object {
        fun fromString(raw: String?): LastConnectionRoute {
            return when (raw?.trim()?.uppercase()) {
                COMPANION.name -> COMPANION
                WEBVIEW.name -> WEBVIEW
                else -> NONE
            }
        }
    }
}
