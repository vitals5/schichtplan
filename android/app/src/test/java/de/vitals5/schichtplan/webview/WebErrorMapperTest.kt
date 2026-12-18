package de.vitals5.schichtplan.webview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebErrorMapperTest {

    @Test
    fun classifyNetworkError_prioritizesOfflineState() {
        val desc = WebErrorMapper.classifyNetworkError(
            errorCode = WebErrorMapper.ERROR_HOST_LOOKUP,
            isOffline = true,
        )
        assertEquals(WebErrorKind.OFFLINE, desc.kind)
        assertTrue(desc.detailCode.startsWith("OFFLINE"))
        assertFalse(desc.isSslError)
    }

    @Test
    fun classifyNetworkError_mapsSpecificErrorCodes() {
        val dns = WebErrorMapper.classifyNetworkError(WebErrorMapper.ERROR_HOST_LOOKUP, isOffline = false)
        assertEquals(WebErrorKind.HOST_LOOKUP, dns.kind)
        assertTrue(dns.detailCode.contains("ERR_NAME_NOT_RESOLVED"))

        val timeout = WebErrorMapper.classifyNetworkError(WebErrorMapper.ERROR_TIMEOUT, isOffline = false)
        assertEquals(WebErrorKind.TIMEOUT, timeout.kind)

        val ssl = WebErrorMapper.classifyNetworkError(WebErrorMapper.ERROR_FAILED_SSL_HANDSHAKE, isOffline = false)
        assertEquals(WebErrorKind.SSL_HANDSHAKE, ssl.kind)
        assertTrue(ssl.isSslError)

        val generic = WebErrorMapper.classifyNetworkError(
            errorCode = WebErrorMapper.ERROR_UNKNOWN,
            isOffline = false,
            description = "net::ERR_FAILED",
        )
        assertEquals(WebErrorKind.GENERIC_NETWORK, generic.kind)
        assertEquals("net::ERR_FAILED", generic.detailText)
    }

    @Test
    fun classifyHttpError_maps404GatewayAndOther() {
        val notFound = WebErrorMapper.classifyHttpError(404)
        assertEquals(WebErrorKind.HTTP_404, notFound.kind)
        assertEquals(404, notFound.statusCode)
        assertEquals("HTTP 404", notFound.detailCode)

        val gateway = WebErrorMapper.classifyHttpError(502)
        assertEquals(WebErrorKind.HTTP_GATEWAY, gateway.kind)
        assertEquals(502, gateway.statusCode)
        assertEquals("HTTP 502", gateway.detailCode)

        val other = WebErrorMapper.classifyHttpError(500, "Internal Server Error")
        assertEquals(WebErrorKind.HTTP_OTHER, other.kind)
        assertEquals(500, other.statusCode)
        assertEquals("Internal Server Error", other.detailText)
    }

    @Test
    fun classifySslError_flagsSslErrorsAndSetsKind() {
        val expired = WebErrorMapper.classifySslError(WebErrorMapper.SSL_EXPIRED)
        assertEquals(WebErrorKind.SSL_EXPIRED, expired.kind)
        assertTrue(expired.isSslError)
        assertEquals("SSL_EXPIRED", expired.detailCode)

        val mismatch = WebErrorMapper.classifySslError(WebErrorMapper.SSL_IDMISMATCH)
        assertEquals(WebErrorKind.SSL_IDMISMATCH, mismatch.kind)
        assertTrue(mismatch.isSslError)

        val untrusted = WebErrorMapper.classifySslError(WebErrorMapper.SSL_UNTRUSTED)
        assertEquals(WebErrorKind.SSL_UNTRUSTED, untrusted.kind)
        assertTrue(untrusted.isSslError)

        val unknown = WebErrorMapper.classifySslError(99)
        assertEquals(WebErrorKind.SSL_INVALID, unknown.kind)
        assertTrue(unknown.isSslError)
        assertTrue(unknown.detailCode.contains("99"))
    }
}
