import { describe, expect, it } from 'vitest';
import { angularSeparation, patternGeometry, secularRates, walkerError, walkerSlots, type WalkerDesign } from '../src/fleet/walker';
import { Constellation, coverageStudy, targetCoverage, type Sensor } from '../src/fleet/coverage';
import { patternsFor, sizeSearch } from '../src/fleet/sizing';
import { analyzeFleet, fleetInView, parseFleetCsv } from '../src/fleet/realFleet';
import { EARTH_RADIUS } from '../src/orbit';

const finish = <T,>(study: Generator<number, T>): T => { for (;;) { const next = study.next(); if (next.done) return next.value; } };
const RAD = Math.PI / 180, DAY = 86400;
const india = { lat: 22.5, lon: 78.96 };
const antenna: Sensor = { mode: 'antenna', minElevationDeg: 10, fovDeg: 12 };
const camera: Sensor = { mode: 'camera', minElevationDeg: 10, fovDeg: 12 };
const gps: WalkerDesign = { kind: 'delta', total: 24, planes: 6, phasing: 1, inclinationDeg: 55, altitudeKm: 20180 };
const iridium: WalkerDesign = { kind: 'star', total: 66, planes: 6, phasing: 2, inclinationDeg: 86.4, altitudeKm: 780 };
const small: WalkerDesign = { kind: 'delta', total: 6, planes: 3, phasing: 1, inclinationDeg: 53, altitudeKm: 550 };

describe('Walker pattern', () => {
  it('places planes and phases by the T/P/F rule', () => {
    const slots = walkerSlots(gps), second = slots.find(slot => slot.id === 'P2-S1')!;
    expect(slots).toHaveLength(24);
    expect(second.raanRad / RAD).toBeCloseTo(60);
    expect(second.argLatRad / RAD).toBeCloseTo(15);
    expect(walkerSlots(iridium).find(slot => slot.id === 'P2-S1')!.raanRad / RAD).toBeCloseTo(30);
  });

  it('explains designs that cannot exist', () => {
    expect(walkerError(gps)).toBeNull();
    expect(walkerError({ ...gps, planes: 5 })).toMatch(/shared equally/);
    expect(walkerError({ ...gps, phasing: 6 })).toMatch(/0 to 5/);
    expect(walkerError({ ...gps, total: 0 })).toMatch(/whole number/);
    expect(walkerError({ ...gps, altitudeKm: NaN })).toMatch(/Altitude/);
  });

  it('gives a sun-synchronous orbit its one-degree-a-day node drift', () => {
    expect(secularRates(EARTH_RADIUS + 550, 97.59 * RAD).raan / RAD * DAY).toBeCloseTo(0.9856, 2);
  });

  it('matches brute force for the closest and farthest approach of every pair', () => {
    const slots = walkerSlots(small), i = small.inclinationDeg * RAD;
    const at = (slot: typeof slots[number], t: number) => {
      const u = slot.argLatRad + t, O = slot.raanRad;
      return [Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * Math.cos(i), Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * Math.cos(i), Math.sin(u) * Math.sin(i)];
    };
    for (const other of slots.slice(1)) {
      let min = Infinity, max = 0;
      for (let k = 0; k < 7200; k++) {
        const p = at(slots[0], k * Math.PI / 3600), q = at(other, k * Math.PI / 3600);
        const angle = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
        min = Math.min(min, angle); max = Math.max(max, angle);
      }
      const exact = angularSeparation(slots[0], other, i);
      expect(exact.minRad).toBeCloseTo(min, 3);
      expect(exact.maxRad).toBeCloseTo(max, 3);
    }
  });

  it('finds satellites that would collide, and links blocked by Earth', () => {
    expect(patternGeometry({ ...gps, planes: 2, phasing: 0, inclinationDeg: 55 }).closest!.km).toBeLessThan(1);
    expect(patternGeometry(iridium).inPlaneLink!.clear).toBe(true);
    expect(patternGeometry(iridium).connected).toBe(true);
    expect(patternGeometry({ ...small, total: 3, planes: 1, phasing: 0 }).inPlaneLink!.clear).toBe(false);
  });
});

