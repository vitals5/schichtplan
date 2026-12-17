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
    this._heightTimer = null;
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
          });
        } catch (_err) {
          // ignore subscriber init errors
        }
        return () => {
          self._subscribers.delete(cb);
        };
      },
    };
  }

  _notifySubscribers() {
    const snapshot = {
      ready: Boolean(this._hass),
      darkMode: Boolean(this._hass && this._hass.themes && this._hass.themes.darkMode),
      narrow: Boolean(this._narrow),
    };
    for (const cb of this._subscribers) {
      try {
        cb(snapshot);
      } catch (_err) {
        // ignore subscriber errors
      }
    }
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

  set narrow(narrow) {
    this._narrow = Boolean(narrow);
    this._notifySubscribers();
  }

  set panel(panel) {
    this._panel = panel;
    this._ensureMounted();
  }

  connectedCallback() {
    this._installBridge();
    this._ensureMounted();
    window.addEventListener("resize", this._onResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", this._onResize);
    }
    this._syncHeight();
    requestAnimationFrame(() => this._syncHeight());
    if (this._heightTimer) window.clearTimeout(this._heightTimer);
    this._heightTimer = window.setTimeout(() => this._syncHeight(), 120);
  }

  disconnectedCallback() {
    window.removeEventListener("resize", this._onResize);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener("resize", this._onResize);
    }
    if (this._heightTimer) {
      window.clearTimeout(this._heightTimer);
      this._heightTimer = null;
    }
  }

  _syncHeight() {
    if (!this.isConnected) return;
    const top = Math.max(0, Math.round(this.getBoundingClientRect().top));
    const viewportH = window.visualViewport
      ? Math.round(window.visualViewport.height)
      : window.innerHeight;
    const available = Math.max(300, viewportH - top);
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
          height: 100vh;
          height: 100dvh;
          box-sizing: border-box;
          overflow: hidden;
          background: var(--primary-background-color, #111214);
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
      this._iframe = document.createElement("iframe");
      this._iframe.setAttribute("title", "SchichtPlan");
      this._iframe.addEventListener("load", () => this._syncHeight());
      this.shadowRoot.appendChild(style);
      this.shadowRoot.appendChild(this._iframe);
    }

    const cfg = (this._panel && this._panel.config) || {};
    const staticUrl = cfg.static_url || "/schichtplan_static";
    const version = cfg.version || "1.0.1";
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
