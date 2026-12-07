import * as db from './db.js';
import { uid, todayISO } from './util.js';

// ---- change notifications -------------------------------------------------
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function changed(info = {}) { for (const f of [...listeners]) { try { f(info); } catch (e) { console.error(e); } } }

const now = () => Date.now();
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0);

// ---- key/value settings -------------------------------------------------------
export const kvGet = (k) => db.get('kv', k);
export const kvSet = async (k, v) => { await db.put('kv', v, k); changed({ kv: k }); };

// ---- trips ----------------------------------------------------------------
export async function listTrips() {
  const trips = await db.all('trips');
  return trips.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
}
export const getTrip = (id) => db.get('trips', id);

export async function createTrip({ name, date, site = '', notes = '' }) {
  const t = { id: uid(), name: name.trim() || 'Site trip', date: date || todayISO(), site: site.trim(), notes: notes.trim(), createdAt: now(), updatedAt: now(), sentAt: 0 };
  await db.put('trips', t);
  changed({ tripId: t.id });
  return t;
}
export async function updateTrip(id, patch) {
  const t = await db.get('trips', id);
  if (!t) return;
  await db.put('trips', { ...t, ...patch, updatedAt: now() });
  changed({ tripId: id });
}
/** Local-only fields (never bump updatedAt). */
export async function setTripLocal(id, patch) {
  const t = await db.get('trips', id);
  if (!t) return;
  await db.put('trips', { ...t, ...patch });
  changed({ tripId: id, local: true });
}

export async function getTripFull(id) {
  const [trip, areas, shots, photos] = await Promise.all([
    db.get('trips', id), db.byTrip('areas', id), db.byTrip('shots', id), db.byTrip('photos', id)
  ]);
  if (!trip) return null;
  areas.sort(byOrder);
  shots.sort(byOrder);
  photos.sort((a, b) => (a.takenAt || '').localeCompare(b.takenAt || '') || a.id.localeCompare(b.id));
  return { trip, areas, shots, photos };
}

export async function deleteTrip(id) {
  const full = await getTripFull(id);
  if (!full) return;
  for (const p of full.photos) await deletePhotoRecord(p.id);
  for (const s of full.shots) await db.del('shots', s.id);
  for (const a of full.areas) await db.del('areas', a.id);
  await db.del('trips', id);
  changed({ tripId: id });
}

// ---- areas ------------------------------------------------------------------
export async function addArea(tripId, name) {
  const areas = await db.byTrip('areas', tripId);
  const a = { id: uid(), tripId, name: name.trim() || 'Area', order: areas.length ? Math.max(...areas.map((x) => x.order ?? 0)) + 1 : 0, createdAt: now(), updatedAt: now() };
  await db.put('areas', a);
  changed({ tripId });
  return a;
}
export async function updateArea(id, patch) {
  const a = await db.get('areas', id);
  if (!a) return;
  await db.put('areas', { ...a, ...patch, updatedAt: now() });
  changed({ tripId: a.tripId });
}
export async function reorderAreas(tripId, ids) {
  const areas = await db.byTrip('areas', tripId);
  const t = now();
  const upd = areas.map((a) => ({ ...a, order: ids.indexOf(a.id), updatedAt: ids.indexOf(a.id) !== a.order ? t : a.updatedAt }));
  await db.putMany('areas', upd);
  changed({ tripId });
}
export async function deleteArea(id) {
  const a = await db.get('areas', id);
  if (!a) return;
  const photos = (await db.byTrip('photos', a.tripId)).filter((p) => p.areaId === id);
  if (photos.length) throw new Error('Move or delete the photos in this area first.');
  const shots = (await db.byTrip('shots', a.tripId)).filter((s) => s.areaId === id);
  for (const s of shots) await db.del('shots', s.id);
  await db.del('areas', id);
  changed({ tripId: a.tripId });
}

// ---- shot list ------------------------------------------------------------------
export async function addShot(areaId, text) {
  const area = await db.get('areas', areaId);
  const shots = (await db.byTrip('shots', area.tripId)).filter((s) => s.areaId === areaId);
  const s = { id: uid(), tripId: area.tripId, areaId, text: text.trim(), checked: false, order: shots.length ? Math.max(...shots.map((x) => x.order ?? 0)) + 1 : 0, createdAt: now(), updatedAt: now() };
  await db.put('shots', s);
  changed({ tripId: area.tripId });
  return s;
}
export async function updateShot(id, patch) {
  const s = await db.get('shots', id);
  if (!s) return;
  await db.put('shots', { ...s, ...patch, updatedAt: now() });
  changed({ tripId: s.tripId });
}
export async function deleteShot(id) {
  const s = await db.get('shots', id);
  if (!s) return;
  const photos = (await db.byTrip('photos', s.tripId)).filter((p) => p.shotId === id);
  for (const p of photos) await db.put('photos', { ...p, shotId: null, updatedAt: now() });
  await db.del('shots', id);
  changed({ tripId: s.tripId });
}

// ---- photos --------------------------------------------------------------------
export const getPhoto = (id) => db.get('photos', id);
export const getBlob = (photoId, kind) => db.get('blobs', `${photoId}:${kind}`);
export const putBlob = (photoId, kind, blob) => db.put('blobs', blob, `${photoId}:${kind}`);
export const delBlob = (photoId, kind) => db.del('blobs', `${photoId}:${kind}`);

