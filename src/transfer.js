// Direct phone -> computer transfer over WebRTC (encrypted, device to device).
// The pairing service only introduces the two devices. No photos or notes pass through it.
import Peer from 'peerjs';
import * as store from './store.js';
import { uid } from './util.js';
import { saveReceivedFile } from './desktop.js';

// STUN only, no TURN relay: photos can only travel directly between the two devices.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const CHUNK = 48 * 1024;
const WINDOW = 24;
const ALPH = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => ALPH[b % ALPH.length]).join('');
export const fmtCode = (c) => (c || '').match(/.{1,4}/g)?.join('-') || '';
export function parseCode(text) {
  const s = String(text || '');
  const m = s.match(/pair=([A-Za-z0-9-]+)/);
  const c = (m ? m[1] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 12 && [...c].every((ch) => ALPH.includes(ch)) ? c : null;
}
const peerIdFor = (code) => `sitephotos-${code.slice(0, 8).toLowerCase()}`;
const secretOf = (code) => code.slice(8);
export const pairUrl = (code) => `${location.origin}${location.pathname}#/send?pair=${code}`;

function peerOptions() {
  let o = {};
  try { o = JSON.parse(localStorage.getItem('sp_broker') || '{}'); } catch {}
  return { ...o, config: ICE, debug: 1 };
}

const te = new TextEncoder(), td = new TextDecoder();
function pack(msg, payload) {
  const j = te.encode(JSON.stringify(msg));
  const out = new Uint8Array(4 + j.length + (payload ? payload.byteLength : 0));
  new DataView(out.buffer).setUint32(0, j.length);
  out.set(j, 4);
  if (payload) out.set(new Uint8Array(payload), 4 + j.length);
  return out.buffer;
}
async function unpack(data) {
  const buf = data instanceof ArrayBuffer ? data : data instanceof Blob ? await data.arrayBuffer() : data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : null;
  if (!buf) return { msg: typeof data === 'string' ? JSON.parse(data) : null, payload: null };
  const n = new DataView(buf).getUint32(0);
  const msg = JSON.parse(td.decode(new Uint8Array(buf, 4, n)));
  return { msg, payload: buf.byteLength > 4 + n ? buf.slice(4 + n) : null };
}

class Observable {
  constructor(state) { this.state = state; this.subs = new Set(); }
  set(patch) { this.state = { ...this.state, ...patch }; for (const f of this.subs) f(this.state); }
  subscribe(f) { this.subs.add(f); f(this.state); return () => this.subs.delete(f); }
}

function friendlyError(e, side) {
  const t = e?.type;
  if (t === 'peer-unavailable') return "Can't find your computer. On the computer, open Site Photos and click \"Get photos from phone\". Check the code matches.";
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed')
    return 'Can\'t reach the pairing service. Both devices need internet for a few seconds to connect. Or use "Save zip" instead.';
  if (t === 'browser-incompatible') return 'This browser can\'t make direct connections. Use "Save zip" instead.';
  if (t === 'unavailable-id') return side === 'computer' ? 'This code is still in use. Trying again...' : 'Connection problem. Try again.';
  return e?.message || 'Connection problem. Try again.';
}

// ============================================================================
// COMPUTER: receives
// ============================================================================
class Receiver extends Observable {
  constructor() {
    super({ status: 'off', code: null, error: null, phone: false, job: null, last: null });
    this.partials = new Map(); // key -> {chunks, got}
    this.q = Promise.resolve();
  }
  async start() {
    if (this.peer && !this.peer.destroyed) return;
    let code = await store.kvGet('pairCode');
    if (!code) { code = newCode(); await store.kvSet('pairCode', code); }
    this.code = code;
    this.set({ status: 'starting', code, error: null });
    this._open();
  }
  _open() {
    clearTimeout(this.retryT);
    const peer = new Peer(peerIdFor(this.code), peerOptions());
    this.peer = peer;
    peer.on('open', () => this.set({ status: this.conn ? 'connected' : 'ready', error: null }));
    peer.on('connection', (c) => this._onConn(c));
    peer.on('disconnected', () => { if (!peer.destroyed && this.peer === peer) setTimeout(() => { try { peer.reconnect(); } catch {} }, 2000); });
    peer.on('error', (e) => {
      if (this.peer !== peer) return;
      if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        if (!this.conn) this.set({ status: 'error', error: friendlyError(e, 'computer') });
        if (e.type === 'unavailable-id' || !peer.open) { try { peer.destroy(); } catch {} this.retryT = setTimeout(() => this._open(), 4000); }
      }
    });
  }
  async newCode() {
    const code = newCode();
    await store.kvSet('pairCode', code);
    this.code = code;
    this.stop();
    this.set({ code });
    await this.start();
  }
  stop() {
    clearTimeout(this.retryT);
    try { this.conn?.close(); } catch {}
    try { this.peer?.destroy(); } catch {}
    this.conn = null; this.peer = null;
    this.set({ status: 'off', phone: false });
  }
  _onConn(conn) {
    let ok = false;
    conn.on('data', (d) => { this.q = this.q.then(async () => {
      const { msg, payload } = await unpack(d);
      if (!msg) return;
      if (!ok) {
        if (msg.t === 'hello' && msg.secret === secretOf(this.code)) {
          ok = true;
          if (this.conn && this.conn !== conn) { try { this.conn.close(); } catch {} }
          this.conn = conn;
          conn.send(pack({ t: 'welcome' }));
          this.set({ status: 'connected', phone: true, error: null });
        } else { conn.send(pack({ t: 'reject' })); setTimeout(() => conn.close(), 300); }
        return;
      }
      await this._handle(conn, msg, payload);
    }).catch((e) => { console.error(e); this.set({ error: e.message }); }); });
    const onClose = () => {
      if (this.conn !== conn) return;
      this.conn = null;
      this.inflight = 0;
      clearInterval(this.watchdog);
      const job = this.state.job;
      this.set({ status: this.peer?.open ? 'ready' : 'starting', phone: false, job: job && !job.finished ? { ...job, paused: true } : job });
    };
    conn.on('close', onClose);
    conn.on('error', onClose);
  }
  _send(msg, payload) { if (this.conn?.open) this.conn.send(pack(msg, payload)); }

  async _handle(conn, msg, payload) {
    if (msg.t === 'offer') return this._offer(msg);
    if (msg.t === 'chunk') return this._chunk(msg, payload);
    if (msg.t === 'gone') { this._skipCurrent('missing on phone'); return; }
  }
  async _offer(msg) {
    const tripIds = [];
    const needed = [];
    const confirm = []; // files already saved here: confirm again (an earlier confirmation may have been lost)
    for (const t of msg.trips) {
      await store.mergeRecord('trips', t.trip);
      for (const a of t.areas) await store.mergeRecord('areas', a);
      for (const s of t.shots) await store.mergeRecord('shots', s);
      for (const p of t.photos) await store.mergeRecord('photos', p);
      store.changed({ tripId: t.trip.id });
      tripIds.push(t.trip.id);
      for (const p of t.photos) {
        const local = await store.getPhoto(p.id);
        for (const kind of ['orig', 'mark']) {
          const info = p[kind];
          if (!info) continue;
          if (local?.have?.[kind] === info.sha) { confirm.push({ photoId: p.id, kind, sha: info.sha }); continue; }
          needed.push({ photoId: p.id, kind, sha: info.sha, size: info.size, type: info.type || 'image/jpeg' });
        }
      }
    }
    const have = needed.reduce((s, f) => s + (this.partials.get(`${f.photoId}:${f.kind}:${f.sha}`)?.got || 0), 0);
    const total = needed.reduce((s, f) => s + f.size, 0);
    const prev = this.state.job && this.state.job.offerId === msg.offerId ? this.state.job : null;
    const already = prev ? prev.savedFiles : 0;
    const job = { offerId: msg.offerId, tripIds, files: needed, idx: 0, totalBytes: total, doneBytes: have, savedFiles: already, totalFiles: needed.length + already, failed: [], paused: false, finished: false };
    this.set({ job });
    for (const c of confirm) this._send({ t: 'saved', again: true, ...c });
    this._send({ t: 'need', offerId: msg.offerId, files: needed.length, totalBytes: total, haveBytes: have });
    this.inflight = 0;
    this.nextOffset = null;
    clearInterval(this.watchdog);
    this.lastData = Date.now();
    this.watchdog = setInterval(() => {
      if (this.inflight > 0 && Date.now() - this.lastData > 20000) { try { this.conn?.close(); } catch {} }
    }, 5000);
    this._pump();
  }
  _cur() { const j = this.state.job; return j && j.files[j.idx]; }
  _pump() {
    const f = this._cur();
    if (!f) return this._finish();
    const key = `${f.photoId}:${f.kind}:${f.sha}`;
    let part = this.partials.get(key);
    if (!part) { part = { chunks: [], got: 0 }; this.partials.set(key, part); }
    if (this.nextOffset == null || this.nextOffset < part.got) this.nextOffset = part.got;
    if (part.got >= f.size) return this._finalize(f, key, part);
    while (this.inflight < WINDOW && this.nextOffset < f.size) {
      const len = Math.min(CHUNK, f.size - this.nextOffset);
      this._send({ t: 'get', photoId: f.photoId, kind: f.kind, sha: f.sha, offset: this.nextOffset, len });
      this.nextOffset += len;
      this.inflight++;
    }
  }
  async _chunk(msg, payload) {
    this.lastData = Date.now();
    const f = this._cur();
    if (!f || msg.photoId !== f.photoId || msg.kind !== f.kind) return;
    const key = `${f.photoId}:${f.kind}:${f.sha}`;
    const part = this.partials.get(key);
    this.inflight = Math.max(0, this.inflight - 1);
    if (!part || msg.offset !== part.got || !payload) return; // out of order after a reconnect: ignore
    part.chunks.push(new Blob([payload]));
    part.got += payload.byteLength;
    const job = this.state.job;
    this.set({ job: { ...job, doneBytes: job.doneBytes + payload.byteLength, paused: false } });
    if (part.got >= f.size) await this._finalize(f, key, part);
    else this._pump();
  }
  async _finalize(f, key, part) {
    const blob = new Blob(part.chunks, { type: f.type });
    this.partials.delete(key);
    const { sha256 } = await import('./util.js');
    const got = await sha256(blob);
    let job = this.state.job;
    if (got !== f.sha) {
      f.retries = (f.retries || 0) + 1;
      this.set({ job: { ...job, doneBytes: Math.max(0, job.doneBytes - blob.size) } });
      if (f.retries > 2) return this._skipCurrent('damaged in transfer');
      this.nextOffset = 0; this.inflight = 0;
      return this._pump();
    }
    try {
      await saveReceivedFile(f.photoId, f.kind, blob, f.sha);
    } catch (e) {
      this.set({ error: e.message });
      return this._skipCurrent(e.message);
    }
    this._send({ t: 'saved', photoId: f.photoId, kind: f.kind, sha: f.sha });
    job = this.state.job;
    this.set({ job: { ...job, idx: job.idx + 1, savedFiles: job.savedFiles + 1 } });
    this.nextOffset = null; this.inflight = 0;
    this._pump();
  }
  _skipCurrent(reason) {
    const job = this.state.job;
    const f = this._cur();
    if (!f) return;
    this.set({ job: { ...job, idx: job.idx + 1, failed: [...job.failed, { ...f, reason }] } });
    this.nextOffset = null; this.inflight = 0;
    this._pump();
  }
  _finish() {
    const job = this.state.job;
    if (!job || job.finished) return;
    clearInterval(this.watchdog);
    this._send({ t: 'done', offerId: job.offerId, tripIds: job.tripIds, saved: job.savedFiles, failed: job.failed.length });
    this.set({ job: { ...job, finished: true }, last: { at: Date.now(), saved: job.savedFiles, failed: job.failed.length, tripIds: job.tripIds } });
  }
  async sendPlan(tripId) {
    if (!this.conn?.open) throw new Error('Connect your phone first.');
    const full = await store.getTripFull(tripId);
    this._send({ t: 'plan', trip: store.exportRecord('trips', full.trip), areas: full.areas.map((a) => store.exportRecord('areas', a)), shots: full.shots.map((s) => store.exportRecord('shots', s)) });
  }
}

