// Computer side: keeps received photos in the app AND as real files in the chosen folder.
import * as store from './store.js';
import { computePaths } from './paths.js';
import { getFolder, folderPermission, writeFile, removeFile } from './folder.js';
import { makeThumb } from './photos.js';

let chain = Promise.resolve();
const serial = (fn) => (chain = chain.then(fn, fn));

async function grantedFolder() {
  const h = await getFolder();
  return (await folderPermission(h)) === 'granted' ? h : null;
}

/** Save one received file. Resolves only when it is in the app AND in the folder. */
export function saveReceivedFile(photoId, kind, blob, sha) {
  return serial(async () => {
    const root = await grantedFolder();
    if (!root) throw new Error('No folder access. Choose your Site Photos folder first.');
    await store.putBlob(photoId, kind, blob);
    let p = await store.getPhoto(photoId);
    const full = await store.getTripFull(p.tripId);
    const paths = computePaths(full).get(photoId);
    const rel = paths[kind];
    await writeFile(root, rel, blob);
    const oldRel = p.path?.[kind];
    if (oldRel && oldRel !== rel) await removeFile(root, oldRel);
    p = await store.getPhoto(photoId);
    await store.updatePhoto(photoId, { have: { ...(p.have || {}), [kind]: sha }, path: { ...(p.path || {}), [kind]: rel } }, { local: true });
    try {
      const { thumb, dims } = await makeThumb(blob);
      await store.putBlob(photoId, kind === 'orig' ? 'thumb' : 'markthumb', thumb);
      if (kind === 'orig') await store.updatePhoto(photoId, { w: dims.w, h: dims.h }, { local: true });
    } catch {}
  });
}

/** After labels/areas/names change on the computer, rename files in the folder to match. */
export function syncTripFolder(tripId) {
  return serial(async () => {
    const root = await grantedFolder();
    if (!root) return;
    const full = await store.getTripFull(tripId);
    if (!full) return;
    const paths = computePaths(full);
    for (const p of full.photos) {
      const want = paths.get(p.id);
      const cur = p.path || {};
      const upd = { ...cur };
      let dirty = false;
      for (const kind of ['orig', 'mark']) {
        if (!p.have?.[kind] || !want[kind] || cur[kind] === want[kind]) continue;
        const blob = await store.getBlob(p.id, kind);
        if (!blob) continue;
        await writeFile(root, want[kind], blob);
        if (cur[kind]) await removeFile(root, cur[kind]);
        upd[kind] = want[kind];
        dirty = true;
      }
      if (dirty) await store.updatePhoto(p.id, { path: upd }, { local: true });
    }
  });
}

let timers = {};
let started = false;
export function startFolderSync() {
  if (started) return;
  started = true;
  store.onChange((info) => {
    if (!info.tripId || info.local) return;
    clearTimeout(timers[info.tripId]);
    timers[info.tripId] = setTimeout(() => syncTripFolder(info.tripId).catch((e) => console.warn(e)), 800);
  });
}
