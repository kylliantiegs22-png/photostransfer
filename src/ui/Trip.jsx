import { useState, useRef, useEffect } from 'preact/hooks';
import * as store from '../store.js';
import { useLive, useWide, useObservable } from './hooks.js';
import { TopBar, Icon, go, Thumb, confirmBox, toast, PhotoButton } from './common.jsx';
import { fmtDate, plural, downloadBlob } from '../util.js';
import { addPhoto } from '../photos.js';
import { BackupButton } from './Backup.jsx';
import { receiver } from '../transfer.js';
import { exportTripZip, exportTripPdf } from '../exporter.js';

export function shotDone(s, photos) { return s.checked || photos.some((p) => p.shotId === s.id); }

export function Trip({ id }) {
  const wide = useWide();
  const full = useLive(() => store.getTripFull(id), [id]);
  if (full === undefined) return null;
  if (!full) return <NotFound />;
  const { trip, areas, shots, photos } = full;
  const st = store.tripStatus(full);
  const loose = photos.filter((p) => !p.areaId || !areas.some((a) => a.id === p.areaId));

  const finish = async () => {
    if (!st.unsent) { await confirmBox({ title: 'All done', text: 'Every photo from this trip is on your computer.', ok: 'OK', cancel: null }); return; }
    const choice = await confirmBox({
      title: 'Finished on site?',
      text: `You have ${plural(st.unsent, 'photo')} not sent to your computer yet.`,
      ok: 'Send to computer', cancel: 'Later',
      extra: <div class="modal-extra"><p>No computer nearby? Make a backup on this phone now:</p><BackupButton tripIds={[trip.id]} label="Back up to Files" /></div>,
    });
    if (choice) go(`#/send?trip=${trip.id}`);
  };

  return (
    <div class="screen">
      <TopBar title={trip.name} sub={`${fmtDate(trip.date)}${trip.site ? ' · ' + trip.site : ''}`} backHref="#/"
        right={<button class="iconbtn" aria-label="Edit trip details" onClick={() => go(`#/trip/${id}/edit`)}><Icon name="edit" size={26} /></button>} />
      <main class={'content' + (wide ? ' wide-trip' : '')}>
        {trip.notes && <p class="notes">{trip.notes}</p>}
        {!wide && photos.length > 0 && (
          <div class={'status-card ' + (st.unsent ? 'warn' : 'ok')}>
            <div><strong>{plural(photos.length, 'photo')}</strong> · {st.unsent ? `${st.unsent} not on your computer yet` : 'all on your computer'}</div>
            {st.unsent > 0 && (
              <div class="row-actions">
                <button class="btn primary" onClick={() => go(`#/send?trip=${id}`)}><Icon name="send" /> Send to computer</button>
                <BackupButton tripIds={[id]} label="Back up to Files" />
              </div>
            )}
          </div>
        )}
        {wide && <DesktopTripActions full={full} />}

        <h2 class="section-title">Areas to visit</h2>
        <AreaList full={full} />
        <AddRow placeholder="New area name" button="Add area" onAdd={(v) => store.addArea(id, v)} testid="add-area" />

        {loose.length > 0 && (
          <>
            <h2 class="section-title">Other photos</h2>
            <div class="thumbs">{loose.map((p) => <Thumb key={p.id} photo={p} onClick={() => go(`#/photo/${p.id}`)} />)}</div>
          </>
        )}
        {!wide && areas.length === 0 && (
          <p class="hint">Add the areas you plan to visit. Under each area, list the things to photograph.</p>
        )}
      </main>
      {!wide && (
        <footer class="bottombar two">
          <PhotoButton class="btn" label="Take a photo not in an area" onFiles={async (files) => { for (const f of files) await addPhoto({ tripId: id, file: f }); toast(plural(files.length, 'photo') + ' saved'); }}>
            <Icon name="camera" /> Extra photo
          </PhotoButton>
          <button class="btn primary" onClick={finish}><Icon name="check" /> Finished on site</button>
        </footer>
      )}
    </div>
  );
}

