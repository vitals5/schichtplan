package de.vitals5.schichtplan.webview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ScrollStateBridgeTest {

    @Test
    fun onScrollPositionChanged_forwardsBooleanState() {
        val reported = mutableListOf<Boolean>()
        val bridge = ScrollStateBridge { atTop -> reported.add(atTop) }

        bridge.onScrollPositionChanged(false)
        bridge.onScrollPositionChanged(true)

        assertEquals(listOf(false, true), reported)
    }

    @Test
    fun scrollMonitorJs_includesShadowDomTraversalAndBridgeCalls() {
        val js = ScrollStateBridge.SCROLL_MONITOR_JS
        assertTrue(js.contains("findPanelIframe"))
        assertTrue(js.contains("el.shadowRoot"))
        assertTrue(js.contains("schichtplan-panel"))
        assertTrue(js.contains("location-changed"))
        assertTrue(js.contains("window.${ScrollStateBridge.JS_INTERFACE_NAME}"))
        assertTrue(js.contains("onScrollPositionChanged"))
        assertTrue(js.contains("sp-android-standalone-style"))
        assertTrue(js.contains("ha-sidebar-toggle"))
        assertTrue(js.contains("Home Assistant Menü öffnen"))
        assertTrue(js.contains("Open Home Assistant menu"))
    }
}
