import { EARTH_RADIUS, MU } from '../orbit';
import { geodeticToEcef } from './coverage';
import { propagateSgp4 } from '../tracking';
import { parseOmmCsv, toTracking, type OrbitElements } from '../orbitElements';
import { secularRates } from './walker';

const RAD = Math.PI / 180;
const DAY = 86400;
const STALE_DAYS = 7;
const OFF_HEIGHT_KM = 5;
const MIN_SHELL = 4;

export type Member = {
  id: string; name: string; ageDays: number;
  altitudeKm: number; inclinationDeg: number; eccentricity: number;
  /** Node and mean argument of latitude, moved to the common time. */
  raanDeg: number; argLatDeg: number;
  plane: number | null;
  /** Height difference from the middle of its plane, or of the shell when no plane was found. */
  heightOffsetKm: number;
  /** Drift along the orbit relative to those neighbours, from the height difference. */
  driftDegPerDay: number;
  elements: OrbitElements;
};
export type Plane = { index: number; raanDeg: number; count: number; largestGapDeg: number; evenGapDeg: number };
export type Shell = {
  altitudeKm: number; inclinationDeg: number; members: Member[];
  planes: Plane[] | null;
  /** Typical angle between neighbouring planes, or null without clear planes. */
  planeSpacingDeg: number | null;
};
export type FindingKind = 'height' | 'stale' | 'gap' | 'sparse';
export type Finding = { kind: FindingKind; shell: number; title: string; detail: string };
export type FleetAnalysis = { commonTime: Date; count: number; shells: Shell[]; unassigned: Member[]; findings: Finding[]; oldestDays: number };

const wrap = (deg: number) => ((deg % 360) + 360) % 360;
const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function splitWhere<T>(items: T[], value: (item: T) => number, gap: number): T[][] {
  const sorted = [...items].sort((a, b) => value(a) - value(b)), groups: T[][] = [];
  sorted.forEach((item, k) => {
    if (!k || value(item) - value(sorted[k - 1]) > gap) groups.push([]);
    groups[groups.length - 1].push(item);
  });
  return groups;
}

export function parseFleetCsv(text: string): OrbitElements[] {
  const seen = new Set<string>();
  return parseOmmCsv(text).filter(row => !seen.has(row.id) && seen.add(row.id));
}

function readMembers(rows: OrbitElements[]): { members: Member[]; commonTime: Date } {
  const raw = rows.flatMap(elements => {
    try {
      const { satrec, epoch } = toTracking(elements), n = Number(satrec.no) / 60;
      if (!(n > 0)) return [];
      return [{ elements, epoch: epoch.getTime(), n, e: Number(satrec.ecco), i: Number(satrec.inclo), raan: Number(satrec.nodeo), u: Number(satrec.argpo) + Number(satrec.mo) }];
    } catch { return []; }
  });
  if (!raw.length) throw new Error('No usable orbital elements were found.');
  const common = raw.reduce((latest, item) => Math.max(latest, item.epoch), -Infinity);
  const members = raw.map(({ elements, epoch, n, e, i, raan, u }): Member => {
    const a = Math.cbrt(MU / n ** 2), dt = (common - epoch) / 1000, rates = secularRates(a, i, e);
    return {
      id: elements.id, name: elements.name, ageDays: dt / DAY,
      altitudeKm: a - EARTH_RADIUS, inclinationDeg: i / RAD, eccentricity: e,
      raanDeg: wrap((raan + rates.raan * dt) / RAD), argLatDeg: wrap((u + rates.argLat * dt) / RAD),
      plane: null, heightOffsetKm: 0, driftDegPerDay: 0, elements
    };
  });
  return { members, commonTime: new Date(common) };
}

/** Gaps between angles in order round the circle; gap k follows sorted item k. */
function circularGaps(sorted: number[]) {
  return sorted.map((value, k) => k + 1 < sorted.length ? sorted[k + 1] - value : sorted[0] + 360 - value);
}

/** Large fleets always have a few satellites moving between planes. Those would hide the spaces, so they are left out. */
function withoutStragglers(sorted: Member[]): Member[] {
  if (sorted.length < 40) return sorted;
  // Neighbours within one degree, counted with two pointers that run round the circle.
  const n = sorted.length, at = (k: number) => sorted[k % n].raanDeg + 360 * Math.floor(k / n);
  let from = 0, to = 0;
  const near = sorted.map((_, k) => {
    const here = at(k + n);
    while (at(from) < here - 1) from++;
    while (at(to) <= here + 1) to++;
    return to - from;
  });
  const usual = median(near);
  return sorted.filter((_, k) => near[k] >= usual * .35);
}

