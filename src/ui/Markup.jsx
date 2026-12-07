import { useState, useEffect, useRef } from 'preact/hooks';
import * as store from '../store.js';
import { Icon, go, toast } from './common.jsx';
import { drawOps, COLORS, saveMarkup } from '../photos.js';

const TOOLS = [['pen', 'Pen'], ['arrow', 'Arrow'], ['circle', 'Circle'], ['text', 'Text']];

export function Markup({ id }) {
  const [p, setP] = useState(null);
  const [ops, setOps] = useState([]);
  const [tool, setTool] = useState('arrow');
  const [color, setColor] = useState('red');
  const [textAt, setTextAt] = useState(null);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const canvas = useRef(), wrap = useRef(), base = useRef(null), live = useRef(null), dims = useRef(null);

  useEffect(() => {
    (async () => {
      const ph = await store.getPhoto(id);
      const blob = ph && (await store.getBlob(id, 'orig'));
      if (!blob) { setErr('The full photo is not on this phone.'); return; }
      setP(ph);
      setOps(ph.markOps || []);
      const bmp = await createImageBitmap(blob);
      dims.current = { w: bmp.width, h: bmp.height };
      const box = wrap.current.getBoundingClientRect();
      const s = Math.min(box.width / bmp.width, box.height / bmp.height);
      const dpr = Math.min(2, devicePixelRatio || 1);
      const cw = Math.round(bmp.width * s), ch = Math.round(bmp.height * s);
      const b = document.createElement('canvas');
      b.width = cw * dpr; b.height = ch * dpr;
      b.getContext('2d').drawImage(bmp, 0, 0, b.width, b.height);
      bmp.close?.();
      base.current = b;
      const c = canvas.current;
      c.width = b.width; c.height = b.height;
      c.style.width = cw + 'px'; c.style.height = ch + 'px';
      redraw(ph.markOps || []);
    })().catch((e) => setErr(e.message));
  }, [id]);

  const redraw = (list, extra) => {
    const c = canvas.current;
    if (!c || !base.current) return;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(base.current, 0, 0);
    drawOps(ctx, c.width, c.height, extra ? [...list, extra] : list);
  };
  useEffect(() => redraw(ops), [ops]);

  const pos = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const down = (e) => {
    if (!base.current) return;
    e.preventDefault();
    canvas.current.setPointerCapture?.(e.pointerId);
    const [x, y] = pos(e);
    if (tool === 'text') { setTextAt({ x, y }); setText(''); return; }
    live.current = tool === 'pen' ? { tool, color, w: 0.007, pts: [[x, y]] } : { tool, color, w: 0.008, x1: x, y1: y, x2: x, y2: y };
    redraw(ops, live.current);
  };
  const move = (e) => {
    const l = live.current;
    if (!l) return;
    const [x, y] = pos(e);
    if (l.tool === 'pen') l.pts.push([+x.toFixed(4), +y.toFixed(4)]);
    else { l.x2 = x; l.y2 = y; }
    redraw(ops, l);
  };
  const up = () => {
    const l = live.current;
    live.current = null;
    if (!l) return;
    if (l.tool !== 'pen' && Math.hypot(l.x2 - l.x1, l.y2 - l.y1) < 0.01) { redraw(ops); return; }
    setOps([...ops, l]);
  };
  const addText = (e) => {
    e.preventDefault();
    if (text.trim()) setOps([...ops, { tool: 'text', color, x: textAt.x, y: textAt.y, text: text.trim(), size: 0.05 }]);
    setTextAt(null);
  };
  const save = async () => {
    setSaving(true);
    try { await saveMarkup(id, ops); toast(ops.length ? 'Marked-up copy saved. Original kept.' : 'Markup removed'); go(`#/photo/${id}`); }
    catch (e) { toast(e.message, 'bad'); setSaving(false); }
  };

  return (
    <div class="markup">
      <div class="mk-top">
        <button class="btn" onClick={() => go(`#/photo/${id}`)}><Icon name="x" /> Cancel</button>
        <button class="btn" onClick={() => setOps(ops.slice(0, -1))} disabled={!ops.length} aria-label="Undo"><Icon name="undo" /> Undo</button>
        <button class="btn primary" onClick={save} disabled={saving || !p}>{saving ? 'Saving...' : 'Save'}</button>
      </div>
      <div class="mk-stage" ref={wrap}>
        {err ? <p class="error">{err}</p> : (
          <canvas ref={canvas} class="mk-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="markup-canvas" />
        )}
        {textAt && (
          <form class="mk-text" onSubmit={addText}>
            <input value={text} onInput={(e) => setText(e.target.value)} placeholder="Type text" autoFocus aria-label="Text to add" />
            <button class="btn primary" type="submit">Add</button>
            <button class="btn" type="button" onClick={() => setTextAt(null)}>Cancel</button>
          </form>
        )}
      </div>
      <div class="mk-tools">
        <div class="seg tools" role="group" aria-label="Tool">
          {TOOLS.map(([t, l]) => <button key={t} class={tool === t ? 'on' : ''} aria-pressed={tool === t} onClick={() => setTool(t)}>{l}</button>)}
        </div>
        <div class="colors" role="group" aria-label="Colour">
          {Object.keys(COLORS).map((c) => (
            <button key={c} class={'swatch' + (color === c ? ' on' : '')} style={{ background: COLORS[c] }} aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
    </div>
  );
}
