import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Phase 0 scaffold. The catalogue DB (17 MB raw / 8 MB gz in public/data)
// and sql-wasm.wasm (public/wasm) are served as static assets and cached
// at runtime (CacheFirst) — deliberately NOT precached, so first install
// stays light and the DB only downloads when the catalogue is opened.
export default defineConfig({
  // Cloudflare Pages serves from the domain root; asset URLs must be absolute.
  base: '/',
  // Never ship source maps to production (no sourceMappingURL leaks).
  build: { sourcemap: false },
  esbuild: { drop: ['debugger'], pure: ['console.debug', 'console.info'] },
  // Dev/preview servers bind loopback only and never serve secrets or
  // local audit artifacts (dev-only Vite advisories stay off the network).
  server: {
    host: '127.0.0.1',
    fs: {
      strict: true,
      deny: ['.env', '.env.*', '*.pem', '*.audit.json', 'WEB_SECURITY_AUDIT_REPORT.md'],
    },
  },
  preview: { host: '127.0.0.1' },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'data/community_calibration.json'],
      manifest: {
        name: 'FragWeather',
        short_name: 'FragWeather',
        description:
          'Offline-first fragrance recommender: live weather physics (40/35/25) ranks your wardrobe daily.',
        theme_color: '#3B5284',
        background_color: '#F7F8FC',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,ico}'],
        // Ambient hero video streams natively; never precache media.
        globIgnores: ['**/*.mp4'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Take over immediately on deploy so a stale precached index.html
        // (referencing deleted hashed assets) can never be served.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Never let the SPA navigation fallback answer asset requests:
        // /assets/*.css must always come from the network/precache as CSS.
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/assets\//, /^\/data\//, /^\/wasm\//, /^\/icons\//],
        runtimeCaching: [
          {
            urlPattern: /\/(data|wasm)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'fragweather-data-v2',
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 365 },
              // Only real HTTP 200 same-network responses are cached; never opaque
              // (status 0) or captive-portal/error responses.
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  optimizeDeps: { exclude: ['sql.js'] },
});
