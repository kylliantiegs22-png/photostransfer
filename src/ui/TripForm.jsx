import { useState } from 'preact/hooks';
import * as store from '../store.js';
import { useLive } from './hooks.js';
import { TopBar, Field, go, confirmBox, toast } from './common.jsx';
import { todayISO } from '../util.js';

export function TripForm({ tripId }) {
  const trip = useLive(() => (tripId ? store.getTrip(tripId) : Promise.resolve(null)), [tripId]);
  if (tripId && !trip) return null;
  return <Form key={trip?.id || 'new'} trip={trip} />;
}

function Form({ trip }) {
  const [name, setName] = useState(trip?.name || '');
  const [date, setDate] = useState(trip?.date || todayISO());
  const [site, setSite] = useState(trip?.site || '');
  const [notes, setNotes] = useState(trip?.notes || '');
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) { setErr('Give the trip a name.'); return; }
    if (trip) { await store.updateTrip(trip.id, { name: name.trim(), date, site: site.trim(), notes: notes.trim() }); go(`#/trip/${trip.id}`); }
    else { const t = await store.createTrip({ name, date, site, notes }); go(`#/trip/${t.id}`); }
  };
  const del = async () => {
    const full = await store.getTripFull(trip.id);
    const s = store.tripStatus(full);
    if (s.unsent > 0 && !matchMedia('(min-width: 900px)').matches) {
      await confirmBox({ title: "Can't delete yet", text: `${s.unsent} photos in this trip are not on your computer yet. Send them or back them up first.`, ok: 'OK', cancel: null });
      return;
    }
    const ok = await confirmBox({ title: 'Delete this trip?', text: matchMedia('(min-width: 900px)').matches ? 'It is removed from this app. Files already saved in your Site Photos folder are kept.' : 'All its photos are already on your computer. They will be removed from this phone.', ok: 'Delete trip', danger: true });
    if (!ok) return;
    await store.deleteTrip(trip.id);
    toast('Trip deleted');
    go('#/');
  };
  return (
    <div class="screen">
      <TopBar title={trip ? 'Edit trip' : 'New trip'} backHref={trip ? `#/trip/${trip.id}` : '#/'} />
      <main class="content narrow">
        <form onSubmit={submit} class="form">
          <Field label="Trip name"><input value={name} onInput={(e) => { setName(e.target.value); setErr(''); }} placeholder="e.g. Monthly site check" autoFocus={!trip} enterkeyhint="next" /></Field>
          <Field label="Date"><input type="date" value={date} onInput={(e) => setDate(e.target.value)} required /></Field>
          <Field label="Site name"><input value={site} onInput={(e) => setSite(e.target.value)} placeholder="e.g. Site A" /></Field>
          <Field label="Notes (optional)"><textarea rows="3" value={notes} onInput={(e) => setNotes(e.target.value)} placeholder="What this trip is for" /></Field>
          {err && <p class="error" role="alert">{err}</p>}
          <button class="btn primary block big" type="submit">{trip ? 'Save' : 'Create trip'}</button>
        </form>
        {trip && <button class="btn danger-outline block" onClick={del}>Delete trip</button>}
      </main>
    </div>
  );
}
