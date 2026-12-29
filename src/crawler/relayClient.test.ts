import test from 'node:test';
import assert from 'node:assert/strict';
import { getDesktopBundleUrl, normalizeRelayBaseUrl, relayScrapePage } from './relayClient';

test('normalizeRelayBaseUrl trims trailing slashes and builds bundle url', () => {
  assert.equal(normalizeRelayBaseUrl('http://127.0.0.1:47290///'), 'http://127.0.0.1:47290');
  assert.equal(
    getDesktopBundleUrl('http://localhost:3000/'),
    'http://localhost:3000/api/v1/desktop/bundle'
  );
});

test('relayScrapePage preserves HTTP 422 flagged response payload and sends Bearer + X-App-Key headers', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers || {}) as Record<string, string>;
    return new Response(
      JSON.stringify({
        ok: false,
        flagged: true,
        flagId: 'flg_test123',
        url: 'https://example.org/protected',
        title: 'Checkpoint',
        statusCode: 403,
        extractedText: '',
        extractedHtml: '',
        cookiesCount: 1,
        durationMs: 240,
        error: 'Cloudflare challenge detected',
      }),
      { status: 422, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const out = await relayScrapePage(
      { baseUrl: 'http://127.0.0.1:47290', appId: 'app_demo', apiKey: 'rb_live_secret' },
      { url: 'https://example.org/protected', waitForSelector: '.story-entry', autoFlagOnMissing: true }
    );
    assert.equal(capturedUrl, 'http://127.0.0.1:47290/api/v1/apps/app_demo/scrape');
    assert.equal(capturedHeaders.Authorization, 'Bearer rb_live_secret');
    assert.equal(capturedHeaders['X-App-Key'], 'rb_live_secret');
    assert.equal(out.status, 422);
    assert.equal(out.result.flagged, true);
    assert.equal(out.result.flagId, 'flg_test123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
