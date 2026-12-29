import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Flag,
  RefreshCw,
  X,
} from 'lucide-react';
import type { RelayConfig } from '../types';
import {
  checkRelayHealth,
  DEFAULT_DESKTOP_RELAY_URL,
  DEFAULT_SERVER_RELAY_URL,
  getDesktopBundleUrl,
  getRelayAppState,
  pairWithDesktopCompanion,
  relayFlagSession,
} from '../crawler/relayClient';

interface RelayModalProps {
  open: boolean;
  config: RelayConfig;
  onChange: (next: RelayConfig) => void;
  onClose: () => void;
}

const API_ENDPOINTS = [
  { method: 'GET', path: '/api/health', desc: 'Service health check' },
  { method: 'POST', path: '/api/v1/pair', desc: 'Desktop companion origin approval handshake' },
  { method: 'GET', path: '/api/v1/apps/{appId}/state', desc: 'Inspect active browser URL, title, cookies' },
  { method: 'POST', path: '/api/v1/apps/{appId}/scrape', desc: 'Navigate, wait, extract HTML & auto-flag on 422' },
  { method: 'POST', path: '/api/v1/apps/{appId}/flag', desc: 'Explicitly flag session for human operator' },
  { method: 'GET', path: '/api/v1/apps/{appId}/flags/{flagId}/wait', desc: 'Long-poll until human resolves or dismisses' },
];

