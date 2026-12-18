// Tiny IndexedDB wrapper. Every record has: id, updatedAt (ms), deleted (bool, tombstone for sync).
const DB_NAME = 'workout-catalog';
const DB_VERSION = 1;
export const STORES = ['programs', 'exercises', 'sessions', 'gyms', 'meta'];

let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function all(store, { includeDeleted = false } = {}) {
  const db = await open();
  const rows = await wrap(db.transaction(store).objectStore(store).getAll());
  return includeDeleted ? rows : rows.filter(r => !r.deleted);
}

export async function get(store, id) {
  const db = await open();
  const row = await wrap(db.transaction(store).objectStore(store).get(id));
  return row && !row.deleted ? row : null;
}

export async function put(store, row, { touch = true } = {}) {
  const db = await open();
  const rec = touch ? { ...row, updatedAt: Date.now() } : row;
  if (rec.deleted === undefined) rec.deleted = false;
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(rec);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  return rec;
}

export async function putMany(store, rows, opts) {
  for (const r of rows) await put(store, r, opts);
}

// Soft delete so the deletion can sync later.
export async function remove(store, id) {
  const db = await open();
  const row = await wrap(db.transaction(store).objectStore(store).get(id));
  if (!row) return;
  await put(store, { ...row, deleted: true });
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Ask the browser to keep our data even under storage pressure.
export async function persist() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}
