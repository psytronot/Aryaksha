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
    expect(result.absorbedW).toBeCloseTo(
      result.solarAbsorbedW + result.albedoAbsorbedW + result.earthIrAbsorbedW + result.internalHeatW + result.conductiveHeatW,
      10,
    );
    expect(result.conductiveModelled).toBe(false);
    expect(result.assumptions.join(' ')).toMatch(/conceptual/i);
    expect(result.sensitivityCForPlus10Percent.thermalAreaM2).toBeDefined();
  });

  it('rejects invalid optical properties and thermal geometry instead of clamping', () => {
    const result = thermalAnalysis({ powerW: 10 } as any, { ...spacecraft, emissivity: 0 });
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/emissivity/i);
  });
});
