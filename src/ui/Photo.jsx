import { useState } from 'preact/hooks';
import * as store from '../store.js';
import { useLive, useWide, useBlobUrl, useAutosave } from './hooks.js';
import { TopBar, Icon, go, confirmBox, toast, Field, SaveState } from './common.jsx';
import { NotFound } from './Trip.jsx';
import { fmtDateTime, fmtGps, mapLink, fmtBytes } from '../util.js';
import { areaNameOf, photoLabel } from '../paths.js';

export function Photo({ id }) {
  const data = useLive(async () => {
    const p = await store.getPhoto(id);
    if (!p) return null;
    return { p, full: await store.getTripFull(p.tripId) };
  }, [id]);
  if (data === undefined) return null;
  if (!data) return <NotFound />;
  return <PhotoView key={id} p={data.p} full={data.full} />;
}

function PhotoView({ p, full }) {
  const wide = useWide();
  const [showMark, setShowMark] = useState(!!p.mark);
  const viewMark = showMark && !!p.mark;
  const url = useBlobUrl(p.id, viewMark ? ['mark', 'markthumb'] : ['orig', 'thumb'], [p.mark?.sha, viewMark, p.freed]);
  const label = useAutosave(p.label ?? '', (v) => store.updatePhoto(p.id, { label: v }));
  const comment = useAutosave(p.comment ?? '', (v) => store.updatePhoto(p.id, { comment: v }));
  const backHref = p.areaId && full.areas.some((a) => a.id === p.areaId) ? `#/area/${p.areaId}` : `#/trip/${p.tripId}`;
  const list = full.photos;
  const idx = list.findIndex((x) => x.id === p.id);
  const shot = full.shots.find((s) => s.id === p.shotId);
  const sent = store.isPhotoSent(p);

  const del = async () => {
    const ok = await confirmBox({
      title: 'Delete this photo?',
      text: wide ? 'It is removed from this app. A copy already saved in your folder is kept.' : sent ? 'It is already on your computer. It will be removed from this phone.' : 'This photo is NOT on your computer yet. Deleting it removes it for good.',
      ok: 'Delete photo', danger: true,
    });
    if (!ok) return;
    await store.deletePhoto(p.id);
    toast('Photo deleted');
    go(backHref);
  };

  return (
    <div class="screen">
      <TopBar title={photoLabel(p, full.shots) || 'Photo'} sub={`${areaNameOf(full.areas, p.areaId)} · ${full.trip.name}`} backHref={backHref} />
      <main class={'content photo-layout' + (wide ? ' wide' : '')}>
        <div class="photo-stage">
          {url ? <img class="photo-big" src={url} alt={photoLabel(p, full.shots) || 'Photo'} /> : <div class="photo-missing">Loading...</div>}
          {p.freed && <div class="hint center">Full-size photo is on your computer. This is a small preview.</div>}
          {p.mark && (
            <div class="seg" role="group" aria-label="Which copy">
              <button class={!viewMark ? 'on' : ''} onClick={() => setShowMark(false)} aria-pressed={!viewMark}>Original</button>
              <button class={viewMark ? 'on' : ''} onClick={() => setShowMark(true)} aria-pressed={viewMark}>Marked up</button>
            </div>
          )}
          {wide && (
            <div class="row-actions">
              <button class="btn" disabled={idx <= 0} onClick={() => go(`#/photo/${list[idx - 1].id}`)}><Icon name="back" /> Previous</button>
              <button class="btn" disabled={idx >= list.length - 1} onClick={() => go(`#/photo/${list[idx + 1].id}`)}>Next <Icon name="chevron" /></button>
            </div>
          )}
        </div>
        <div class="photo-side">
          {!p.freed && (
            <button class="btn primary block" onClick={() => go(`#/markup/${p.id}`)}><Icon name="pen" /> {p.mark ? 'Change markup' : 'Mark up (draw on photo)'}</button>
          )}
          <Field label={<>Label <SaveState state={label.state} /></>}>
            <input value={label.val} onInput={(e) => label.onInput(e.target.value)} onBlur={label.flush} placeholder={shot ? shot.text : 'What is this?'} />
          </Field>
          <Field label={<>Comment <SaveState state={comment.state} /></>}>
            <textarea rows={wide ? 6 : 4} value={comment.val} onInput={(e) => comment.onInput(e.target.value)} onBlur={comment.flush} placeholder="Add a comment" data-testid="comment" />
          </Field>
          <Field label="Area">
            <select value={p.areaId || ''} onChange={(e) => store.updatePhoto(p.id, { areaId: e.target.value || null, shotId: null })} data-testid="move-area">
              {full.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              <option value="">Other photos (no area)</option>
            </select>
          </Field>
          <dl class="facts">
            <dt>Taken</dt><dd>{fmtDateTime(p.takenAt)}</dd>
            <dt>Location</dt>
            <dd>{p.gps ? <a href={mapLink(p.gps)} target="_blank" rel="noopener noreferrer" class="maplink"><Icon name="map" size={20} /> {fmtGps(p.gps)}</a> : 'No GPS saved'}</dd>
            {shot && <><dt>Shot list</dt><dd>{shot.text}</dd></>}
            <dt>Size</dt><dd>{fmtBytes(p.orig?.size)} (full quality)</dd>
            {!wide && <><dt>On computer</dt><dd>{sent ? 'Yes, saved' : 'Not yet'}</dd></>}
          </dl>
          <button class="btn danger-outline block" onClick={del}><Icon name="trash" /> Delete photo</button>
        </div>
      </main>
    </div>
  );
}
