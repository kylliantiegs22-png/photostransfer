// Zip files: phone backup / fallback, and import on the computer.
import { Zip, ZipPassThrough, strToU8, unzipSync, strFromU8 } from 'fflate';
import * as store from './store.js';
import { computePaths, tripFolderName } from './paths.js';
import { sha256, todayISO, safeName } from './util.js';

export const DATA_FILE = 'site-photos-data.json';

/** Streamed zip; keeps memory low on iPhone by turning chunks into Blobs as it goes. */
export async function buildZip(entries, onProgress) {
  const parts = [];
  let pending = [], pendingSize = 0;
  let resolveDone, rejectDone;
  const done = new Promise((r, j) => { resolveDone = r; rejectDone = j; });
  const zip = new Zip((err, chunk, final) => {
    if (err) return rejectDone(err);
    pending.push(chunk);
    pendingSize += chunk.length;
    if (pendingSize > 8e6 || final) { parts.push(new Blob(pending)); pending = []; pendingSize = 0; }
    if (final) resolveDone();
  });
  let i = 0;
  for (const e of entries) {
    const f = new ZipPassThrough(e.path);
    f.mtime = new Date();
    zip.add(f);
    const data = e.blob ? new Uint8Array(await e.blob.arrayBuffer()) : e.bytes || strToU8(e.text);
    f.push(data, true);
    onProgress?.(++i, entries.length);
  }
  zip.end();
  await done;
  return new Blob(parts, { type: 'application/zip' });
}

/** Record set for one trip, with each photo's file paths inside the zip. */
export function tripData(full, paths, filesIncluded) {
  return {
    format: 'site-photos', version: 1, createdAt: new Date().toISOString(),
    trip: store.exportRecord('trips', full.trip),
    areas: full.areas.map((a) => store.exportRecord('areas', a)),
    shots: full.shots.map((s) => store.exportRecord('shots', s)),
    photos: full.photos.map((p) => ({ ...store.exportRecord('photos', p), files: filesIncluded(p, paths.get(p.id)) })),
  };
}

/** Phone: one zip holding one or more trips (full-quality originals + marked-up copies). */
export async function makeBackupZip(tripIds, onProgress) {
  const entries = [];
  let photoCount = 0, missing = 0;
  const fulls = [];
  for (const id of tripIds) fulls.push(await store.getTripFull(id));
  for (const full of fulls) {
    const paths = computePaths(full);
    const included = new Map();
    for (const p of full.photos) {
      const pp = paths.get(p.id);
      const files = {};
      const orig = await store.getBlob(p.id, 'orig');
      if (orig) { entries.push({ path: pp.orig, blob: orig }); files.orig = pp.orig; photoCount++; } else missing++;
      if (p.mark) { const m = await store.getBlob(p.id, 'mark'); if (m) { entries.push({ path: pp.mark, blob: m }); files.mark = pp.mark; } }
      included.set(p.id, files);
    }
    const data = tripData(full, paths, (p) => included.get(p.id));
    entries.push({ path: `${tripFolderName(full.trip)}/${DATA_FILE}`, text: JSON.stringify(data, null, 1) });
  }
  const blob = await buildZip(entries, onProgress);
  const name = fulls.length === 1
    ? `Site Photos backup - ${tripFolderName(fulls[0].trip)}.zip`
    : `Site Photos backup - ${todayISO()} (${fulls.length} trips).zip`;
  return { blob, name: safeName(name.replace(/\.zip$/, '')) + '.zip', photoCount, missing };
}

/** Computer: import a zip made by the phone. Every file is checked against its fingerprint. */
export async function importZip(file, saveFile, onProgress) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let files;
  try { files = unzipSync(bytes); } catch { throw new Error('This file is not a zip from Site Photos, or it is damaged.'); }
  const dataPaths = Object.keys(files).filter((k) => k === DATA_FILE || k.endsWith('/' + DATA_FILE));
  if (!dataPaths.length) throw new Error('No Site Photos data found in this zip.');
  const result = { trips: 0, photos: 0, skipped: 0, bad: 0 };
  const jobs = [];
  for (const dp of dataPaths) {
    const data = JSON.parse(strFromU8(files[dp]));
    if (data.format !== 'site-photos') continue;
    await store.mergeRecord('trips', data.trip);
    for (const a of data.areas) await store.mergeRecord('areas', a);
    for (const s of data.shots) await store.mergeRecord('shots', s);
    for (const p of data.photos) {
      const { files: pf, ...rec } = p;
      await store.mergeRecord('photos', rec);
      for (const kind of ['orig', 'mark']) if (pf?.[kind] && rec[kind]) jobs.push({ id: rec.id, kind, path: pf[kind], sha: rec[kind].sha, type: rec[kind].type || 'image/jpeg' });
    }
    store.changed({ tripId: data.trip.id });
    result.trips++;
  }
  let i = 0;
  for (const j of jobs) {
    onProgress?.(++i, jobs.length);
    const local = await store.getPhoto(j.id);
    if (local?.have?.[j.kind] === j.sha) { result.skipped++; continue; }
    const b = files[j.path];
    if (!b || (await sha256(b)) !== j.sha) { result.bad++; continue; }
    await saveFile(j.id, j.kind, new Blob([b], { type: j.type }), j.sha);
    if (j.kind === 'orig') result.photos++;
  }
  return result;
}
