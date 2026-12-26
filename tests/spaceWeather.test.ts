import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { activityIndex, atmosphericDensity, MEDIUM_ACTIVITY, propagatePerturbed } from '../src/orbitalLabDynamics';
import { chosenActivity, createSpaceWeatherLoader, describeDensity, parseSpaceWeather, type SpaceWeather, type SpaceWeatherState } from '../src/spaceWeather';

const reading: SpaceWeather = { date: '2026-12-25', f107: 95.6, f107Average: 105.5, ap: 40, apAverage: 10, source: 'CelesTrak', stale: false };
const live: SpaceWeatherState = { status: 'live', data: reading };

describe('air density and solar activity', () => {
  it('follows NRLMSISE-00 at activity levels its table was not fitted to', () => {
    // F10.7, 81-day F10.7, Ap, density at 400 km: printed by tools/atmosphere/activity.py. Compared as a ratio to
    // the model's own medium density (3.62e-12), because this checks the scaling and not the standard table.
    for (const [f107, f107Average, ap, density] of [[80, 75, 4, 9.010e-13], [95.6, 105.5, 13, 1.929e-12], [92, 105.6, 40, 2.260e-12], [230, 180, 12, 7.269e-12], [150, 160, 150, 7.210e-12]]) {
      const ratio = atmosphericDensity(400, activityIndex({ f107, f107Average, ap })) / atmosphericDensity(400);
      expect(Math.abs(ratio / (density / 3.62e-12) - 1)).toBeLessThan(0.1);
    }
  });

  it('is unchanged at medium activity, and close to the ground at any activity', () => {
    expect(activityIndex({ f107: 140, f107Average: 140, ap: 10 })).toBeCloseTo(MEDIUM_ACTIVITY, 9);
    for (const km of [0, 90, 200, 550, 1200]) expect(atmosphericDensity(km, MEDIUM_ACTIVITY)).toBe(atmosphericDensity(km));
    expect(atmosphericDensity(90, 250)).toBe(atmosphericDensity(90));
  });

  it('rises with activity, falls with altitude and has no jumps', () => {
    for (let km = 121; km < 1500; km += 13) for (let level = 60; level < 300; level += 11) {
      expect(atmosphericDensity(km, level + 11)).toBeGreaterThan(atmosphericDensity(km, level));
      expect(atmosphericDensity(km + 13, level)).toBeLessThan(atmosphericDensity(km, level));
    }
    for (const km of [100, 120, 200, 1000]) expect(atmosphericDensity(km - 1e-6, 90) / atmosphericDensity(km, 90)).toBeCloseTo(1, 5);
    expect(atmosphericDensity(400, 1000)).toBe(atmosphericDensity(400, 300));
  });

  it('refuses impossible readings', () => {
    expect(() => activityIndex({ f107: 0, f107Average: 100, ap: 5 })).toThrow('Solar activity');
    expect(() => activityIndex({ f107: 100, f107Average: 100, ap: -1 })).toThrow('Solar activity');
    expect(() => atmosphericDensity(400, NaN)).toThrow('activity index');
  });

  it('changes the propagated orbit and names the conditions used', () => {
    const start = { positionKm: [6728.137, 0, 0] as [number, number, number], velocityKmS: [0, 7.6970, 0] as [number, number, number] };
    const energy = (activity?: number) => {
      const { finalState: { positionKm: r, velocityKmS: v }, model } = propagatePerturbed(start, 86400, { drag: { cd: 2.2, areaM2: 2, massKg: 100, activity } }, 1e-11);
      return { model, value: Math.hypot(...v) ** 2 / 2 - 398600.4418 / Math.hypot(...r) };
    };
    const before = 7.6970 ** 2 / 2 - 398600.4418 / 6728.137, medium = energy(), quiet = energy(80);
    expect((quiet.value - before) / (medium.value - before)).toBeCloseTo(atmosphericDensity(350, 80) / atmosphericDensity(350), 1);
    expect(quiet.model).toContain('Exponential-atmosphere drag (activity index 80)');
  });
});

