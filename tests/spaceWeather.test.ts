import { describe, expect, it, vi } from 'vitest';
import { activityIndex, atmosphericDensity, MEDIUM_ACTIVITY, propagatePerturbed } from '../src/orbitalLabDynamics';
import { chosenActivity, createSpaceWeatherLoader, describeDensity, type SpaceWeather, type SpaceWeatherState } from '../src/spaceWeather';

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

  it('shares one request, and asks again 15 minutes after a failure', async () => {
    let clock = 0, answer = new Response('{}', { status: 502 });
    const fetchImpl = vi.fn(async () => answer), load = createSpaceWeatherLoader(fetchImpl as unknown as typeof fetch, () => clock);
    expect(await Promise.all([load(), load()])).toEqual([null, null]);
    expect(await load()).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    clock += 15 * 60_000;
    answer = new Response(JSON.stringify(reading));
    expect(await load()).toEqual(reading);
    expect(await load()).toEqual(reading);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('treats a malformed answer as no reading', async () => {
    for (const body of ['null', '{}', JSON.stringify({ ...reading, f107: null }), JSON.stringify({ ...reading, date: 'soon' })]) {
      expect(await createSpaceWeatherLoader((async () => new Response(body)) as unknown as typeof fetch)()).toBeNull();
    }
  });
});
