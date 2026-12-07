// End-to-end check of Site Photos: phone (iPhone profile) + computer (desktop) in two browser contexts.
// Run: npm test            (builds the app, makes test photos, runs everything)
// Options: --no-build  --headed
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { PeerServer } from 'peer';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'test-output');
const SHOTS = path.join(OUT, 'screens');
const FIX = path.join(ROOT, 'tests', '.fixtures');
const PORT = 4173, PEER_PORT = 9000;
const URL = `http://localhost:${PORT}/`;
const args = process.argv.slice(2);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const auditIssues = [];
let failed = false;
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`  PASS  ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false, err: String(e?.stack || e) });
    console.log(`  FAIL  ${name}\n        ${String(e?.message || e).split('\n').join('\n        ')}`);
    failed = true;
    throw e;
  }
}
const assert = (c, msg) => { if (!c) throw new Error(msg); };
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- setup ---------------------------------------------------------------------
if (!args.includes('--no-build')) execSync('npx vite build', { cwd: ROOT, stdio: 'ignore' });
execFileSync('python3', [path.join(ROOT, 'tests', 'make-fixtures.py'), FIX, '8'], { stdio: 'ignore' });
const fixtures = fs.readdirSync(FIX).filter((f) => f.endsWith('.jpg')).sort().map((f) => path.join(FIX, f));
const fixSha = new Map(fixtures.map((f) => [sha(fs.readFileSync(f)), path.basename(f)]));

const preview = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
const peerServer = PeerServer({ port: PEER_PORT, path: '/', host: '127.0.0.1' });
for (let i = 0; i < 60; i++) { try { const r = await fetch(URL); if (r.ok) break; } catch {} await sleep(250); }

const browser = await chromium.launch({ headless: !args.includes('--headed') });
const broker = JSON.stringify({ host: 'localhost', port: PEER_PORT, path: '/', secure: false });
const phoneCtx = await browser.newContext({
  ...devices['iPhone 13'], deviceScaleFactor: 2, permissions: ['geolocation'],
  geolocation: { latitude: -33.8, longitude: 151.2, accuracy: 10 }, acceptDownloads: true,
});
async function desktopContext() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  // The folder picker can't be clicked in automation: hand the app a private test folder (same API).
  await ctx.addInitScript(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Site Photos', { create: true });
  });
  await ctx.addInitScript((b) => localStorage.setItem('sp_broker', b), broker);
  return ctx;
}
await phoneCtx.addInitScript((b) => localStorage.setItem('sp_broker', b), broker);
const deskCtx = await desktopContext();
const desk2Ctx = await desktopContext();
const phone = await phoneCtx.newPage();
const desk = await deskCtx.newPage();
const desk2 = await desk2Ctx.newPage();
for (const [n, p] of [['phone', phone], ['desk', desk], ['desk2', desk2]]) {
  p.on('pageerror', (e) => console.log(`  [${n} error] ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebSocket|peer|ICE|net::/i.test(m.text())) console.log(`  [${n} console] ${m.text()}`); });
}

