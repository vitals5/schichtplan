import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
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
    let hadController = Boolean(navigator.serviceWorker.controller)
    let refreshing = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true
        return
      }
      if (refreshing) return
      refreshing = true
      window.location.reload()
    })

    const registerSw = () => {
      void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => undefined)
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
