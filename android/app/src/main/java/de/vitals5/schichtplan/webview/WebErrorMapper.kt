package de.vitals5.schichtplan.webview

data class WebErrorUiState(
    val title: String,
    val message: String,
    val detailCode: String,
    val isSslError: Boolean = false,
)

object WebErrorMapper {
    // Public Android WebViewClient error code constants
    const val ERROR_AUTHENTICATION = -4
    const val ERROR_BAD_URL = -12
    const val ERROR_CONNECT = -6
    const val ERROR_FAILED_SSL_HANDSHAKE = -11
    const val ERROR_FILE_NOT_FOUND = -14
    const val ERROR_HOST_LOOKUP = -2
    const val ERROR_IO = -7
    const val ERROR_PROXY_AUTHENTICATION = -5
    const val ERROR_REDIRECT_LOOP = -9
    const val ERROR_TIMEOUT = -8
    const val ERROR_TOO_MANY_REQUESTS = -15
    const val ERROR_UNKNOWN = -1
    const val ERROR_UNSUPPORTED_SCHEME = -10

    // Public Android SslError primaryError constants
    const val SSL_NOTYETVALID = 0
    const val SSL_EXPIRED = 1
    const val SSL_IDMISMATCH = 2
    const val SSL_UNTRUSTED = 3
    const val SSL_DATE_INVALID = 4
    const val SSL_INVALID = 5

    fun mapNetworkError(
        errorCode: Int,
        isOffline: Boolean,
        description: String? = null,
    ): WebErrorUiState {
        if (isOffline) {
            return WebErrorUiState(
                title = "Keine Internetverbindung",
                message = "Dein Gerät ist aktuell offline. Bitte prüfe WLAN oder mobile Daten und versuche es erneut.",
                detailCode = "OFFLINE ($errorCode)",
            )
        }

        return when (errorCode) {
            ERROR_HOST_LOOKUP -> WebErrorUiState(
                title = "Server nicht gefunden",
                message = "Der Home-Assistant-Hostname konnte per DNS nicht aufgelöst werden. Prüfe deine Verbindung oder die konfigurierte URL.",
                detailCode = "ERR_NAME_NOT_RESOLVED ($errorCode)",
            )
            ERROR_CONNECT, ERROR_IO -> WebErrorUiState(
                title = "Verbindung fehlgeschlagen",
                message = "Der Home-Assistant-Server ist derzeit nicht erreichbar oder lehnt die Verbindung ab.",
                detailCode = "ERR_CONNECTION_FAILED ($errorCode)",
            )
            ERROR_TIMEOUT -> WebErrorUiState(
                title = "Zeitüberschreitung",
                message = "Home Assistant hat nicht rechtzeitig geantwortet. Prüfe bitte, ob der Server läuft und erreichbar ist.",
                detailCode = "ERR_TIMED_OUT ($errorCode)",
            )
            ERROR_FAILED_SSL_HANDSHAKE -> WebErrorUiState(
                title = "TLS-/SSL-Handshake fehlgeschlagen",
                message = "Es konnte keine sichere HTTPS-Verbindung hergestellt werden. Prüfe das Zertifikat deines Reverse Proxys oder Tunnels.",
                detailCode = "ERR_SSL_PROTOCOL_ERROR ($errorCode)",
                isSslError = true,
            )
            ERROR_BAD_URL, ERROR_UNSUPPORTED_SCHEME -> WebErrorUiState(
                title = "Ungültige Ziel-URL",
                message = "Die konfigurierte Home-Assistant-URL ist ungültig. Bitte prüfe die Angaben in den Einstellungen.",
                detailCode = "ERR_INVALID_URL ($errorCode)",
            )
            ERROR_REDIRECT_LOOP -> WebErrorUiState(
                title = "Zu viele Weiterleitungen",
                message = "Bei der Anmeldung oder Proxy-Weiterleitung ist eine Endlosschleife aufgetreten.",
                detailCode = "ERR_TOO_MANY_REDIRECTS ($errorCode)",
            )
            else -> {
                val safeDesc = description?.takeIf { it.isNotBlank() }
                WebErrorUiState(
                    title = "Seite konnte nicht geladen werden",
                    message = safeDesc
                        ?: "Beim Laden des SchichtPlan-Panels ist ein unerwarteter Netzwerkfehler aufgetreten.",
                    detailCode = "WEB_ERROR ($errorCode)",
                )
            }
        }
    }

    fun mapHttpError(statusCode: Int, reasonPhrase: String? = null): WebErrorUiState {
        return when (statusCode) {
            404 -> WebErrorUiState(
                title = "Subpanel nicht gefunden (404)",
                message = "Der konfigurierte Panel-Pfad wurde auf diesem Home-Assistant-Server nicht gefunden. Prüfe, ob die SchichtPlan-Integration aktiv ist.",
                detailCode = "HTTP 404",
            )
            502, 503, 504 -> WebErrorUiState(
                title = "Home Assistant nicht erreichbar ($statusCode)",
                message = "Der Proxy oder Tunnel hat geantwortet, aber Home Assistant startet möglicherweise noch oder ist vorübergehend nicht erreichbar.",
                detailCode = "HTTP $statusCode",
            )
            else -> {
                val suffix = reasonPhrase?.takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
                WebErrorUiState(
                    title = "Serverfehler (HTTP $statusCode)",
                    message = "Home Assistant hat die Anfrage mit HTTP $statusCode$suffix abgewiesen.",
                    detailCode = "HTTP $statusCode",
                )
            }
        }
    }

    fun mapSslError(primaryError: Int): WebErrorUiState {
        val (message, code) = when (primaryError) {
            SSL_EXPIRED -> "Das SSL-/TLS-Zertifikat des Servers ist abgelaufen. Aus Sicherheitsgründen wurde die Verbindung abgebrochen." to "SSL_EXPIRED"
            SSL_IDMISMATCH -> "Der Hostname des Zertifikats stimmt nicht mit der Home-Assistant-URL überein. Aus Sicherheitsgründen wurde die Verbindung abgebrochen." to "SSL_IDMISMATCH"
            SSL_UNTRUSTED -> "Die Zertifizierungsstelle (CA) des Servers ist nicht vertrauenswürdig. Aus Sicherheitsgründen wurde die Verbindung abgebrochen." to "SSL_UNTRUSTED"
            SSL_NOTYETVALID -> "Das SSL-/TLS-Zertifikat ist noch nicht gültig (Systemzeit oder Zertifikat prüfen). Verbindung abgebrochen." to "SSL_NOTYETVALID"
            SSL_DATE_INVALID -> "Das Datum des SSL-/TLS-Zertifikats ist ungültig. Bitte Geräteuhrzeit und Serverzertifikat prüfen." to "SSL_DATE_INVALID"
            else -> "Das SSL-/TLS-Zertifikat des Servers ist ungültig. Aus Sicherheitsgründen wurde die Verbindung abgebrochen." to "SSL_INVALID ($primaryError)"
        }
        return WebErrorUiState(
            title = "Sicherheitszertifikat ungültig",
            message = message,
            detailCode = code,
            isSslError = true,
        )
    }
}
