import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { sherpa } from './sherpa-plugin.ts'

export default defineConfig({
  plugins: [
    react(), sherpa(),
    VitePWA({
      registerType: 'autoUpdate', injectRegister: null,
      manifest: {
        name: 'Chinese Master AI', short_name: 'Chinese Master', lang: 'vi', description: 'Học tiếng Trung từ mất gốc đến HSK 6 và tiếng Trung công xưởng.',
        start_url: '/', display: 'standalone', background_color: '#f2f5f3', theme_color: '#0b6a57', categories: ['education'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Bài học nằm sẵn để học ngoại tuyến; nét chữ và âm thanh được giữ lại sau lần dùng đầu.
        globPatterns: ['**/*.{js,css,html,woff2,svg}', 'icons/*.png', 'content/*.json', 'content/lessons/*.json', 'content/words/*.json'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          { urlPattern: /\/content\/strokes\//, handler: 'CacheFirst', options: { cacheName: 'net-chu', expiration: { maxEntries: 3000 } } },
          { urlPattern: /\/audio\//, handler: 'CacheFirst', options: { cacheName: 'am-thanh', expiration: { maxEntries: 6000 }, rangeRequests: true, cacheableResponse: { statuses: [200] } } },
        ],
      },
    }),
  ],
  worker: { format: 'es', plugins: () => [sherpa()] },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 600 },
  server: { proxy: { '/api': 'http://localhost:8787' } },
  preview: { proxy: { '/api': 'http://localhost:8787' } },
})