describe('which conditions a page uses', () => {
  it('uses the day for short runs and the averages for a whole mission', () => {
    expect(chosenActivity(live, 'live', 'day')).toBeCloseTo(activityIndex(reading), 9);
    expect(chosenActivity(live, 'live', 'mission')).toBeCloseTo(105.5, 9);
    expect(chosenActivity(live, 'medium', 'day')).toBeUndefined();
  });

  it('budgets for medium activity unless the Sun is more active than that', () => {
    expect(chosenActivity(live, 'cautious', 'mission')).toBeUndefined();
    expect(describeDensity(live, 'cautious', 'mission', 550)).toMatch(/^Using medium solar activity .*Air at 550 km is 0\.\d\d times/);
    const active: SpaceWeatherState = { status: 'live', data: { ...reading, f107Average: 190 } };
    expect(chosenActivity(active, 'cautious', 'mission')).toBeCloseTo(190, 9);
    expect(describeDensity(active, 'cautious', 'mission', 550)).toMatch(/^Live space weather from CelesTrak, 81-day averages/);
    expect(chosenActivity({ status: 'unavailable', data: null }, 'cautious', 'mission')).toBeUndefined();
  });

  it('labels live, chosen, loading and missing conditions differently', () => {
    expect(describeDensity(live, 'live', 'day', 550)).toMatch(/^Live space weather from CelesTrak, .*F10\.7 96.*Ap 40, measured 25 December 2026\. Air at 550 km is 0\.\d\d times/);
    expect(describeDensity(live, 'live', 'mission', 550)).toContain('81-day averages to 25 December 2026: solar flux F10.7 106, magnetic index Ap 10');
    expect(describeDensity({ status: 'live', data: { ...reading, stale: true } }, 'live', 'day', NaN)).toMatch(/2026\. The latest update could not be downloaded\.$/);
    expect(describeDensity(live, 'medium', 'day', 550)).toContain('not today’s conditions');
    const missing: SpaceWeatherState = { status: 'unavailable', data: null };
    expect(describeDensity(missing, 'live', 'day', 550)).toBe('Live space weather is unavailable, so this uses medium solar activity (F10.7 = 140).');
    expect(chosenActivity(missing, 'live', 'day')).toBeUndefined();
    expect(describeDensity({ status: 'loading', data: null }, 'live', 'day', 550)).toMatch(/^Loading/);
  });
});

describe('space weather feed', () => {
  const csv = readFileSync('tests/fixtures/space-weather.csv', 'utf8');
  const START = Date.UTC(2026, 11, 26, 13), MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
  /** A browser with a clock, a network that can fail and storage that outlives a reload. */
  function browser(kept = new Map<string, string>()) {
    const world = { clock: START, body: csv, status: 200 };
    const fetchImpl = vi.fn(async () => new Response(world.body, { status: world.status }));
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
    const open = () => createSpaceWeatherLoader(fetchImpl as unknown as typeof fetch, () => world.clock, storage);
    return { world, fetchImpl, open, kept };
  }

  it('takes the latest measured day and leaves forecasts out', () => {
    // 26 December onwards is marked PRD (predicted) in this file.
    expect(parseSpaceWeather(csv, START)).toMatchObject({ date: '2026-12-25', f107: 95.6, f107Average: 105.5, ap: 13 });
    const days = csv.trim().split(/\r?\n/).map(line => line.split(',')).filter(row => row[0] > '2026-10-05' && row[0] <= '2026-12-25');
    expect(days).toHaveLength(81);
    expect(parseSpaceWeather(csv, START).apAverage).toBeCloseTo(days.reduce((sum, row) => sum + Number(row[20]), 0) / 81, 1);
  });

  it('refuses old, damaged or impossible data', () => {
    expect(() => parseSpaceWeather(csv, START + 8 * DAY)).toThrow('out of date');
    expect(() => parseSpaceWeather('<html>Busy</html>', START)).toThrow('no measured day');
    expect(() => parseSpaceWeather('', START)).toThrow('no measured day');
    expect(() => parseSpaceWeather(csv.replace(/95\.6,92\.5,OBS/, '0.0,0.0,OBS'), START)).toThrow('unexpected values');
  });

  it('downloads once per update, also for pages opened together and after a reload', async () => {
    const { world, fetchImpl, open } = browser(), load = open();
    const [first] = await Promise.all([load(), load()]);
    expect(first).toMatchObject({ date: '2026-12-25', source: 'CelesTrak', stale: false });
    world.clock += 3 * HOUR - 1;
    expect(await load()).toEqual(first);
    const reloaded = open();
    expect(await reloaded()).toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    world.clock += 1;
    await reloaded();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('keeps the last reading for a week when updates fail, and waits 15 minutes between tries', async () => {
    const { world, fetchImpl, open } = browser(), load = open();
    await load();
    world.status = 503;
    world.clock += 3 * HOUR;
    expect(await load()).toMatchObject({ date: '2026-12-25', stale: true });
    world.clock += 14 * MINUTE;
    await load();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    world.clock += 8 * DAY;
    expect(await load()).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('says there is no reading after a failure, and recovers 15 minutes later', async () => {
    const { world, fetchImpl, open } = browser(), load = open();
    world.status = 502;
    expect(await Promise.all([load(), load()])).toEqual([null, null]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    world.clock += 15 * MINUTE;
    world.status = 200;
    expect(await load()).toMatchObject({ date: '2026-12-25', stale: false });
  });

  it('ignores a damaged saved reading, and works without storage', async () => {
    const good = { date: '2026-12-25', f107: 95, f107Average: 100, ap: 5, apAverage: 5 };
    for (const saved of ['{', 'null', '{}', JSON.stringify({ reading: { ...good, f107: '95' }, fetchedAt: START }), JSON.stringify({ reading: { ...good, date: 'soon' }, fetchedAt: START }), JSON.stringify({ reading: good, fetchedAt: START + DAY })]) {
      const { fetchImpl, open } = browser(new Map([['orbital-lab-space-weather', saved]]));
      expect(await open()()).toMatchObject({ f107: 95.6 });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(await createSpaceWeatherLoader((async () => new Response(csv)) as unknown as typeof fetch, () => START, blocked)()).toMatchObject({ f107: 95.6 });
  });
});
