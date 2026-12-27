import { parseOmmCsv, type OrbitElements } from './orbitElements';

// CelesTrak publishes new data every two hours and asks clients to download each set once per update,
// so every page that reads a set shares one copy.
const FRESH_MS = 2 * 60 * 60 * 1000;
export type CatalogueSet = { rows: OrbitElements[]; fetchedAt: number };
const sets = new Map<string, CatalogueSet>();
const loading = new Map<string, Promise<CatalogueSet>>();

function parseTleCatalogue(text: string): OrbitElements[] {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const entries: OrbitElements[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].startsWith('1 ') || !lines[i + 1].startsWith('2 ')) continue;
    const previous = lines[i - 1];
    const id = lines[i + 1].slice(2, 7).trim();
    const name = previous && !/^[12]\s/.test(previous) ? previous.replace(/^0\s+/, '') : 'NORAD ' + id;
    entries.push({ name, id, line1: lines[i], line2: lines[i + 1] });
    i++;
  }
  return entries;
}

export function parseCatalogue(text: string): OrbitElements[] {
  const csv = parseOmmCsv(text), rows = csv.length ? csv : parseTleCatalogue(text), seen = new Set<string>();
  return rows.filter(row => !seen.has(row.id) && seen.add(row.id));
}

async function download(group: string): Promise<CatalogueSet> {
  const response = await fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=csv`);
  if (!response.ok) throw new Error(`CelesTrak returned HTTP ${response.status}. Wait at least 15 minutes before trying again.`);
  const rows = parseCatalogue(await response.text());
  if (!rows.length) throw new Error('CelesTrak returned no satellite orbits.');
  const set = { rows, fetchedAt: Date.now() };
  sets.set(group, set);
  return set;
}

/** One of CelesTrak's named sets, such as `active` or `gps-ops`. `reused` is true when no download was needed. */
export async function loadCatalogue(group: string): Promise<CatalogueSet & { reused: boolean }> {
  const kept = sets.get(group);
  if (kept && Date.now() - kept.fetchedAt < FRESH_MS) return { ...kept, reused: true };
  let request = loading.get(group);
  if (!request) {
    request = download(group).finally(() => loading.delete(group));
    loading.set(group, request);
  }
  return { ...await request, reused: false };
}
