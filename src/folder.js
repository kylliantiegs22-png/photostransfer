// Saving files into a real folder on the computer (File System Access API, Chrome/Edge).
import { kvGet, kvSet } from './store.js';

export const supportsFolders = () => typeof window.showDirectoryPicker === 'function';
export const getFolder = () => kvGet('folder');

export async function pickFolder() {
  const h = await window.showDirectoryPicker({ id: 'site-photos', mode: 'readwrite', startIn: 'documents' });
  await kvSet('folder', h);
  return h;
}

/** 'granted' | 'prompt' | 'denied' | 'none' */
export async function folderPermission(h, request = false) {
  if (!h) return 'none';
  if (!h.queryPermission) return 'granted';
  const o = { mode: 'readwrite' };
  let s = await h.queryPermission(o);
  if (s !== 'granted' && request) s = await h.requestPermission(o);
  return s;
}

async function dirFor(root, parts, create) {
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}

export async function writeFile(root, rel, blob) {
  const parts = rel.split('/');
  const name = parts.pop();
  const dir = await dirFor(root, parts, true);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
  const back = await fh.getFile();
  if (back.size !== blob.size) throw new Error(`File did not save fully: ${rel}`);
}

export async function removeFile(root, rel) {
  const parts = rel.split('/');
  const name = parts.pop();
  try {
    const dir = await dirFor(root, parts, false);
    await dir.removeEntry(name);
    // tidy up empty folders
    for (let i = parts.length; i > 0; i--) {
      const parent = await dirFor(root, parts.slice(0, i - 1), false);
      const child = await parent.getDirectoryHandle(parts[i - 1]);
      let empty = true;
      for await (const _ of child.keys()) { empty = false; break; }
      if (!empty) break;
      await parent.removeEntry(parts[i - 1]);
    }
  } catch {}
}

export async function readFile(root, rel) {
  const parts = rel.split('/');
  const name = parts.pop();
  const dir = await dirFor(root, parts, false);
  return (await dir.getFileHandle(name)).getFile();
}
