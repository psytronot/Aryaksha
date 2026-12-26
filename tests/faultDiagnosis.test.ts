import { describe, expect, it } from 'vitest';
import { diagnoseTelemetryCsv, explain, faultCoverage, DEFAULT_SETTINGS } from '../src/faultDiagnosis';
import { CHANNELS, FAULTS, RELATIONS } from '../src/faultLibrary';
import { sampleTelemetryCsv, SAMPLE_FAULT_TIME } from '../src/faultSampleData';

const faultTime = Date.parse(SAMPLE_FAULT_TIME);
/** Removes or rewrites columns of a CSV. `edit` returns null to drop a column. */
function editCsv(csv: string, edit: (header: string, value: string, row: number) => string | null) {
  const lines = csv.split('\n').map(line => line.split(',')), headers = lines[0];
  return lines.map((cells, row) => cells.flatMap((value, i) => { const next = edit(headers[i], value, row); return next === null ? [] : [next]; }).join(',')).join('\n');
}

describe('fault library', () => {
  it('only refers to relations and channels that exist, with unique ids', () => {
    const relations = new Set(RELATIONS.map(r => r.id)), channels = new Set(CHANNELS.map(c => c.id));
    expect(new Set(FAULTS.map(f => f.id)).size).toBe(FAULTS.length);
    expect(relations.size).toBe(RELATIONS.length);
    for (const f of FAULTS) for (const id of Object.keys(f.signature)) expect(relations.has(id), `${f.id} ${id}`).toBe(true);
    for (const r of RELATIONS) for (const id of r.channels) expect(channels.has(id), `${r.id} ${id}`).toBe(true);
    for (const r of RELATIONS) expect(FAULTS.some(f => r.id in f.signature), r.id).toBe(true);
  });
});

describe('fault diagnosis on simulated telemetry', () => {
  it('raises no false alarm on healthy telemetry', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const d = await diagnoseTelemetryCsv(sampleTelemetryCsv([], seed));
      expect(d.relations.filter(r => r.state === 'BROKEN' || r.state === 'NOT_TESTED').map(r => r.id), `seed ${seed}`).toEqual([]);
      expect(d.verdict).toBe('NO_FAULT');
      expect(d.subsystems.every(s => s.status === 'HEALTHY' || s.status === 'WATCH')).toBe(true);
    }
  }, 30_000);

  for (const fault of FAULTS) {
    it(`finds: ${fault.name}`, async () => {
      for (const seed of [2, 3, 4]) {
        const d = await diagnoseTelemetryCsv(sampleTelemetryCsv([fault.id], seed));
        const broken = d.relations.filter(r => r.state === 'BROKEN').map(r => r.id + r.direction).join(' ');
        expect(d.candidates.map(c => c.id), `seed ${seed}: ${broken}`).toContain(fault.id);
        expect(d.faultCount).toBe(1);
        expect(d.candidates.length, d.candidates.map(c => c.id).join()).toBeLessThanOrEqual(3);
        if (d.coverage.isolableIds.includes(fault.id)) expect(d.verdict).toBe('ISOLATED');
        expect(Date.parse(d.onset!)).toBeGreaterThanOrEqual(faultTime);
      }
    });
  }

  it('isolates two faults in different subsystems', async () => {
    const d = await diagnoseTelemetryCsv(sampleTelemetryCsv(['gyro', 'array-a-loss']));
    expect(d.verdict).toBe('ISOLATED');
    expect(d.faultCount).toBe(2);
    expect(d.candidates.map(c => c.id).sort()).toEqual(['array-a-loss', 'gyro']);
    expect(d.subsystems.filter(s => s.status === 'FAULT').map(s => s.subsystem)).toEqual(['Power', 'Attitude']);
  });

  it('separates a real change from a sensor that misreports it', async () => {
    const real = await diagnoseTelemetryCsv(sampleTelemetryCsv(['array-b-loss']));
    const sensor = await diagnoseTelemetryCsv(sampleTelemetryCsv(['array-b-sensor']));
    expect(real.candidates.map(c => c.id)).toEqual(['array-b-loss']);
    expect(sensor.candidates.map(c => c.id)).toEqual(['array-b-sensor']);
  });
});

