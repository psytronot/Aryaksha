import { describe, expect, it } from 'vitest';
import { orbitFromAltitude, systemVerification } from '../src/engineering';
import { compareRealMission } from '../src/evaluation/realMission';
import { lifetimeBudget, LIFETIME_DEFAULTS } from '../src/missionOperations';
import { EO1_RECORD } from '../src/ResultConfidenceView';
import {
  chanceText, CHECKS, designError, evaluate, evaluateRun, inputRange, likelyRange, normalCdf, normalQuantile, QUANTITIES, sampleInput,
  spreadError, startingSpreads, summarise, VARIED_INPUTS, type Design, type Spreads
} from '../src/uncertainty';

const design: Design = {
  mission: { name: 'AgriWatch-01', type: 'Earth Observation', target: 'India', revisitDays: 2, lifetimeYears: 2, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India' },
  payload: { name: 'Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25, fovDeg: 12, resolutionM: 5, dutyCyclePct: 20, focalLengthMm: 550, detectorPitchUm: 5 },
  spacecraft: {
    busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12,
    txPowerW: 5, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0, downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2,
    inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1, pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7, emissivity: 0.85,
    batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: 28, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
  },
  orbit: orbitFromAltitude(550, 97.6)
};
const input = (id: string) => VARIED_INPUTS.find(item => item.id === id)!;
const fixed = (): Spreads => Object.fromEntries(VARIED_INPUTS.map(item => [item.id, item.kind === 'factor' ? 1 : 0]));
const uniform = Array.from({ length: 20_000 }, (_, k) => (k + 0.5) / 20_000);
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const run = (of: Design, spreads: Spreads, count: number) => Array.from({ length: count }, (_, k) => evaluateRun({ design: of, spreads, first: 0, count }, k));

describe('random inputs', () => {
  it('uses the normal curve printed in statistics tables', () => {
    for (const [z, p] of [[0, 0.5], [1, 0.841345], [1.959964, 0.975], [-2.575829, 0.005], [3.090232, 0.999]]) {
      expect(normalCdf(z)).toBeCloseTo(p, 6);
      expect(normalQuantile(p)).toBeCloseTo(z, 4);
    }
  });

  it('keeps 95% of values inside the spread, centred on the design', () => {
    for (const [id, value, spread] of [['spacecraft.dryMassKg', 8, 10], ['orbit.altitudeKm', 550, 10], ['air.density', 1, 1.5]] as const) {
      const samples = uniform.map(u => sampleInput(value, input(id), spread, u)), [low, high] = inputRange(value, input(id), spread);
      expect(samples.filter(sample => sample >= low && sample <= high).length / samples.length).toBeCloseTo(0.95, 3);
      expect(samples[samples.length / 2]).toBeCloseTo(value, 2);
    }
  });

  it('never passes a physical limit and does not pile up on it', () => {
    const samples = uniform.map(u => sampleInput(99, input('spacecraft.batteryEfficiencyPct'), 5, u));
    expect(Math.max(...samples)).toBeLessThanOrEqual(100);
    expect(samples.filter(sample => sample > 99.999).length / samples.length).toBeLessThan(0.001);
  });
});

describe('a study', () => {
  it('gives the results of Verification and Operations when nothing varies', () => {
    const { mission, payload, spacecraft, orbit } = design, [only] = run(design, fixed(), 1);
    expect(only).toEqual(evaluate(design));
    const checks = systemVerification(mission, payload, spacecraft, orbit).checks;
    for (const [index, info] of CHECKS.entries()) {
      if (info.id !== 'OPS-PROPELLANT') expect(only.passes[index], info.id).toBe(checks.find(check => check.id === info.id)!.pass);
    }
    const years = lifetimeBudget(mission, payload, spacecraft, orbit, LIFETIME_DEFAULTS).supportedYears;
    expect(only.values[QUANTITIES.findIndex(quantity => quantity.id === 'years')]).toBe(years);
  });

  it('agrees with the exact answer for mass, which is a sum of three normal values', () => {
    // Standard deviation of 4.2 kg ± 10%, 8 kg ± 10% and 2 kg ± 2%. The limit sits one of them above the design.
    const sigma = Math.hypot(0.42, 0.8, 0.04) / 1.959964, limited = { ...design, mission: { ...design.mission, maxMassKg: 14.2 + sigma } };
    const outcomes = run(limited, startingSpreads(), 800), mass = summarise(limited, outcomes).checks[0];
    expect(mass.info.id).toBe('SYS-MASS');
    expect(Math.abs(mass.passed / 800 - 0.8413)).toBeLessThan(3.5 * Math.sqrt(0.8413 * 0.1587 / 800));
    expect(mass.quantities[0].low).toBeCloseTo(14.2 - 1.96 * sigma, 0);
    expect(mass.quantities[0].high).toBeCloseTo(14.2 + 1.96 * sigma, 0);
    expect(Math.abs(mean(outcomes.map(outcome => outcome.values[0])) - 14.2)).toBeLessThan(3.5 * sigma / Math.sqrt(800));
  }, 60_000);

  it('agrees for each check with the value and limit it shows', () => {
    const study = summarise(design, run(design, startingSpreads(), 60)), outcomes = run(design, startingSpreads(), 60);
    for (const outcome of outcomes) for (const [c, { info, quantities }] of study.checks.entries()) {
      // The limits of these checks are the same in every run.
      const shown = quantities.every(({ quantity, limit }) => {
        const value = outcome.values[QUANTITIES.indexOf(quantity)];
        return quantity.good === 'low' ? value <= limit : value >= limit;
      });
      expect(shown, info.id).toBe(outcome.passes[c]);
    }
  }, 60_000);

  it('repeats exactly, whichever worker does the run', () => {
    const spreads = startingSpreads();
    expect(evaluateRun({ design, spreads, first: 0, count: 10 }, 7)).toEqual(evaluateRun({ design, spreads, first: 7, count: 1 }, 7));
  });

  it('leaves the other inputs alone when one spread changes', () => {
    const wider = { ...startingSpreads(), 'orbit.altitudeKm': 40 }, mass = 0, gsd = QUANTITIES.findIndex(quantity => quantity.id === 'gsd');
    const before = run(design, startingSpreads(), 3), after = run(design, wider, 3);
    expect(after.map(outcome => outcome.values[mass])).toEqual(before.map(outcome => outcome.values[mass]));
    expect(after.map(outcome => outcome.values[gsd])).not.toEqual(before.map(outcome => outcome.values[gsd]));
  });

  it('gives no value for a target it does not know', () => {
    const lost = { ...design, mission: { ...design.mission, target: 'Atlantis' } }, revisit = summarise(lost, run(lost, startingSpreads(), 5)).checks[1];
    expect(revisit.passed).toBe(0);
    expect(revisit.quantities[0].low).toBeNaN();
  });
});

describe('what the page says', () => {
  it('orders endless values above every other value', () => {
    expect(likelyRange([Infinity, 3, 1, 2])).toEqual([1, Infinity]);
    expect(likelyRange(Array.from({ length: 1000 }, (_, k) => k))).toEqual([25, 974]);
  });

  it('never claims certainty from a finite number of runs', () => {
    expect([chanceText(0, 500), chanceText(500, 500), chanceText(0, 200), chanceText(499, 500), chanceText(250, 500)]).toEqual(['Under 1%', 'Over 99%', 'Under 2%', 'Over 99%', '50%']);
  });

  it('refuses spreads and designs that cannot be used', () => {
    expect(spreadError(startingSpreads())).toBeNull();
    expect(designError(design)).toBeNull();
    expect(spreadError({ ...startingSpreads(), 'payload.massKg': NaN })).toContain('Payload mass');
    expect(spreadError({ ...startingSpreads(), 'payload.massKg': -1 })).toContain('negative');
    expect(spreadError({ ...startingSpreads(), 'air.density': 0.5 })).toContain('between 1 and 10');
    expect(designError({ ...design, spacecraft: { ...design.spacecraft, ispS: NaN } })).toContain('missing');
  });

  it('quotes the EO-1 comparison correctly', () => {
    const { rows } = compareRealMission(), count = (verdict: string) => rows.filter(row => row.verdict === verdict).length;
    expect(EO1_RECORD).toEqual({ results: rows.length, within5: count('MATCHES'), within20: count('CLOSE'), missed: count('MISSES') });
  }, 30_000);
});
