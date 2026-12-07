import { useLive, useWide } from './hooks.js';
import * as store from '../store.js';
import { TopBar, Icon, go } from './common.jsx';
import { PhoneBanners } from './Banners.jsx';
import { fmtDate, plural } from '../util.js';
import { ImportZipButton } from './Receive.jsx';

export function Home() {
  const wide = useWide();
  const status = useLive(() => store.overallStatus(), []);
  const trips = status?.trips;
  return (
    <div class="screen">
      <TopBar title="Site Photos" sub={wide ? 'Computer' : null}
        right={<button class="iconbtn" aria-label="About and privacy" onClick={() => go('#/about')}><Icon name="info" size={28} /></button>} />
      <main class="content">
        {!wide && <PhoneBanners status={status} />}
        {wide && (
          <div class="row-actions">
            <button class="btn primary" onClick={() => go('#/receive')}><Icon name="computer" /> Get photos from phone</button>
            <ImportZipButton />
            <button class="btn" onClick={() => go('#/new')}><Icon name="plus" /> Plan a new trip</button>
          </div>
        )}
        {!wide && (
          <button class="btn primary block big" onClick={() => go('#/new')}><Icon name="plus" /> New trip</button>
        )}
        <h2 class="section-title">Trips</h2>
        {trips && !trips.length && (
          <div class="empty">
            <p>No trips yet.</p>
            <p>{wide ? 'Plan a trip here and send it to your phone, or get photos from your phone.' : 'Tap "New trip" to plan your first site visit.'}</p>
          </div>
        )}
        <ul class={'cards' + (wide ? ' grid' : '')}>
          {trips?.map((f) => {
            const s = store.tripStatus(f);
            return (
              <li key={f.trip.id}>
                <button class="card trip-card" onClick={() => go(`#/trip/${f.trip.id}`)}>
                  <div class="card-main">
                    <div class="card-title">{f.trip.name}</div>
                    <div class="card-sub">{fmtDate(f.trip.date)}{f.trip.site ? ` · ${f.trip.site}` : ''}</div>
                    <div class="card-meta">
                      {plural(f.areas.length, 'area')} · {plural(f.photos.length, 'photo')}
                      {!wide && s.unsent > 0 && <span class="pill warn">{s.unsent} not sent</span>}
                      {!wide && f.photos.length > 0 && s.unsent === 0 && <span class="pill ok">All sent</span>}
                    </div>
                  </div>
                  <Icon name="chevron" />
                </button>
              </li>
            );
          })}
        </ul>
      </main>
      {!wide && (
        <footer class="bottombar">
          <button class="btn primary block" onClick={() => go('#/send')}><Icon name="send" /> Send to computer</button>
        </footer>
      )}
    </div>
  );
}
