import { describe, expect, it } from 'vitest';
import {
  analyzeRectangularCantilever,
  optimizeRectangularCantilever,
  type BeamMaterial,
  type RectangularCantileverCase,
} from '../src/structural/beam';

const testMaterial: BeamMaterial = {
  id: 'fixture-aluminium',
  name: 'Synthetic aluminium-like test material',
  elasticModulusPa: 70e9,
  densityKgM3: 2700,
  allowableBendingStressPa: 150e6,
  provenance: {
    source: 'Synthetic unit-test fixture; not an engineering material allowable',
    revision: 'test-only',
  },
};

const testCase: RectangularCantileverCase = {
  id: 'cantilever-fixture',
  lengthM: 1,
  widthM: 0.05,
  tipLoadN: 100,
  maximumTipDeflectionM: 0.01,
  material: testMaterial,
};

describe('rectangular cantilever analytical mechanics', () => {
  it('computes second moment of area, bending stress, tip deflection and mass in SI units', () => {
    const result = analyzeRectangularCantilever(testCase, 0.02);

    expect(result.secondMomentOfAreaM4).toBeCloseTo(0.05 * 0.02 ** 3 / 12, 14);
    expect(result.maximumBendingStressPa).toBeCloseTo(6 * 100 * 1 / (0.05 * 0.02 ** 2), 8);
    expect(result.tipDeflectionM).toBeCloseTo(
      (100 * 1 ** 3) / (3 * 70e9 * (0.05 * 0.02 ** 3 / 12)),
      12,
    );
    expect(result.massKg).toBeCloseTo(2700 * 0.05 * 0.02 * 1, 12);
    expect(result.stressUtilization).toBeCloseTo(result.maximumBendingStressPa / 150e6, 12);
  });

  it('rejects non-physical geometry and load inputs instead of silently clamping them', () => {
    expect(() => analyzeRectangularCantilever({ ...testCase, lengthM: 0 }, 0.02)).toThrow();
    expect(() => analyzeRectangularCantilever(testCase, 0)).toThrow();
    expect(() => analyzeRectangularCantilever({ ...testCase, tipLoadN: -100 }, 0.02)).toThrow();
  });

  it('finds the minimum feasible beam height subject to stress and deflection constraints', () => {
    const result = optimizeRectangularCantilever(testCase, {
      minimumHeightM: 0.005,
      maximumHeightM: 0.08,
      heightToleranceM: 1e-8,
      maximumIterations: 100,
    });

    expect(result.status).toBe('OPTIMAL');
    expect(result.analysis).not.toBeNull();
    if (!result.analysis) throw new Error('Expected a feasible analysis result.');
    expect(result.analysis.maximumBendingStressPa).toBeLessThanOrEqual(150e6);
    expect(result.analysis.tipDeflectionM).toBeLessThanOrEqual(0.01);
    expect(result.analysis.heightM).toBeGreaterThan(0.005);
    expect(result.analysis.heightM).toBeLessThanOrEqual(0.08);
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.converged).toBe(true);
  });

  it('reports infeasibility when even the maximum permitted height violates constraints', () => {
    const result = optimizeRectangularCantilever(
      { ...testCase, maximumTipDeflectionM: 1e-8 },
      { minimumHeightM: 0.005, maximumHeightM: 0.01 },
    );

    expect(result.status).toBe('INFEASIBLE');
    expect(result.converged).toBe(false);
    expect(result.analysis).toBeNull();
    expect(result.diagnostics.some(message => message.includes('maximumHeightM'))).toBe(true);
  });

  it('returns the lower bound immediately when it already satisfies every constraint', () => {
    const result = optimizeRectangularCantilever(
      { ...testCase, tipLoadN: 1, maximumTipDeflectionM: 1 },
      { minimumHeightM: 0.02, maximumHeightM: 0.08 },
    );

    expect(result.status).toBe('OPTIMAL');
    expect(result.analysis?.heightM).toBe(0.02);
    expect(result.iterations).toBe(0);
  });
  it('rejects finite beam inputs whose section arithmetic overflows and caps solver iterations', () => {
    expect(() => analyzeRectangularCantilever({ ...testCase, widthM: Number.MAX_VALUE }, Number.MAX_VALUE)).toThrow(/overflow|finite/i);
    expect(() => optimizeRectangularCantilever(testCase, { minimumHeightM: 0.005, maximumHeightM: 0.08, maximumIterations: 10001 })).toThrow(/10,000/i);
  });
});