describe('coverage study', () => {
  it('reproduces two published results: four or more GPS satellites everywhere, and near-global Iridium service', () => {
    const navigation = finish(coverageStudy(gps, { ...antenna, minElevationDeg: 5 }, india, DAY));
    expect(Math.min(...navigation.grid.map(cell => cell.minInView))).toBeGreaterThanOrEqual(4);
    expect(navigation.target.longestGapS).toBe(0);
    const phone = finish(coverageStudy(iridium, { ...antenna, minElevationDeg: 8 }, india, DAY));
    expect(phone.globalFraction).toBeGreaterThan(.99);
  });

  it('keeps satellites on their orbits in the Earth-fixed frame', () => {
    const fleet = new Constellation(small), p = fleet.positions(5000);
    for (let k = 0; k < fleet.count; k++) expect(Math.hypot(p[3 * k], p[3 * k + 1], p[3 * k + 2])).toBeCloseTo(EARTH_RADIUS + 550, 6);
    expect(Math.max(...fleet.subpoints(5000).map(point => Math.abs(point.lat)))).toBeLessThanOrEqual(53.0001);
  });

  it('never sees a target beyond the reach of the orbit', () => {
    const result = targetCoverage({ ...small, inclinationDeg: 5 }, antenna, { lat: 80, lon: 0 }, DAY);
    expect(result.passes).toBe(0);
    expect(result.longestGapS).toBeGreaterThan(DAY - 120);
  });

  it('predicts each single loss exactly as a rerun without that satellite does', () => {
    for (const sensor of [antenna, camera]) {
      const base = finish(coverageStudy(small, sensor, india, 2 * DAY));
      for (const loss of base.target.losses) {
        const rerun = finish(coverageStudy(small, sensor, india, 2 * DAY, new Set([loss.satellite])));
        expect(loss.longestGapS, loss.satellite).toBe(rerun.target.longestGapS);
        expect(loss.coveredFraction).toBeCloseTo(rerun.target.coveredFraction, 9);
      }
      expect(base.target.losses[0].longestGapS).toBeGreaterThanOrEqual(base.target.longestGapS);
    }
  });

  it('agrees with the full study when only the target is run', () => {
    const { timeline, losses, ...full } = finish(coverageStudy(small, antenna, india, DAY)).target;
    expect(timeline).toHaveLength(full.passes);
    expect(losses).toHaveLength(6);
    expect(targetCoverage(small, antenna, india, DAY)).toEqual(full);
  });

  it('uses steps short enough not to miss a narrow camera pass', () => {
    const coarse = finish(coverageStudy(small, camera, india, DAY));
    expect(coarse.stepS).toBeLessThanOrEqual(5);
  });
});

describe('size search', () => {
  it('only offers patterns that can be built', () => {
    for (const total of [1, 7, 12, 60]) for (const pattern of patternsFor(total)) expect(walkerError({ ...small, total, ...pattern })).toBeNull();
  });

  it('stops at the first size that meets the goal, and says when none does', () => {
    const base = { kind: 'delta' as const, inclinationDeg: 53, altitudeKm: 550 };
    const found = finish(sizeSearch(base, antenna, india, DAY, 2 * 3600));
    expect(found.best!.coverage.longestGapS).toBeLessThanOrEqual(7200);
    expect(found.options.slice(0, -1).every(option => !option.meets)).toBe(true);
    expect(found.options.at(-1)).toBe(found.best);
    const impossible = finish(sizeSearch({ ...base, inclinationDeg: 0 }, antenna, { lat: 80, lon: 0 }, DAY / 4, 3600));
    expect(impossible.best).toBeNull();
  });
});

