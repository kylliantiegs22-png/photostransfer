import { useState, useEffect, useRef } from 'preact/hooks';
import QRCode from 'qrcode';
import { useObservable, useLive } from './hooks.js';
import { TopBar, Icon, go, Progress, toast } from './common.jsx';
import { receiver, fmtCode, pairUrl } from '../transfer.js';
import { supportsFolders, getFolder, pickFolder, folderPermission } from '../folder.js';
import { importZip } from '../zip.js';
import { saveReceivedFile, startFolderSync } from '../desktop.js';
import * as store from '../store.js';
import { fmtBytes, plural } from '../util.js';

export function useFolderState() {
  const [st, setSt] = useState({ handle: null, perm: 'none' });
  const refresh = async () => { const h = await getFolder(); setSt({ handle: h, perm: await folderPermission(h) }); };
  useEffect(() => { refresh(); }, []);
  const choose = async () => {
    try { await pickFolder(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'bad'); }
    await refresh();
  };
  const allow = async () => { await folderPermission(st.handle, true); await refresh(); };
  return { ...st, choose, allow, refresh };
}

export function FolderStep({ f }) {
  if (!supportsFolders()) return <div class="banner danger">This browser can't save into a folder. Open Site Photos in <b>Chrome</b> or <b>Edge</b> on your computer.</div>;
  return (
    <div class="folder-step">
      {f.perm === 'granted' ? (
        <p><Icon name="folder" /> Photos save into <b>{f.handle.name}</b>, in a folder per trip and area. <button class="linkbtn" onClick={f.choose}>Change folder</button></p>
      ) : f.perm === 'prompt' ? (
        <>
          <p>Allow the app to save into your <b>{f.handle.name}</b> folder again.</p>
          <button class="btn primary" onClick={f.allow}><Icon name="folder" /> Allow folder access</button>
        </>
      ) : (
        <>
          <p>Choose the folder where trip photos are saved, for example <b>Documents\Site Photos</b>. You only do this once.</p>
          <button class="btn primary" onClick={f.choose} data-testid="choose-folder"><Icon name="folder" /> Choose folder</button>
        </>
      )}
    </div>
  );
}

export function Receive() {
  const r = useObservable(receiver);
  const f = useFolderState();
  const canvas = useRef();
  const ready = f.perm === 'granted';
  useEffect(() => { if (ready) { startFolderSync(); receiver.start(); } }, [ready]);
  useEffect(() => {
    if (r.code && canvas.current) QRCode.toCanvas(canvas.current, pairUrl(r.code), { width: 260, margin: 2, errorCorrectionLevel: 'M' });
  }, [r.code, ready, r.status]);
  const job = r.job;
  const trips = useLive(() => store.listTrips(), []);
  return (
    <div class="screen">
      <TopBar title="Get photos from phone" backHref="#/" />
      <main class="content receive">
        <section class="panel">
          <h2><span class="stepnum">1</span> Where to save</h2>
          <FolderStep f={f} />
        </section>
        <section class={'panel' + (ready ? '' : ' disabled')}>
          <h2><span class="stepnum">2</span> Connect your phone</h2>
          {!ready ? <p>Choose a folder first.</p> : (
            <div class="pair">
              <div class="qr-box">
                <canvas ref={canvas} aria-label="Pairing code" />
                <div class="code" data-testid="pair-code">{fmtCode(r.code)}</div>
              </div>
              <div class="pair-help">
                <ol class="steps">
                  <li>Phone and computer on the <b>same Wi-Fi</b>.</li>
                  <li>On your phone open Site Photos, tap <b>Send to computer</b>, then <b>Scan code</b>.</li>
                  <li>Tap <b>Send all unsent</b> on the phone.</li>
                </ol>
                <div class={'status-line ' + (r.phone ? 'ok' : r.status === 'error' ? 'bad' : '')} role="status" data-testid="recv-status">
                  {r.phone ? <><span class="dot" /> Phone connected</> : r.status === 'ready' ? 'Waiting for your phone...' : r.status === 'error' ? r.error : 'Starting...'}
                </div>
                <button class="linkbtn" onClick={() => receiver.newCode()}>Make a new code</button>
              </div>
            </div>
          )}
          {job && (
            <div class="recv-job">
              {job.finished ? (
                <div class={'banner ' + (job.failed.length ? 'warn' : 'ok')} data-testid="recv-done">
                  <strong>{job.failed.length ? `${job.failed.length} files could not be saved.` : 'All saved.'}</strong> {plural(job.savedFiles, 'file')} saved into {f.handle?.name}.
                  {job.tripIds.length === 1 && <> <a href={`#/trip/${job.tripIds[0]}`}>Open the trip</a></>}
                </div>
              ) : (
                <>
                  <p class="big-text">{job.paused ? 'Connection lost. Waiting for the phone to reconnect...' : `Receiving file ${Math.min(job.savedFiles + 1, job.totalFiles)} of ${job.totalFiles}`}</p>
                  <Progress value={job.doneBytes} max={job.totalBytes || 1} label="Receiving" />
                  <p class="hint">{fmtBytes(job.doneBytes)} of {fmtBytes(job.totalBytes)}</p>
                </>
              )}
            </div>
          )}
          {r.error && r.status !== 'error' && <p class="error">{r.error}</p>}
        </section>
        <section class="panel">
          <h2>Phone can't connect?</h2>
          <p>On the phone, tap <b>Send to computer</b>, then <b>Save zip</b>. Copy the zip to this computer with a cable, then import it here.</p>
          <ImportZipButton />
        </section>
        {trips?.length > 0 && <button class="btn" onClick={() => go('#/')}>See all trips</button>}
      </main>
    </div>
  );
}

export function ImportZipButton() {
  const ref = useRef();
  const [busy, setBusy] = useState(null);
  const onFile = async (file) => {
    const h = await getFolder();
    let perm = await folderPermission(h);
    if (perm === 'prompt') perm = await folderPermission(h, true);
    if (perm !== 'granted') { toast('Choose your Site Photos folder first (Get photos from phone, step 1).', 'bad'); go('#/receive'); return; }
    startFolderSync();
    setBusy({ i: 0, n: 1 });
    try {
      const res = await importZip(file, saveReceivedFile, (i, n) => setBusy({ i, n }));
      toast(`Imported ${plural(res.trips, 'trip')}: ${plural(res.photos, 'new photo')}${res.bad ? `. ${res.bad} damaged files skipped` : ''}`, res.bad ? 'bad' : 'ok');
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(null);
  };
  return (
    <>
      <button class="btn" onClick={() => ref.current.click()} disabled={!!busy} data-testid="import-zip">
        <Icon name="zip" /> {busy ? `Importing ${busy.i} of ${busy.n}...` : 'Import zip'}
      </button>
      <input ref={ref} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onFile(f); }} />
    </>
  );
}
