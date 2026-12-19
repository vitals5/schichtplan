class SchichtPlanPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._panel = null;
    this._narrow = false;
    this._iframe = null;
    this._initializedSrc = null;
    this._subscribers = new Set();
    this._readyResolvers = [];
    this._onResize = () => this._syncHeight();
    this._safeBottomProbe = null;
    this._heightTimers = [];
    this._rootObserver = null;
    this._parentResizeObserver = null;
    this._installBridge();
  }

  _installBridge() {
    const self = this;
    window.__SCHICHTPLAN_PANEL_BRIDGE__ = {
      isReady() {
        return Boolean(self._hass);
      },
      waitForHass() {
        if (self._hass) {
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          self._readyResolvers.push(resolve);
        });
      },
      getConfig() {
        return self._hass ? self._hass.config || null : null;
      },
      getStates() {
        if (!self._hass || !self._hass.states) {
          return [];
        }
        return Object.values(self._hass.states);
      },
      callApi(method, path, parameters) {
        if (!self._hass) {
          return Promise.reject(new Error("Home Assistant Frontend noch nicht bereit."));
        }
        return self._hass.callApi(method, path, parameters);
      },
      callWS(msg) {
        if (!self._hass) {
          return Promise.reject(new Error("Home Assistant WebSocket noch nicht bereit."));
        }
        if (typeof self._hass.callWS === "function") {
          return self._hass.callWS(msg);
        }
        if (self._hass.connection && typeof self._hass.connection.sendMessagePromise === "function") {
          return self._hass.connection.sendMessagePromise(msg);
        }
        return Promise.reject(new Error("Kein Home Assistant WebSocket-Transport verfügbar."));
      },
      callService(domain, service, serviceData, target) {
        if (!self._hass) {
          return Promise.reject(new Error("Home Assistant Service-API noch nicht bereit."));
        }
        return self._hass.callService(domain, service, serviceData, target);
      },
      getDarkMode() {
        return Boolean(self._hass && self._hass.themes && self._hass.themes.darkMode);
      },
      getLanguage() {
        return (
          (self._hass && (self._hass.language || (self._hass.locale && self._hass.locale.language))) ||
          null
        );
      },
      isNarrow() {
        return Boolean(self._narrow);
      },
      toggleSidebar() {
        self.dispatchEvent(
          new CustomEvent("hass-toggle-menu", {
            bubbles: true,
            composed: true,
          })
        );
      },
      subscribe(cb) {
        self._subscribers.add(cb);
        try {
          cb({
            ready: Boolean(self._hass),
            darkMode: Boolean(self._hass && self._hass.themes && self._hass.themes.darkMode),
            narrow: Boolean(self._narrow),
            language:
              (self._hass && (self._hass.language || (self._hass.locale && self._hass.locale.language))) ||
              null,
            externalUrl:
              (self._hass && self._hass.config && self._hass.config.external_url) || null,
          });
        } catch (_err) {
          // ignore subscriber init errors
        }
        return () => {
          self._subscribers.delete(cb);
        };
      },
      async subscribeEvents(eventType, callback) {
        if (!self._hass) {
          await this.waitForHass();
        }
        const conn = self._hass && self._hass.connection;
        if (!conn || typeof conn.subscribeEvents !== "function") {
          return () => {};
        }
        const unsub = await conn.subscribeEvents(callback, eventType);
        return () => {
          try {
            if (typeof unsub === "function") unsub();
          } catch (_err) {
            // ignore unsubscribe errors
          }
        };
      },
    };
  }

  _notifySubscribers() {
    const snapshot = {
      ready: Boolean(this._hass),
      darkMode: Boolean(this._hass && this._hass.themes && this._hass.themes.darkMode),
      narrow: Boolean(this._narrow),
      language:
        (this._hass && (this._hass.language || (this._hass.locale && this._hass.locale.language))) ||
        null,
      externalUrl:
        (this._hass && this._hass.config && this._hass.config.external_url) || null,
    };
    for (const cb of this._subscribers) {
      try {
        cb(snapshot);
      } catch (_err) {
        // ignore subscriber errors
      }
    }
  }

  get hass() {
    return this._hass;
  }

  set hass(hass) {
    const wasReady = Boolean(this._hass);
    this._hass = hass;
    if (!wasReady && hass) {
      while (this._readyResolvers.length > 0) {
        const resolve = this._readyResolvers.shift();
        if (resolve) resolve();
      }
    }
    this._notifySubscribers();
  }

  get narrow() {
    return this._narrow;
  }

  set narrow(narrow) {
    this._narrow = Boolean(narrow);
    this._notifySubscribers();
  }

  get panel() {
    return this._panel;
  }

  set panel(panel) {
    this._panel = panel;
    this._ensureMounted();
  }

  connectedCallback() {
    this._installBridge();
    this._ensureMounted();
    window.addEventListener("resize", this._onResize);
    window.addEventListener("orientationchange", this._onResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", this._onResize);
      window.visualViewport.addEventListener("scroll", this._onResize);
    }
    if (typeof MutationObserver !== "undefined" && document.documentElement) {
      if (this._rootObserver) {
        this._rootObserver.disconnect();
      }
      this._rootObserver = new MutationObserver(() => this._syncHeight());
      this._rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["style", "class"],
      });
    }
    if (typeof ResizeObserver !== "undefined" && this.parentElement) {
      if (this._parentResizeObserver) {
        this._parentResizeObserver.disconnect();
      }
      this._parentResizeObserver = new ResizeObserver(() => this._syncHeight());
      this._parentResizeObserver.observe(this.parentElement);
    }
    this._syncHeight();
    requestAnimationFrame(() => this._syncHeight());
    this._clearHeightTimers();
    this._heightTimers.push(
      window.setTimeout(() => this._syncHeight(), 120),
      window.setTimeout(() => this._syncHeight(), 450)
    );
  }

  disconnectedCallback() {
    window.removeEventListener("resize", this._onResize);
    window.removeEventListener("orientationchange", this._onResize);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener("resize", this._onResize);
      window.visualViewport.removeEventListener("scroll", this._onResize);
    }
    if (this._rootObserver) {
      this._rootObserver.disconnect();
      this._rootObserver = null;
    }
    if (this._parentResizeObserver) {
      this._parentResizeObserver.disconnect();
      this._parentResizeObserver = null;
    }
    this._clearHeightTimers();
  }

  _clearHeightTimers() {
    while (this._heightTimers.length > 0) {
      const id = this._heightTimers.pop();
      if (id) window.clearTimeout(id);
    }
  }

  _parsePx(raw) {
    const val = Math.round(parseFloat(String(raw || "").trim()));
    return Number.isFinite(val) && val > 0 ? val : 0;
  }

  _measureSafeAreaBottom(top) {
    const probeBottom = this._safeBottomProbe
      ? Math.round(this._safeBottomProbe.getBoundingClientRect().height)
      : 0;

    let rootVarBottom = 0;
    if (document.documentElement) {
      const rootStyle = getComputedStyle(document.documentElement);
      rootVarBottom = Math.max(
        this._parsePx(rootStyle.getPropertyValue("--safe-area-inset-bottom")),
        this._parsePx(rootStyle.getPropertyValue("--app-safe-area-inset-bottom"))
      );
    }

    const hostStyle = getComputedStyle(this);
    const hostVarBottom = Math.max(
      this._parsePx(hostStyle.getPropertyValue("--safe-area-inset-bottom")),
      this._parsePx(hostStyle.getPropertyValue("--app-safe-area-inset-bottom"))
    );

    let ancestorPadBottom = 0;
    let cursor = this;
    for (let i = 0; i < 3; i += 1) {
      let next = cursor.parentElement;
      if (!next) {
        const root = cursor.getRootNode ? cursor.getRootNode() : null;
        if (root && root.host instanceof HTMLElement) {
          next = root.host;
        }
      }
      if (!next) break;
      if (next instanceof HTMLElement) {
        const pad = Math.round(parseFloat(getComputedStyle(next).paddingBottom) || 0);
        if (Number.isFinite(pad) && pad > ancestorPadBottom) {
          ancestorPadBottom = pad;
        }
      }
      cursor = next;
    }

    const detected = Math.max(probeBottom, rootVarBottom, hostVarBottom, ancestorPadBottom);
    const ua = navigator.userAgent || "";
    if (
      detected === 0 &&
      top >= 20 &&
      /Android/i.test(ua) &&
      (/Home Assistant/i.test(ua) || Boolean(window.externalApp))
    ) {
      return 48;
    }
    return detected;
  }

  _syncHeight() {
    if (!this.isConnected) return;
    const top = Math.max(0, Math.round(this.getBoundingClientRect().top));
    const viewportH = window.visualViewport
      ? Math.round(window.visualViewport.height)
      : window.innerHeight;
    const keyboardOpen = Boolean(
      window.visualViewport && window.innerHeight - window.visualViewport.height > 120
    );
    const safeBottom = keyboardOpen ? 0 : this._measureSafeAreaBottom(top);
    const available = Math.max(280, viewportH - top - safeBottom);
    this.style.height = `${available}px`;
    if (this._iframe) {
      this._iframe.style.height = `${available}px`;
    }
  }

  _ensureMounted() {
    if (!this.isConnected) return;

    if (!this._iframe) {
      const style = document.createElement("style");
      style.textContent = `
        :host {
          display: flex;
          flex-direction: column;
          width: 100%;
          height: calc(
            100vh
            - max(env(safe-area-inset-top, 0px), var(--safe-area-inset-top, 0px), var(--app-safe-area-inset-top, 0px))
            - max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px), var(--app-safe-area-inset-bottom, 0px))
          );
          height: calc(
            100dvh
            - max(env(safe-area-inset-top, 0px), var(--safe-area-inset-top, 0px), var(--app-safe-area-inset-top, 0px))
            - max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px), var(--app-safe-area-inset-bottom, 0px))
          );
          box-sizing: border-box;
          overflow: hidden;
          background: var(--primary-background-color, #111214);
        }
        .sp-safe-bottom-probe {
          position: fixed;
          top: 0;
          left: 0;
          width: 0;
          height: max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px), var(--app-safe-area-inset-bottom, 0px));
          pointer-events: none;
          visibility: hidden;
        }
        iframe {
          flex: 1 1 auto;
          display: block;
          width: 100%;
          height: 100%;
          min-height: 0;
          border: 0;
        }
      `;
      this._safeBottomProbe = document.createElement("div");
      this._safeBottomProbe.className = "sp-safe-bottom-probe";
      this._safeBottomProbe.setAttribute("aria-hidden", "true");
      this._iframe = document.createElement("iframe");
      this._iframe.setAttribute("title", "SchichtPlan");
      this._iframe.addEventListener("load", () => this._syncHeight());
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(this._safeBottomProbe);
      this.shadowRoot.appendChild(this._iframe);
    }

    const cfg = (this._panel && this._panel.config) || {};
    const staticUrl = cfg.static_url || "/schichtplan_static";
    const version = cfg.version || "1.12.0";
    const targetSrc = `${staticUrl}/dist/index.html?ha_panel=1&v=${encodeURIComponent(version)}`;

    if (this._initializedSrc !== targetSrc) {
      this._initializedSrc = targetSrc;
      this._iframe.src = targetSrc;
    }
    this._syncHeight();
  }
}

if (!customElements.get("schichtplan-panel")) {
  customElements.define("schichtplan-panel", SchichtPlanPanel);
}