const HEADER = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
/** A catalogue file for a known design. Every entry has its own epoch, as real ones do. */
function catalogue(design: WalkerDesign, change: (id: string) => { heightKm?: number; ageDays?: number; drop?: boolean } = () => ({})) {
  const i = design.inclinationDeg * RAD, newest = Date.parse('2026-12-20T00:00:00Z');
  const rows = walkerSlots(design).flatMap((slot, k) => {
    const { heightKm = 0, ageDays = (k % 5) * .3, drop } = change(slot.id);
    if (drop) return [];
    const a = EARTH_RADIUS + design.altitudeKm + heightKm, rates = secularRates(a, i, .0002), dt = -ageDays * DAY;
    // Catalogues publish the Kozai mean motion, which includes the J2 effect on the mean anomaly.
    const kozai = rates.meanMotion - rates.raan / Math.cos(i) * (1 - 1.5 * Math.sin(i) ** 2);
    const degrees = (rad: number) => ((rad / RAD % 360) + 360) % 360;
    return [[slot.id, '2026-001A', new Date(newest + dt * 1000).toISOString().slice(0, -1), kozai * DAY / (2 * Math.PI), .0002, design.inclinationDeg,
      degrees(slot.raanRad + rates.raan * dt), 0, degrees(slot.argLatRad + rates.argLat * dt), 0, 'U', 70000 + k, 1, 1, 0, 0, 0].join(',')];
  });
  return [HEADER, ...rows].join('\n');
}

describe('real fleet reading', () => {
  it('recovers the planes of a known fleet from entries with different epochs', () => {
    const fleet = analyzeFleet(parseFleetCsv(catalogue(iridium)));
    expect(fleet.shells).toHaveLength(1);
    const [shell] = fleet.shells;
    expect(shell.planes!.map(plane => plane.count)).toEqual([11, 11, 11, 11, 11, 11]);
    expect(shell.planeSpacingDeg).toBeCloseTo(30, 0);
    expect(shell.altitudeKm).toBeCloseTo(780, -1);
    for (const plane of shell.planes!) expect(plane.largestGapDeg).toBeCloseTo(plane.evenGapDeg, 0);
    expect(fleet.findings).toEqual([]);
  });

  it('reports a low satellite, an empty slot and old data', () => {
    const fleet = analyzeFleet(parseFleetCsv(catalogue(iridium, id => id === 'P3-S4' ? { heightKm: -12 } : id === 'P5-S2' ? { drop: true } : id === 'P1-S1' ? { ageDays: 10 } : {})));
    expect(fleet.findings.map(finding => finding.kind).sort()).toEqual(['gap', 'height', 'stale']);
    const low = fleet.shells[0].members.find(member => member.name === 'P3-S4')!;
    expect(low.heightOffsetKm).toBeCloseTo(-12, 0);
    expect(low.driftDegPerDay).toBeGreaterThan(0);
  });

  it('does not invent planes in a scatter', () => {
    const scatter: WalkerDesign = { ...iridium, kind: 'delta', total: 60, planes: 60, phasing: 7 };
    expect(analyzeFleet(parseFleetCsv(catalogue(scatter))).shells[0].planes).toBeNull();
  });

  it('drops repeated entries and rejects files with no orbits', () => {
    const csv = catalogue(small);
    expect(parseFleetCsv(csv + '\n' + csv.split('\n')[1])).toHaveLength(6);
    expect(parseFleetCsv('<html>busy</html>')).toEqual([]);
    expect(() => analyzeFleet([])).toThrow(/No usable/);
  });

  it('counts a GPS-like fleet overhead with SGP4', () => {
    const seen = finish(fleetInView(parseFleetCsv(catalogue(gps)), india, 5, Date.parse('2026-12-20T00:00:00Z'), 24, 600));
    expect(seen.counts).toHaveLength(144);
    expect(seen.min).toBeGreaterThanOrEqual(4);
    expect(seen.max).toBeLessThanOrEqual(15);
  });
});
