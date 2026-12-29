import type { CrawlProfile, FolioDatabase } from '../types';

const DB_NAME = 'folioindex-workspace';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const KEY_DATABASE = 'active-database';
const KEY_PROFILES = 'crawl-profiles';

function openStore(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openStore();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openStore();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadPersistedDatabase(): Promise<FolioDatabase | null> {
  return idbGet<FolioDatabase>(KEY_DATABASE);
}

export async function savePersistedDatabase(database: FolioDatabase): Promise<void> {
  await idbSet(KEY_DATABASE, database);
}

export async function loadPersistedProfiles(): Promise<CrawlProfile[] | null> {
  return idbGet<CrawlProfile[]>(KEY_PROFILES);
}

export async function savePersistedProfiles(profiles: CrawlProfile[]): Promise<void> {
  await idbSet(KEY_PROFILES, profiles);
}