function DesktopTripActions({ full }) {
  const r = useObservable(receiver);
  const [busy, setBusy] = useState('');
  const run = async (what) => {
    try {
      setBusy(what === 'zip' ? 'Making zip...' : 'Making PDF...');
      const res = what === 'zip' ? await exportTripZip(full.trip.id) : await exportTripPdf(full.trip.id);
      downloadBlob(res.blob, res.name);
      toast(`Saved ${res.name}`);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const st = full.photos.length;
  return (
    <div class="desk-actions">
      <button class="btn primary" disabled={!!busy || !st} onClick={() => run('zip')}><Icon name="zip" /> Download zip</button>
      <button class="btn" disabled={!!busy || !st} onClick={() => run('pdf')}><Icon name="pdf" /> PDF report</button>
      <button class="btn" disabled={!r.phone} title={r.phone ? '' : 'Connect your phone first'}
        onClick={async () => { try { await receiver.sendPlan(full.trip.id); toast('Plan sent to phone'); } catch (e) { toast(e.message, 'bad'); } }}>
        <Icon name="send" /> Send plan to phone
      </button>
      {!r.phone && <span class="hint inline">To send this plan to your phone, <a href="#/receive">connect your phone</a> first.</span>}
      {busy && <span class="busy" role="status">{busy}</span>}
    </div>
  );
}

function AreaList({ full }) {
  const { trip, areas, shots, photos } = full;
  const [order, setOrder] = useState(null);
  const drag = useRef(null);
  const listRef = useRef();
  const ids = order || areas.map((a) => a.id);
  useEffect(() => { setOrder(null); }, [areas.map((a) => a.id).join()]);
  const byId = Object.fromEntries(areas.map((a) => [a.id, a]));

  const onDown = (e, id) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id, order: [...ids] };
    setOrder([...ids]);
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const items = [...listRef.current.querySelectorAll('[data-area]')];
    let target = items.length - 1;
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { target = i; break; }
    }
    const cur = d.order.indexOf(d.id);
    if (target !== cur) {
      const o = d.order.filter((x) => x !== d.id);
      o.splice(target, 0, d.id);
      d.order = o;
      setOrder(o);
    }
  };
  const onUp = async () => {
    const d = drag.current;
    drag.current = null;
    if (d) await store.reorderAreas(trip.id, d.order);
  };

  if (!areas.length) return <div class="empty small">No areas yet.</div>;
  return (
    <ul class="cards" ref={listRef} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {ids.map((aid) => {
        const a = byId[aid];
        if (!a) return null;
        const as = shots.filter((s) => s.areaId === a.id);
        const ap = photos.filter((p) => p.areaId === a.id);
        const done = as.filter((s) => shotDone(s, photos)).length;
        return (
          <li key={a.id} data-area={a.id} class={drag.current?.id === a.id ? 'dragging' : ''}>
            <div class="card area-card">
              <button class="grip" aria-label={`Drag to reorder ${a.name}`} onPointerDown={(e) => onDown(e, a.id)} data-testid="grip"><Icon name="grip" size={28} /></button>
              <button class="card-main as-link" onClick={() => go(`#/area/${a.id}`)}>
                <div class="card-title">{a.name}</div>
                <div class="card-meta">
                  {as.length ? <span class={'pill ' + (done === as.length ? 'ok' : 'plain')}>{done} of {as.length} captured</span> : null}
                  <span>{plural(ap.length, 'photo')}</span>
                </div>
              </button>
              <Icon name="chevron" />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AddRow({ placeholder, button, onAdd, testid }) {
  const [v, setV] = useState('');
  const submit = async (e) => { e.preventDefault(); if (!v.trim()) return; await onAdd(v.trim()); setV(''); };
  return (
    <form class="addrow" onSubmit={submit}>
      <input value={v} onInput={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterkeyhint="done" data-testid={testid} />
      <button class="btn" type="submit" disabled={!v.trim()}><Icon name="plus" /> {button}</button>
    </form>
  );
}

export function NotFound() {
  return (
    <div class="screen">
      <TopBar title="Not found" backHref="#/" />
      <main class="content"><p>This item no longer exists.</p><button class="btn primary" onClick={() => go('#/')}>Go to trips</button></main>
    </div>
  );
}
