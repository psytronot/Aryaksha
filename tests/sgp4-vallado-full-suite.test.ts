import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sgp4, twoline2satrec } from 'satellite.js';
import { parseTle } from '../src/tracking';

type ReferenceState = { minutes: number; positionKm: number[]; velocityKmS: number[] };
type ReferenceBlock = { catalogNumber: string; states: ReferenceState[] };

function readTleCases(): Array<{ line1: string; line2: string; catalogNumber: string }> {
  const lines = readFileSync(new URL('./fixtures/sgp4/SGP4-VER.TLE', import.meta.url), 'utf8').split(/\r?\n/);
  const records: Array<{ line1: string; line2: string; catalogNumber: string }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].startsWith('1 ')) continue;
    const line1 = lines[index].slice(0, 69);
    const line2 = (lines[index + 1] ?? '').slice(0, 69);
    records.push({ line1, line2, catalogNumber: line1.slice(2, 7).trim() });
    index += 1;
  }
  return records;
}

function readReferenceBlocks(): ReferenceBlock[] {
  const lines = readFileSync(new URL('./fixtures/sgp4/tcppver.out', import.meta.url), 'utf8').split(/\r?\n/);
  const blocks: ReferenceBlock[] = [];
  let current: ReferenceBlock | undefined;
  for (const line of lines) {
    const header = line.match(/^\s*(\d+)\s+xx\s*$/);
    if (header) {
      current = { catalogNumber: header[1].padStart(5, '0'), states: [] };
      blocks.push(current);
      continue;
    }
    if (!current || !line.trim()) continue;
    const fields = line.trim().split(/\s+/).map(Number);
    if (fields.length < 7 || !fields.slice(0, 7).every(Number.isFinite)) {
      throw new Error(`Malformed Vallado reference row in case ${current.catalogNumber}: ${line}`);
    }
    current.states.push({
      minutes: fields[0],
      positionKm: fields.slice(1, 4),
      velocityKmS: fields.slice(4, 7),
    });
  }
  return blocks;
}

describe('full Vallado/CelesTrak SGP4 verification fixtures', () => {
  it('matches every published TEME position and velocity row for all valid reference cases', () => {
    const cases = readTleCases();
    const blocks = readReferenceBlocks();
    expect(cases).toHaveLength(33);
    expect(blocks).toHaveLength(33);

    const deliberatelyInvalidChecksumCases = new Set(['33333', '33334', '33335']);
    let comparedStates = 0;
    const observedErrorCodes: number[] = [];
    let maximumPositionErrorKm = 0;
    let maximumVelocityErrorKmS = 0;

    for (const [index, item] of cases.entries()) {
      const reference = blocks[index];
      expect(reference.catalogNumber).toBe(item.catalogNumber);
      if (deliberatelyInvalidChecksumCases.has(item.catalogNumber)) {
        expect(() => parseTle(`Vallado case ${item.catalogNumber}`, item.line1, item.line2))
          .toThrow(/checksum/i);
      }

      // The published propagation fixture intentionally includes malformed-checksum
      // stress cases. Use satellite.js's raw SGP4 parser here; checksum rejection is
      // independently asserted above and in the TLE-ingestion tests.
      const satrec = twoline2satrec(item.line1, item.line2);
      for (const expected of reference.states) {
        const actual = sgp4(satrec, expected.minutes);
        if (!actual) {
          observedErrorCodes.push(satrec.error);
          continue;
        }
        const position = [actual.position.x, actual.position.y, actual.position.z];
        const velocity = [actual.velocity.x, actual.velocity.y, actual.velocity.z];
        for (let axis = 0; axis < 3; axis += 1) {
          maximumPositionErrorKm = Math.max(maximumPositionErrorKm, Math.abs(position[axis] - expected.positionKm[axis]));
          maximumVelocityErrorKmS = Math.max(maximumVelocityErrorKmS, Math.abs(velocity[axis] - expected.velocityKmS[axis]));
        }
        comparedStates += 1;
      }
    }

    // Vallado's tcppver.out prints the TEME Cartesian state to 8/9 decimals.
    // The bound is the upstream python-sgp4 verification tolerance.
    expect(comparedStates, JSON.stringify(observedErrorCodes)).toBe(666);
    expect(observedErrorCodes).toEqual([1, 1, 6, 6, 4, 3, 6]);
    expect(maximumPositionErrorKm, `max position error km: ${maximumPositionErrorKm}`).toBeLessThan(2e-7);
    expect(maximumVelocityErrorKmS, `max velocity error km/s: ${maximumVelocityErrorKmS}`).toBeLessThan(2e-7);
  });
});
