// arquivo: frontend/src/services/offlineCache.js
// Cache local persistente via IndexedDB para modo somente leitura offline (Opção 1).

const DB_NAME = 'levihub_offline_v1';
const DB_VERSION = 1;
const STORE_NAME = 'api_cache';
const LAST_SYNC_KEY = 'levihub_last_offline_sync';
const CACHED_UID_KEY = 'levihub_cached_uid';

let dbPromise = null;

const openDB = () => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
};

export const getCachedJson = async (key) => {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

export const setCachedJson = async (key, data) => {
  const db = await openDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ key, data, updatedAt: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
};

export const clearUserOfflineCache = async () => {
  try {
    localStorage.removeItem(CACHED_UID_KEY);
    localStorage.removeItem(LAST_SYNC_KEY);
  } catch {}

  const db = await openDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = req.result || [];
        keys.forEach((k) => {
          // Mantém apenas o catálogo global público dos visitantes
          if (k !== '/musicas/catalogo-offline?escopo=global') {
            store.delete(k);
          }
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const ensureCacheBelongsToUser = async (userId) => {
  if (!userId) return;
  try {
    const uidStr = String(userId);
    const prevUid = localStorage.getItem(CACHED_UID_KEY);
    if (prevUid && prevUid !== uidStr) {
      await clearUserOfflineCache();
    }
    localStorage.setItem(CACHED_UID_KEY, uidStr);
  } catch {}
};

export const getLastOfflineSync = () => {
  try {
    const raw = localStorage.getItem(LAST_SYNC_KEY);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
};

export const setLastOfflineSync = (ts = Date.now()) => {
  try {
    localStorage.setItem(LAST_SYNC_KEY, String(ts));
  } catch {}
};