/**
 * Finds orbital planes from the nodes alone. Spacing inside a plane is much smaller than spacing between
 * planes, so the split is put at the biggest jump in the sorted gaps. No clear jump means no planes reported.
 */
export function findPlanes(members: Member[]): Plane[] | null {
  const sorted = withoutStragglers([...members].sort((a, b) => a.raanDeg - b.raanDeg));
  const gaps = circularGaps(sorted.map(member => member.raanDeg));
  const ranked = gaps.map(gap => Math.max(gap, .4)).sort((a, b) => a - b);
  let ratio = 1, threshold = Infinity;
  for (let k = 0; k + 1 < ranked.length; k++) {
    const jump = ranked[k + 1] / ranked[k];
    if (ranked[k + 1] >= 1.5 && jump > ratio) { ratio = jump; threshold = Math.sqrt(ranked[k + 1] * ranked[k]); }
  }
  if (ratio < 1.8) return null;
  const start = gaps.findIndex(gap => gap > threshold) + 1;
  const planes: Member[][] = [[]];
  for (let k = 0; k < sorted.length; k++) {
    const at = (start + k) % sorted.length;
    planes[planes.length - 1].push(sorted[at]);
    if (gaps[at] > threshold && k < sorted.length - 1) planes.push([]);
  }
  // Mostly single satellites, or clusters as wide as the spaces between them, are a scatter, not planes.
  if (planes.length < 2 || sorted.length / planes.length < 2) return null;
  const spaces = median(gaps.filter(gap => gap > threshold));
  if (planes.some(plane => wrap(plane[plane.length - 1].raanDeg - plane[0].raanDeg) > spaces)) return null;

  const mean = (plane: Member[]) => wrap(Math.atan2(plane.reduce((s, m) => s + Math.sin(m.raanDeg * RAD), 0), plane.reduce((s, m) => s + Math.cos(m.raanDeg * RAD), 0)) / RAD);
  return planes.map(plane => ({ plane, raanDeg: mean(plane) })).sort((a, b) => a.raanDeg - b.raanDeg).map(({ plane, raanDeg }, index) => {
    plane.forEach(member => { member.plane = index; });
    const spacing = circularGaps(plane.map(member => member.argLatDeg).sort((a, b) => a - b));
    return { index, raanDeg, count: plane.length, largestGapDeg: Math.max(...spacing), evenGapDeg: 360 / plane.length };
  });
}

export function analyzeFleet(rows: OrbitElements[]): FleetAnalysis {
  const { members, commonTime } = readMembers(rows);
  const groups = splitWhere(members, m => m.inclinationDeg, 1).flatMap(group => splitWhere(group, m => m.altitudeKm, 20));
  const unassigned = groups.filter(group => group.length < MIN_SHELL).flat();
  const shells = groups.filter(group => group.length >= MIN_SHELL).sort((a, b) => b.length - a.length).map((group): Shell => {
    const altitudeKm = median(group.map(m => m.altitudeKm)), inclinationDeg = median(group.map(m => m.inclinationDeg));
    const a = EARTH_RADIUS + altitudeKm, rate = Math.sqrt(MU / a ** 3) / RAD * DAY;
    const planes = findPlanes(group);
    // Some fleets keep each plane at its own height on purpose, so compare with the plane where there is one.
    const planeHeights = planes?.map(plane => median(group.filter(m => m.plane === plane.index).map(m => m.altitudeKm)));
    for (const m of group) {
      m.heightOffsetKm = m.altitudeKm - (m.plane === null || !planeHeights ? altitudeKm : planeHeights[m.plane]);
      m.driftDegPerDay = -1.5 * rate * m.heightOffsetKm / a;
    }
    return { altitudeKm, inclinationDeg, members: group, planes, planeSpacingDeg: planes ? median(circularGaps(planes.map(p => p.raanDeg))) : null };
  });
  const stale = members.filter(m => m.ageDays > STALE_DAYS);
  const findings = shells.flatMap((shell, index) => shellFindings(shell, index));
  if (stale.length) findings.push({ kind: 'stale', shell: -1, title: `${stale.length} satellite${stale.length === 1 ? ' has' : 's have'} old data`, detail: `More than ${STALE_DAYS} days older than the newest entry, so their positions here are less certain: ${nameList(stale)}.` });
  return { commonTime, count: members.length, shells, unassigned, findings, oldestDays: Math.max(...members.map(m => m.ageDays)) };
}