// ---- helpers -------------------------------------------------------------------
async function audit(page, name) {
  return page.evaluate((name) => {
    const issues = [];
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight * 3; };
    for (const el of document.querySelectorAll('button, a, input:not([type=file]), select, textarea, [role=checkbox]')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p, li, dd, div.hint, .banner');
      if (!inline && (r.height < 43.5 || r.width < 43.5)) issues.push(`${name}: small tap target ${Math.round(r.width)}x${Math.round(r.height)} "${(el.innerText || el.getAttribute('aria-label') || el.placeholder || el.tagName).trim().slice(0, 30)}"`);
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) issues.push(`${name}: page scrolls sideways (${document.documentElement.scrollWidth} > ${innerWidth})`);
    const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; const m = b.match(/[\d.]+/g); if (m && (m.length < 4 || +m[3] > 0.5)) return b; } return 'rgb(255,255,255)'; };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      if (!el || seen.has(el) || !walker.currentNode.textContent.trim() || !vis(el)) continue;
      seen.add(el);
      const s = getComputedStyle(el);
      if (el.closest('canvas, video, .scanner, [disabled]')) continue;
      const a = lum(s.color), b = lum(bgOf(el));
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5) issues.push(`${name}: low contrast ${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}"`);
      if (el.scrollWidth > el.clientWidth + 2 && s.overflow !== 'visible' && s.textOverflow !== 'ellipsis' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) issues.push(`${name}: text cut off "${el.textContent.trim().slice(0, 30)}"`);
    }
    return issues;
  }, name);
}
let shotN = 0;
async function snap(page, name) {
  await page.waitForTimeout(250);
  const kind = page === phone ? 'phone' : 'desktop';
  const file = path.join(SHOTS, `${kind}-${String(++shotN).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  auditIssues.push(...(await audit(page, `${kind}/${name}`)));
}
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
async function takePhoto(page, buttonLocator, files) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), buttonLocator.click()]);
  await fc.setFiles(files);
}
const phoneData = () => phone.evaluate(async () => {
  const s = window.__sp.store;
  const trips = await s.allTripsFull();
  for (const t of trips) for (const p of t.photos) {
    for (const k of ['orig', 'mark']) {
      const b = await s.getBlob(p.id, k);
      p['has_' + k] = !!b;
    }
  }
  return trips;
});
const opfsFiles = (page) => page.evaluate(async () => {
  const out = {};
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Site Photos', { create: true });
  async function walk(dir, prefix) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') await walk(h, prefix + name + '/');
      else {
        const f = await h.getFile();
        const buf = await f.arrayBuffer();
        const d = await crypto.subtle.digest('SHA-256', buf);
        out[prefix + name] = { size: f.size, sha: [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('') };
      }
    }
  }
  await walk(root, '');
  return out;
});
const deskData = (page) => page.evaluate(async () => window.__sp.store.allTripsFull());
async function waitFor(page, fn, arg, timeout = 30000) { await page.waitForFunction(fn, arg, { timeout, polling: 200 }); }

// ================================================================================
console.log('\nSite Photos end-to-end check\n');
let code;
try {
  await step('Phone: app loads and works offline-ready (service worker)', async () => {
    await phone.goto(URL);
    await phone.getByRole('heading', { name: 'Site Photos' }).waitFor();
    await phone.evaluate(() => navigator.serviceWorker.ready);
    await phone.reload();
    await phone.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
    await snap(phone, 'home-empty');
  });

  await step('Phone: create a trip', async () => {
    await phone.getByRole('button', { name: 'New trip' }).click();
    await snap(phone, 'new-trip');
    await phone.getByLabel('Trip name').fill('Monthly site check');
    await phone.getByLabel('Site name').fill('Site A');
    await phone.getByLabel('Notes (optional)').fill('Check valves and the boundary fence.');
    await phone.getByRole('button', { name: 'Create trip' }).click();
    await phone.getByRole('heading', { name: 'Monthly site check' }).waitFor();
  });

  await step('Phone: plan areas and reorder by dragging', async () => {
    for (const a of ['Pump room', 'North boundary', 'Store yard']) {
      await phone.getByTestId('add-area').fill(a);
      await phone.getByRole('button', { name: 'Add area' }).click();
      await phone.getByText(a, { exact: true }).waitFor();
    }
    const grips = phone.getByTestId('grip');
    const from = await grips.nth(2).boundingBox();
    const to = await grips.nth(0).boundingBox();
    await phone.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await phone.mouse.down();
    for (let i = 1; i <= 8; i++) await phone.mouse.move(from.x + from.width / 2, from.y + (to.y - from.y) * (i / 8) - 6);
    await phone.mouse.up();
    await phone.waitForTimeout(400);
    const order = await phone.locator('[data-area] .card-title').allInnerTexts();
    eq(order.join(','), 'Store yard,Pump room,North boundary', 'area order after drag');
    await phone.reload();
    await phone.locator('[data-area]').first().waitFor();
    eq((await phone.locator('[data-area] .card-title').allInnerTexts()).join(','), 'Store yard,Pump room,North boundary', 'order kept after reload');
    await snap(phone, 'trip-areas');
  });

  await step('Phone: shot list, photos tick items, "x of y captured"', async () => {
    await phone.getByText('Pump room', { exact: true }).click();
    for (const s of ['Main valve', 'Control panel', 'Floor drain']) {
      await phone.getByTestId('add-shot').fill(s);
      await phone.getByRole('button', { name: 'Add', exact: true }).click();
      await phone.getByText(s, { exact: true }).waitFor();
    }
    await snap(phone, 'area-empty');
    await takePhoto(phone, phone.getByRole('button', { name: 'Take photo: Main valve' }), [fixtures[0]]);
    await phone.getByText('1 of 3').waitFor();
    await takePhoto(phone, phone.getByRole('button', { name: 'Take photo: Control panel' }), [fixtures[1]]);
    await phone.getByText('2 of 3').waitFor();
    await takePhoto(phone, phone.getByTestId('area-cam'), [fixtures[2]]);
    await phone.waitForFunction(() => document.querySelectorAll('.thumb img').length >= 3, null, { timeout: 20000 });
    const checked = await phone.locator('[role=checkbox][aria-checked=true]').count();
    eq(checked, 2, 'ticked items');
    await snap(phone, 'area-with-photos');
  });

  await step('Phone: comment saves as you type and survives reload', async () => {
    await phone.locator('.shot').first().locator('.thumb').first().click();
    await phone.getByTestId('comment').fill('Valve handle is loose. Needs a new seal.');
    await phone.getByText('Saved', { exact: true }).waitFor();
    await snap(phone, 'photo');
    await phone.reload();
    await phone.getByTestId('comment').waitFor();
    eq(await phone.getByTestId('comment').inputValue(), 'Valve handle is loose. Needs a new seal.', 'comment after reload');
    const d = await phoneData();
    const p = d[0].photos.find((x) => x.comment);
    assert(p.gps && Math.abs(p.gps.lat + 33.8) < 0.01, 'GPS read from photo EXIF');
    assert(fixSha.has(p.orig.sha), 'original stored byte-for-byte');
  });

  await step('Phone: mark up (arrow, circle, pen, text, colour, undo); original kept', async () => {
    const before = (await phoneData())[0].photos.find((x) => x.comment);
    await phone.getByRole('button', { name: /Mark up/ }).click();
    const c = phone.getByTestId('markup-canvas');
    await c.waitFor();
    await phone.waitForTimeout(800);
    const b = await c.boundingBox();
    const drag = async (x1, y1, x2, y2) => { await phone.mouse.move(b.x + b.width * x1, b.y + b.height * y1); await phone.mouse.down(); for (let i = 1; i <= 6; i++) await phone.mouse.move(b.x + b.width * (x1 + (x2 - x1) * i / 6), b.y + b.height * (y1 + (y2 - y1) * i / 6)); await phone.mouse.up(); };
    await drag(0.2, 0.2, 0.5, 0.5); // arrow
    await phone.getByRole('button', { name: 'Circle' }).click();
    await phone.getByRole('button', { name: 'yellow' }).click();
    await drag(0.55, 0.55, 0.8, 0.8);
    await phone.getByRole('button', { name: 'Pen' }).click();
    await drag(0.1, 0.8, 0.4, 0.9);
    await phone.getByRole('button', { name: 'Undo' }).click();
    await phone.getByRole('button', { name: 'Text' }).click();
    await phone.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.15);
    await phone.getByLabel('Text to add').fill('Leak here');
    await phone.getByRole('button', { name: 'Add', exact: true }).click();
    await snap(phone, 'markup');
    await phone.getByRole('button', { name: 'Save' }).click();
    await phone.getByRole('button', { name: 'Marked up' }).waitFor({ timeout: 30000 });
    const after = (await phoneData())[0].photos.find((x) => x.id === before.id);
    assert(after.mark && after.has_mark, 'marked-up copy saved');
    eq(after.markOps.length, 3, 'markup items after undo');
    eq(after.orig.sha, before.orig.sha, 'original unchanged');
    await snap(phone, 'photo-marked');
  });

  await step('Phone: more areas and a second trip', async () => {
    await go(phone, '#/');
    await phone.getByText('Monthly site check').click();
    await phone.getByText('North boundary', { exact: true }).click();
    await phone.getByTestId('add-shot').fill('Fence gate');
    await phone.getByRole('button', { name: 'Add', exact: true }).click();
    await takePhoto(phone, phone.getByRole('button', { name: 'Take photo: Fence gate' }), [fixtures[3]]);
    await phone.getByText('1 of 1').waitFor();
    await go(phone, '#/new');
    await phone.getByLabel('Trip name').fill('Second visit');
    await phone.getByRole('button', { name: 'Create trip' }).click();
    await phone.getByTestId('add-area').fill('Roof');
    await phone.getByRole('button', { name: 'Add area' }).click();
    await phone.getByText('Roof', { exact: true }).click();
    await takePhoto(phone, phone.getByTestId('area-cam'), [fixtures[4]]);
    await phone.waitForFunction(() => document.querySelectorAll('.thumb').length >= 1);
    await takePhoto(phone, phone.getByTestId('area-cam'), [fixtures[5]]);
    await phone.waitForFunction(() => document.querySelectorAll('.thumb').length >= 2, null, { timeout: 20000 });
  });

  await step('Phone: offline, add a photo, nothing lost after reload', async () => {
    await phoneCtx.setOffline(true);
    await phone.reload();
    await phone.getByRole('heading', { name: 'Roof' }).waitFor({ timeout: 15000 });
    await takePhoto(phone, phone.getByTestId('area-cam'), [fixtures[6]]);
    await phone.waitForFunction(() => document.querySelectorAll('.thumb').length >= 3, null, { timeout: 20000 });
    await phone.reload();
    await phone.waitForFunction(() => document.querySelectorAll('.thumb').length >= 3, null, { timeout: 20000 });
    const d = await phoneData();
    eq(d.reduce((a, t) => a + t.photos.length, 0), 7, 'photos on phone');
    assert(d.every((t) => t.photos.every((p) => p.has_orig)), 'every original stored');
    await go(phone, '#/');
    await phone.getByText('7 photos not on your computer yet.').waitFor();
    await snap(phone, 'home-unsent');
    await go(phone, '#/about');
    await phone.getByRole('heading', { name: 'Your photos never go online' }).waitFor();
    await snap(phone, 'about');
    await phoneCtx.setOffline(false);
  });

  await step('Phone: "Finished on site" prompt, and backup zip of one trip', async () => {
    await go(phone, '#/');
    await phone.getByText('Monthly site check').click();
    await phone.getByRole('button', { name: 'Finished on site' }).click();
    await phone.getByText('You have 4 photos not sent to your computer yet.').waitFor();
    await snap(phone, 'finished-prompt');
    await phone.getByRole('button', { name: 'Later' }).click();
    await phone.locator('.status-card').getByRole('button', { name: 'Back up to Files' }).click();
    await phone.getByRole('heading', { name: 'Zip ready' }).waitFor({ timeout: 60000 });
    await snap(phone, 'backup-ready');
    const [dl] = await Promise.all([phone.waitForEvent('download'), phone.getByTestId('save-zip').click()]);
    await dl.saveAs(path.join(OUT, 'backup-trip1.zip'));
  });

  await step('Phone: "Save zip" fallback for all unsent trips', async () => {
    await go(phone, '#/send');
    await phone.getByRole('button', { name: /Save zip of 2 trips/ }).waitFor();
    await snap(phone, 'send-not-connected');
    await phone.getByRole('button', { name: /Save zip of 2 trips/ }).click();
    await phone.getByRole('heading', { name: 'Zip ready' }).waitFor({ timeout: 60000 });
    const [dl] = await Promise.all([phone.waitForEvent('download'), phone.getByTestId('save-zip').click()]);
    await dl.saveAs(path.join(OUT, 'fallback-all.zip'));
  });

  await step('Computer #2: import backup zip and fallback zip (checked, no duplicates)', async () => {
    await desk2.goto(URL + '#/receive');
    await desk2.getByTestId('choose-folder').click();
    await desk2.getByText('Photos save into').waitFor();
    for (const z of ['backup-trip1.zip', 'fallback-all.zip']) {
      const [fc] = await Promise.all([desk2.waitForEvent('filechooser'), desk2.getByTestId('import-zip').click()]);
      await fc.setFiles(path.join(OUT, z));
      await desk2.getByText(/^Imported/).waitFor({ timeout: 60000 });
      await desk2.waitForTimeout(500);
    }
    await desk2.waitForTimeout(1500);
    const files = await opfsFiles(desk2);
    const jpgs = Object.entries(files).filter(([k]) => k.endsWith('.jpg'));
    eq(jpgs.length, 8, 'files in folder after both imports (7 originals + 1 marked-up)');
    const origs = jpgs.filter(([k]) => !k.includes('(marked up)'));
    assert(origs.every(([, v]) => fixSha.has(v.sha)), 'every imported original matches the camera file byte for byte');
    const d = await deskData(desk2);
    const c = d.flatMap((t) => t.photos).find((p) => p.comment);
    eq(c.comment, 'Valve handle is loose. Needs a new seal.', 'comment imported');
    assert(c.gps, 'GPS imported');
  });

  await step('Computer: choose folder and show pairing QR code', async () => {
    await desk.goto(URL);
    await desk.getByRole('button', { name: 'Get photos from phone' }).waitFor();
    await snap(desk, 'home-empty');
    await desk.getByRole('button', { name: 'Get photos from phone' }).click();
    await snap(desk, 'receive-step1');
    await desk.getByTestId('choose-folder').click();
    await desk.getByText('Waiting for your phone...').waitFor({ timeout: 20000 });
    code = (await desk.getByTestId('pair-code').innerText()).trim();
    assert(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code), 'pair code shown: ' + code);
    await snap(desk, 'receive-qr');
    // The phone's scanner uses jsQR: decode the computer's QR image the same way.
    const img = await desk.evaluate(() => { const c = document.querySelector('.qr-box canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); return { w: d.width, h: d.height, data: [...d.data] }; });
    const jsQR = createRequire(import.meta.url)('jsqr');
    const qr = jsQR(Uint8ClampedArray.from(img.data), img.w, img.h);
    assert(qr && qr.data.endsWith('#/send?pair=' + code.replace(/-/g, '')), 'QR decodes to pairing link: ' + qr?.data);
  });

  await step('Phone: pair with the computer (typed code)', async () => {
    await phone.getByTestId('code-input').fill(code);
    await phone.getByRole('button', { name: 'Connect', exact: true }).click();
    await phone.getByText('Connected to your computer').waitFor({ timeout: 30000 });
    await desk.getByText('Phone connected').waitFor({ timeout: 10000 });
    await snap(phone, 'send-connected');
  });

  await step('Computer: plan a trip (shot list made on the computer)', async () => {
    await go(desk, '#/new');
    await desk.getByLabel('Trip name').fill('Next month plan');
    await desk.getByRole('button', { name: 'Create trip' }).click();
    await desk.getByTestId('add-area').fill('Switch room');
    await desk.getByRole('button', { name: 'Add area' }).click();
    await desk.getByText('Switch room', { exact: true }).click();
    await desk.getByTestId('add-shot').fill('Main board');
    await desk.getByRole('button', { name: 'Add', exact: true }).click();
    await desk.getByText('Main board').waitFor();
    await snap(desk, 'area-plan');
    await desk.getByRole('button', { name: 'Back' }).click();
    await desk.getByRole('button', { name: 'Send plan to phone' }).waitFor();
    await snap(desk, 'trip-plan');
  });
} catch (e) { /* reported */ }

if (!failed) {
  try {
    await step('Computer -> phone: send plan over the pairing', async () => {
      await desk.getByRole('button', { name: 'Send plan to phone' }).click();
      await desk.getByText('Plan sent to phone').waitFor();
      await phone.waitForFunction(async () => (await window.__sp.store.listTrips()).some((t) => t.name === 'Next month plan'), null, { timeout: 10000 });
      const d = await phoneData();
      const t = d.find((x) => x.trip.name === 'Next month plan');
      eq(t.areas[0]?.name, 'Switch room', 'plan area on phone');
      eq(t.shots[0]?.text, 'Main board', 'plan shot item on phone');
    });

    await step('Phone -> computer: "Send all", cut the connection halfway, it resumes', async () => {
      await go(phone, '#/send');
      await phone.getByTestId('send-all').waitFor();
      await phone.getByTestId('send-all').click();
      await desk.evaluate(() => { location.hash = '#/receive'; });
      // wait until roughly 40% through, then cut the connection
      await phone.waitForFunction(() => { const j = window.__sp.sender.state.job; return j && j.totalBytes && j.doneBytes / j.totalBytes > 0.4; }, null, { timeout: 120000, polling: 50 });
      await snap(phone, 'sending');
      await snap(desk, 'receiving');
      const before = await desk.evaluate(() => window.__sp.receiver.state.job.savedFiles);
      await phone.evaluate(() => { const c = window.__sp.sender.conn; c.dataChannel.close(); c.peerConnection.close(); });
      await phone.waitForFunction(() => window.__sp.sender.state.reconnecting === true, null, { timeout: 10000 });
      await snap(phone, 'reconnecting');
      await phone.waitForFunction(() => !window.__sp.sender.state.job && window.__sp.sender.state.last, null, { timeout: 180000, polling: 250 });
      await snap(phone, 'send-done');
      await desk.getByTestId('recv-done').waitFor({ timeout: 10000 });
      await snap(desk, 'receive-done');
      const last = await phone.evaluate(() => window.__sp.sender.state.last);
      eq(last.failed, 0, 'failed files');
      eq(last.photos, 7, 'photos reported saved after resume');
      await phone.getByText('7 photos from 2 trips saved on your computer.').waitFor();
      assert(before >= 1, 'some files were saved before the cut');
    });

    await step('Computer: every file byte-for-byte identical, labels/comments/GPS, no duplicates', async () => {
      await desk.waitForTimeout(1000);
      const files = await opfsFiles(desk);
      const jpgs = Object.entries(files).filter(([k]) => k.endsWith('.jpg'));
      eq(jpgs.length, 8, 'files in computer folder');
      const pd = await phoneData();
      const phonePhotos = pd.flatMap((t) => t.photos);
      const want = new Map();
      for (const p of phonePhotos) { want.set(p.orig.sha, 'orig'); if (p.mark) want.set(p.mark.sha, 'mark'); }
      for (const [k, v] of jpgs) assert(want.has(v.sha), `unexpected file ${k}`);
      eq(new Set(jpgs.map(([, v]) => v.sha)).size, 8, 'distinct files');
      for (const [k, v] of jpgs.filter(([k]) => !k.includes('marked up'))) assert(fixSha.has(v.sha), `original ${k} matches camera file`);
      assert(Object.keys(files).some((k) => k.startsWith('') && /Monthly site check\/Pump room\/Pump room - Main valve - .* \(marked up\)\.jpg$/.test(k)), 'marked-up copy next to original, named area - label - date');
      const dd = (await deskData(desk)).flatMap((t) => t.photos);
      for (const p of phonePhotos) {
        const q = dd.find((x) => x.id === p.id);
        assert(q, 'photo record on computer');
        eq(q.label, p.label, 'label'); eq(q.comment, p.comment, 'comment');
        eq(JSON.stringify(q.gps), JSON.stringify(p.gps), 'gps');
        eq(q.areaId, p.areaId, 'area');
      }
      assert(phonePhotos.every((p) => p.sent?.orig === p.orig.sha && (!p.mark || p.sent.mark === p.mark.sha)), 'phone marked every photo as confirmed');
      fs.writeFileSync(path.join(OUT, 'computer-folder.txt'), Object.keys(files).sort().join('\n'));
    });

    await step('Phone: free up space removes only confirmed photos, keeps previews', async () => {
      await phone.getByTestId('free-space').click();
      await snap(phone, 'free-space-confirm');
      await phone.getByRole('button', { name: 'Free up space' }).last().click();
      await phone.getByText(/Freed space from 7 photos/).waitFor();
      const d = await phoneData();
      const ps = d.flatMap((t) => t.photos);
      assert(ps.every((p) => p.freed && !p.has_orig), 'full files removed after confirmation');
      const noThumb = await phone.evaluate(async (ps) => { const out = []; for (const p of ps) if (!(await window.__sp.store.getBlob(p.id, 'thumb'))) out.push(p.label + '/' + p.orig.name + '/' + p.w); return out; }, ps);
      eq(noThumb.join(', '), '', 'photos without previews');
    });

    await step('Computer: edit label, move photo to another area, files follow', async () => {
      await desk.evaluate(() => { location.hash = '#/'; });
      await desk.getByText('Monthly site check').click();
      await snap(desk, 'trip');
      await desk.getByText('North boundary', { exact: true }).click();
      await snap(desk, 'area');
      await desk.locator('.thumb').first().click();
      await desk.getByLabel(/Label/).fill('Gate latch');
      await desk.getByText('Saved', { exact: true }).waitFor();
      await desk.getByTestId('move-area').selectOption({ label: 'Store yard' });
      let files = [];
      for (let i = 0; i < 30; i++) {
        files = Object.keys(await opfsFiles(desk));
        if (files.some((k) => /Store yard\/Store yard - Gate latch - .*\.jpg$/.test(k)) && !files.some((k) => k.includes('Fence gate'))) break;
        await desk.waitForTimeout(500);
      }
      await snap(desk, 'photo');
      assert(files.some((k) => /Store yard\/Store yard - Gate latch - .*\.jpg$/.test(k)), 'renamed file in new area folder');
      assert(!files.some((k) => k.includes('Fence gate')), 'old file removed');
      eq(files.filter((k) => k.endsWith('.jpg')).length, 8, 'still 8 files');
    });

    await step('Computer: export zip (folders per area, xlsx opens in LibreOffice)', async () => {
      await desk.getByRole('button', { name: 'Back' }).click();
      await desk.getByRole('button', { name: 'Back' }).click().catch(() => {});
      await desk.evaluate(async () => { const t = (await window.__sp.store.listTrips()).find((x) => x.name === 'Monthly site check'); location.hash = '#/trip/' + t.id; });
      await desk.getByRole('button', { name: 'Download zip' }).waitFor();
      const [dl] = await Promise.all([desk.waitForEvent('download', { timeout: 60000 }), desk.getByRole('button', { name: 'Download zip' }).click()]);
      const zp = path.join(OUT, 'export', dl.suggestedFilename());
      fs.mkdirSync(path.dirname(zp), { recursive: true });
      await dl.saveAs(zp);
      assert(/^\d{4}-\d{2}-\d{2} Monthly site check - photos\.zip$/.test(dl.suggestedFilename()), 'dated zip name: ' + dl.suggestedFilename());
      const ux = path.join(OUT, 'export', 'unzipped');
      execFileSync('unzip', ['-q', '-o', zp, '-d', ux]);
      const all = execSync(`find "${ux}" -type f`).toString().trim().split('\n');
      const jpgs = all.filter((f) => f.endsWith('.jpg'));
      eq(jpgs.length, 5, 'photos in export (4 originals + 1 marked-up)');
      execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nfor f in sys.argv[1:]:\n  im=Image.open(f); im.load()\n', ...jpgs]);
      const areas = new Set(jpgs.map((f) => path.basename(path.dirname(f))));
      assert(areas.has('Pump room') && areas.has('Store yard'), 'folders per area: ' + [...areas]);
      const xlsx = all.find((f) => f.endsWith('.xlsx'));
      assert(xlsx, 'summary.xlsx present');
      execFileSync('soffice', ['--headless', '--convert-to', 'csv', '--outdir', path.join(OUT, 'export'), xlsx], { stdio: 'ignore', timeout: 120000 });
      const csv = fs.readFileSync(path.join(OUT, 'export', path.basename(xlsx).replace('.xlsx', '.csv')), 'utf8').trim().split('\n');
      eq(csv.length, 5, 'xlsx rows (header + 4 photos)');
      assert(csv[0].startsWith('Area,Label'), 'xlsx header');
      assert(csv.some((l) => l.includes('Valve handle is loose')), 'comment in xlsx');
      assert(csv.some((l) => l.includes('-33.8')), 'GPS in xlsx');
    });

    await step('Computer: PDF report has a cover and every photo', async () => {
      const [dl] = await Promise.all([desk.waitForEvent('download', { timeout: 60000 }), desk.getByRole('button', { name: 'PDF report' }).click()]);
      const pp = path.join(OUT, 'export', dl.suggestedFilename());
      await dl.saveAs(pp);
      const list = execFileSync('pdfimages', ['-list', pp]).toString().trim().split('\n').slice(2);
      eq(list.length, 4, 'images in PDF');
      const pages = +execFileSync('pdfinfo', [pp]).toString().match(/Pages:\s+(\d+)/)[1];
      assert(pages >= 3, 'cover + photo pages: ' + pages);
      execFileSync('pdftoppm', ['-png', '-r', '50', '-f', '1', '-l', '2', pp, path.join(SHOTS, 'pdf-page')]);
    });

    await step('Screens at both sizes', async () => {
      // desktop views of the phone screens
      await desk.evaluate(() => { location.hash = '#/about'; }); await desk.getByRole('heading', { name: 'Your photos never go online' }).waitFor(); await snap(desk, 'about');
      await desk.evaluate(() => { location.hash = '#/'; }); await desk.getByText('Monthly site check').waitFor(); await snap(desk, 'home-trips');
      await desk.evaluate(() => { location.hash = '#/new'; }); await desk.getByLabel('Trip name').waitFor(); await snap(desk, 'new-trip');
      await desk.evaluate(async () => { const t = (await window.__sp.store.allTripsFull()).find((x) => x.trip.name === 'Monthly site check'); location.hash = '#/markup/' + t.photos.find((p) => p.mark).id; });
      await desk.getByTestId('markup-canvas').waitFor(); await desk.waitForTimeout(800); await snap(desk, 'markup');
      await desk.evaluate(async () => { const t = (await window.__sp.store.allTripsFull()).find((x) => x.trip.name === 'Monthly site check'); location.hash = '#/area/' + t.areas.find((a) => a.name === 'Pump room').id; });
      await desk.getByText('Main valve').waitFor(); await snap(desk, 'area-photos');
      // phone views after sending
      await go(phone, '#/'); await phone.getByText('Monthly site check').waitFor(); await snap(phone, 'home-all-sent');
      await phone.getByText('Monthly site check').click(); await snap(phone, 'trip-sent');
      await phone.locator('[data-area]').nth(1).locator('.as-link').click(); await phone.locator('.thumb').first().click();
      await phone.getByText('Full-size photo is on your computer').or(phone.getByRole('button', { name: 'Original' })).first().waitFor(); await snap(phone, 'photo-freed');
      await go(phone, '#/send'); await snap(phone, 'send-everything-sent');
    });
  } catch (e) { /* reported */ }
}

// ---- report -----------------------------------------------------------------------
fs.writeFileSync(path.join(OUT, 'audit.txt'), auditIssues.join('\n') || 'No issues');
await browser.close();
preview.kill();
peerServer.close?.();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} steps passed. Screenshots: test-output/screens`);
if (auditIssues.length) {
  console.log(`\nVisual check found ${auditIssues.length} issues (test-output/audit.txt):`);
  for (const i of [...new Set(auditIssues)].slice(0, 40)) console.log('  - ' + i);
}
process.exit(failed || auditIssues.length ? 1 : 0);
