// Small IndexedDB wrapper. All work data lives here on the device, never online.
const DB_NAME = 'site-photos';
const VERSION = 1;
export const STORES = ['trips', 'areas', 'shots', 'photos'];
let dbp;

function openDB() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of STORES) {
          const os = db.createObjectStore(s, { keyPath: 'id' });
          if (s !== 'trips') os.createIndex('tripId', 'tripId');
        }
        db.createObjectStore('blobs');
        db.createObjectStore('kv');
      };
      r.onsuccess = () => {
        const db = r.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('Database blocked. Close other tabs of this app.'));
    });
  }
  return dbp;
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

async function run(store, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Save failed (storage may be full)'));
    Promise.resolve(fn(t)).then((r) => { result = r; }, (e) => { try { t.abort(); } catch {} reject(e); });
  });
}

export const get = (store, key) => run(store, 'readonly', (t) => req(t.objectStore(store).get(key)));
export const put = (store, val, key) => run(store, 'readwrite', (t) => req(key === undefined ? t.objectStore(store).put(val) : t.objectStore(store).put(val, key)));
export const del = (store, key) => run(store, 'readwrite', (t) => req(t.objectStore(store).delete(key)));
export const all = (store) => run(store, 'readonly', (t) => req(t.objectStore(store).getAll()));
export const byTrip = (store, tripId) => run(store, 'readonly', (t) => req(t.objectStore(store).index('tripId').getAll(tripId)));
export const allKeys = (store) => run(store, 'readonly', (t) => req(t.objectStore(store).getAllKeys()));
export async function putMany(store, vals) {
  return run(store, 'readwrite', (t) => { const os = t.objectStore(store); for (const v of vals) os.put(v); });
}
