import { useState, useEffect } from 'preact/hooks';
import { isIOS, isStandalone, fmtBytes, plural } from '../util.js';
import { go } from './common.jsx';

export function useStorageInfo(dep) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    (async () => {
      if (!navigator.storage?.estimate) return setInfo(null);
      const e = await navigator.storage.estimate();
      const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      setInfo({ usage: e.usage || 0, quota: e.quota || 0, persisted, low: e.quota ? (e.quota - e.usage < 400 * 1024 * 1024 || e.usage / e.quota > 0.85) : false });
    })();
  }, [dep]);
  return info;
}

const DAY = 86400000;

/** Phone banners: home-screen install, storage nearly full, unsent photos. */
export function PhoneBanners({ status }) {
  const storage = useStorageInfo(status?.unsent);
  const [hideInstall, setHideInstall] = useState(sessionStorage.getItem('sp_hide_install') === '1');
  const out = [];
  if (isIOS() && !isStandalone() && !hideInstall) {
    out.push(
      <div class="banner info" key="install">
        <strong>Add this app to your Home Screen.</strong> It keeps your photos safer: iPhone can clear photos saved in Safari if you don't use it for a while.
        <div class="banner-steps">In Safari tap <b>Share</b> (square with arrow), then <b>Add to Home Screen</b>.</div>
        <button class="btn small" onClick={() => { sessionStorage.setItem('sp_hide_install', '1'); setHideInstall(true); }}>Not now</button>
      </div>
    );
  }
  if (storage?.low) {
    out.push(
      <div class="banner danger" key="storage">
        <strong>Phone storage for this app is nearly full</strong> ({fmtBytes(storage.usage)} used). Send photos to your computer, then free up space.
      </div>
    );
  }
  if (status?.unsent) {
    const old = status.oldest && Date.now() - status.oldest > 7 * DAY;
    out.push(
      <div class={'banner ' + (old ? 'warn' : 'plain')} key="unsent">
        <div>
          <strong>{plural(status.unsent, 'photo')} not on your computer yet.</strong>
          {old && <div>Some have been on this phone for over 7 days. Send them soon so they're safe.</div>}
        </div>
        <button class="btn primary small" onClick={() => go('#/send')}>Send</button>
      </div>
    );
  }
  return out.length ? <div class="banners">{out}</div> : null;
}
