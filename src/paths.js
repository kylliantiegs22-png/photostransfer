import { safeName, fileStamp, extFor } from './util.js';

export const tripFolderName = (trip) => safeName(`${trip.date} ${trip.name}`, trip.date || 'Trip');
export const OTHER_AREA = 'Other photos';

export function areaNameOf(areas, areaId) {
  const a = areas.find((x) => x.id === areaId);
  return a ? a.name : OTHER_AREA;
}
export function photoLabel(p, shots) {
  if (p.label) return p.label;
  const s = shots?.find((x) => x.id === p.shotId);
  return s ? s.text : '';
}

/**
 * File paths for every photo of a trip, e.g.
 *   "2026-12-07 Visit/Pump room/Pump room - Valve - 2026-12-07 14.05.jpg"
 * Same rules everywhere (computer folder, backup zip, export zip).
 */
export function computePaths(full) {
  const { trip, areas, shots, photos } = full;
  const tf = tripFolderName(trip);
  const used = new Set();
  const out = new Map();
  const sorted = [...photos].sort((a, b) => (a.takenAt || '').localeCompare(b.takenAt || '') || a.id.localeCompare(b.id));
  for (const p of sorted) {
    const area = safeName(areaNameOf(areas, p.areaId), OTHER_AREA);
    const label = photoLabel(p, shots) || 'Photo';
    let base = safeName(`${area} - ${label} - ${fileStamp(p.takenAt)}`, 'Photo');
    let name = base, n = 2;
    while (used.has(`${area}/${name}`.toLowerCase())) name = `${base} (${n++})`;
    used.add(`${area}/${name}`.toLowerCase());
    out.set(p.id, {
      orig: `${tf}/${area}/${name}.${extFor(p.orig?.type)}`,
      mark: p.mark ? `${tf}/${area}/${name} (marked up).jpg` : null,
    });
  }
  return out;
}
