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
            includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
            manifest: {
              name: 'SchichtPlan — Haushalt & Home Assistant',
              short_name: 'SchichtPlan',
              description:
                'Lokal-first Schichtplan- und Abwesenheits-PWA für Mehrpersonen-Haushalte mit Home Assistant Backend',
              lang: 'de',
              start_url: './',
              scope: './',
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
            },
          }),
        ]
      : []),
  ],
})
