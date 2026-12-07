import { useState, useEffect, useRef } from 'preact/hooks';
import * as store from '../store.js';

/** Re-runs an async query whenever data changes. */
export function useLive(fn, deps = []) {
  const [v, setV] = useState(undefined);
  useEffect(() => {
    let alive = true, n = 0;
    const run = () => { const my = ++n; fn().then((r) => { if (alive && my === n) setV(r); }, (e) => console.error(e)); };
    run();
    const off = store.onChange(run);
    return () => { alive = false; off(); };
  }, deps);
  return v;
}

export function useHash() {
  const [h, setH] = useState(location.hash || '#/');
  useEffect(() => {
    const f = () => setH(location.hash || '#/');
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h;
}

const wideQ = () => matchMedia('(min-width: 900px)');
export function useWide() {
  const [w, setW] = useState(wideQ().matches);
  useEffect(() => { const q = wideQ(); const f = () => setW(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return w;
}
export const isWide = () => wideQ().matches;

export function useObservable(obs) {
  const [s, setS] = useState(obs.state);
  useEffect(() => obs.subscribe(setS), [obs]);
  return s;
}

/** Object URL for a stored image; revoked automatically. */
export function useBlobUrl(photoId, kinds, deps = []) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true, u = null;
    (async () => {
      for (const k of [].concat(kinds)) {
        const b = await store.getBlob(photoId, k);
        if (b) { u = URL.createObjectURL(b); if (alive) setUrl(u); else URL.revokeObjectURL(u); return; }
      }
      if (alive) setUrl(null);
    })();
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [photoId, String(kinds), ...deps]);
  return url;
}

/** Debounced autosave for text fields. */
export function useAutosave(initial, save, delay = 400) {
  const [val, setVal] = useState(initial ?? '');
  const [state, setState] = useState('idle');
  const t = useRef();
  const latest = useRef(val);
  useEffect(() => { setVal(initial ?? ''); latest.current = initial ?? ''; }, [initial === undefined]);
  const flush = async () => { if (t.current) { clearTimeout(t.current); t.current = null; await save(latest.current); setState('saved'); } };
  const onInput = (v) => {
    setVal(v); latest.current = v; setState('dirty');
    clearTimeout(t.current);
    t.current = setTimeout(async () => { t.current = null; await save(latest.current); setState('saved'); }, delay);
  };
  useEffect(() => {
    const now = () => { if (t.current) { clearTimeout(t.current); t.current = null; save(latest.current); } };
    const onHide = () => { if (document.visibilityState === 'hidden') now(); };
    document.addEventListener('visibilitychange', onHide);
    addEventListener('pagehide', now);
    return () => { document.removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', now); now(); };
  }, []);
  return { val, onInput, state, flush };
}
