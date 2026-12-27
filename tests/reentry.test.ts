import { describe, expect, it } from 'vitest';
import { orbitFromAltitude } from '../src/engineering';
import { REFERENCE_MISSION as mission, REFERENCE_PAYLOAD as payload, REFERENCE_SPACECRAFT as spacecraft } from '../src/evaluation/benchmarks';
import { ERS2, RHESSI } from '../src/evaluation/realReentries';
import { EO1, TRACKED } from '../src/evaluation/realMission';
import { EARTH_RADIUS } from '../src/orbit';
import pastCycles from '../src/solarCycles.json';
import { decay, disposalForecast, PAST_CYCLES, PREDICTED_TO, reentryWindow, solarMonth, tumblingAreaM2 } from '../src/reentry';

const forecast = (altitudeKm: number, disposalPerigeeKm = 200, craft = spacecraft) => disposalForecast(mission, payload, craft, orbitFromAltitude(altitudeKm, 97.6), disposalPerigeeKm);

describe('satellites that really fell', () => {
  it.each([[ERS2, 12.95], [RHESSI, 21.31]])('gives the recorded result for $name', ({ input, reentry }, years) => {
    const { early, likely, late } = reentryWindow(input);
    expect(likely.years).toBeCloseTo(years, 1);
    expect(early.reentry!.getTime()).toBeLessThan(reentry.getTime());
    expect(late.reentry!.getTime()).toBeGreaterThan(reentry.getTime());
  });

  it('follows EO-1 from its tracked orbit in 2017', () => {
    const first = TRACKED.find(point => point.date === '2017-03-12')!, last = TRACKED[TRACKED.length - 1];
    const input = { a: first.semiMajorKm, e: 0.0008, i: first.inclinationDeg, start: new Date(first.date), massKg: EO1.spacecraft.dryMassKg + EO1.payload.massKg, areaM2: tumblingAreaM2(EO1.spacecraft) };
    const { path } = decay(input), now = path.find(point => point.time >= Date.parse(last.date))!;
    const fallen = first.semiMajorKm - EARTH_RADIUS - (now.perigeeKm + now.apogeeKm) / 2;
    expect(fallen).toBeGreaterThan(16);
    expect(fallen).toBeLessThan(18.5);
    // The record in docs/REENTRY.md. NASA expects about 2056.
    const { early, likely, late } = reentryWindow(input);
    expect([early, likely, late].map(fall => fall.reentry!.getUTCFullYear())).toEqual([2046, 2064, 2090]);
  });
});

describe('the fall itself', () => {
  const start = new Date('2028-01-01T00:00:00Z'), base = { a: EARTH_RADIUS + 500, e: 0.001, i: 97.6, start, massKg: 100, areaM2: 1 };

  it('takes longer from higher up and for a heavier satellite', () => {
    expect(decay({ ...base, a: base.a + 50 }).years).toBeGreaterThan(decay(base).years);
    expect(decay({ ...base, massKg: 200 }).years).toBeGreaterThan(decay(base).years);
  });

  it('rounds off a stretched orbit: the top comes down first', () => {
    const { path } = decay({ ...base, a: EARTH_RADIUS + 800, e: 500 / (EARTH_RADIUS + 800) }), half = path[Math.floor(path.length / 2)];
    expect(path[0].apogeeKm - half.apogeeKm).toBeGreaterThan(10 * (path[0].perigeeKm - half.perigeeKm));
    expect(path[path.length - 1].apogeeKm - path[path.length - 1].perigeeKm).toBeLessThan(200);
  });

  it('gives up instead of naming a date when there is no drag or almost none', () => {
    expect(decay({ ...base, areaM2: 0 })).toMatchObject({ reentry: null, years: Infinity });
    expect(decay({ ...base, a: EARTH_RADIUS + 1500 }).reentry).toBeNull();
  });

  it('plays the last five measured solar cycles again once the prediction ends', () => {
    expect(PREDICTED_TO).toBe('2041-10');
    const last = (2041 - 2000) * 12 + 9;
    expect(PAST_CYCLES).toBe(5);
    // October 1964 comes first, or December 2008 when the fifth cycle does. After all 662 months it starts again.
    expect(solarMonth(last + 1)).toEqual(pastCycles.months[0]);
    expect(solarMonth(last + 1, 4)).toEqual(pastCycles.months[pastCycles.startMonths[4]]);
    expect(solarMonth(last + 1 + 662)).toEqual(solarMonth(last + 1));
    // The app's own file has the same measured months from January 2000, which is 423 months after October 1964.
    for (let month = 0; month < 662 - 423; month++) expect(pastCycles.months[423 + month]).toEqual(solarMonth(month));
  });

  it('counts the unknown Sun only for falls that outlast the prediction', () => {
    const soon = reentryWindow(base), far = { ...base, a: base.a + 200 }, { early, likely, late } = reentryWindow(far);
    expect(soon.likely.reentry).toEqual(decay(base).reentry);
    const middles = Array.from({ length: PAST_CYCLES }, (_, firstCycle) => decay({ ...far, firstCycle }).years);
    expect(likely.years).toBe([...middles].sort((a, b) => a - b)[2]);
    expect(early.years).toBeLessThan(Math.min(...middles));
    expect(late.years).toBeGreaterThan(Math.max(...middles));
  });

  it('fills months before 2000 from 11 years later', () => {
    expect(solarMonth(-1)).toEqual(solarMonth(131));
  });

  it('averages a tumbling box and panel', () => {
    // A cube of side 1 has a surface of 6, so it shows 1.5. A panel of 2 shows 1.
    expect(tumblingAreaM2({ busWidthM: 1, busHeightM: 1, busDepthM: 1, panelAreaM2: 2 })).toBeCloseTo(2.5, 12);
  });
});

describe('the 5-year rule', () => {
  it('passes the sample mission only because of its last burn', () => {
    expect(forecast(550)).toMatchObject({ rule: 'PASS' });
    expect(forecast(550, 600)).toMatchObject({ rule: 'FAIL', lowered: null });
  });

  it('finds the smallest burn that is enough', () => {
    const { enough } = forecast(550)!;
    expect(forecast(550, enough!.perigeeKm - 0.5)!.rule).toBe('PASS');
    expect(forecast(550, enough!.perigeeKm + 5)!.rule).not.toBe('PASS');
    expect(forecast(350)!.enough!.deltaVms).toBeCloseTo(0, 6);
  });

  it('refuses orbits it cannot judge', () => {
    expect(forecast(2500)).toBeNull();
    expect(forecast(550, 200, { ...spacecraft, dryMassKg: NaN })).toBeNull();
  });
});
