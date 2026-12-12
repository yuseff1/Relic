import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSafeRemoteMedia } from './src/server/mediaFetcher.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Lightweight in-memory rate limit for outbound link capture (40 requests / minute / IP)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 40;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (rateBuckets.size > 2000) {
      for (const [k, v] of rateBuckets) {
        if (now > v.resetAt) rateBuckets.delete(k);
      }
    }
    return true;
  }
  if (bucket.count >= RATE_MAX_REQUESTS) return false;
  bucket.count += 1;
  return true;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.post('/api/capture-url', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'local';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many link captures at once. Wait a moment and try again.' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Enter a valid http or https link.' });
      return;
    }

    const result = await fetchSafeRemoteMedia(rawUrl);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (result.resolution === 'image') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('X-Relic-Resolution', 'image');
      res.setHeader('X-Relic-Final-Url', encodeURIComponent(result.finalUrl));
      res.send(Buffer.from(result.bytes));
      return;
    }

    if (result.resolution === 'webpage-preview') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('X-Relic-Resolution', 'webpage-preview');
      res.setHeader('X-Relic-Final-Url', encodeURIComponent(result.finalUrl));
      res.setHeader('X-Relic-Image-Url', encodeURIComponent(result.imageUrl));
      if (result.title) {
        res.setHeader('X-Relic-Title', encodeURIComponent(result.title));
      }
      if (result.description) {
        res.setHeader('X-Relic-Description', encodeURIComponent(result.description));
      }
      res.send(Buffer.from(result.bytes));
      return;
    }

    res.status(200).json({
      resolution: 'webpage-meta',
      finalUrl: result.finalUrl,
      title: result.title,
      description: result.description,
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Relic server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Relic server:', err);
  process.exit(1);
});
