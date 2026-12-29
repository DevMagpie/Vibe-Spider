import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function isPrivateIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (family === 6) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true; // ULA
    if (norm.startsWith('fe80:')) return true; // link-local
    if (norm.startsWith('::ffff:')) {
      const mapped = norm.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateIp(mapped);
    }
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are blocked.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Private or loopback IP addresses are blocked.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records.length) {
    throw new Error(`Could not resolve hostname "${host}".`);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error('Target hostname resolves to a private or loopback IP address.');
    }
  }

  return parsed;
}

async function fetchPublicWithRedirects(initialUrl: string, maxRedirects = 4) {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = await assertPublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    let res: globalThis.Response;
    try {
      res = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'FolioIndex/1.0 (+public archive indexer)',
          Accept: 'text/html,text/plain,text/markdown,application/xhtml+xml,*/*;q=0.5',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      currentUrl = new URL(location, validated.toString()).toString();
      continue;
    }

    const contentType = res.headers.get('content-type') || '';
    const maxBytes = 2 * 1024 * 1024; // 2 MB cap
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          const allowed = value.byteLength - (total - maxBytes);
          if (allowed > 0) chunks.push(value.slice(0, allowed));
          truncated = true;
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }

    const body = Buffer.concat(chunks).toString('utf8');
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: validated.toString(),
      contentType,
      truncated,
      body,
    };
  }

  throw new Error('Too many redirects while fetching target URL.');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'FolioIndex' });
  });

  app.get('/api/openapi', (_req: Request, res: Response) => {
    const specPath = path.resolve(__dirname, 'public/assets/aistudio/openapi_497406ff.json');
    if (!fs.existsSync(specPath)) {
      res.status(404).json({ error: 'OpenAPI specification not found.' });
      return;
    }
    res.type('application/json').sendFile(specPath);
  });

  app.post('/api/fetch-page', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Missing required "url" string.' });
      return;
    }

    try {
      const result = await fetchPublicWithRedirects(rawUrl);
      res.status(200).json(result);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'Request timed out after 10 seconds.'
            : err.message
          : 'Failed to fetch URL.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioIndex server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
