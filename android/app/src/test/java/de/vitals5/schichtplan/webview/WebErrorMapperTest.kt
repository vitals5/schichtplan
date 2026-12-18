package de.vitals5.schichtplan.webview

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebErrorMapperTest {

    @Test
    fun mapNetworkError_prioritizesOfflineState() {
        val state = WebErrorMapper.mapNetworkError(
            errorCode = WebErrorMapper.ERROR_HOST_LOOKUP,
            isOffline = true,
        )
        assertTrue(state.title.contains("Internetverbindung", ignoreCase = true))
        assertTrue(state.detailCode.startsWith("OFFLINE"))
        assertFalse(state.isSslError)
    }

    @Test
    fun mapNetworkError_mapsSpecificErrorCodesInGerman() {
        val dns = WebErrorMapper.mapNetworkError(WebErrorMapper.ERROR_HOST_LOOKUP, isOffline = false)
        assertTrue(dns.title.contains("Server nicht gefunden"))
        assertTrue(dns.detailCode.contains("ERR_NAME_NOT_RESOLVED"))

        val timeout = WebErrorMapper.mapNetworkError(WebErrorMapper.ERROR_TIMEOUT, isOffline = false)
        assertTrue(timeout.title.contains("Zeitüberschreitung"))

        val ssl = WebErrorMapper.mapNetworkError(WebErrorMapper.ERROR_FAILED_SSL_HANDSHAKE, isOffline = false)
        assertTrue(ssl.isSslError)
    }

    @Test
    fun mapHttpError_maps404And5xx() {
        val notFound = WebErrorMapper.mapHttpError(404)
        assertTrue(notFound.title.contains("404"))
        assertTrue(notFound.message.contains("SchichtPlan"))

        val gateway = WebErrorMapper.mapHttpError(502)
        assertTrue(gateway.title.contains("502"))
    }

    @Test
    fun mapSslError_flagsSslErrorsAndExplainsReason() {
        val expired = WebErrorMapper.mapSslError(WebErrorMapper.SSL_EXPIRED)
        assertTrue(expired.isSslError)
        assertTrue(expired.message.contains("abgelaufen"))
        assertTrue(expired.detailCode == "SSL_EXPIRED")

        val mismatch = WebErrorMapper.mapSslError(WebErrorMapper.SSL_IDMISMATCH)
        assertTrue(mismatch.isSslError)
        assertTrue(mismatch.message.contains("Hostname"))

        val untrusted = WebErrorMapper.mapSslError(WebErrorMapper.SSL_UNTRUSTED)
        assertTrue(untrusted.isSslError)
        assertTrue(untrusted.message.contains("vertrauenswürdig"))
    }
}