describe('fault diagnosis limits', () => {
  it('says what was not tested when channels are missing', async () => {
    const csv = editCsv(sampleTelemetryCsv(['gyro']), (h, v) => h === 'star_tracker_rate_deg_s' || h.startsWith('battery_temp') ? null : v);
    const d = await diagnoseTelemetryCsv(csv);
    expect(d.relations.find(r => r.id === 'A1')).toMatchObject({ state: 'NOT_TESTED', reason: 'Missing star_tracker_rate_deg_s' });
    expect(d.verdict).toBe('NARROWED');
    expect(d.candidates.map(c => c.id)).toContain('gyro');
    expect(d.coverage.isolable).toBeLessThan(faultCoverage(new Set(RELATIONS.map(r => r.id))).isolable);
  });

  it('still checks the battery current when the load reading is missing', async () => {
    const without = (faults: string[], seed = 2) => diagnoseTelemetryCsv(editCsv(sampleTelemetryCsv(faults, seed), (h, v) => h === 'load_current_a' ? null : v));
    for (let seed = 1; seed <= 10; seed++) expect((await without([], seed)).verdict, `seed ${seed}`).toBe('NO_FAULT');
    const load = await without(['unexpected-load']);
    expect(load.relations.find(r => r.id === 'P1')).toMatchObject({ state: 'NOT_TESTED', reason: 'Missing load_current_a' });
    expect(load.relations.find(r => r.id === 'P7')).toMatchObject({ state: 'BROKEN', direction: '-' });
    expect(load.candidates.map(c => c.id).sort()).toEqual(['battery-current-sensor', 'unexpected-load']);
    expect(load.warnings.join(' ')).toContain('command log');
    // A real loss of array output must not look like a failed sensor.
    for (const seed of [2, 4, 5]) expect((await without(['array-a-loss'], seed)).candidates.map(c => c.id)).toEqual(['array-a-loss']);
    expect((await diagnoseTelemetryCsv(sampleTelemetryCsv())).relations.map(r => r.id)).not.toContain('P7');
  });

  it('does not learn the battery current from a healthy period without eclipse', async () => {
    const csv = editCsv(sampleTelemetryCsv(), (h, v) => h === 'load_current_a' ? null : v).split('\n'), sunlight = csv[0].split(',').indexOf('sunlight');
    const lit = [csv[0], ...csv.slice(1).filter(line => line.split(',')[sunlight] === '1')].join('\n');
    expect((await diagnoseTelemetryCsv(lit)).relations.find(r => r.id === 'P7')).toMatchObject({ state: 'NOT_TESTED', reason: 'The healthy period must include both sunlight and eclipse' });
  });

  it('does not test a relation whose conditions were never seen while healthy', async () => {
    // Payload off for the whole healthy period: its effect on load, data and processor is unknown.
    const csv = editCsv(sampleTelemetryCsv(), (h, v, row) => h === 'payload_on' && row > 0 && row <= 180 ? '0' : h === 'payload_current_a' && row > 0 && row <= 180 ? String(0.001 * (row % 7)) : v);
    const d = await diagnoseTelemetryCsv(csv);
    expect(d.relations.find(r => r.id === 'Y1')!.state).not.toBe('BROKEN');
  });

  it('does not treat a fault in the healthy period as normal without a warning', async () => {
    const csv = editCsv(sampleTelemetryCsv(), (h, v, row) => h === 'bus_voltage_v' && row > 120 ? String(Number(v) - 2) : v);
    const d = await diagnoseTelemetryCsv(csv);
    expect(d.relations.find(r => r.id === 'P5')!.state).toBe('NOT_TESTED');
    expect(d.warnings.join(' ')).toContain('Bus regulation');
  });

  it('reports a pattern outside the library instead of forcing an answer', () => {
    const states = RELATIONS.map(r => ({ id: r.id, state: r.id === 'T2' ? 'BROKEN' as const : 'HOLDS' as const, direction: r.id === 'T2' ? '+' as const : null }));
    expect(explain(states)).toEqual([]);
  });

  it('warns about frozen telemetry, repeated timestamps and accepts rows out of order', async () => {
    const frozen = editCsv(sampleTelemetryCsv(), (h, v, row) => h === 'radiator_temp_c' && row > 300 ? '10.5' : v);
    expect((await diagnoseTelemetryCsv(frozen)).warnings.join(' ')).toContain('radiator_temp_c');
    const lines = sampleTelemetryCsv().split('\n');
    const shuffled = [lines[0], ...lines.slice(1).reverse(), lines[5]].join('\n');
    const d = await diagnoseTelemetryCsv(shuffled);
    expect(d.verdict).toBe('NO_FAULT');
    expect(d.warnings.join(' ')).toContain('1 row');
  });

  it('rejects unusable files and settings', async () => {
    const csv = sampleTelemetryCsv(), [header, first] = csv.split('\n');
    await expect(diagnoseTelemetryCsv([header, ...Array(20_001).fill(first)].join('\n'))).rejects.toThrow('The limit is 20000');
    await expect(diagnoseTelemetryCsv('timestamp,foo\n2026-12-01T00:00:00Z,1')).rejects.toThrow('No known channel');
    await expect(diagnoseTelemetryCsv(csv.split('\n').slice(0, 30).join('\n'))).rejects.toThrow('At least 20');
    await expect(diagnoseTelemetryCsv(csv, 'x', { ...DEFAULT_SETTINGS, baselinePercent: 95 })).rejects.toThrow('Healthy period');
    await expect(diagnoseTelemetryCsv(csv, 'x', { ...DEFAULT_SETTINGS, threshold: NaN })).rejects.toThrow('threshold');
    await expect(diagnoseTelemetryCsv(csv, 'x', { ...DEFAULT_SETTINGS, persistence: 2.5 })).rejects.toThrow('whole number');
  });
});