// ============================================================================
// PHONE: sends
// ============================================================================
class Sender extends Observable {
  constructor() {
    super({ status: 'idle', error: null, job: null, last: null, planReceived: null, reconnecting: false });
    this.q = Promise.resolve();
    this.blobCache = new Map();
  }
  async savedCode() { return store.kvGet('computerCode'); }

  connect(code) {
    this.code = code;
    store.kvSet('computerCode', code);
    this.wanted = true;
    this.set({ status: 'connecting', error: null });
    return this._open();
  }
  disconnect() {
    this.wanted = false;
    clearTimeout(this.retryT);
    try { this.conn?.close(); } catch {}
    try { this.peer?.destroy(); } catch {}
    this.peer = null; this.conn = null;
    this.set({ status: 'idle', reconnecting: false });
  }
  _open() {
    return new Promise((resolve) => {
      clearTimeout(this.connT);
      const fail = (msg) => {
        clearTimeout(this.connT);
        if (this.state.job && this.wanted) return this._scheduleRetry();
        this.set({ status: 'error', error: msg });
        resolve(false);
      };
      this.connT = setTimeout(() => fail('Could not connect. Make sure both devices are on the same Wi-Fi and the computer shows the code. If it still fails, use "Save zip".'), 25000);
      const makeConn = () => {
        try { this.conn?.close(); } catch {}
        const conn = this.peer.connect(peerIdFor(this.code), { reliable: true, serialization: 'raw' });
        this.conn = conn;
        conn.on('open', () => conn.send(pack({ t: 'hello', secret: secretOf(this.code), device: navigator.platform || 'phone' })));
        conn.on('data', (d) => { this.q = this.q.then(async () => {
          const { msg, payload } = await unpack(d);
          if (!msg) return;
          if (msg.t === 'welcome') {
            clearTimeout(this.connT);
            this.retries = 0;
            this.set({ status: this.state.job ? 'sending' : 'connected', error: null, reconnecting: false });
            resolve(true);
            if (this.state.job) { const j = this.state.job; this.set({ job: { ...j, sentBefore: j.confirmedBytes || 0 } }); this._sendOffer(); } // resume
            return;
          }
          if (msg.t === 'reject') { this.wanted = false; this.set({ job: null }); fail('The code did not match. Scan the code on the computer again.'); return; }
          await this._handle(msg, payload);
        }).catch((e) => { console.error(e); this.set({ error: e.message }); }); });
        const onClose = () => {
          if (this.conn !== conn) return;
          this.conn = null;
          if (this.wanted && this.state.job) this._scheduleRetry();
          else if (this.wanted) this.set({ status: 'idle', error: 'Connection closed. Tap Connect to try again.' });
        };
        conn.on('close', onClose);
        conn.on('error', onClose);
      };
      if (this.peer && this.peer.open && !this.peer.destroyed) return makeConn();
      try { this.peer?.destroy(); } catch {}
      const peer = new Peer(peerOptions());
      this.peer = peer;
      peer.on('open', () => { if (this.peer === peer) makeConn(); });
      peer.on('error', (e) => { if (this.peer === peer) fail(friendlyError(e, 'phone')); });
      peer.on('disconnected', () => { if (!peer.destroyed && this.wanted) setTimeout(() => { try { peer.reconnect(); } catch {} }, 1500); });
    });
  }
  _scheduleRetry() {
    clearTimeout(this.retryT);
    this.retries = (this.retries || 0) + 1;
    if (this.retries > 60) {
      this.set({ status: 'error', reconnecting: false, error: 'Lost the connection to your computer. Your photos are safe on this phone. Try again when both are on the same Wi-Fi.' });
      return;
    }
    this.set({ status: 'sending', reconnecting: true });
    this.retryT = setTimeout(() => this._open(), 2500);
  }

