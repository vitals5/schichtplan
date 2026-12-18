package de.vitals5.schichtplan.webview

import android.content.Context
import de.vitals5.schichtplan.R

enum class WebErrorKind {
    OFFLINE,
    HOST_LOOKUP,
    CONNECT,
    TIMEOUT,
    SSL_HANDSHAKE,
    INVALID_URL,
    REDIRECT_LOOP,
    GENERIC_NETWORK,
    HTTP_404,
    HTTP_GATEWAY,
    HTTP_OTHER,
    SSL_EXPIRED,
    SSL_IDMISMATCH,
    SSL_UNTRUSTED,
    SSL_NOT_YET_VALID,
    SSL_DATE_INVALID,
    SSL_INVALID,
}

data class WebErrorDescriptor(
    val kind: WebErrorKind,
    val detailCode: String,
    val isSslError: Boolean = false,
    val statusCode: Int? = null,
    val detailText: String? = null,
)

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

    fun classifyNetworkError(
        errorCode: Int,
        isOffline: Boolean,
        description: String? = null,
    ): WebErrorDescriptor {
        if (isOffline) {
            return WebErrorDescriptor(
                kind = WebErrorKind.OFFLINE,
                detailCode = "OFFLINE ($errorCode)",
            )
        }

        return when (errorCode) {
            ERROR_HOST_LOOKUP -> WebErrorDescriptor(
                kind = WebErrorKind.HOST_LOOKUP,
                detailCode = "ERR_NAME_NOT_RESOLVED ($errorCode)",
            )
            ERROR_CONNECT, ERROR_IO -> WebErrorDescriptor(
                kind = WebErrorKind.CONNECT,
                detailCode = "ERR_CONNECTION_FAILED ($errorCode)",
            )
            ERROR_TIMEOUT -> WebErrorDescriptor(
                kind = WebErrorKind.TIMEOUT,
                detailCode = "ERR_TIMED_OUT ($errorCode)",
            )
            ERROR_FAILED_SSL_HANDSHAKE -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_HANDSHAKE,
                detailCode = "ERR_SSL_PROTOCOL_ERROR ($errorCode)",
                isSslError = true,
            )
            ERROR_BAD_URL, ERROR_UNSUPPORTED_SCHEME -> WebErrorDescriptor(
                kind = WebErrorKind.INVALID_URL,
                detailCode = "ERR_INVALID_URL ($errorCode)",
            )
            ERROR_REDIRECT_LOOP -> WebErrorDescriptor(
                kind = WebErrorKind.REDIRECT_LOOP,
                detailCode = "ERR_TOO_MANY_REDIRECTS ($errorCode)",
            )
            else -> WebErrorDescriptor(
                kind = WebErrorKind.GENERIC_NETWORK,
                detailCode = "WEB_ERROR ($errorCode)",
                detailText = description?.takeIf { it.isNotBlank() },
            )
        }
    }

    fun classifyHttpError(statusCode: Int, reasonPhrase: String? = null): WebErrorDescriptor {
        return when (statusCode) {
            404 -> WebErrorDescriptor(
                kind = WebErrorKind.HTTP_404,
                detailCode = "HTTP 404",
                statusCode = 404,
            )
            502, 503, 504 -> WebErrorDescriptor(
                kind = WebErrorKind.HTTP_GATEWAY,
                detailCode = "HTTP $statusCode",
                statusCode = statusCode,
            )
            else -> WebErrorDescriptor(
                kind = WebErrorKind.HTTP_OTHER,
                detailCode = "HTTP $statusCode",
                statusCode = statusCode,
                detailText = reasonPhrase?.takeIf { it.isNotBlank() },
            )
        }
    }

    fun classifySslError(primaryError: Int): WebErrorDescriptor {
        return when (primaryError) {
            SSL_EXPIRED -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_EXPIRED,
                detailCode = "SSL_EXPIRED",
                isSslError = true,
            )
            SSL_IDMISMATCH -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_IDMISMATCH,
                detailCode = "SSL_IDMISMATCH",
                isSslError = true,
            )
            SSL_UNTRUSTED -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_UNTRUSTED,
                detailCode = "SSL_UNTRUSTED",
                isSslError = true,
            )
            SSL_NOTYETVALID -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_NOT_YET_VALID,
                detailCode = "SSL_NOTYETVALID",
                isSslError = true,
            )
            SSL_DATE_INVALID -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_DATE_INVALID,
                detailCode = "SSL_DATE_INVALID",
                isSslError = true,
            )
            else -> WebErrorDescriptor(
                kind = WebErrorKind.SSL_INVALID,
                detailCode = "SSL_INVALID ($primaryError)",
                isSslError = true,
            )
        }
    }

    fun toUiState(context: Context, descriptor: WebErrorDescriptor): WebErrorUiState {
        val status = descriptor.statusCode ?: 0
        val (title, message) = when (descriptor.kind) {
            WebErrorKind.OFFLINE ->
                context.getString(R.string.web_error_offline_title) to
                    context.getString(R.string.web_error_offline_msg)
            WebErrorKind.HOST_LOOKUP ->
                context.getString(R.string.web_error_host_lookup_title) to
                    context.getString(R.string.web_error_host_lookup_msg)
            WebErrorKind.CONNECT ->
                context.getString(R.string.web_error_connect_title) to
                    context.getString(R.string.web_error_connect_msg)
            WebErrorKind.TIMEOUT ->
                context.getString(R.string.web_error_timeout_title) to
                    context.getString(R.string.web_error_timeout_msg)
            WebErrorKind.SSL_HANDSHAKE ->
                context.getString(R.string.web_error_ssl_handshake_title) to
                    context.getString(R.string.web_error_ssl_handshake_msg)
            WebErrorKind.INVALID_URL ->
                context.getString(R.string.web_error_invalid_url_title) to
                    context.getString(R.string.web_error_invalid_url_msg)
            WebErrorKind.REDIRECT_LOOP ->
                context.getString(R.string.web_error_redirect_loop_title) to
                    context.getString(R.string.web_error_redirect_loop_msg)
            WebErrorKind.GENERIC_NETWORK -> {
                val safeDesc = descriptor.detailText?.takeIf { it.isNotBlank() }
                context.getString(R.string.web_error_generic_title) to
                    (safeDesc ?: context.getString(R.string.web_error_generic_msg))
            }
            WebErrorKind.HTTP_404 ->
                context.getString(R.string.web_error_http_404_title) to
                    context.getString(R.string.web_error_http_404_msg)
            WebErrorKind.HTTP_GATEWAY ->
                context.getString(R.string.web_error_http_gateway_title, status) to
                    context.getString(R.string.web_error_http_gateway_msg)
            WebErrorKind.HTTP_OTHER -> {
                val suffix = descriptor.detailText?.takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
                context.getString(R.string.web_error_http_other_title, status) to
                    context.getString(R.string.web_error_http_other_msg, status, suffix)
            }
            WebErrorKind.SSL_EXPIRED ->
                context.getString(R.string.web_error_ssl_title) to
                    context.getString(R.string.web_error_ssl_expired_msg)
            WebErrorKind.SSL_IDMISMATCH ->
                context.getString(R.string.web_error_ssl_title) to
                    context.getString(R.string.web_error_ssl_idmismatch_msg)
            WebErrorKind.SSL_UNTRUSTED ->
                context.getString(R.string.web_error_ssl_title) to
                    context.getString(R.string.web_error_ssl_untrusted_msg)
            WebErrorKind.SSL_NOT_YET_VALID ->
                context.getString(R.string.web_error_ssl_title) to
                    context.getString(R.string.web_error_ssl_not_yet_valid_msg)
            WebErrorKind.SSL_DATE_INVALID ->
                context.getString(R.string.web_error_ssl_title) to
                    context.getString(R.string.web_error_ssl_date_invalid_msg)
            WebErrorKind.SSL_INVALID ->
                context.getString(R.string.web_error_ssl_title) to
                    context.getString(R.string.web_error_ssl_invalid_msg)
        }
        return WebErrorUiState(
            title = title,
            message = message,
            detailCode = descriptor.detailCode,
            isSslError = descriptor.isSslError,
        )
    }

    fun mapNetworkError(
        context: Context,
        errorCode: Int,
        isOffline: Boolean,
        description: String? = null,
    ): WebErrorUiState = toUiState(context, classifyNetworkError(errorCode, isOffline, description))

    fun mapHttpError(
        context: Context,
        statusCode: Int,
        reasonPhrase: String? = null,
    ): WebErrorUiState = toUiState(context, classifyHttpError(statusCode, reasonPhrase))

    fun mapSslError(
        context: Context,
        primaryError: Int,
    ): WebErrorUiState = toUiState(context, classifySslError(primaryError))
}
