import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: [
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
        'icons/apple-touch-icon.png',
      ],
      manifest: {
        id: '/',
        name: 'Synthesia Grimoire: Astral Alchemist',
        short_name: 'Synthesia',
        description:
          '2D Hand-Drawn Anime Action-Platformer RPG with 4-Tier Magic Circles, 15 Elemental Fusions, 48 Skills, Evolving Familiars & Multi-Phase Bosses.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        lang: 'en',
        background_color: '#090614',
        theme_color: '#0b1320',
        categories: ['games', 'entertainment'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html}'],
        globIgnores: ['**/assets/**/*.webp', '**/assets/**/*.mp4'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/assets\//, /^\/icons\//],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.*\.(?:webp|png|jpg)$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'synthesia-art-v1',
              expiration: {
                maxEntries: 250,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'synthesia-fonts-cache',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
  },
});
