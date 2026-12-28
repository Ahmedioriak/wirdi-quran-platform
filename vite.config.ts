import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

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
    const rawUrl = req.url || '/';
    const reqUrl = rawUrl.split('?')[0];

    // Local Arabic Neural TTS endpoint matching Vercel's `/api/tts` serverless function
    if (reqUrl === '/api/tts') {
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const text = (parsed.searchParams.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 550);
      const lang = (parsed.searchParams.get('lang') || 'ar').replace(/[^a-zA-Z-]/g, '') || 'ar';
      const voice = (parsed.searchParams.get('voice') || 'ar-KW-FahedNeural').trim();
      const headerKey = String(req.headers['x-google-tts-key'] || '').trim();
      const serverKey = (process.env.GOOGLE_TTS_API_KEY || '').trim();
      const effectiveKey = headerKey || serverKey;
      const msVoices = new Set([
        'ar-KW-FahedNeural',
        'ar-SA-HamedNeural',
        'ar-AE-HamdanNeural',
        'ar-EG-ShakirNeural',
        'ar-SA-ZariyahNeural',
      ]);

      if (parsed.searchParams.get('status') === '1') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            defaultVoice: 'ar-KW-FahedNeural',
            msNeuralAvailable: true,
            googleCloudConfigured: Boolean(serverKey),
            freeGoogleTtsAvailable: true,
          }),
        );
        return;
      }

      if (!text) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Missing q parameter' }));
        return;
      }

      const sendGoogleFree = async () => {
        const googleUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(text.slice(0, 195))}`;
        const upstream = await fetch(googleUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: 'audio/mpeg, audio/*;q=0.9',
          },
        });
        const ct = upstream.headers.get('content-type') || '';
        if (!upstream.ok || !ct.includes('audio')) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'TTS unavailable' }));
          return;
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.statusCode = 200;
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', String(buf.byteLength));
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('X-TTS-Provider', 'google-tts-free');
        res.setHeader('X-TTS-Voice', 'google-free');
        res.end(buf);
      };

      (async () => {
        // Tier 1: Microsoft Neural (Default: ar-KW-FahedNeural)
        if (msVoices.has(voice)) {
          try {
            const tts = new MsEdgeTTS();
            await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
            const { audioStream } = tts.toStream(text);
            const chunks: Buffer[] = [];
            for await (const c of audioStream) {
              chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
            }
            const buf = Buffer.concat(chunks);
            if (buf.byteLength > 200) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'audio/mpeg');
              res.setHeader('Content-Length', String(buf.byteLength));
              res.setHeader('Cache-Control', 'public, max-age=86400');
              res.setHeader('X-TTS-Provider', 'ms-neural-tts');
              res.setHeader('X-TTS-Voice', voice);
              res.end(buf);
              return;
            }
          } catch {
            // Fall through
          }
        }
        // Tier 2: Google Cloud TTS when API key is provided
        if (effectiveKey && voice.startsWith('ar-XA-')) {
          try {
            const cloudRes = await fetch(
              `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(effectiveKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  input: { text },
                  voice: { languageCode: 'ar-XA', name: voice },
                  audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
                }),
              },
            );
            if (cloudRes.ok) {
              const json = (await cloudRes.json()) as { audioContent?: string };
              if (json.audioContent) {
                const buf = Buffer.from(json.audioContent, 'base64');
                res.statusCode = 200;
                res.setHeader('Content-Type', 'audio/mpeg');
                res.setHeader('Content-Length', String(buf.byteLength));
                res.setHeader('Cache-Control', 'private, max-age=86400');
                res.setHeader('X-TTS-Provider', 'google-cloud-tts');
                res.setHeader('X-TTS-Voice', voice);
                res.end(buf);
                return;
              }
            }
          } catch {
            // Fall through
          }
        }
        await sendGoogleFree();
      })().catch(() => {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'TTS fetch failed' }));
      });
      return;
    }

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
        'brand-lockup.png',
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
      // Copy lightweight (~1.7 MB) voice audition samples + manifest so users can audition all TTS engines live
      const auditionSrcDir = path.join(publicDir, 'audio', 'voice-auditions');
      const auditionDistDir = path.join(distDir, 'audio', 'voice-auditions');
      if (fs.existsSync(auditionSrcDir)) {
        fs.mkdirSync(auditionDistDir, { recursive: true });
        for (const entry of fs.readdirSync(auditionSrcDir)) {
          if (!entry.endsWith('.mp3') && entry !== 'manifest.json') continue;
          const srcFile = path.join(auditionSrcDir, entry);
          if (fs.statSync(srcFile).isFile() && fs.statSync(srcFile).size > 200) {
            fs.copyFileSync(srcFile, path.join(auditionDistDir, entry));
          }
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
        name: 'يُسر — منصة القرآن الكريم والمراجعة الذكية',
        short_name: 'يُسر',
        description: '﴿وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ﴾ — مصحف المدينة المنورة الأصلي مع تلاوة مشاري العفاسي و10 قراء ونظام مراجعة وتكرار متباعد.',
        theme_color: '#0a4034',
        background_color: '#f1f5f3',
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
        ],
      },
    }),
  ],
});
