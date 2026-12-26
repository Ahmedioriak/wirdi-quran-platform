import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Serves local audio files (`public/audio/mishary-alafasy/*` and `local-audio/*`) during dev/preview
 * with full HTTP 206 Partial Content byte-range streaming & Cache-Control headers.
 * During production `vite build`, copies ONLY lightweight static assets (`icon.svg` and `catalog.json`)
 * into `dist/` so the 1.6 GB personal offline MP3 library is NEVER forced into `dist/` or Vercel's 100 MB limit.
 */
function serveLocalAudioPlugin(): Plugin {
  const publicDir = path.resolve(process.cwd(), 'public');
  const localAudioRoot = path.resolve(process.cwd(), 'local-audio');
  const distDir = path.resolve(process.cwd(), 'dist');

  const serveFileWithRange = (req: IncomingMessage, res: ServerResponse, fullPath: string) => {
    const stat = fs.statSync(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const contentType =
      ext === '.mp3'
        ? 'audio/mpeg'
        : ext === '.json'
          ? 'application/json; charset=utf-8'
          : ext === '.svg'
            ? 'image/svg+xml'
            : 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', ext === '.mp3' ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');

    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', stat.size);
      res.statusCode = 200;
      res.end();
      return;
    }

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
        if (start <= end && start < stat.size) {
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', end - start + 1);
          fs.createReadStream(fullPath, { start, end }).pipe(res);
          return;
        }
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(fullPath).pipe(res);
  };

  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const reqUrl = (req.url || '').split('?')[0];

    if (reqUrl.startsWith('/audio/')) {
      const rel = decodeURIComponent(reqUrl.slice('/audio/'.length));
      const fullPath = path.resolve(publicDir, 'audio', rel);
      if (fullPath.startsWith(path.join(publicDir, 'audio')) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        serveFileWithRange(req, res, fullPath);
        return;
      }
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }

    if (reqUrl.startsWith('/local-audio/')) {
      const rel = decodeURIComponent(reqUrl.slice('/local-audio/'.length));
      const fullPath = path.resolve(localAudioRoot, rel);
      if (fullPath.startsWith(localAudioRoot) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        serveFileWithRange(req, res, fullPath);
        return;
      }
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }

    next();
  };

  return {
    name: 'wirdi-local-audio-server',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    closeBundle() {
      // Copy ONLY lightweight public assets into dist/ (never the 1.6 GB personal offline MP3s)
      fs.mkdirSync(distDir, { recursive: true });
      const staticPublicFiles = [
        'icon.svg',
        'logo.png',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'favicon-32x32.png',
      ];
      for (const file of staticPublicFiles) {
        const src = path.join(publicDir, file);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(distDir, file));
        }
      }
      const catalogSrc = path.join(publicDir, 'audio', 'mishary-alafasy', 'catalog.json');
      if (fs.existsSync(catalogSrc)) {
        const targetDir = path.join(distDir, 'audio', 'mishary-alafasy');
        fs.mkdirSync(targetDir, { recursive: true });
        fs.copyFileSync(catalogSrc, path.join(targetDir, 'catalog.json'));
      }
    },
  };
}

export default defineConfig({
  build: {
    copyPublicDir: false,
  },
  plugins: [
    serveLocalAudioPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'وِردي — منصة القرآن الكريم والمراجعة الذكية',
        short_name: 'وِردي',
        description: 'مصحف المدينة المنورة الأصلي مع تلاوة الشيخ مشاري العفاسي و10 قراء ونظام مراجعة وتكرار متباعد ذكي.',
        theme_color: '#0f2922',
        background_color: '#f8f4eb',
        display: 'standalone',
        orientation: 'portrait-primary',
        dir: 'rtl',
        lang: 'ar',
        start_url: '/',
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
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/audio/**'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/static\.qurancdn\.com\/fonts\/quran\/hafs\/v2\/woff2\/p\d+\.woff2$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'wirdi-qcf-v2-fonts',
              expiration: {
                maxEntries: 604,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/api\.quran\.com\/api\/v4\/verses\/by_page\//,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'wirdi-quran-pages-api',
              expiration: {
                maxEntries: 604,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/api\.quran\.com\/api\/v4\/chapter_recitations\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'wirdi-audio-timestamps',
              expiration: {
                maxEntries: 300,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'wirdi-google-fonts',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
