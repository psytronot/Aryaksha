import { describe, expect, it } from 'vitest';
import { thermalAnalysis, type Spacecraft } from '../src/engineering';

const spacecraft = {
  thermalAreaM2: 1.2,
  absorptivity: 0.7,
  emissivity: 0.85,
  thermalHotFactor: 1.25,
  thermalColdFactor: 0.9,
} as Spacecraft;

describe('conceptual thermal balance contract', () => {
  it('reports radiative and internal heat terms with explicit assumptions', () => {
    const result = thermalAnalysis({ powerW: 10 } as any, spacecraft);
    expect(result.valid).toBe(true);
    const { absorbedW, solarAbsorbedW, albedoAbsorbedW, earthIrAbsorbedW, internalHeatW, sensitivityCForPlus10Percent } = result;
    if (absorbedW === null || solarAbsorbedW === null || albedoAbsorbedW === null || earthIrAbsorbedW === null || internalHeatW === null || !sensitivityCForPlus10Percent) {
      throw new Error('Thermal balance was not calculated.');
    }
    const total = solarAbsorbedW + albedoAbsorbedW + earthIrAbsorbedW + internalHeatW + result.conductiveHeatW;
    expect(absorbedW).toBeCloseTo(total, 10);
    expect(result.conductiveModelled).toBe(false);
    expect(result.assumptions.join(' ')).toMatch(/conceptual/i);
    expect(sensitivityCForPlus10Percent.thermalAreaM2).toBeDefined();
  });

  it('rejects invalid optical properties and thermal geometry instead of clamping', () => {
    const result = thermalAnalysis({ powerW: 10 } as any, { ...spacecraft, emissivity: 0 });
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/emissivity/i);
  });
  it('rejects finite thermal inputs whose hot-case calculation overflows', () => {
    const result = thermalAnalysis({ powerW: Number.MAX_VALUE } as any, spacecraft);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/overflow|finite/i);
  });
});
