// Computer: export a trip as a dated zip (with summary spreadsheet) or a PDF report.
import { jsPDF } from 'jspdf';
import * as store from './store.js';
import { computePaths, tripFolderName, areaNameOf, photoLabel, OTHER_AREA } from './paths.js';
import { buildZip, tripData, DATA_FILE } from './zip.js';
import { makeXlsx } from './xlsx.js';
import { fmtDateTime, fmtGps, mapLink, fmtDate } from './util.js';
import { scaledJpeg } from './photos.js';

function orderedPhotos(full) {
  const areaOrder = new Map(full.areas.map((a, i) => [a.id, i]));
  return [...full.photos].sort((a, b) =>
    (areaOrder.get(a.areaId) ?? 1e6) - (areaOrder.get(b.areaId) ?? 1e6) || (a.takenAt || '').localeCompare(b.takenAt || ''));
}

export function summaryRows(full, paths) {
  const header = ['Area', 'Label', 'Shot list item', 'Comment', 'Taken', 'Latitude', 'Longitude', 'Map link', 'Photo file', 'Marked-up file'];
  const rows = orderedPhotos(full).map((p) => {
    const pp = paths.get(p.id);
    const shot = full.shots.find((s) => s.id === p.shotId);
    return [
      areaNameOf(full.areas, p.areaId), photoLabel(p, full.shots), shot ? shot.text : '', p.comment || '',
      fmtDateTime(p.takenAt), p.gps ? +p.gps.lat.toFixed(6) : '', p.gps ? +p.gps.lng.toFixed(6) : '', mapLink(p.gps),
      pp.orig.split('/').slice(1).join('/'), pp.mark ? pp.mark.split('/').slice(1).join('/') : '',
    ];
  });
  return { header, rows };
}

export async function exportTripZip(tripId, onProgress) {
  const full = await store.getTripFull(tripId);
  const paths = computePaths(full);
  const tf = tripFolderName(full.trip);
  const entries = [];
  const included = new Map();
  let missing = 0;
  for (const p of orderedPhotos(full)) {
    const pp = paths.get(p.id);
    const files = {};
    const o = await store.getBlob(p.id, 'orig');
    if (o) { entries.push({ path: pp.orig, blob: o }); files.orig = pp.orig; } else missing++;
    if (p.mark) { const m = await store.getBlob(p.id, 'mark'); if (m) { entries.push({ path: pp.mark, blob: m }); files.mark = pp.mark; } }
    included.set(p.id, files);
  }
  const { header, rows } = summaryRows(full, paths);
  entries.push({ path: `${tf}/${tf} - summary.xlsx`, bytes: makeXlsx({ sheetName: 'Photos', header, rows, widths: [18, 24, 22, 40, 20, 12, 12, 40, 50, 50] }) });
  entries.push({ path: `${tf}/${DATA_FILE}`, text: JSON.stringify(tripData(full, paths, (p) => included.get(p.id)), null, 1) });
  const blob = await buildZip(entries, onProgress);
  return { blob, name: `${tf} - photos.zip`, missing, count: full.photos.length };
}

export async function exportTripPdf(tripId, onProgress) {
  const full = await store.getTripFull(tripId);
  const { trip } = full;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = 210, M = 14;
  // Cover page
  doc.setFillColor(11, 58, 140);
  doc.rect(0, 0, W, 60, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('SITE PHOTO REPORT', M, 22);
  doc.setFontSize(26);
  doc.text(doc.splitTextToSize(trip.name, W - 2 * M).slice(0, 2), M, 38);
  doc.setTextColor(17, 17, 17);
  doc.setFontSize(13);
  let y = 76;
  const line = (label, value) => {
    if (!value) return;
    doc.setFont('helvetica', 'bold'); doc.text(label, M, y);
    doc.setFont('helvetica', 'normal');
    const t = doc.splitTextToSize(String(value), W - 2 * M - 30);
    doc.text(t, M + 30, y); y += 7 * t.length + 2;
  };
  line('Date', fmtDate(trip.date));
  line('Site', trip.site);
  line('Notes', trip.notes);
  line('Photos', String(full.photos.length));
  y += 4;
  const groups = [...full.areas.map((a) => ({ name: a.name, id: a.id })), { name: OTHER_AREA, id: null }]
    .map((g) => ({ ...g, photos: orderedPhotos(full).filter((p) => (p.areaId ?? null) === g.id || (g.id === null && !full.areas.some((a) => a.id === p.areaId))) }))
    .filter((g) => g.photos.length || g.id);
  doc.setFont('helvetica', 'bold'); doc.text('Areas', M, y); y += 7;
  doc.setFont('helvetica', 'normal');
  for (const g of groups) { if (y > 280) break; doc.text(`${g.name}  (${g.photos.length} photo${g.photos.length === 1 ? '' : 's'})`, M + 4, y); y += 6.5; }

  // Two photos per page
  const slotH = 133, imgMaxH = 92, imgMaxW = W - 2 * M;
  let done = 0, total = full.photos.length;
  for (const g of groups) {
    for (let i = 0; i < g.photos.length; i += 2) {
      doc.addPage();
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(11, 58, 140);
      doc.text(`${g.name}${i ? ' (continued)' : ''}`, M, 16);
      doc.setTextColor(17, 17, 17);
      for (let k = 0; k < 2 && i + k < g.photos.length; k++) {
        const p = g.photos[i + k];
        const top = 22 + k * slotH;
        const src = (p.mark && (await store.getBlob(p.id, 'mark'))) || (await store.getBlob(p.id, 'orig')) || (await store.getBlob(p.id, 'thumb'));
        if (src) {
          const { blob, w, h } = await scaledJpeg(src);
          const s = Math.min(imgMaxW / w, imgMaxH / h);
          const iw = w * s, ih = h * s;
          doc.addImage(new Uint8Array(await blob.arrayBuffer()), 'JPEG', M + (imgMaxW - iw) / 2, top, iw, ih, undefined, 'NONE');
        }
        let ty = top + imgMaxH + 7;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
        doc.text(doc.splitTextToSize(photoLabel(p, full.shots) || 'Photo', imgMaxW).slice(0, 1), M, ty); ty += 6;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        const meta = [fmtDateTime(p.takenAt), p.gps ? `GPS ${fmtGps(p.gps)}` : 'No GPS', p.mark ? 'Shows the marked-up copy' : ''].filter(Boolean).join('   |   ');
        doc.text(meta, M, ty); ty += 5.5;
        if (p.comment) { doc.setFontSize(10.5); doc.text(doc.splitTextToSize(p.comment, imgMaxW).slice(0, 3), M, ty); }
        onProgress?.(++done, total);
      }
    }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 2; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(9); doc.setTextColor(80, 80, 80);
    doc.text(`${trip.name} - ${fmtDate(trip.date)}`, M, 290);
    doc.text(`Page ${i} of ${pages}`, W - M, 290, { align: 'right' });
  }
  return { blob: doc.output('blob'), name: `${tripFolderName(trip)} - report.pdf` };
}
