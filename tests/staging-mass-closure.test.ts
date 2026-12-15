import { describe, expect, it } from 'vitest';
import { stagingMassClosure, type LaunchVehicleStage } from '../src/engineering';

describe('multi-stage launch vehicle mass closure', () => {
  it('closes stage-by-stage mass and computes ideal stage delta-v including residuals', () => {
    const result = stagingMassClosure([
      { name: 'First stage', dryMassKg: 100, propellantMassKg: 900, residualPropellantKg: 10, ispS: 300 },
      { name: 'Second stage', dryMassKg: 50, propellantMassKg: 100, residualPropellantKg: 0, ispS: 340 },
    ], 100);

    expect(result.valid).toBe(true);
    expect(result.initialMassKg).toBe(1250);
    expect(result.finalPayloadMassKg).toBe(100);
    expect(result.stages).toHaveLength(2);
    expect(result.stages[0].ignitionMassKg).toBe(1250);
    expect(result.stages[0].burnoutMassKg).toBe(360);
    expect(result.stages[0].jettisonMassKg).toBe(110);
    expect(result.stages[0].postSeparationMassKg).toBe(250);
    expect(result.stages[1].ignitionMassKg).toBe(250);
    expect(result.stages[1].burnoutMassKg).toBe(150);
    expect(result.stages[1].postSeparationMassKg).toBe(100);
    expect(result.massClosureErrorKg).toBeCloseTo(0, 10);
    expect(result.totalIdealDeltaVms).toBeGreaterThan(0);
  });

  it('requires residual propellant to be explicit instead of silently assuming zero', () => {
    const missingResidual = [{
      name: 'Stage with unspecified residual',
      dryMassKg: 100,
      propellantMassKg: 900,
      ispS: 300,
    }] as unknown as LaunchVehicleStage[];
    expect(() => stagingMassClosure(missingResidual, 100)).toThrow(/residual propellant must be explicitly supplied/i);
  });

  it('rejects impossible stage data rather than clamping it', () => {
    expect(() => stagingMassClosure([
      { name: 'Bad stage', dryMassKg: 100, propellantMassKg: 20, residualPropellantKg: 21, ispS: 300 },
    ], 10)).toThrow(/residual/i);
    expect(() => stagingMassClosure([], 10)).toThrow(/stage/i);
    expect(() => stagingMassClosure([
      { name: 'Bad stage', dryMassKg: -1, propellantMassKg: 20, residualPropellantKg: 0, ispS: 300 },
    ], 10)).toThrow(/mass/i);
  });

describe('staging mass arithmetic limits', () => {
  it('rejects finite stage inputs whose aggregate or derived delta-v overflows', () => {
    expect(() => stagingMassClosure([
      { name: 'Extreme stage', dryMassKg: Number.MAX_VALUE, propellantMassKg: Number.MAX_VALUE, residualPropellantKg: 0, ispS: 300 },
    ], 100)).toThrow(/overflow|finite/i);
  });
});

});
