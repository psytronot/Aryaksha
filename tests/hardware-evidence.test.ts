import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import {
  createHardwareBaselineSnapshot,
  validateHardwareBaseline,
  type HardwareBaseline,
} from '../src/hardwareEvidence';

const baseline: HardwareBaseline = {
  schemaVersion: '1.0',
  baselineId: 'ARY-EDU-001',
  revision: 'A',
  effectiveAt: '2026-12-01T00:00:00.000Z',
  spacecraft: { busId: 'BUS-001', busRevision: 'A' },
  subsystems: [{
    subsystem: 'ADCS',
    manufacturer: 'Example Manufacturer',
    model: 'RW-100',
    partNumber: 'RW-100-REV-A',
    operatingModes: ['NOMINAL'],
  }],
  evidence: [{
    evidenceId: 'DOC-ADCS-001',
    subsystem: 'ADCS',
    parameter: 'maximumTorque',
    value: 0.02,
    unit: 'N m',
    operatingMode: 'NOMINAL',
    tolerance: { kind: 'ABSOLUTE', value: 0.001, unit: 'N m' },
    conditions: { temperatureC: 20, voltageV: 28 },
    source: {
      issuer: 'Example Manufacturer',
      documentNumber: 'DS-RW-100',
      revision: 'A',
      issueDate: '2026-01-01',
      page: '12',
      section: '4.2',
      sourceUri: 'https://example.invalid/datasheet.pdf',
    },
  }],
};

describe('spacecraft hardware evidence baseline', () => {
  it('accepts a complete, traceable versioned baseline', () => {
    const result = validateHardwareBaseline(baseline, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.evidenceCount).toBe(1);
  });

  it('rejects missing or invalid component identity and source traceability', () => {
    const invalid = structuredClone(baseline);
    invalid.subsystems[0].partNumber = '';
    invalid.evidence[0].source.page = '';
    const result = validateHardwareBaseline(invalid, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/part number/i);
    expect(result.errors.join(' ')).toMatch(/page/i);
  });

  it('reports stale evidence only when an explicit age policy is supplied', () => {
    const result = validateHardwareBaseline(baseline, {
      now: new Date('2026-12-02T00:00:00.000Z'),
      maxEvidenceAgeDays: 180,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/stale/i);
  });

  it('rejects conflicting values for the same subsystem parameter and operating mode', () => {
    const conflicting = structuredClone(baseline);
    conflicting.evidence.push({
      ...structuredClone(conflicting.evidence[0]),
      evidenceId: 'DOC-ADCS-002',
      value: 0.03,
      source: { ...conflicting.evidence[0].source, documentNumber: 'DS-RW-100-REV-B', revision: 'B' },
    });
    const result = validateHardwareBaseline(conflicting, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/conflict/i);
  });

  it('rejects duplicate evidence IDs and unknown units rather than silently normalising them', () => {
    const invalid = structuredClone(baseline);
    invalid.evidence.push({ ...structuredClone(invalid.evidence[0]), parameter: 'momentumCapacity' });
    invalid.evidence[0].unit = 'torque-units';
    const result = validateHardwareBaseline(invalid, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/duplicate evidence/i);
    expect(result.errors.join(' ')).toMatch(/unit/i);
  });


  it('accepts dimensionless fractional relative tolerances', () => {
    const relative = structuredClone(baseline);
    relative.evidence[0].tolerance = { kind: 'RELATIVE', value: 0.05, unit: '1' };
    const result = validateHardwareBaseline(relative, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(true);
  });

  it('rejects invalid calendar dates and undeclared operating modes', () => {
    const invalid = structuredClone(baseline);
    invalid.effectiveAt = '2026-02-31';
    invalid.evidence[0].operatingMode = 'SAFE';
    const result = validateHardwareBaseline(invalid, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/effectiveAt/i);
    expect(result.errors.join(' ')).toMatch(/operating mode/i);
  });

  it('detects contradictory evidence even when the units differ', () => {
    const conflicting = structuredClone(baseline);
    conflicting.evidence.push({
      ...structuredClone(conflicting.evidence[0]),
      evidenceId: 'DOC-ADCS-003',
      value: 2,
      unit: 'm',
      tolerance: { kind: 'ABSOLUTE', value: 0.1, unit: 'm' },
      source: { ...conflicting.evidence[0].source, documentNumber: 'DS-RW-100-REV-C', revision: 'C' },
    });
    const result = validateHardwareBaseline(conflicting, {
      now: new Date('2026-12-02T00:00:00.000Z'),
    });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/conflicting hardware evidence/i);
  });

  it('refuses to create a snapshot from an invalid baseline', async () => {
    const invalid = structuredClone(baseline);
    invalid.subsystems[0].partNumber = '';
    await expect(createHardwareBaselineSnapshot(invalid)).rejects.toThrow(/invalid hardware baseline/i);
  });

  it('creates a detached, immutable scenario snapshot with baseline revision provenance', async () => {
    const snapshot = await createHardwareBaselineSnapshot(baseline);
    expect(snapshot.baselineId).toBe('ARY-EDU-001');
    expect(snapshot.baselineRevision).toBe('A');
    expect(snapshot.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.baseline)).toBe(true);
    expect(snapshot.baseline).not.toBe(baseline);
  });
});

describe('hardware evidence JSON Schema v1', () => {
  it('accepts the versioned baseline structure and rejects missing traceability fields', () => {
    const schema = JSON.parse(readFileSync(
      new URL('../schemas/hardware-evidence-baseline.v1.schema.json', import.meta.url),
      'utf8',
    ));
    const validate = new Ajv({ allErrors: true }).compile(schema);
    expect(validate(baseline)).toBe(true);
    const relative = structuredClone(baseline);
    relative.evidence[0].tolerance = { kind: 'RELATIVE', value: 0.05, unit: '1' };
    expect(validate(relative)).toBe(true);
    const invalid = structuredClone(baseline);
    invalid.evidence[0].source.page = '';
    expect(validate(invalid)).toBe(false);
  });
});
