import { useState, useEffect, useRef } from 'preact/hooks';
import { useBlobUrl } from './hooks.js';
import { ensureThumb } from '../photos.js';

export const go = (h) => { location.hash = h; };
export const back = (fallback = '#/') => go(fallback);

const I = {
  back: 'M15 18l-6-6 6-6', camera: 'M3 8h3l2-3h8l2 3h3v12H3z M12 17a4 4 0 100-8 4 4 0 000 8z', plus: 'M12 5v14M5 12h14',
  check: 'M5 13l4 4L19 7', chevron: 'M9 6l6 6-6 6', grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  send: 'M4 12l16-8-6 16-3-7z', image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4', info: 'M12 8h.01M11 12h1v5h1 M12 3a9 9 0 100 18 9 9 0 000-18z',
  pen: 'M4 20l4-1 11-11-3-3L5 16z', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', save: 'M5 4h11l3 3v13H5z M8 4v5h7V4 M8 20v-6h8v6',
  computer: 'M3 5h18v11H3z M8 20h8 M12 16v4', folder: 'M3 6h6l2 2h10v11H3z', zip: 'M6 3h9l4 4v14H6z M11 3v2 M11 7v2 M11 11v2 M10 15h2v3h-2z',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 18h2v2h-2z M18 14h2 M14 18h2v2', x: 'M6 6l12 12M18 6L6 18',
  undo: 'M9 14L4 9l5-5 M4 9h10a6 6 0 010 12h-3', map: 'M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12z M12 11a2 2 0 100-4 2 2 0 000 4z',
  pdf: 'M6 3h9l4 4v14H6z M9 13h6 M9 17h6', edit: 'M4 20h4L19 9l-4-4L4 16z', up: 'M12 19V5 M6 11l6-6 6 6', down: 'M12 5v14 M6 13l6 6 6-6',
};
export function Icon({ name, size = 24 }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={I[name]} />
    </svg>
  );
}

export function TopBar({ title, sub, onBack, backHref, right }) {
  return (
    <header class="topbar">
      {(onBack || backHref) && (
        <button class="iconbtn" aria-label="Back" onClick={onBack || (() => back(backHref))}><Icon name="back" size={28} /></button>
      )}
      <div class="tb-title">
        <h1>{title}</h1>
        {sub && <div class="tb-sub">{sub}</div>}
      </div>
      {right}
    </header>
  );
}

export function Thumb({ photo, onClick, big }) {
  const [v, setV] = useState(0);
  const url = useBlobUrl(photo.id, photo.mark ? ['markthumb', 'thumb'] : ['thumb'], [photo.mark?.sha, v]);
  useEffect(() => { ensureThumb(photo.id).then((made) => made && setV((x) => x + 1)); }, [photo.id]);
  return (
    <button class={'thumb' + (big ? ' big' : '')} onClick={onClick} aria-label={`Open photo ${photo.label || ''}`}>
      {url ? <img src={url} alt="" loading="lazy" /> : <span class="thumb-ph"><Icon name="image" /></span>}
      {photo.mark && <span class="badge-mark">Marked</span>}
      {photo.comment && <span class="badge-note">Note</span>}
    </button>
  );
}

export function Progress({ value, max, label }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div class="progress" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label={label || 'Progress'}>
      <div class="progress-bar" style={{ width: pct + '%' }} />
    </div>
  );
}

// ---- dialogs and toasts (global, promise-based) -------------------------------------
let setDialogGlobal = null, setToastGlobal = null;
export function confirmBox({ title, text, ok = 'OK', cancel = 'Cancel', danger = false, extra }) {
  return new Promise((resolve) => setDialogGlobal?.({ title, text, ok, cancel, danger, extra, resolve }));
}
export function toast(text, kind = 'ok') { setToastGlobal?.({ text, kind, at: Date.now() }); }

export function Overlays() {
  const [d, setD] = useState(null);
  const [t, setT] = useState(null);
  setDialogGlobal = setD; setToastGlobal = setT;
  useEffect(() => { if (!t) return; const x = setTimeout(() => setT(null), 4000); return () => clearTimeout(x); }, [t]);
  const close = (v) => { d.resolve(v); setD(null); };
  return (
    <>
      {d && (
        <div class="modal-bg" onClick={(e) => e.target === e.currentTarget && close(false)}>
          <div class="modal" role="dialog" aria-modal="true" aria-label={d.title}>
            <h2>{d.title}</h2>
            {d.text && <p>{d.text}</p>}
            {d.extra}
            <div class="modal-actions">
              {d.cancel && <button class="btn" onClick={() => close(false)}>{d.cancel}</button>}
              <button class={'btn ' + (d.danger ? 'danger' : 'primary')} onClick={() => close(true)}>{d.ok}</button>
            </div>
          </div>
        </div>
      )}
      {t && <div class={'toast ' + t.kind} role="status">{t.text}</div>}
    </>
  );
}

/** Hidden file input opened by a normal button (camera or photo library). */
export function PhotoButton({ onFiles, capture = true, multiple = false, class: cls = 'btn primary', children, label, testid }) {
  const ref = useRef();
  return (
    <>
      <button class={cls} onClick={() => ref.current.click()} aria-label={label} data-testid={testid}>{children}</button>
      <input ref={ref} type="file" accept="image/*" capture={capture ? 'environment' : undefined} multiple={multiple} hidden
        onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} />
    </>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      {children}
      {hint && <span class="field-hint">{hint}</span>}
    </label>
  );
}

export function SaveState({ state }) {
  return <span class={'savestate ' + state} aria-live="polite">{state === 'dirty' ? 'Saving...' : state === 'saved' ? 'Saved' : ''}</span>;
}