  /** Send one or more trips. Photos stay on the phone; each is marked once the computer confirms it. */
  async sendTrips(tripIds) {
    if (!this.conn?.open) throw new Error('Not connected');
    const job = { offerId: uid(), tripIds, builtAt: Date.now(), totalBytes: 0, doneBytes: 0, totalFiles: 0, savedFiles: 0, waiting: true };
    this.set({ job, status: 'sending', last: null, error: null });
    await this._sendOffer();
  }
  async _sendOffer() {
    const job = this.state.job;
    const trips = [];
    for (const id of job.tripIds) {
      const full = await store.getTripFull(id);
      if (!full) continue;
      trips.push({
        trip: store.exportRecord('trips', full.trip),
        areas: full.areas.map((a) => store.exportRecord('areas', a)),
        shots: full.shots.map((s) => store.exportRecord('shots', s)),
        photos: full.photos.map((p) => ({ ...store.exportRecord('photos', p), freed: !!p.freed })),
      });
    }
    this.conn.send(pack({ t: 'offer', offerId: job.offerId, trips }));
  }
  async _blob(photoId, kind) {
    const k = `${photoId}:${kind}`;
    if (this.blobCache.has(k)) return this.blobCache.get(k);
    const b = await store.getBlob(photoId, kind);
    this.blobCache.clear();
    if (b) this.blobCache.set(k, b);
    return b;
  }
  async _handle(msg, payload) {
    const job = this.state.job;
    if (msg.t === 'need') {
      if (job) this.set({ job: { ...job, totalBytes: (job.sentBefore || 0) + msg.totalBytes, doneBytes: (job.sentBefore || 0) + msg.haveBytes, totalFiles: job.savedFiles + msg.files, waiting: false } });
    } else if (msg.t === 'get') {
      const p = await store.getPhoto(msg.photoId);
      const blob = p && p[msg.kind]?.sha === msg.sha ? await this._blob(msg.photoId, msg.kind) : null;
      if (!blob) { this.conn?.send(pack({ t: 'gone', photoId: msg.photoId, kind: msg.kind })); return; }
      const data = await blob.slice(msg.offset, msg.offset + msg.len).arrayBuffer();
      this.conn?.send(pack({ t: 'chunk', photoId: msg.photoId, kind: msg.kind, offset: msg.offset }, data));
      const j = this.state.job;
      if (j) this.set({ job: { ...j, doneBytes: Math.min(j.totalBytes, j.doneBytes + data.byteLength) } });
    } else if (msg.t === 'saved') {
      const p = await store.getPhoto(msg.photoId);
      const isNew = p && p[msg.kind]?.sha === msg.sha && p.sent?.[msg.kind] !== msg.sha;
      if (isNew) await store.updatePhoto(msg.photoId, { sent: { ...(p.sent || {}), [msg.kind]: msg.sha } }, { local: true });
      const j = this.state.job;
      if (j && (!msg.again || (isNew && j.savedFiles))) this.set({ job: { ...j, savedFiles: j.savedFiles + 1, confirmedBytes: (j.confirmedBytes || 0) + (p?.[msg.kind]?.size || 0) } });
    } else if (msg.t === 'done') {
      if (job && msg.offerId === job.offerId) {
        let photos = 0;
        for (const id of msg.tripIds) {
          await store.setTripLocal(id, { sentAt: job.builtAt });
          const full = await store.getTripFull(id);
          photos += full ? full.photos.filter(store.isPhotoSent).length : 0;
        }
        this.blobCache.clear();
        this.set({ job: null, status: 'connected', last: { at: Date.now(), saved: job.savedFiles, photos, failed: msg.failed, trips: msg.tripIds.length } });
      }
    } else if (msg.t === 'plan') {
      await store.mergePlan(msg);
      this.set({ planReceived: { name: msg.trip.name, tripId: msg.trip.id, at: Date.now() } });
    }
  }
}

export const receiver = new Receiver();
export const sender = new Sender();
