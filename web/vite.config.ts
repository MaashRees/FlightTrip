import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      manifest: {
        id: '/',
        name: 'FlightTrip',
        short_name: 'FlightTrip',
        description: 'Prépare un voyage à plusieurs étapes, suis le prix des vols et tiens ton carnet de route.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#eef4f7',
        theme_color: '#eef4f7',
        categories: ['travel'],
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [{ name: 'Nouveau voyage', url: '/nouveau' }, { name: 'Nouveau carnet de route', url: '/carnet/nouveau' }],
      },
      workbox: {
        importScripts: ['push.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//, /^\/auth\//], // la connexion passe par le serveur
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === 'upload.wikimedia.org',
            handler: 'CacheFirst',
            options: {
              cacheName: 'photos',
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Carte des carnets : les zones déjà vues restent lisibles sans réseau
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org' && url.pathname !== '/planet',
            handler: 'CacheFirst',
            options: {
              cacheName: 'carte',
              expiration: { maxEntries: 1200, maxAgeSeconds: 90 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Contient l'adresse datée des tuiles : la garder évite de changer de version en voyage
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org' && url.pathname === '/planet',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'carte-index', cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1200 },
  server: { proxy: { '/api': 'http://localhost:8000' } },
});
