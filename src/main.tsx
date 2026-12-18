import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { isSameOriginHAPwa, PWA_APP_PATH } from './services/haOAuth'
import { getHAPanelBridge } from './services/haPanelBridge'

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let isTopLevel = false
  try {
    isTopLevel = window.top === window.self
  } catch {
    isTopLevel = false
  }
  const inHaPanel = Boolean(getHAPanelBridge())

  if (import.meta.env.PROD && isTopLevel && !inHaPanel) {
    const inHaPwa = isSameOriginHAPwa()
    const swUrl = inHaPwa ? `${PWA_APP_PATH}/sw.js` : './sw.js'
    const swScope = inHaPwa ? `${PWA_APP_PATH}/` : './'
    const ownSwAbsoluteUrl = new URL(swUrl, window.location.href).href
    let hadOwnController = Boolean(
      navigator.serviceWorker.controller?.scriptURL === ownSwAbsoluteUrl,
    )
    let refreshing = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadOwnController) {
        hadOwnController = true
        return
      }
      if (new URLSearchParams(window.location.search).has('code')) {
        return
      }
      if (refreshing) return
      refreshing = true
      window.location.reload()
    })

    const registerSw = () => {
      void navigator.serviceWorker.register(swUrl, { scope: swScope }).catch(() => undefined)
    }
    if (document.readyState === 'complete') {
      registerSw()
    } else {
      window.addEventListener('load', registerSw, { once: true })
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
