import type { ScopeRule } from '../types';

/**
 * Resolves a raw href against a base URL. Handles same-origin relative paths
 * cleanly in both browser and Node environments.
 */
export function resolveUrl(rawHref: string, baseUrl: string): string | null {
  const href = (rawHref || '').trim();
  if (!href) return null;
  if (/^(javascript:|mailto:|tel:|data:|blob:)/i.test(href)) return null;

  try {
    // Support root-relative baseUrls like "/sample-archive/index.html" in Node tests
    const syntheticOrigin = 'http://folio.local';
    const hasAbsoluteBase = /^https?:\/\//i.test(baseUrl);
    const resolved = hasAbsoluteBase
      ? new URL(href, baseUrl)
      : new URL(href, new URL(baseUrl, syntheticOrigin));

    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    resolved.hash = '';

    if (!hasAbsoluteBase && resolved.origin === syntheticOrigin) {
      return resolved.pathname + resolved.search;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export function normalizeQueueUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      u.hash = '';
      if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
        u.pathname = u.pathname.slice(0, -1);
      }
      return u.toString();
    } catch {
      return trimmed.split('#')[0];
    }
  }
  return trimmed.split('#')[0];
}

/**
 * Compiles a user-supplied glob pattern (e.g. "/authors/*") or "/regex/flags" string into a RegExp.
 */
export function compilePattern(pattern: string): RegExp | null {
  const p = pattern.trim();
  if (!p) return null;

  const regexLiteral = /^\/(.+)\/([gimsuy]*)$/.exec(p);
  if (regexLiteral) {
    try {
      return new RegExp(regexLiteral[1], regexLiteral[2].replace('g', ''));
    } catch {
      return null;
    }
  }

  // Glob -> RegExp: * matches anything, ? matches single char
  const escaped = p
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    .replace(/\*/g, '[^?]*')
    .replace(/::DOUBLE_STAR::/g, '.*')
    .replace(/\?/g, '.');

  try {
    return new RegExp(escaped, 'i');
  } catch {
    return null;
  }
}

function getHost(url: string): string | null {
  if (/^https?:\/\//i.test(url)) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  return 'same-origin';
}

function getPathAndSearch(url: string): string {
  if (/^https?:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      return u.pathname + u.search;
    } catch {
      return url;
    }
  }
  return url;
}

export interface ScopeDecision {
  allowed: boolean;
  reason: string;
}

/**
 * Evaluates whether a candidate URL falls within the crawl profile's subset rules.
 * Precedence:
 * 1. Allowed host check (defaults to seed hosts when allowedHosts is empty)
 * 2. Exclude patterns (checked first — any match rejects)
 * 3. Include patterns (when non-empty, URL must match at least one)
 */
export function evaluateUrlScope(candidateUrl: string, scope: ScopeRule): ScopeDecision {
  const normalized = normalizeQueueUrl(candidateUrl);
  if (!normalized) {
    return { allowed: false, reason: 'Empty or invalid URL' };
  }

  const candidateHost = getHost(normalized);
  if (!candidateHost) {
    return { allowed: false, reason: 'Could not determine host' };
  }

  const effectiveAllowedHosts =
    scope.allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean).length > 0
      ? scope.allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean)
      : scope.seedUrls
          .map((s) => getHost(s.trim()))
          .filter((h): h is string => Boolean(h));

  if (effectiveAllowedHosts.length > 0) {
    const hostOk = effectiveAllowedHosts.some((allowed) => {
      if (allowed === '*') return true;
      if (allowed.startsWith('*.')) {
        const base = allowed.slice(2);
        return candidateHost === base || candidateHost.endsWith(`.${base}`);
      }
      return candidateHost === allowed;
    });
    if (!hostOk) {
      return {
        allowed: false,
        reason: `Host "${candidateHost}" is outside allowed hosts`,
      };
    }
  }

  const targetPath = getPathAndSearch(normalized);

  for (const rawExclude of scope.excludePatterns) {
    const re = compilePattern(rawExclude);
    if (!re) continue;
    if (re.test(normalized) || re.test(targetPath)) {
      return {
        allowed: false,
        reason: `Matched exclude pattern "${rawExclude.trim()}"`,
      };
    }
  }

  const activeIncludes = scope.includePatterns.map((s) => s.trim()).filter(Boolean);
  if (activeIncludes.length > 0) {
    const matched = activeIncludes.some((rawInclude) => {
      const re = compilePattern(rawInclude);
      if (!re) return false;
      return re.test(normalized) || re.test(targetPath);
    });
    if (!matched) {
      return {
        allowed: false,
        reason: 'Did not match any include pattern',
      };
    }
  }

  return { allowed: true, reason: 'Within crawl scope' };
}

/**
 * Checks whether a URL likely points to a plain-text / markdown document based on extension or content-type.
 */
export function detectDocumentKind(url: string, contentType?: string | null): 'html' | 'text' | 'other' {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) return 'html';
  if (ct.includes('text/plain') || ct.includes('text/markdown')) return 'text';

  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.txt') || clean.endsWith('.md') || clean.endsWith('.nfo')) return 'text';
  if (clean.endsWith('.html') || clean.endsWith('.htm') || clean.endsWith('.xhtml')) return 'html';
  if (/\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tar|mp3|mp4|woff2?|css|js|json)$/i.test(clean)) {
    return 'other';
  }
  return 'html';
}
