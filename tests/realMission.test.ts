import { describe, expect, it } from 'vitest';
import { orbitFromAltitude, systemVerification } from '../src/engineering';
import { compareRealMission, EO1, heightHistory, TRACKED } from '../src/evaluation/realMission';
import { decodeMission, encodeMission } from '../src/missionFile';
import { LIFETIME_DEFAULTS, lifetimeBudget, raanForAscendingHour, sunSynchronous } from '../src/missionOperations';

describe('EO-1 against its published figures', () => {
  const history = heightHistory(), { rows, checksFailed } = compareRealMission(history);
  const row = (id: string) => rows.find(item => item.id === id)!;

  // If a model changes, this list shows which results moved. Update docs/REAL_MISSION_COMPARISON.md with it.
  it('reports the same matches and misses as the written record', () => {
    expect(Object.fromEntries(rows.map(item => [item.id, `${item.verdict} ${(item.difference * 100).toFixed(1)}%`]))).toEqual({
      'RM-ORBITS': 'MATCHES -0.2%', 'RM-PLANE': 'MATCHES 0.4%', 'RM-TILT': 'MATCHES 3.5%', 'RM-FALL': 'MATCHES -3.7%',
      'RM-GSD': 'MATCHES -0.7%', 'RM-SWATH': 'MATCHES -0.2%', 'RM-DV': 'MATCHES -2.1%', 'RM-BURN': 'MATCHES 3.4%',
      'RM-FLOW': 'MATCHES 2.6%', 'RM-BURNTIME': 'MISSES -34.7%', 'RM-FUELLIFE': 'CLOSE 8.7%', 'RM-POWER': 'MISSES 28.4%', 'RM-POWEREOL': 'CLOSE 12.5%', 'RM-CONTACT': 'MATCHES 3.7%'
    });
    expect(checksFailed).toEqual(['MIS-REV', 'ADCS-POINT', 'COMMS-LINK']);
  });

  it('covers every tracked date, and always falls', () => {
    expect(history.app[history.app.length - 1].time).toBe(Date.parse(`${TRACKED[TRACKED.length - 1].date}T00:00:00Z`));
    for (let i = 1; i < history.app.length; i++) expect(history.app[i].heightKm).toBeLessThan(history.app[i - 1].heightKm);
  });

  it('has a difference sign that says whether the app is higher or lower', () => {
    expect(row('RM-FALL').app).toBeLessThan(row('RM-FALL').published);
    expect(row('RM-FALL').difference).toBeLessThan(0);
    // Both tilts are negative, and the app's is the larger change.
    expect(row('RM-TILT').app).toBeLessThan(row('RM-TILT').published);
    expect(row('RM-TILT').difference).toBeGreaterThan(0);
  });

  it('opens as a normal mission', () => {
    expect(decodeMission(encodeMission(EO1))).toEqual(EO1);
    expect(systemVerification(EO1.mission, EO1.payload, EO1.spacecraft, EO1.orbit).checks[0].pass).toBe(true);
  });
});

describe('holding a Sun-synchronous orbit', () => {
  const at = (hour: number) => sunSynchronous({ ...orbitFromAltitude(705, 98.2), raan: raanForAscendingHour(hour) })!;
  const settings = { ...LIFETIME_DEFAULTS, avoidanceMsPerYear: 0, reservePct: 0 };
  const budget = (orbit = EO1.orbit, change = {}) => lifetimeBudget(EO1.mission, EO1.payload, EO1.spacecraft, orbit, { ...settings, ...change });

  it('costs nothing at noon and at dawn or dusk, and most half way between', () => {
    for (const hour of [0, 6, 12, 18]) expect(at(hour).upkeepMsPerYear).toBeCloseTo(0, 6);
    expect(at(21).upkeepMsPerYear).toBeCloseTo(7.12, 1);
    expect(at(22.25).ascendingHour).toBeCloseTo(22.25, 6);
    // Morning descending orbits lose tilt, afternoon ones gain it.
    expect(at(22.25).inclinationDegPerYear).toBeLessThan(0);
    expect(at(1.5).inclinationDegPerYear).toBeGreaterThan(0);
  });

  it('applies only to orbits that turn with the Sun', () => {
    expect(sunSynchronous(orbitFromAltitude(420, 51.6))).toBeNull();
    expect(sunSynchronous(orbitFromAltitude(35786, 0))).toBeNull();
    expect(budget(orbitFromAltitude(420, 51.6)).planeMs).toBe(0);
  });

  it('shortens the life of the fuel unless the local time may drift', () => {
    const held = budget(), drifting = budget(EO1.orbit, { holdLocalTime: false });
    expect(drifting.planeMs).toBe(0);
    expect(held.requiredMs - drifting.requiredMs).toBeCloseTo(held.planeMs, 9);
    expect(held.planeMs / EO1.mission.lifetimeYears).toBeCloseTo(5.65, 1);
  });
});
