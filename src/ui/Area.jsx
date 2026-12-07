import { useState, useEffect } from 'preact/hooks';
import * as store from '../store.js';
import { get } from '../db.js';
import { useLive, useWide } from './hooks.js';
import { TopBar, Icon, go, Thumb, PhotoButton, toast, confirmBox } from './common.jsx';
import { AddRow, shotDone, NotFound } from './Trip.jsx';
import { addPhoto, warmUpGps, stopGps } from '../photos.js';
import { plural } from '../util.js';

export function Area({ id }) {
  const wide = useWide();
  const data = useLive(async () => {
    const a = await get('areas', id);
    if (!a) return null;
    return { area: a, full: await store.getTripFull(a.tripId) };
  }, [id]);
  const [busy, setBusy] = useState(0);
  useEffect(() => { if (!wide) warmUpGps(); return () => stopGps(); }, [wide]);
  if (data === undefined) return null;
  if (!data) return <NotFound />;
  const { area, full } = data;
  const shots = full.shots.filter((s) => s.areaId === id);
  const photos = full.photos.filter((p) => p.areaId === id);
  const extra = photos.filter((p) => !p.shotId || !shots.some((s) => s.id === p.shotId));
  const done = shots.filter((s) => shotDone(s, photos)).length;

  const take = async (files, shot) => {
    setBusy((b) => b + files.length);
    try {
      for (const f of files) {
        await addPhoto({ tripId: area.tripId, areaId: id, shotId: shot?.id || null, label: shot?.text || '', file: f, fromCamera: true });
        setBusy((b) => b - 1);
      }
      toast(files.length > 1 ? `${files.length} photos saved` : 'Photo saved');
    } catch (e) {
      setBusy(0);
      toast('Could not save photo: ' + e.message, 'bad');
    }
  };
  const rename = async () => {
    let name = area.name;
    const ok = await confirmBox({ title: 'Rename area', ok: 'Save', extra: <input class="modal-input" defaultValue={area.name} onInput={(e) => (name = e.target.value)} aria-label="Area name" /> });
    if (ok && name.trim()) await store.updateArea(id, { name: name.trim() });
  };
  const del = async () => {
    if (photos.length) { await confirmBox({ title: "Can't delete", text: 'Move or delete the photos in this area first.', ok: 'OK', cancel: null }); return; }
    if (await confirmBox({ title: `Delete "${area.name}"?`, text: 'Its shot list is deleted too.', ok: 'Delete', danger: true })) {
      await store.deleteArea(id);
      go(`#/trip/${area.tripId}`);
    }
  };

  return (
    <div class="screen">
      <TopBar title={area.name} sub={full.trip.name} backHref={`#/trip/${area.tripId}`}
        right={<button class="iconbtn" aria-label="Rename area" onClick={rename}><Icon name="edit" size={26} /></button>} />
      <main class="content">
        {shots.length > 0 && (
          <div class={'count-line ' + (done === shots.length ? 'ok' : '')}><strong>{done} of {shots.length}</strong> captured</div>
        )}
        <h2 class="section-title">Shot list</h2>
        {shots.length === 0 && <p class="hint">List the key things to photograph here. Tap the camera next to an item to take its photo; it ticks itself.</p>}
        <ul class="shots">
          {shots.map((s) => {
            const sp = photos.filter((p) => p.shotId === s.id);
            const isDone = shotDone(s, photos);
            return (
              <li key={s.id} class={'shot' + (isDone ? ' done' : '')}>
                <div class="shot-row">
                  <button class={'tick' + (isDone ? ' on' : '')} role="checkbox" aria-checked={isDone} aria-label={`${s.text}: ${isDone ? 'done' : 'not done'}`}
                    onClick={() => (sp.length ? toast('Ticked because it has a photo') : store.updateShot(s.id, { checked: !s.checked }))}>
                    {isDone && <Icon name="check" size={26} />}
                  </button>
                  <div class="shot-text" onClick={() => editShot(s)}>{s.text}</div>
                  <PhotoButton class="btn primary cam" label={`Take photo: ${s.text}`} onFiles={(f) => take(f, s)} testid={`shot-cam`}>
                    <Icon name="camera" size={28} />
                  </PhotoButton>
                </div>
                {sp.length > 0 && <div class="thumbs small">{sp.map((p) => <Thumb key={p.id} photo={p} onClick={() => go(`#/photo/${p.id}`)} />)}</div>}
              </li>
            );
          })}
        </ul>
        <AddRow placeholder="Thing to photograph" button="Add" onAdd={(v) => store.addShot(id, v)} testid="add-shot" />

        <h2 class="section-title">Other photos in this area</h2>
        {extra.length ? (
          <div class="thumbs">{extra.map((p) => <Thumb key={p.id} photo={p} onClick={() => go(`#/photo/${p.id}`)} />)}</div>
        ) : <p class="hint">None yet.</p>}
        <button class="btn danger-outline small-top" onClick={del}><Icon name="trash" /> Delete area</button>
      </main>
      {busy > 0 && <div class="toast info" role="status">Saving photo...</div>}
      {!wide && <footer class="bottombar two">
        <PhotoButton class="btn" capture={false} multiple label="Add photos from your library" onFiles={async (files) => {
          setBusy(files.length);
          for (const f of files) { await addPhoto({ tripId: area.tripId, areaId: id, file: f, fromCamera: false }); setBusy((b) => b - 1); }
          toast(plural(files.length, 'photo') + ' added');
        }}><Icon name="image" /> From library</PhotoButton>
        <PhotoButton class="btn primary" label="Take an extra photo in this area" onFiles={(f) => take(f, null)} testid="area-cam">
          <Icon name="camera" /> Take photo
        </PhotoButton>
      </footer>}
    </div>
  );
}

async function editShot(s) {
  let text = s.text;
  const ok = await confirmBox({
    title: 'Edit shot list item', ok: 'Save',
    extra: (
      <div>
        <input class="modal-input" defaultValue={s.text} onInput={(e) => (text = e.target.value)} aria-label="Item text" />
        <button class="btn danger-outline block" onClick={async () => { await store.deleteShot(s.id); document.querySelector('.modal-bg')?.click(); }}>
          <Icon name="trash" /> Remove item
        </button>
      </div>
    ),
  });
  if (ok && text.trim()) await store.updateShot(s.id, { text: text.trim() });
}
