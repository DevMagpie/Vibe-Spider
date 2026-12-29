import type {
  RelayBrowserApp,
  RelayConfig,
  RelayFlagWaitResult,
  RelayInterventionFlag,
  RelayScrapeRequest,
  RelayScrapeResult,
} from '../types';

export const DEFAULT_DESKTOP_RELAY_URL = 'http://127.0.0.1:47290';
export const DEFAULT_SERVER_RELAY_URL = 'http://localhost:3000';

export function normalizeRelayBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
    headers['X-App-Key'] = apiKey.trim();
  }
  return headers;
}

export async function checkRelayHealth(baseUrl: string): Promise<{ ok: boolean; service?: string; error?: string }> {
  const url = `${normalizeRelayBaseUrl(baseUrl)}/api/health`;
  try {
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { ok?: boolean; service?: string };
    return { ok: Boolean(data.ok), service: data.service };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach RelayBrowser service',
    };
  }
}

export interface PairRelayResponse {
  appId: string;
  apiKey: string;
  baseUrl: string;
  app: RelayBrowserApp;
}

/**
 * Calls POST /api/v1/pair on a local RelayBrowser Desktop companion (http://127.0.0.1:47290).
 */
export async function pairWithDesktopCompanion(
  baseUrl: string,
  payload: { name: string; description?: string; initialUrl?: string }
): Promise<PairRelayResponse> {
  const res = await fetch(`${normalizeRelayBaseUrl(baseUrl)}/api/v1/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PairRelayResponse> & { error?: string };
  if (!res.ok || !data.appId || !data.apiKey) {
    throw new Error(data.error || `Pairing failed with HTTP ${res.status}`);
  }
  return data as PairRelayResponse;
}

export async function getRelayAppState(config: Pick<RelayConfig, 'baseUrl' | 'appId' | 'apiKey'>): Promise<RelayBrowserApp> {
  const url = `${normalizeRelayBaseUrl(config.baseUrl)}/api/v1/apps/${encodeURIComponent(config.appId)}/state`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(config.apiKey),
  });
  const data = (await res.json().catch(() => ({}))) as { app?: RelayBrowserApp; error?: string };
  if (!res.ok || !data.app) {
    throw new Error(data.error || `Failed to inspect state (HTTP ${res.status})`);
  }
  return data.app;
}

/**
 * Calls POST /api/v1/apps/{appId}/scrape.
 * Returns HTTP 422 payload intact so the crawler can detect { flagged: true, flagId }.
 */
export async function relayScrapePage(
  config: Pick<RelayConfig, 'baseUrl' | 'appId' | 'apiKey'>,
  request: RelayScrapeRequest
): Promise<{ status: number; result: RelayScrapeResult }> {
  const url = `${normalizeRelayBaseUrl(config.baseUrl)}/api/v1/apps/${encodeURIComponent(config.appId)}/scrape`;
  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(config.apiKey),
    body: JSON.stringify(request),
  });

  const data = (await res.json().catch(() => ({}))) as RelayScrapeResult & { error?: string };
  if (res.status === 200 || res.status === 422) {
    return { status: res.status, result: data };
  }
  throw new Error(data.error || `RelayBrowser scrape failed with HTTP ${res.status}`);
}

export async function relayFlagSession(
  config: Pick<RelayConfig, 'baseUrl' | 'appId' | 'apiKey'>,
  payload: {
    reason?: string;
    expectedSelector?: string;
    expectedText?: string;
    url?: string;
    snapshotText?: string;
  }
): Promise<{ flagId: string; status: string; waitUrl: string }> {
  const url = `${normalizeRelayBaseUrl(config.baseUrl)}/api/v1/apps/${encodeURIComponent(config.appId)}/flag`;
  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(config.apiKey),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    flagId?: string;
    status?: string;
    waitUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.flagId) {
    throw new Error(data.error || `Failed to flag session (HTTP ${res.status})`);
  }
  return { flagId: data.flagId, status: data.status || 'open', waitUrl: data.waitUrl || '' };
}

export async function relayGetFlagStatus(
  config: Pick<RelayConfig, 'baseUrl' | 'appId' | 'apiKey'>,
  flagId: string
): Promise<RelayInterventionFlag> {
  const url = `${normalizeRelayBaseUrl(config.baseUrl)}/api/v1/apps/${encodeURIComponent(config.appId)}/flags/${encodeURIComponent(flagId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(config.apiKey),
  });
  const data = (await res.json().catch(() => ({}))) as { flag?: RelayInterventionFlag; error?: string };
  if (!res.ok || !data.flag) {
    throw new Error(data.error || `Failed to fetch flag status (HTTP ${res.status})`);
  }
  return data.flag;
}

export async function relayWaitForFlag(
  config: Pick<RelayConfig, 'baseUrl' | 'appId' | 'apiKey'>,
  flagId: string,
  timeoutMs = 60000,
  signal?: AbortSignal
): Promise<RelayFlagWaitResult> {
  const clamped = Math.min(180000, Math.max(1000, Math.round(timeoutMs)));
  const url = `${normalizeRelayBaseUrl(config.baseUrl)}/api/v1/apps/${encodeURIComponent(config.appId)}/flags/${encodeURIComponent(flagId)}/wait?timeoutMs=${clamped}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(config.apiKey),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as RelayFlagWaitResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Flag wait failed (HTTP ${res.status})`);
  }
  return data;
}

export function getDesktopBundleUrl(baseUrl: string): string {
  return `${normalizeRelayBaseUrl(baseUrl)}/api/v1/desktop/bundle`;
}
