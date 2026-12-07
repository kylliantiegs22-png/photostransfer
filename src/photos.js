import { gps as exifGps, parse as exifParse } from 'exifr';
import { uid, sha256 } from './util.js';
import * as store from './store.js';

let lastFix = null;
let watchId = null;
/** Start listening for location so a fix is ready when a photo is taken. */
export function warmUpGps() {
  if (!('geolocation' in navigator) || watchId !== null) return;
  try {
    watchId = navigator.geolocation.watchPosition(
      (pos) => { lastFix = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 0), at: Date.now() }; },
      () => {},
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 }
    );
  } catch {}
}
export function stopGps() {
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
}
function deviceGps(timeout = 8000) {
  if (lastFix && Date.now() - lastFix.at < 120000) return Promise.resolve({ ...lastFix, source: 'phone' });
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), timeout);
    navigator.geolocation.getCurrentPosition(
      (pos) => { clearTimeout(t); resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 0), source: 'phone' }); },
      () => { clearTimeout(t); resolve(null); },
      { enableHighAccuracy: true, maximumAge: 60000, timeout }
    );
  });
}

export async function makeThumb(blob, max = 480) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const dims = { w: bmp.width, h: bmp.height };
  bmp.close?.();
  const thumb = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  c.width = c.height = 0;
  return { thumb, dims };
}

/**
 * Save one photo. The original file is kept byte for byte.
 * The record is saved first so nothing is lost if later steps fail.
 */
export async function addPhoto({ tripId, areaId = null, shotId = null, label = '', file, fromCamera = true }) {
  const buf = await file.arrayBuffer(); // copy now: iOS may drop the temp camera file later
  const type = file.type || 'image/jpeg';
  const blob = new Blob([buf], { type });
  const sha = await sha256(buf);
  const id = uid();
  let takenAt = new Date().toISOString();
  let gps = null;
  try {
    const g = await exifGps(buf);
    if (g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude)) gps = { lat: g.latitude, lng: g.longitude, source: 'photo' };
  } catch {}
  if (!fromCamera) {
    try {
      const ex = await exifParse(buf, ['DateTimeOriginal']);
      if (ex?.DateTimeOriginal instanceof Date) takenAt = ex.DateTimeOriginal.toISOString();
      else if (file.lastModified) takenAt = new Date(file.lastModified).toISOString();
    } catch {}
  }
  const rec = {
    id, tripId, areaId, shotId, label, comment: '', takenAt, gps,
    orig: { sha, size: blob.size, type, name: file.name || 'photo.jpg' },
    mark: null, markOps: null, sent: {}, freed: false,
    createdAt: Date.now(), updatedAt: Date.now()
  };
  await store.putBlob(id, 'orig', blob);
  await store.savePhotoRecord(rec);
  // Extra steps: thumbnail and location (never block saving on these)
  try {
    const { thumb, dims } = await makeThumb(blob);
    await store.putBlob(id, 'thumb', thumb);
    await store.updatePhoto(id, { w: dims.w, h: dims.h }, { local: true });
  } catch (e) { console.warn('thumb failed', e); }
  if (!gps && fromCamera) {
    const g = await deviceGps();
    if (g) await store.updatePhoto(id, { gps: g }, { local: true });
  }
  return id;
}

// ---- markup drawing ------------------------------------------------------------
export const COLORS = { red: '#e3000f', yellow: '#ffd400', blue: '#0057ff', white: '#ffffff', black: '#000000' };

export function drawOps(ctx, W, H, ops) {
  const base = Math.min(W, H);
  for (const op of ops) {
    const col = COLORS[op.color] || op.color || COLORS.red;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const lw = Math.max(2, (op.w || 0.008) * base);
    ctx.lineWidth = lw;
    if (op.tool === 'pen' && op.pts?.length) {
      ctx.beginPath();
      ctx.moveTo(op.pts[0][0] * W, op.pts[0][1] * H);
      for (const [x, y] of op.pts.slice(1)) ctx.lineTo(x * W, y * H);
      if (op.pts.length === 1) ctx.lineTo(op.pts[0][0] * W + 0.1, op.pts[0][1] * H);
      ctx.stroke();
    } else if (op.tool === 'arrow') {
      const x1 = op.x1 * W, y1 = op.y1 * H, x2 = op.x2 * W, y2 = op.y2 * H;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(lw * 4, base * 0.035);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - Math.cos(ang) * head * 0.6, y2 - Math.sin(ang) * head * 0.6); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
      ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill();
    } else if (op.tool === 'circle') {
      const cx = ((op.x1 + op.x2) / 2) * W, cy = ((op.y1 + op.y2) / 2) * H;
      const rx = Math.max(2, Math.abs(op.x2 - op.x1) * W / 2), ry = Math.max(2, Math.abs(op.y2 - op.y1) * H / 2);
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (op.tool === 'text' && op.text) {
      const size = Math.max(12, (op.size || 0.05) * base);
      ctx.font = `bold ${size}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, size / 7);
      ctx.strokeStyle = op.color === 'black' ? '#ffffff' : '#000000';
      ctx.strokeText(op.text, op.x * W, op.y * H);
      ctx.fillText(op.text, op.x * W, op.y * H);
    }
    ctx.restore();
  }
}

const MAX_PIXELS = 16_000_000; // iPhone canvas limit is about 16.7 million pixels

/** Render a marked-up copy. The original is never changed. */
export async function renderMarkup(origBlob, ops) {
  const bmp = await createImageBitmap(origBlob);
  const s = Math.min(1, Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height)));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  drawOps(ctx, c.width, c.height, ops);
  const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  c.width = c.height = 0;
  if (!out) throw new Error('Could not make the marked-up copy (not enough memory).');
  return out;
}

export async function saveMarkup(photoId, ops) {
  const p = await store.getPhoto(photoId);
  const orig = await store.getBlob(photoId, 'orig');
  if (!orig) throw new Error('The full photo is no longer on this phone.');
  if (!ops.length) {
    await store.delBlob(photoId, 'mark');
    await store.updatePhoto(photoId, { mark: null, markOps: null });
    return;
  }
  const blob = await renderMarkup(orig, ops);
  const sha = await sha256(blob);
  await store.putBlob(photoId, 'mark', blob);
  await store.updatePhoto(photoId, { mark: { sha, size: blob.size, type: 'image/jpeg' }, markOps: ops });
  try { const { thumb } = await makeThumb(blob); await store.putBlob(photoId, 'markthumb', thumb); } catch {}
  return p;
}

/** Downscaled JPEG for reports. */
export async function scaledJpeg(blob, max = 1600, q = 0.85) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
  const res = { blob: out, w: c.width, h: c.height };
  c.width = c.height = 0;
  return res;
}

const thumbJobs = new Map();
/** Rebuild a missing preview (e.g. the app was closed right after taking a photo). */
export function ensureThumb(photoId) {
  if (thumbJobs.has(photoId)) return thumbJobs.get(photoId);
  const job = (async () => {
    if (await store.getBlob(photoId, 'thumb')) return false;
    const orig = await store.getBlob(photoId, 'orig');
    if (!orig) return false;
    const { thumb, dims } = await makeThumb(orig);
    await store.putBlob(photoId, 'thumb', thumb);
    await store.updatePhoto(photoId, { w: dims.w, h: dims.h }, { local: true });
    return true;
  })().catch(() => false).finally(() => thumbJobs.delete(photoId));
  thumbJobs.set(photoId, job);
  return job;
}
