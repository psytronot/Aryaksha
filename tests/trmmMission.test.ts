import { describe, expect, it } from 'vitest';
import { areasThatFit, boxAreaM2, compareTrmm, fallFrom, fuelHistory, shadowMin, SIDE_ON_RAAN_DEG, TRMM } from '../src/evaluation/trmmMission';
import trmmSolar from '../src/evaluation/trmmSolar.json';
import { powerAnalysis } from '../src/engineering';
import { LIFETIME_DEFAULTS, lifetimeBudget } from '../src/missionOperations';
import { fallingAreaM2 } from '../src/reentry';
import { decodeMission, encodeMission } from '../src/missionFile';

describe('TRMM against its published figures', () => {
  const { rows, checksFailed } = compareTrmm();

  // If a model changes, this list shows which results moved. Update docs/SECOND_MISSION_TRMM.md with it.
  it('reports the same matches and misses as the written record', () => {
    expect(Object.fromEntries(rows.map(item => [item.id, `${item.verdict} ${(item.difference * 100).toFixed(1).replace('-0.0', '0.0')}%`]))).toEqual({
      'TR-PERIOD': 'MATCHES 0.0%', 'TR-CYCLE': 'MATCHES -0.4%', 'TR-CYCLE2': 'MATCHES -0.3%', 'TR-SHADOW': 'MATCHES 0.9%', 'TR-SHADOW2': 'MATCHES 4.0%',
      'TR-SWATH': 'MATCHES 0.1%', 'TR-SWATH2': 'MATCHES 0.0%', 'TR-PIXEL': 'MATCHES -0.1%', 'TR-POWER': 'CLOSE -16.2%', 'TR-BATTERY': 'CLOSE -5.4%',
      'TR-FUEL': 'MISSES -82.1%', 'TR-FALL': 'MISSES -60.3%', 'TR-LAST': 'MISSES -31.4%'
    });
    expect(checksFailed).toEqual(['THM-COLD', 'COMMS-LINK']);
  });

  it('needs one and the same drag area for four separate dates, far below the solid box', () => {
    const { fuelGone, fuelForReturn, backAt350, reentry, lastFall } = areasThatFit();
    for (const area of [fuelGone, fuelForReturn, backAt350, reentry]) { expect(area).toBeGreaterThan(12.5); expect(area).toBeLessThan(14); }
    expect(boxAreaM2()).toBeCloseTo(29.9, 1);
    // Tumbling shows the wind more than flying steadily does.
    expect(lastFall).toBeGreaterThan(20);
  });

  it('covers every month from launch to the first month in the app’s own solar file, and only burns fuel', () => {
    expect(trmmSolar).toHaveLength(26);
    const fuel = fuelHistory(13);
    for (let i = 1; i < fuel.length; i++) { expect(fuel[i].leftKg).toBeLessThan(fuel[i - 1].leftKg); expect(fuel[i].time).toBeGreaterThan(fuel[i - 1].time); }
  });

  it('uses the orbit plane with the shortest shadow', () => {
    for (const away of [-20, 20, 180]) expect(shadowMin(SIDE_ON_RAAN_DEG + away)).toBeGreaterThan(shadowMin(SIDE_ON_RAAN_DEG));
  });

  it('reaches the real dates and power through the Spacecraft page inputs, as a fit', () => {
    const spacecraft = { ...TRMM.spacecraft, dragAreaM2: 13, solarLossPct: 14 }, budget = lifetimeBudget(TRMM.mission, TRMM.payload, spacecraft, TRMM.orbit, LIFETIME_DEFAULTS);
    expect(budget.dragAreaM2).toBe(13);
    expect(fallingAreaM2(spacecraft)).toBe(13);
    expect(fallingAreaM2(TRMM.spacecraft)).toBeCloseTo(33.9, 1);
    expect(powerAnalysis(TRMM.mission, TRMM.payload, spacecraft, TRMM.orbit).sunlitGenerationW / 3833).toBeCloseTo(1, 2);
    const fuel = fuelHistory(13);
    expect(new Date(fuel[fuel.length - 1].time).toISOString().slice(0, 7)).toBe('2014-02');
    expect(fallFrom(Date.UTC(2014, 6, 8), 402.5, 13).reentry!.toISOString().slice(0, 7)).toBe('2015-07');
  });

  it('opens as a normal mission', () => expect(decodeMission(encodeMission(TRMM))).toEqual(TRMM));
});
