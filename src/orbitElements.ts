import { json2satrec, type OMMJsonObject } from 'satellite.js';
import { parseTle, type Tracking } from './tracking';

export type OrbitElements =
  | { name: string; id: string; line1: string; line2: string }
  | { name: string; id: string; omm: OMMJsonObject };

const NUMERIC_FIELDS = [
  'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER',
  'MEAN_ANOMALY', 'NORAD_CAT_ID', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'
] as const;

function splitCsvRow(row: string): string[] {
  const cells: string[] = [];
  let cell = '', quoted = false;
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      if (quoted && row[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) { cells.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

/** Reads CelesTrak's CSV format, whose columns use the CCSDS OMM keywords. Incomplete rows are skipped. */
export function parseOmmCsv(text: string): OrbitElements[] {
  const [header, ...rows] = text.split(/\r?\n/).filter(line => line.trim());
  if (!header) return [];
  const columns = splitCsvRow(header.replace(/^\uFEFF/, ''));
  if (!columns.includes('EPOCH') || NUMERIC_FIELDS.some(field => !columns.includes(field))) return [];

  return rows.flatMap(row => {
    const cells = splitCsvRow(row);
    const record: Record<string, string> = Object.fromEntries(columns.map((column, i) => [column, cells[i] ?? '']));
    if (!record.EPOCH || NUMERIC_FIELDS.some(field => record[field] === '' || !Number.isFinite(Number(record[field])))) return [];
    const id = record.NORAD_CAT_ID;
    const name = record.OBJECT_NAME || 'NORAD ' + id;
    return [{ name, id, omm: { ...record, OBJECT_NAME: name } as unknown as OMMJsonObject }];
  });
}

export function toTracking(elements: OrbitElements): Tracking {
  if ('line1' in elements) return parseTle(elements.name, elements.line1, elements.line2);
  const satrec = json2satrec(elements.omm);
  if (satrec.error) throw new Error(`Orbital elements rejected by SGP4 (code ${satrec.error}).`);
  const epoch = new Date((Number(satrec.jdsatepoch) - 2440587.5) * 86400000);
  if (!Number.isFinite(epoch.getTime())) throw new Error('Invalid element-set epoch.');
  return { satrec, epoch, name: elements.name, source: 'CelesTrak GP · SGP4' };
}
