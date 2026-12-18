package de.vitals5.schichtplan.webview

import android.webkit.JavascriptInterface

class ScrollStateBridge(
    private val onScrollTopChanged: (Boolean) -> Unit,
) {

    @JavascriptInterface
    fun onScrollPositionChanged(atTop: Boolean) {
        onScrollTopChanged(atTop)
    }

    companion object {
        const val JS_INTERFACE_NAME = "SchichtPlanNativeScroll"

        val SCROLL_MONITOR_JS = """
            (function() {
              try {
                if (window.__spNativeScrollMonitorInstalled) {
                  if (typeof window.__spEnsurePanelAttached === 'function') {
                    window.__spEnsurePanelAttached();
                  }
                  if (typeof window.__spReportNativeScroll === 'function') {
                    window.__spReportNativeScroll();
                  }
                  return;
                }
                window.__spNativeScrollMonitorInstalled = true;
                var lastAtTop = null;
                var pollTimer = null;

                function isElementAtTop(el) {
                  return !el || (el.scrollTop || 0) <= 2;
                }

                function findPanelIframe(root, depth) {
                  if (!root || depth > 8 || typeof root.querySelectorAll !== 'function') {
                    return null;
                  }
                  try {
                    var panel = root.querySelector('schichtplan-panel');
                    if (panel && panel.shadowRoot) {
                      var directFrame = panel.shadowRoot.querySelector('iframe');
                      if (directFrame) return directFrame;
                    }
                    var nodes = root.querySelectorAll('*');
                    for (var i = 0; i < nodes.length; i++) {
                      var el = nodes[i];
                      if (el.shadowRoot) {
                        var nested = findPanelIframe(el.shadowRoot, depth + 1);
                        if (nested) return nested;
                      }
                    }
                  } catch (_e) {}
                  return null;
                }

                function computeAtTop() {
                  var topWin = (window.scrollY || window.pageYOffset || 0) <= 2 &&
                    isElementAtTop(document.scrollingElement || document.documentElement);
                  if (!topWin) return false;

                  try {
                    var frame = findPanelIframe(document, 0);
                    if (frame && frame.contentWindow && frame.contentDocument) {
                      var fw = frame.contentWindow;
                      var fd = frame.contentDocument;
                      if ((fw.scrollY || 0) > 2) return false;
                      if (!isElementAtTop(fd.scrollingElement || fd.documentElement)) return false;
                      var scrolled = fd.querySelectorAll('main, .overflow-y-auto, .overflow-auto');
                      for (var i = 0; i < scrolled.length; i++) {
                        if ((scrolled[i].scrollTop || 0) > 2) return false;
                      }
                    }
                  } catch (_e) {}
                  return true;
                }

                function report() {
                  var atTop = computeAtTop();
                  if (atTop !== lastAtTop) {
                    lastAtTop = atTop;
                    if (window.$JS_INTERFACE_NAME &&
                        typeof window.$JS_INTERFACE_NAME.onScrollPositionChanged === 'function') {
                      window.$JS_INTERFACE_NAME.onScrollPositionChanged(Boolean(atTop));
                    }
                  }
                }

                function attachFrame() {
                  try {
                    var frame = findPanelIframe(document, 0);
                    if (!frame) return false;
                    if (!frame.__spScrollAttached) {
                      frame.__spScrollAttached = true;
                      var bindDoc = function() {
                        try {
                          if (frame.contentWindow) {
                            frame.contentWindow.addEventListener('scroll', report, { passive: true, capture: true });
                          }
                          if (frame.contentDocument) {
                            frame.contentDocument.addEventListener('scroll', report, { passive: true, capture: true });
                            if (!frame.contentDocument.getElementById('sp-android-standalone-style')) {
                              var styleEl = frame.contentDocument.createElement('style');
                              styleEl.id = 'sp-android-standalone-style';
                              styleEl.textContent = 'button[data-testid="ha-sidebar-toggle"], button[aria-label="Home Assistant Menü öffnen"], button[aria-label="Open Home Assistant menu"] { display: none !important; }';
                              var styleParent = frame.contentDocument.head || frame.contentDocument.documentElement;
                              if (styleParent) styleParent.appendChild(styleEl);
                            }
                          }
                        } catch (_e) {}
                        report();
                      };
                      frame.addEventListener('load', bindDoc);
                      bindDoc();
                    }
                    return true;
                  } catch (_e) {
                    return false;
                  }
                }

                function startBoundedAttachPoll() {
                  if (attachFrame()) return;
                  if (pollTimer !== null) {
                    window.clearInterval(pollTimer);
                    pollTimer = null;
                  }
                  var attempts = 0;
                  pollTimer = window.setInterval(function() {
                    attempts += 1;
                    if (attachFrame() || attempts >= 30) {
                      window.clearInterval(pollTimer);
                      pollTimer = null;
                    }
                  }, 500);
                }

                window.__spReportNativeScroll = report;
                window.__spEnsurePanelAttached = attachFrame;

                window.addEventListener('scroll', report, { passive: true, capture: true });
                document.addEventListener('scroll', report, { passive: true, capture: true });
                window.addEventListener('popstate', startBoundedAttachPoll);
                window.addEventListener('location-changed', startBoundedAttachPoll);
                window.addEventListener('touchstart', function() {
                  attachFrame();
                  report();
                }, { passive: true, capture: true });

                if (typeof MutationObserver !== 'undefined' && document.documentElement) {
                  var observer = new MutationObserver(function() {
                    attachFrame();
                    report();
                  });
                  observer.observe(document.documentElement, { childList: true, subtree: true });
                }

                startBoundedAttachPoll();
                report();
              } catch (_err) {}
            })();
        """.trimIndent()
    }
}
