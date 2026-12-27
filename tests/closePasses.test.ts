import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sgp4 } from 'satellite.js';
import { parseCatalogue } from '../src/catalogue';
import { orbitFromAltitude } from '../src/engineering';
import { bySatellite, designSatrec, findClosePasses, passesNear, reachableFrom, type SearchResult } from '../src/fleet/closePasses';
import { toTracking } from '../src/orbitElements';
import { elementsToState } from '../src/orbit';

const finish = <T,>(study: Generator<number, T>): T => { for (;;) { const next = study.next(); if (next.done) return next.value; } };
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const HEADER = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
const startMs = Date.parse('2026-12-26T22:00:00.000Z');
const row = (id: number, motion: number, e: number, i: number, raan: number, argp: number, m: number, epoch = '2026-12-26T12:00:00.000') => `SAT ${id},2026-001A,${epoch},${motion},${e},${i},${raan},${argp},${m},0,U,${id},1,1,.0001,0,0`;
const list = (...rows: string[]) => parseCatalogue([HEADER, ...rows].join('\n'));

describe('close passes', () => {
  it('finds the passes that CelesTrak’s own service lists for real satellites', () => {
    const rows = new Map(parseCatalogue(fixture('close-passes-elements.csv')).map(item => [item.id, item]));
    const reference: { first: string; second: string; time: string; km: number; speedKmS: number }[] = JSON.parse(fixture('close-passes-reference.json'));
    expect(reference).toHaveLength(12);
    for (const known of reference) {
      const own = toTracking(rows.get(known.first)!), from = Date.parse(known.time) - 5 * 3600_000;
      const { passes } = finish(passesNear(own.satrec, (from - own.epoch.getTime()) / 60_000, { rows: [rows.get(known.second)!], startMs: from, days: .5, limitKm: 10 }));
      const match = passes.find(pass => Math.abs(pass.timeMs - Date.parse(known.time)) < 100);
      expect(match, `${known.first} and ${known.second}`).toBeDefined();
      expect(Math.abs(match!.km - known.km)).toBeLessThan(.1);
      expect(match!.relativeKmS).toBeCloseTo(known.speedKmS, 2);
    }
  });

  it('misses nothing that a second-by-second search finds', () => {
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const rows = list(...Array.from({ length: 40 }, (_, k) => row(k + 1, 14.9 + random() * .3, random() * .01, 20 + random() * 120, random() * 360, random() * 360, random() * 360)));
    const orbit = orbitFromAltitude(550, 97.6), limitKm = 300, hours = 12;
    const found = finish(findClosePasses({ orbit, rows, startMs, days: hours / 24, limitKm })).passes;
    const own = designSatrec(orbit, startMs), expected: { id: string; second: number; km: number }[] = [];
    for (const item of rows) {
      const other = toTracking(item), offset = (startMs - other.epoch.getTime()) / 60_000;
      const km = Array.from({ length: hours * 3600 + 1 }, (_, s) => {
        const a = sgp4(own, s / 60)!.position as any, b = sgp4(other.satrec, s / 60 + offset)!.position as any;
        return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      });
      for (let s = 1; s < km.length - 1; s++) if (km[s] <= limitKm - 10 && km[s] < km[s - 1] && km[s] <= km[s + 1]) expected.push({ id: item.id, second: s, km: km[s] });
    }
    expect(expected.length).toBeGreaterThan(5);
    for (const known of expected) {
      const match = found.find(pass => pass.id === known.id && Math.abs(pass.timeMs - startMs - known.second * 1000) <= 1000);
      expect(match, `${known.id} at ${known.second} s`).toBeDefined();
      expect(match!.km).toBeLessThanOrEqual(known.km + 1e-6);
    }
  });

  it('places the design on its own orbit at the start', () => {
    const orbit = { ...orbitFromAltitude(550, 97.6, .02), raan: 40, argp: 70, nu: 130 };
    const satrec = designSatrec(orbit, startMs), state = sgp4(satrec, 0)!.position as any, expected = elementsToState(orbit).r;
    expect(Math.cbrt(398600.8 / (Number(satrec.no) / 60) ** 2)).toBeCloseTo(orbit.a, 3);
    // The rest is the wobble of up to 20 km or so that Earth's bulge causes inside each orbit.
    expect(Math.hypot(state.x - expected[0], state.y - expected[1], state.z - expected[2])).toBeLessThan(20);
  });

  it('counts a satellite that is already near and moving away', () => {
    const orbit = orbitFromAltitude(550, 97.6), motion = Number(designSatrec(orbit, startMs).no) * 1440 / (2 * Math.PI);
    // A little slower, so it falls further behind.
    const [twin] = finish(findClosePasses({ orbit, rows: list(row(1, motion - .012, .001, 97.6, 0, 0, 359.95, '2026-12-26T22:00:00.000')), startMs, days: .02, limitKm: 25 })).passes;
    expect(twin.timeMs).toBe(startMs);
    // 0.05° behind on the same orbit is 6 km.
    expect(twin.km).toBeCloseTo(6, 0);
  });

  it('skips satellites that cannot reach the height, and data that is too old', () => {
    const orbit = orbitFromAltitude(550, 97.6);
    const rows = list(row(1, 15.05, .001, 53, 0, 0, 0), row(2, 2.0056, .001, 55, 0, 0, 0), row(3, 2.3, .73, 63, 0, 0, 0), row(4, 15.05, .001, 53, 0, 0, 0, '2026-12-01T00:00:00.000'));
    const near = reachableFrom(orbit, rows, 50);
    // GPS stays far above; the long, stretched orbit dips through this height.
    expect(near.map(item => item.id)).toEqual(['1', '3', '4']);
    const result = finish(findClosePasses({ orbit, rows: near, startMs, days: .1, limitKm: 50 }));
    expect(result).toMatchObject({ compared: 2, skippedOld: 1 } satisfies Partial<SearchResult>);
  });

  it('lists each satellite once, nearest first', () => {
    const pass = (id: string, km: number) => ({ id, name: id, km, timeMs: 0, relativeKmS: 1, dataAgeDays: 0 });
    expect(bySatellite([pass('A', 9), pass('B', 4), pass('A', 2)]).map(entry => [entry.closest.id, entry.closest.km, entry.count])).toEqual([['A', 2, 2], ['B', 4, 1]]);
  });
});
