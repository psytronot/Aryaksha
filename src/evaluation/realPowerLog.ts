import { DEFAULT_SETTINGS, diagnoseTelemetryCsv } from '../faultDiagnosis';

/**
 * Runs Fault Diagnosis on the power telemetry of the BIRDS CubeSats, which has no load current, charge level or
 * sunlight reading. The healthy period is the recording before, usually one orbit made days or weeks earlier.
 * The results are stored in realPowerLogResults.json. tests/realPowerLog.test.ts works them out again.
 */
export type Recording = { satellite: string; date: string; rows: number[][] };
type Reading = { time: number; arrayA: number; arrayB: number; battery: number; volts: number; temperature: number };
/** `eclipseLoad` is the usual battery discharge in darkness, in amperes, in the healthy recording and in this one. */
export type Alert = { satellite: string; date: string; direction: '+' | '-'; level: number; eclipseLoad: [number, number] };
export type Group = { recordings: number; notTested: number; alerts: Alert[] };
export type AddedFault = { id: string; name: string; size: string; recordings: number; found: number; named: number };
export type RealPowerLogResults = {
  satellites: number; recordings: number; readings: number; relationsTested: number; relations: number; faultsVisible: number; faults: number;
  tuning: Group; test: Group;
  /** Faults added by calculation to the second half of each test recording that raised no alert by itself. */
  added: AddedFault[];
};

/**
 * The check was designed on the recordings before this date. The first score on the rest was 8 alerts in 25 recordings.
 * Three of those came from healthy periods without any eclipse. The check now refuses such a period, so that rule was
 * added after seeing the test recordings. Nothing else was changed.
 */
const TEST_FROM = '2021-08-01';

/** Reads the file made by tools/telemetry/birds_fixture.py. A missing reading becomes NaN. */
export function readRecordings(text: string): Recording[] {
  const recordings: Recording[] = [];
  for (const line of text.trim().split('\n')) {
    const cells = line.split(',');
    if (cells.length === 2) recordings.push({ satellite: cells[0], date: cells[1], rows: [] });
    else recordings[recordings.length - 1].rows.push(cells.map(cell => cell === '' ? NaN : Number(cell)));
  }
  return recordings;
}

/** Array A stands for the +X and -X panels, array B for the other three. In the source a charging current is negative. */
const toReadings = (recording: Recording): Reading[] => recording.rows.map(([seconds, py, px, mz, mx, pz, volts, battery, temperature]) => ({
  time: Date.parse(recording.date) + seconds * 1000, arrayA: (px + mx) / 1000, arrayB: (py + mz + pz) / 1000, battery: -battery / 1000, volts, temperature
}));

const toCsv = (readings: Reading[]) => ['timestamp,array_a_current_a,array_b_current_a,battery_current_a,battery_voltage_v,battery_temp_a_c',
  ...readings.map(r => [new Date(r.time).toISOString(), ...[r.arrayA, r.arrayB, r.battery, r.volts, r.temperature].map(v => Number.isFinite(v) ? v.toFixed(5) : '')].join(','))].join('\n');

const FAULTS: { id: string; name: string; size: string; apply: (r: Reading) => Partial<Reading> }[] = [
  ...[0.05, 0.1, 0.2].map(amps => ({ id: 'unexpected-load', name: 'Extra load', size: `${amps} A`, apply: (r: Reading) => ({ battery: r.battery - amps }) })),
  ...[0.05, 0.1, 0.2].map(amps => ({ id: 'battery-current-sensor', name: 'Battery current sensor reads high', size: `${amps} A`, apply: (r: Reading) => ({ battery: r.battery + amps }) })),
  { id: 'array-a-sensor', name: 'Array A current sensor reads low', size: 'by 30%', apply: r => ({ arrayA: r.arrayA * 0.7 }) },
  { id: 'array-a-sensor', name: 'Array A current sensor reads zero', size: '', apply: () => ({ arrayA: 0 }) }
];

const eclipseLoad = (readings: Reading[]) => {
  const dark = readings.filter(r => r.arrayA + r.arrayB < 0.05).map(r => -r.battery).sort((a, b) => a - b);
  return Number(dark[dark.length >> 1].toFixed(2));
};

async function diagnose(before: Reading[], after: Reading[]) {
  const readings = [...before, ...after];
  // The small addition keeps rounding from moving the last healthy row into the monitored part.
  const diagnosis = await diagnoseTelemetryCsv(toCsv(readings), 'birds.csv', { ...DEFAULT_SETTINGS, baselinePercent: 100 * before.length / readings.length + 1e-6 });
  return { diagnosis, broken: diagnosis.relations.filter(r => r.state === 'BROKEN') };
}

export async function evaluateOnRealPowerLog(recordings: Recording[]): Promise<RealPowerLogResults> {
  const tuning: Group = { recordings: 0, notTested: 0, alerts: [] }, test: Group = { recordings: 0, notTested: 0, alerts: [] };
  const added: AddedFault[] = FAULTS.map(({ id, name, size }) => ({ id, name, size, recordings: 0, found: 0, named: 0 }));
  let relations = 0, relationsTested = 0, faultsVisible = 0, faults = 0;
  for (let k = 1; k < recordings.length; k++) {
    const { satellite, date } = recordings[k];
    if (recordings[k - 1].satellite !== satellite) continue;
    const isTest = date >= TEST_FROM, group = isTest ? test : tuning;
    const before = toReadings(recordings[k - 1]), after = toReadings(recordings[k]);
    const { diagnosis, broken } = await diagnose(before, after);
    relations = diagnosis.relations.length;
    relationsTested = Math.max(relationsTested, diagnosis.relations.filter(r => r.state !== 'NOT_TESTED').length);
    faultsVisible = Math.max(faultsVisible, diagnosis.coverage.detectable); faults = diagnosis.coverage.total;
    group.recordings++;
    for (const { direction, level } of broken) group.alerts.push({ satellite, date, direction: direction!, level: Number(level!.toFixed(1)), eclipseLoad: [eclipseLoad(before), eclipseLoad(after)] });
    if (diagnosis.verdict === 'NOT_ASSESSED') group.notTested++;
    if (!isTest || diagnosis.verdict !== 'NO_FAULT') continue;
    const half = after.length >> 1;
    for (const [f, fault] of FAULTS.entries()) {
      const { diagnosis: d } = await diagnose(before, after.map((r, i) => i < half ? r : { ...r, ...fault.apply(r) }));
      added[f].recordings++;
      if (d.onset) added[f].found++;
      if (d.candidates.some(c => c.id === fault.id)) added[f].named++;
    }
  }
  return {
    satellites: new Set(recordings.map(r => r.satellite)).size, recordings: recordings.length, readings: recordings.reduce((sum, r) => sum + r.rows.length, 0),
    relationsTested, relations, faultsVisible, faults, tuning, test, added
  };
}
