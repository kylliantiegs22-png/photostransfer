import { useState, useEffect } from 'preact/hooks';
import * as store from '../store.js';
import { useLive, useObservable } from './hooks.js';
import { TopBar, Icon, go, Progress, toast, confirmBox } from './common.jsx';
import { sender, parseCode, fmtCode } from '../transfer.js';
import { Scanner } from './Scanner.jsx';
import { BackupButton } from './Backup.jsx';
import { fmtBytes, plural } from '../util.js';

export function Send({ query }) {
  const s = useObservable(sender);
  const status = useLive(() => store.overallStatus(), []);
  const saved = useLive(() => sender.savedCode(), []);
  const [scan, setScan] = useState(false);
  const [typed, setTyped] = useState('');
  const [typeErr, setTypeErr] = useState('');
  const focusTrip = query.get('trip');

  // Code from URL (e.g. QR scanned with the iPhone Camera app)
  useEffect(() => {
    const c = parseCode(query.get('pair') || '');
    if (c && s.status === 'idle') sender.connect(c);
  }, []);

  const connect = (code) => sender.connect(code);
  const onScan = (text) => {
    const c = parseCode(text);
    if (!c) return false;
    setScan(false);
    connect(c);
    return true;
  };
  const submitTyped = (e) => {
    e.preventDefault();
    const c = parseCode(typed);
    if (!c) { setTypeErr('That code is not right. It has 12 letters and numbers, shown under the QR code on your computer.'); return; }
    setTypeErr('');
    connect(c);
  };

  const fulls = status?.trips || [];
  const pending = fulls.map((f) => ({ f, st: store.tripStatus(f) })).filter((x) => x.st.unsent > 0 || (x.st.planChanged && x.f.photos.length));
  const allIds = pending.map((x) => x.f.trip.id);
  const allPhotos = pending.reduce((a, x) => a + x.st.unsent, 0);
  const allBytes = pending.reduce((a, x) => a + x.st.unsentBytes, 0);
  const connected = s.status === 'connected' || s.status === 'sending';
  const sending = s.status === 'sending' && s.job;

  const sendNow = async (ids) => {
    try { await sender.sendTrips(ids); } catch (e) { toast(e.message, 'bad'); }
  };
  const free = async () => {
    const ok = await confirmBox({ title: 'Free up space on this phone?', text: `Full-size copies of ${plural(status.freeable, 'photo')} (${fmtBytes(status.freeableBytes)}) are removed from this phone. Your computer has confirmed it saved every one. Small previews, labels and comments stay here.`, ok: 'Free up space' });
    if (!ok) return;
    const n = await store.freeUpSpace();
    toast(`Freed space from ${plural(n, 'photo')}`);
  };

  return (
    <div class="screen">
      <TopBar title="Send to computer" backHref={focusTrip ? `#/trip/${focusTrip}` : '#/'} />
      <main class="content">
        {!connected && s.status !== 'connecting' && (
          <section class="panel">
            <ol class="steps">
              <li>On your computer, open Site Photos in Chrome or Edge and click <b>Get photos from phone</b>.</li>
              <li>Both devices on the <b>same Wi-Fi</b>.</li>
              <li>Scan the code on the computer screen.</li>
            </ol>
            {saved && (
              <button class="btn primary block big" onClick={() => connect(saved)} data-testid="reconnect">
                <Icon name="computer" /> Connect to my computer
              </button>
            )}
            <button class={'btn block big ' + (saved ? '' : 'primary')} onClick={() => setScan(true)}><Icon name="qr" /> Scan code</button>
            <form class="addrow" onSubmit={submitTyped}>
              <input value={typed} onInput={(e) => setTyped(e.target.value)} placeholder="Or type the code" aria-label="Code from computer" autocapitalize="characters" autocomplete="off" data-testid="code-input" />
              <button class="btn" type="submit">Connect</button>
            </form>
            {typeErr && <p class="error" role="alert">{typeErr}</p>}
            {s.error && <p class="error" role="alert">{s.error}</p>}
          </section>
        )}
        {s.status === 'connecting' && (
          <section class="panel center"><p class="big-text">Connecting to your computer...</p><button class="btn" onClick={() => sender.disconnect()}>Cancel</button></section>
        )}

        {connected && (
          <section class="panel ok-panel">
            <div class="connected-line"><span class="dot" /> Connected to your computer {saved && <span class="code-small">{fmtCode(saved)}</span>}</div>
            {sending ? (
              <div class="sending">
                <p class="big-text">{s.reconnecting ? 'Connection lost. Reconnecting...' : s.job.waiting ? 'Starting...' : `Sending ${s.job.savedFiles} of ${s.job.totalFiles} files`}</p>
                <Progress value={s.job.doneBytes} max={s.job.totalBytes || 1} label="Sending" />
                <p class="hint">{fmtBytes(s.job.doneBytes)} of {fmtBytes(s.job.totalBytes)}. Keep this screen open. Your photos stay on this phone until the computer confirms each one.</p>
              </div>
            ) : (
              <>
                {s.last && (
                  <div class={'banner ' + (s.last.failed ? 'warn' : 'ok')} role="status">
                    <strong>{s.last.failed ? `Done, but ${s.last.failed} files did not save.` : 'Done!'}</strong> {plural(s.last.photos, 'photo')} from {plural(s.last.trips, 'trip')} saved on your computer.
                  </div>
                )}
                {allIds.length > 0 ? (
                  <>
                    <button class="btn primary block big" onClick={() => sendNow(allIds)} data-testid="send-all">
                      <Icon name="send" /> Send all unsent ({plural(allPhotos, 'photo')}{allBytes ? `, ${fmtBytes(allBytes)}` : ''})
                    </button>
                    <ul class="cards">
                      {pending.map(({ f, st }) => (
                        <li key={f.trip.id}>
                          <div class={'card' + (f.trip.id === focusTrip ? ' focus' : '')}>
                            <div class="card-main">
                              <div class="card-title">{f.trip.name}</div>
                              <div class="card-meta">{st.unsent ? `${plural(st.unsent, 'photo')} not sent` : 'Changes not sent'}</div>
                            </div>
                            <button class="btn" onClick={() => sendNow([f.trip.id])} data-testid="send-trip">Send</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <p class="big-text">Everything is on your computer.</p>}
                {status?.freeable > 0 && (
                  <button class="btn block" onClick={free} data-testid="free-space"><Icon name="trash" /> Free up space on phone ({fmtBytes(status.freeableBytes)})</button>
                )}
                <button class="btn block" onClick={() => sender.disconnect()}>Disconnect</button>
              </>
            )}
          </section>
        )}

        {!connected && <section class="panel fallback">
          <h2>Can't connect?</h2>
          <p>Some work Wi-Fi blocks devices talking to each other. Save everything as one zip instead, then copy it to your computer with a cable (or a phone hotspot) and click <b>Import zip</b> there.</p>
          {allIds.length ? <BackupButton tripIds={allIds} label={`Save zip of ${plural(allIds.length, 'trip')}`} /> : <p class="hint">Nothing to save: everything is on your computer.</p>}
        </section>}
      </main>
      {scan && <Scanner onCode={onScan} onClose={() => setScan(false)} />}
    </div>
  );
}
