import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8'),
) as { version: string }

const disablePwa = process.env.VITE_DISABLE_PWA === '1'
const outDir = process.env.VITE_OUT_DIR || 'dist'
const pwaPath = process.env.VITE_PWA_PATH || './'

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir,
    emptyOutDir: true,
  },
  plugins: [
    react(),
    tailwindcss(),
    ...(!disablePwa
      ? [
          VitePWA({
            registerType: 'autoUpdate',
            injectRegister: false,
            includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
            manifest: {
              id: pwaPath,
              name: 'SchichtPlan',
              short_name: 'SchichtPlan',
              description:
                'Shift, vacation, and presence planner for multi-person households with Home Assistant.',
              start_url: pwaPath,
              scope: pwaPath,
              display: 'standalone',
              orientation: 'any',
              theme_color: '#18181B',
              background_color: '#F7F7F5',
              icons: [
                {
                  src: 'pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: 'pwa-512x512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'any',
                },
                {
                  src: 'pwa-512x512.png',
                  sizes: '512x512',
                  type: 'image/png',
                  purpose: 'maskable',
                },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
              navigateFallback: null,
              runtimeCaching: [],
              skipWaiting: true,
              clientsClaim: true,
            },
          }),
        ]
      : []),
  ],
})
