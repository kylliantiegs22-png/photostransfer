import { useState } from 'preact/hooks';
import { makeBackupZip } from '../zip.js';
import { fmtBytes, downloadBlob, plural, isIOS } from '../util.js';
import { Icon, Progress, toast } from './common.jsx';

async function saveFile(blob, name) {
  const file = new File([blob], name, { type: 'application/zip' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  downloadBlob(blob, name);
  return 'downloaded';
}

/** Makes one zip of the trips (full photos + notes) and saves it to the phone's Files app. */
export function BackupButton({ tripIds, label = 'Save zip', cls = 'btn' }) {
  const [state, setState] = useState(null); // null | {step:'making', i, n} | {step:'ready', blob, name, count}
  const start = async () => {
    setState({ step: 'making', i: 0, n: 1 });
    try {
      const r = await makeBackupZip(tripIds, (i, n) => setState({ step: 'making', i, n }));
      setState({ step: 'ready', ...r });
    } catch (e) {
      setState(null);
      toast('Could not make the zip: ' + e.message, 'bad');
    }
  };
  const save = async () => {
    const res = await saveFile(state.blob, state.name);
    if (res !== 'cancelled') { toast(res === 'shared' ? 'Zip saved' : 'Zip downloaded'); setState(null); }
  };
  return (
    <>
      <button class={cls} onClick={start} disabled={!tripIds.length}><Icon name="save" /> {label}</button>
      {state && (
        <div class="modal-bg">
          <div class="modal" role="dialog" aria-modal="true" aria-label="Backup">
            {state.step === 'making' ? (
              <>
                <h2>Making zip...</h2>
                <Progress value={state.i} max={state.n} label="Making zip" />
                <p>Keep the app open.</p>
              </>
            ) : (
              <>
                <h2>Zip ready</h2>
                <p>{plural(state.photoCount, 'photo')}, {fmtBytes(state.blob.size)}.</p>
                {state.missing > 0 && <p class="hint">{plural(state.missing, 'photo')} already moved to your computer are not included.</p>}
                {isIOS() && (
                  <div class="banner info tight">
                    Tap <b>Save to Files</b>, then <b>Save to Files</b> again in the list, and choose <b>On My iPhone</b>, <b>not</b> iCloud Drive. That keeps it off the cloud.
                  </div>
                )}
                <div class="modal-actions">
                  <button class="btn" onClick={() => setState(null)}>Close</button>
                  <button class="btn primary" onClick={save} data-testid="save-zip"><Icon name="save" /> Save to Files</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