const nameList = (members: Member[]) => members.slice(0, 3).map(m => m.name).join(', ') + (members.length > 3 ? ` and ${members.length - 3} more` : '');

function shellFindings(shell: Shell, index: number): Finding[] {
  const out: Finding[] = [];
  const off = shell.members.filter(m => Math.abs(m.heightOffsetKm) > OFF_HEIGHT_KM).sort((a, b) => Math.abs(b.heightOffsetKm) - Math.abs(a.heightOffsetKm));
  if (off.length > shell.members.length / 4) {
    const heights = shell.members.map(m => m.altitudeKm);
    out.push({ kind: 'height', shell: index, title: 'Satellites are spread over many heights', detail: `They sit between ${Math.min(...heights).toFixed(0)} and ${Math.max(...heights).toFixed(0)} km. Some may still be climbing, or the fleet may use several heights on purpose.` });
  } else if (off.length) {
    const top = off[0];
    out.push({ kind: 'height', shell: index, title: `${off.length} of ${shell.members.length} are off their usual height`, detail: `${top.name} is ${Math.abs(top.heightOffsetKm).toFixed(1)} km ${top.heightOffsetKm > 0 ? 'above' : 'below'} its neighbours, so it moves ${Math.abs(top.driftDegPerDay).toFixed(1)}° a day ${top.driftDegPerDay > 0 ? 'ahead of' : 'behind'} the rest.` });
  }
  if (shell.planes) {
    const typical = median(shell.planes.map(p => p.count));
    const sparse = shell.planes.filter(p => p.count < typical * .75);
    if (sparse.length) out.push({ kind: 'sparse', shell: index, title: `${sparse.length} plane${sparse.length === 1 ? ' holds' : 's hold'} fewer satellites than usual`, detail: `The usual plane has ${typical}. Plane ${sparse[0].index + 1} has ${sparse[0].count}.` });
    const widest = shell.planes.filter(p => p.count > 2 && p.largestGapDeg > 1.8 * p.evenGapDeg).sort((a, b) => b.largestGapDeg / b.evenGapDeg - a.largestGapDeg / a.evenGapDeg);
    if (widest.length) out.push({ kind: 'gap', shell: index, title: `${widest.length} plane${widest.length === 1 ? ' has' : 's have'} a wide gap`, detail: `Plane ${widest[0].index + 1} has ${widest[0].largestGapDeg.toFixed(0)}° between two neighbours; even spacing would be ${widest[0].evenGapDeg.toFixed(0)}°.` });
  }
  return out;
}

export type InView = { startMs: number; stepS: number; counts: number[]; min: number; mean: number; max: number; coveredFraction: number };
export const MAX_IN_VIEW = 200;

/** Counts how many of a real fleet are above the minimum elevation at a place over the next day, using SGP4. */
export function* fleetInView(rows: OrbitElements[], target: { lat: number; lon: number }, minElevationDeg: number, startMs: number, hours = 24, stepS = 120): Generator<number, InView> {
  const fleet = rows.flatMap(row => { try { return [toTracking(row)]; } catch { return []; } });
  const counts: number[] = [], samples = Math.floor(hours * 3600 / stepS);
  let slice = Date.now();
  for (let k = 0; k < samples; k++) {
    const date = new Date(startMs + k * stepS * 1000);
    let count = 0;
    for (const satellite of fleet) {
      try { if (elevationDeg(propagateSgp4(satellite, date).lla, target) >= minElevationDeg) count++; } catch { /* A decayed or invalid orbit is not in view. */ }
    }
    counts.push(count);
    if (Date.now() - slice > 30) { yield k / samples; slice = Date.now(); }
  }
  return { startMs, stepS, counts, min: Math.min(...counts), mean: counts.reduce((a, b) => a + b, 0) / samples, max: Math.max(...counts), coveredFraction: counts.filter(Boolean).length / samples };
}

function elevationDeg(from: { lat: number; lon: number; alt: number }, to: { lat: number; lon: number }): number {
  const p = geodeticToEcef(from.lat, from.lon, from.alt), g = geodeticToEcef(to.lat, to.lon, 0);
  const d = [p[0] - g[0], p[1] - g[1], p[2] - g[2]], cl = Math.cos(to.lat * RAD);
  const up = d[0] * cl * Math.cos(to.lon * RAD) + d[1] * cl * Math.sin(to.lon * RAD) + d[2] * Math.sin(to.lat * RAD);
  return Math.asin(up / Math.hypot(...d)) / RAD;
}
