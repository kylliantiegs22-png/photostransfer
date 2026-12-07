import { render } from 'preact';
import { App } from './ui/App.jsx';
import './styles.css';
import * as store from './store.js';
import * as db from './db.js';
import { sender, receiver } from './transfer.js';

// Ask the browser not to clear this app's data (important on iPhone).
if (navigator.storage?.persist) navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist(); });

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}

// Handle for automated checks only (runs locally in the browser, no network).
window.__sp = { store, db, sender, receiver };

render(<App />, document.getElementById('app'));
