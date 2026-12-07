import { TopBar } from './common.jsx';
import { useStorageInfo } from './Banners.jsx';
import { fmtBytes, isIOS, isStandalone } from '../util.js';
import { useWide } from './hooks.js';

export function About() {
  const s = useStorageInfo(0);
  const wide = useWide();
  return (
    <div class="screen">
      <TopBar title="About and privacy" backHref="#/" />
      <main class="content narrow prose">
        <h2>Your photos never go online</h2>
        <ul>
          <li>Photos, comments, labels and GPS are saved <b>only on your phone</b> (inside this app) and <b>on your computer</b> (in the folder you choose).</li>
          <li>Photos go from phone to computer <b>directly over your Wi-Fi</b>. The connection is encrypted.</li>
          <li>No account, no sign-in, no cloud storage.</li>
        </ul>
        <h2>The only online parts</h2>
        <ul>
          <li><b>The app itself</b> is downloaded from a free website host, like any web page. After that it works offline.</li>
          <li><b>A free pairing service</b> (PeerJS) introduces your phone and computer when you scan the code. It only passes connection details (like network addresses). It never sees your photos or notes.</li>
          <li>If the two devices can't connect directly, nothing is sent through any other server. Use <b>Save zip</b> and a cable instead.</li>
          <li><b>Map links</b> open your maps app only when you tap them.</li>
        </ul>
        <h2>Keeping photos safe</h2>
        <ul>
          <li>A photo stays on your phone until your computer confirms it saved that exact file. Only then can you free up space.</li>
          <li>Use <b>Back up to Files</b> to keep an extra copy on your iPhone. Choose <b>On My iPhone</b>, not iCloud Drive.</li>
          {isIOS() && !isStandalone() && <li><b>Add this app to your Home Screen</b> (Share, then Add to Home Screen). iPhone can clear data of websites you haven't opened for a while.</li>}
        </ul>
        <h2>This {wide ? 'computer' : 'device'}</h2>
        {s ? (
          <dl class="facts">
            <dt>Storage used</dt><dd>{fmtBytes(s.usage)}{s.quota ? ` of about ${fmtBytes(s.quota)}` : ''}</dd>
            <dt>Storage kept safe</dt><dd>{s.persisted ? 'Yes, protected from automatic clearing' : 'Not confirmed by the browser'}</dd>
          </dl>
        ) : <p>Storage info not available.</p>}
        <p class="hint">Site Photos version 1.0</p>
      </main>
    </div>
  );
}