export async function savePhotoRecord(p) {
  await db.put('photos', p);
  changed({ tripId: p.tripId, photoId: p.id });
}
export async function updatePhoto(id, patch, { local = false } = {}) {
  const p = await db.get('photos', id);
  if (!p) return;
  const np = { ...p, ...patch };
  if (!local) np.updatedAt = now();
  await db.put('photos', np);
  changed({ tripId: p.tripId, photoId: id, local });
  return np;
}
async function deletePhotoRecord(id) {
  for (const k of ['orig', 'mark', 'thumb']) await delBlob(id, k);
  await db.del('photos', id);
}
export async function deletePhoto(id) {
  const p = await db.get('photos', id);
  if (!p) return;
  await deletePhotoRecord(id);
  changed({ tripId: p.tripId, photoId: id });
}

// ---- sending status (phone side) ---------------------------------------------
/** True when the computer has confirmed every file of this photo. */
export const isPhotoSent = (p) =>
  !!(p.orig && p.sent && p.sent.orig === p.orig.sha && (!p.mark || p.sent.mark === p.mark.sha));

export function tripLastChange(full) {
  let m = full.trip.updatedAt || 0;
  for (const list of [full.areas, full.shots, full.photos]) for (const r of list) m = Math.max(m, r.updatedAt || 0);
  return m;
}
export function tripStatus(full) {
  const unsent = full.photos.filter((p) => !isPhotoSent(p));
  const oldest = unsent.reduce((m, p) => Math.min(m, p.createdAt || Date.now()), Infinity);
  return {
    total: full.photos.length,
    unsent: unsent.length,
    unsentBytes: unsent.reduce((s, p) => s + (p.orig?.size || 0) + (p.mark?.size || 0), 0),
    planChanged: tripLastChange(full) > (full.trip.sentAt || 0),
    oldestUnsent: unsent.length ? oldest : null,
    freeable: full.photos.filter((p) => isPhotoSent(p) && !p.freed),
  };
}

export async function allTripsFull() {
  const trips = await listTrips();
  return Promise.all(trips.map((t) => getTripFull(t.id)));
}

export async function overallStatus() {
  const fulls = await allTripsFull();
  let unsent = 0, oldest = null, freeable = 0, freeableBytes = 0;
  for (const f of fulls) {
    const s = tripStatus(f);
    unsent += s.unsent;
    if (s.oldestUnsent && (!oldest || s.oldestUnsent < oldest)) oldest = s.oldestUnsent;
    freeable += s.freeable.length;
    freeableBytes += s.freeable.reduce((a, p) => a + (p.orig?.size || 0) + (p.mark?.size || 0), 0);
  }
  return { unsent, oldest, freeable, freeableBytes, trips: fulls };
}

/** Remove full-size files from the phone, but ONLY for photos the computer confirmed. Thumbnails stay. */
export async function freeUpSpace() {
  const photos = await db.all('photos');
  let n = 0;
  for (const p of photos) {
    if (!isPhotoSent(p) || p.freed) continue;
    await delBlob(p.id, 'orig');
    if (p.mark) await delBlob(p.id, 'mark');
    await db.put('photos', { ...p, freed: true });
    n++;
  }
  changed({});
  return n;
}

// ---- merging records from the other device ---------------------------------------
const LOCAL_PHOTO_FIELDS = ['sent', 'freed', 'path', 'have'];
const FILE_FIELDS = ['orig', 'mark', 'markOps'];
const LOCAL_TRIP_FIELDS = ['sentAt'];

/** Last-write-wins merge by updatedAt. Keeps this device's local-only fields. */
export async function mergeRecord(store, incoming) {
  const cur = await db.get(store, incoming.id);
  const localFields = store === 'photos' ? LOCAL_PHOTO_FIELDS : store === 'trips' ? LOCAL_TRIP_FIELDS : [];
  const clean = { ...incoming };
  for (const f of localFields) delete clean[f];
  if (!cur) {
    if (store === 'trips') clean.sentAt = 0;
    if (store === 'photos') clean.have = {};
    await db.put(store, clean);
    return true;
  }
  let merged = null;
  if ((incoming.updatedAt || 0) > (cur.updatedAt || 0)) merged = { ...cur, ...clean };
  // The phone is the only device that makes photo files, so file info always follows it.
  if (store === 'photos') {
    const fileChanged = FILE_FIELDS.some((f) => JSON.stringify(cur[f] ?? null) !== JSON.stringify(clean[f] ?? null));
    if (fileChanged) { merged = merged || { ...cur }; for (const f of FILE_FIELDS) merged[f] = clean[f] ?? null; }
  }
  if (!merged) return false;
  await db.put(store, merged);
  return true;
}

/** Strip local-only fields before sending a record to the other device. */
export function exportRecord(store, r) {
  const c = { ...r };
  const lf = store === 'photos' ? LOCAL_PHOTO_FIELDS : store === 'trips' ? LOCAL_TRIP_FIELDS : [];
  for (const f of lf) delete c[f];
  return c;
}

export async function mergePlan({ trip, areas, shots }) {
  await mergeRecord('trips', trip);
  for (const a of areas) await mergeRecord('areas', a);
  for (const s of shots) await mergeRecord('shots', s);
  changed({ tripId: trip.id });
}
