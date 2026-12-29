import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDocumentKind,
  evaluateUrlScope,
  resolveUrl,
} from './urlScope';
import type { ScopeRule } from '../types';

const BASE_SCOPE: ScopeRule = {
  seedUrls: ['https://archive.example.org/index.html'],
  allowedHosts: ['archive.example.org'],
  includePatterns: ['/index*', '/authors/*', '/stories/*'],
  excludePatterns: ['*/forum/*', '*/login*', '*.png'],
  followLinksSelector: '.index-nav a',
  maxDepth: 2,
  maxPages: 50,
  delayMs: 100,
  waitForSelector: '',
  expectedText: '',
  timeoutMs: 5000,
  autoFlagOnMissing: true,
};

test('resolveUrl resolves relative links and strips fragments while rejecting dangerous schemes', () => {
  assert.equal(
    resolveUrl('../authors/mira-chen.html#bio', 'https://archive.example.org/indexes/main.html'),
    'https://archive.example.org/authors/mira-chen.html'
  );
  assert.equal(resolveUrl('javascript:alert(1)', 'https://archive.example.org/'), null);
  assert.equal(resolveUrl('data:text/html,hi', 'https://archive.example.org/'), null);
  assert.equal(
    resolveUrl('./authors/mira-chen.html', '/sample-archive/index.html'),
    '/sample-archive/authors/mira-chen.html'
  );
});

test('evaluateUrlScope enforces host confinement, exclude precedence, and include patterns', () => {
  assert.equal(
    evaluateUrlScope('https://archive.example.org/authors/mira-chen.html', BASE_SCOPE).allowed,
    true
  );
  assert.equal(
    evaluateUrlScope('https://archive.example.org/stories/salt.txt', BASE_SCOPE).allowed,
    true
  );
  assert.equal(
    evaluateUrlScope('https://other.example.org/authors/mira-chen.html', BASE_SCOPE).allowed,
    false
  );
  assert.equal(
    evaluateUrlScope('https://archive.example.org/forum/thread-1.html', BASE_SCOPE).allowed,
    false
  );
  assert.equal(
    evaluateUrlScope('https://archive.example.org/about/contact.html', BASE_SCOPE).allowed,
    false
  );
  assert.equal(
    evaluateUrlScope('https://archive.example.org/stories/cover.png', BASE_SCOPE).allowed,
    false
  );
});

test('evaluateUrlScope supports regex literal include patterns', () => {
  const scope: ScopeRule = {
    ...BASE_SCOPE,
    includePatterns: ['/^\\/stories\\/[a-z-]+\\.(txt|html)$/'],
  };
  assert.equal(
    evaluateUrlScope('https://archive.example.org/stories/salt-line.txt', scope).allowed,
    true
  );
  assert.equal(
    evaluateUrlScope('https://archive.example.org/stories/12345.pdf', scope).allowed,
    false
  );
});

test('detectDocumentKind identifies text, html, and binary assets', () => {
  assert.equal(detectDocumentKind('/stories/a.txt'), 'text');
  assert.equal(detectDocumentKind('/stories/a.html'), 'html');
  assert.equal(detectDocumentKind('/stories/no-ext', 'text/plain; charset=utf-8'), 'text');
  assert.equal(detectDocumentKind('/assets/photo.webp'), 'other');
});
