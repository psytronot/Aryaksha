import { describe, expect, it } from 'vitest';
import { compareMinxss, contactDataKbPerDay, MINXSS, minxssAreaThatFits } from '../src/evaluation/minxssMission';
import { powerAnalysis } from '../src/engineering';
import { decodeMission, encodeMission } from '../src/missionFile';

describe('MinXSS-1 against its published figures', () => {
  const { rows, areaM2, fall } = compareMinxss();

  // If a model changes, this list shows which results moved. Update docs/THIRD_MISSION_MINXSS.md with it.
  it('reports the same matches and misses as the written record', () => {
    expect(Object.fromEntries(rows.map(item => [item.id, `${item.verdict} ${(item.difference * 100).toFixed(1)}%`]))).toEqual({
      'MX-PERIOD': 'MATCHES -0.2%', 'MX-SHADOW': 'CLOSE -5.1%', 'MX-DESIGN': 'MISSES -23.4%', 'MX-SUNLIT': 'MISSES 55.9%', 'MX-AVERAGE': 'CLOSE 15.6%', 'MX-FALL': 'CLOSE -15.9%'
    });
  });

  it('has the real end inside its range of dates, with an area close to the one that fits', () => {
    const real = Date.UTC(2017, 4, 6);
    expect(fall.early.reentry!.getTime()).toBeLessThan(real);
    expect(fall.late.reentry!.getTime()).toBeGreaterThan(real);
    expect(areaM2).toBeCloseTo(0.0677, 4);
    expect(minxssAreaThatFits()).toBeCloseTo(0.0577, 4);
  });

  it('uses a cell area that agrees with 19 cells of 40 by 80 mm with clipped corners, and the published load', () => {
    const outer = 19 * 0.04 * 0.08;
    expect(MINXSS.spacecraft.panelAreaM2 / outer).toBeGreaterThan(0.9);
    expect(MINXSS.spacecraft.panelAreaM2).toBeLessThan(outer);
    expect(powerAnalysis(MINXSS.mission, MINXSS.payload, MINXSS.spacecraft, MINXSS.orbit).averageLoadW).toBeCloseTo(8.01, 9);
    expect(contactDataKbPerDay()).toBeGreaterThan(600);
  });

  it('opens as a normal mission', () => expect(decodeMission(encodeMission(MINXSS))).toEqual(MINXSS));
});