export function RelayModal({ open, config, onChange, onClose }: RelayModalProps) {
  const [pairName, setPairName] = useState('FolioIndex Archiver');
  const [pairInitialUrl, setPairInitialUrl] = useState('https://example.org');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [specPreview, setSpecPreview] = useState<string | null>(null);

  if (!open) return null;

  const setMode = (mode: 'desktop' | 'server') => {
    setMessage(null);
    onChange({
      ...config,
      mode,
      baseUrl: mode === 'desktop' ? DEFAULT_DESKTOP_RELAY_URL : DEFAULT_SERVER_RELAY_URL,
    });
  };

  const handleHealthCheck = async () => {
    setBusy('health');
    setMessage(null);
    const res = await checkRelayHealth(config.baseUrl);
    setBusy(null);
    if (res.ok) {
      setMessage({ type: 'ok', text: `Connected to ${res.service || 'RelayBrowser'} at ${config.baseUrl}.` });
    } else {
      setMessage({ type: 'error', text: `Health check failed: ${res.error || 'unreachable'}` });
    }
  };

  const handlePair = async () => {
    if (!pairName.trim()) {
      setMessage({ type: 'error', text: 'Enter an application name before pairing.' });
      return;
    }
    setBusy('pair');
    setMessage(null);
    try {
      const res = await pairWithDesktopCompanion(config.baseUrl, {
        name: pairName.trim(),
        description: 'Scoped archival website and file-header indexer',
        initialUrl: pairInitialUrl.trim() || undefined,
      });
      onChange({
        ...config,
        baseUrl: res.baseUrl || config.baseUrl,
        appId: res.appId,
        apiKey: res.apiKey,
        connectedApp: res.app,
      });
      setMessage({
        type: 'ok',
        text: `Paired successfully as "${res.app.name}" (${res.appId}). Key held in memory only.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Pairing request failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRefreshState = async () => {
    if (!config.appId.trim() || !config.apiKey.trim()) {
      setMessage({ type: 'error', text: 'Provide both App ID and API Key to inspect browser state.' });
      return;
    }
    setBusy('state');
    setMessage(null);
    try {
      const app = await getRelayAppState(config);
      onChange({ ...config, connectedApp: app });
      setMessage({
        type: 'ok',
        text: `Profile "${app.name}" is ${app.status} (${app.cookiesCount} cookies stored).`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'State request failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleManualFlag = async () => {
    if (!config.appId.trim() || !config.apiKey.trim()) {
      setMessage({ type: 'error', text: 'Connect an app first to send a manual intervention flag.' });
      return;
    }
    setBusy('flag');
    setMessage(null);
    try {
      const flag = await relayFlagSession(config, {
        reason: 'Operator intervention requested from FolioIndex',
        url: config.connectedApp?.currentUrl || pairInitialUrl || undefined,
      });
      setMessage({ type: 'ok', text: `Created intervention flag ${flag.flagId} (${flag.status}).` });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Flag request failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleViewSpec = async () => {
    if (specPreview) {
      setSpecPreview(null);
      return;
    }
    try {
      const res = await fetch('/api/openapi');
      const json = await res.json();
      setSpecPreview(JSON.stringify(json, null, 2));
    } catch {
      setMessage({ type: 'error', text: 'Could not load attached OpenAPI specification.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#14181f]/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="relay-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-[680px] flex-col overflow-hidden rounded-lg border border-[#e2e5ea] bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#e2e5ea] px-6 py-4">
          <div>
            <h2 id="relay-modal-title" className="text-[19px] font-bold text-[#14181f]">
              RelayBrowser API Connection
            </h2>
            <p className="mt-0.5 text-[13px] text-[#47505e]">
              Pair with your isolated Chromium profile for login-walled or anti-bot protected archives.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Relay setup dialog"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#47505e] hover:bg-[#f1f3f6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {/* Mode selector */}
          <div className="inline-flex rounded-md bg-[#f1f3f6] p-1">
            <button
              type="button"
              onClick={() => setMode('desktop')}
              className={`rounded px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                config.mode === 'desktop'
                  ? 'bg-white text-[#14181f] shadow-sm'
                  : 'text-[#47505e] hover:text-[#14181f]'
              }`}
            >
              Local Desktop (47290)
            </button>
            <button
              type="button"
              onClick={() => setMode('server')}
              className={`rounded px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                config.mode === 'server'
                  ? 'bg-white text-[#14181f] shadow-sm'
                  : 'text-[#47505e] hover:text-[#14181f]'
              }`}
            >
              Server / Docker Instance
            </button>
          </div>

          {/* Base URL */}
          <div>
            <label htmlFor="relay-base-url" className="block text-[13px] font-medium text-[#14181f]">
              Base URL
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="relay-base-url"
                type="url"
                value={config.baseUrl}
                onChange={(e) => onChange({ ...config, baseUrl: e.target.value })}
                className="flex-1 rounded-md border border-[#cbd1da] bg-white px-3 py-2 font-mono text-[13px] text-[#14181f]"
              />
              <button
                type="button"
                disabled={busy === 'health'}
                onClick={handleHealthCheck}
                className="rounded-md border border-[#cbd1da] bg-white px-3.5 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6] whitespace-nowrap"
              >
                {busy === 'health' ? 'Checking...' : 'Check Health'}
              </button>
            </div>
          </div>

          {/* Desktop pairing */}
          {config.mode === 'desktop' && (
            <div className="space-y-3 border-y border-[#e2e5ea] py-4">
              <h3 className="text-[13px] font-semibold text-[#14181f]">
                Pair with RelayBrowser Desktop
              </h3>
              <p className="text-[12px] text-[#47505e]">
                Sends <code className="font-mono">POST /api/v1/pair</code> to trigger the local approval dialog and issue an isolated session partition key.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pair-app-name" className="block text-[12px] font-medium text-[#47505e]">
                    App Name
                  </label>
                  <input
                    id="pair-app-name"
                    type="text"
                    value={pairName}
                    onChange={(e) => setPairName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px] text-[#14181f]"
                  />
                </div>
                <div>
                  <label htmlFor="pair-initial-url" className="block text-[12px] font-medium text-[#47505e]">
                    Initial URL
                  </label>
                  <input
                    id="pair-initial-url"
                    type="url"
                    value={pairInitialUrl}
                    onChange={(e) => setPairInitialUrl(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px] text-[#14181f]"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={busy === 'pair'}
                onClick={handlePair}
                className="rounded-md bg-[#1e40af] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1e3a8a]"
              >
                {busy === 'pair' ? 'Waiting for Approval...' : 'Request Desktop Pairing'}
              </button>
            </div>
          )}

          {/* Manual credentials (both modes) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="relay-app-id" className="block text-[13px] font-medium text-[#14181f]">
                App ID
              </label>
              <input
                id="relay-app-id"
                type="text"
                value={config.appId}
                placeholder="app_cloudgate_demo"
                onChange={(e) => onChange({ ...config, appId: e.target.value })}
                className="mt-1.5 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-2 font-mono text-[13px] text-[#14181f]"
              />
            </div>
            <div>
              <label htmlFor="relay-api-key" className="block text-[13px] font-medium text-[#14181f]">
                API Key (in memory only)
              </label>
              <input
                id="relay-api-key"
                type="password"
                value={config.apiKey}
                placeholder="rb_live_..."
                onChange={(e) => onChange({ ...config, apiKey: e.target.value })}
                className="mt-1.5 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-2 font-mono text-[13px] text-[#14181f]"
              />
            </div>
          </div>

          <p className="text-[12px] text-[#667080]">
            For security, your RelayBrowser API key is kept strictly in browser memory for this tab and is never written to local storage or exported inside portable database files.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy === 'state'}
              onClick={handleRefreshState}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {busy === 'state' ? 'Checking...' : 'Inspect State'}
            </button>
            <button
              type="button"
              disabled={busy === 'flag'}
              onClick={handleManualFlag}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px] font-medium text-[#b45309] hover:bg-[#fffbeb]"
            >
              <Flag className="h-3.5 w-3.5" />
              Flag Session
            </button>
            <a
              href={getDesktopBundleUrl(config.baseUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px] font-medium text-[#47505e] hover:bg-[#f1f3f6]"
            >
              <Download className="h-3.5 w-3.5" />
              Desktop Bundle
            </a>
            <button
              type="button"
              onClick={handleViewSpec}
              className="rounded-md px-3 py-1.5 text-[13px] font-medium text-[#1e40af] hover:underline"
            >
              {specPreview ? 'Hide OpenAPI Spec' : 'View OpenAPI Spec'}
            </button>
          </div>

          {message && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-[13px] ${
                message.type === 'ok'
                  ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
                  : 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
              }`}
            >
              {message.type === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{message.text}</span>
            </div>
          )}

          {config.connectedApp && (
            <dl className="divide-y divide-[#e2e5ea] rounded-md border border-[#e2e5ea] px-4 text-[12px]">
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-[#667080]">Connected Profile</dt>
                <dd className="font-medium text-[#14181f]">{config.connectedApp.name}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-[#667080]">Status</dt>
                <dd className="font-mono text-[#14181f]">{config.connectedApp.status}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-[#667080]">Current URL</dt>
                <dd className="truncate font-mono text-[#47505e]">{config.connectedApp.currentUrl}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-[#667080]">Cookies</dt>
                <dd className="font-mono tabular-nums text-[#14181f]">
                  {config.connectedApp.cookiesCount}
                </dd>
              </div>
            </dl>
          )}

          {specPreview ? (
            <pre className="max-h-[260px] overflow-auto rounded-md border border-[#e2e5ea] bg-[#f6f7f9] p-3 font-mono text-[11px] leading-relaxed text-[#14181f]">
              {specPreview}
            </pre>
          ) : (
            <div className="border-t border-[#e2e5ea] pt-4">
              <h3 className="mb-2 text-[12px] font-semibold text-[#667080]">
                Integrated OpenAPI 3.1.0 Endpoints
              </h3>
              <div className="divide-y divide-[#e2e5ea] text-[12px]">
                {API_ENDPOINTS.map((ep) => (
                  <div key={ep.path} className="flex items-baseline gap-3 py-1.5">
                    <span className="w-10 shrink-0 font-mono font-semibold text-[#1e40af]">
                      {ep.method}
                    </span>
                    <code className="shrink-0 font-mono text-[#14181f]">{ep.path}</code>
                    <span className="truncate text-[#667080]">{ep.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-[#e2e5ea] bg-[#f6f7f9] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#cbd1da] bg-white px-4 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
