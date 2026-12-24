/** 本地持久化：IndexedDB 存媒体与日志，localStorage 存比赛状态与设置 */

const DB_NAME = 'fiba-referee-2026';
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('media')) {
        const s = db.createObjectStore('media', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('events')) {
        const s = db.createObjectStore('events', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    try { result = fn(s); } catch (e) { return reject(e); }
    t.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
    t.onerror = () => reject(t.error);
  });
}

export const store = {
  async putMedia(record) {
    try { return await tx('media', 'readwrite', s => s.put(record)); }
    catch (e) { console.warn('putMedia failed', e); return null; }
  },
  async getMedia(id) {
    try { return await tx('media', 'readonly', s => s.get(id)); }
    catch (e) { console.warn('getMedia failed', e); return null; }
  },
  async allMedia() {
    try {
      const rows = await tx('media', 'readonly', s => s.getAll());
      return (rows || []).sort((a, b) => b.createdAt - a.createdAt);
    } catch (e) { console.warn('allMedia failed', e); return []; }
  },
  async deleteMedia(id) {
    try { return await tx('media', 'readwrite', s => s.delete(id)); }
    catch (e) { console.warn('deleteMedia failed', e); }
  },
  async putEvent(record) {
    try { return await tx('events', 'readwrite', s => s.put(record)); }
    catch (e) { console.warn('putEvent failed', e); return null; }
  },
  async allEvents() {
    try {
      const rows = await tx('events', 'readonly', s => s.getAll());
      return (rows || []).sort((a, b) => b.createdAt - a.createdAt);
    } catch (e) { console.warn('allEvents failed', e); return []; }
  },
  async deleteEvent(id) {
    try { return await tx('events', 'readwrite', s => s.delete(id)); }
    catch (e) { console.warn('deleteEvent failed', e); }
  },
  async clearAll() {
    try {
      await tx('media', 'readwrite', s => s.clear());
      await tx('events', 'readwrite', s => s.clear());
    } catch (e) { console.warn('clearAll failed', e); }
  },
};

export const local = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem('fiba2026:' + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('fiba2026:' + key, JSON.stringify(value)); } catch (e) { console.warn('local.set', e); }
  },
  remove(key) {
    try { localStorage.removeItem('fiba2026:' + key); } catch {}
  },
};
