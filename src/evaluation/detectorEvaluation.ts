import { analyzeTelemetryCsv } from '../orbitalLabTelemetry';

/**
 * Scores the Telemetry Intelligence anomaly detector on synthetic data where the faults are known.
 * It runs the same function the workspace uses, so a change to the detector shows up here.
 */
export type Fault = 'spike' | 'step' | 'drift' | 'stuck';
export type ThresholdScore = {
  threshold: number; truePositives: number; falsePositives: number; falseNegatives: number;
  /** Share of alerts that were real faults. Null when nothing was flagged. */
  precision: number | null;
  /** Share of faulty samples that were flagged. */
  recall: number;
  falseAlarmsPer1000: number;
  recallByFault: Record<Fault, number>;
};
export type DetectorEvaluation = { samples: number; faultySamples: number; runs: number; seed: number; scores: ThresholdScore[] };

export const FAULTS: Fault[] = ['spike', 'step', 'drift', 'stuck'];
export const THRESHOLDS = [3, 3.5, 4, 4.5, 5, 6, 8];
/** The threshold Telemetry Intelligence uses unless told otherwise. */
export const DEFAULT_THRESHOLD = 4.5;

const ROWS = 400, FAULT_START = 300, RUNS_PER_FAULT = 5, ORBIT_ROWS = 95, NOISE = 0.5;

function mulberry32(seed: number) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** One battery-temperature channel sampled each minute: an orbital cycle, sensor noise and one fault. */
export function syntheticChannel(fault: Fault, seed: number) {
  const random = mulberry32(seed);
  const noise = () => NOISE * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const phase = 2 * Math.PI * random();
  const values: number[] = [], faulty: boolean[] = [];
  for (let k = 0; k < ROWS; k++) {
    let value = 20 + 2 * Math.sin(2 * Math.PI * k / ORBIT_ROWS + phase) + noise(), bad = false;
    if (fault === 'spike' && k >= FAULT_START && k % 20 === 0) { value += random() < 0.5 ? -15 : 15; bad = true; }
    if (fault === 'step' && k >= FAULT_START) { value += 12; bad = true; }
    if (fault === 'drift' && k >= FAULT_START) { value += 12 * (k - FAULT_START) / (ROWS - FAULT_START); bad = true; }
    if (fault === 'stuck' && k >= FAULT_START) { value = values[FAULT_START - 1]; bad = true; }
    values.push(value);
    faulty.push(bad);
  }
  return { values, faulty };
}

export async function evaluateDetector(seed = 20261223): Promise<DetectorEvaluation> {
  const tally = THRESHOLDS.map(threshold => ({
    threshold, falsePositives: 0, hits: { spike: 0, step: 0, drift: 0, stuck: 0 } as Record<Fault, number>
  }));
  const faultyByType: Record<Fault, number> = { spike: 0, step: 0, drift: 0, stuck: 0 };
  let samples = 0;

  for (const [index, fault] of FAULTS.entries()) {
    for (let run = 0; run < RUNS_PER_FAULT; run++) {
      const { values, faulty } = syntheticChannel(fault, seed + index * 100 + run);
      const time = (k: number) => new Date(Date.UTC(2026, 0, 1) + k * 60000).toISOString();
      const csv = ['timestamp,battery_temp_c', ...values.map((value, k) => `${time(k)},${value}`)].join('\n');
      // Every score at or above the lowest threshold is returned, so one pass covers the whole sweep.
      const { anomalies } = await analyzeTelemetryCsv(csv, 'synthetic.csv', 'timestamp', { anomalyThreshold: THRESHOLDS[0] });
      const scores = new Map(anomalies.map(item => [item.timestamp, item.robustScore]));
      samples += values.length;
      faultyByType[fault] += faulty.filter(Boolean).length;
      for (let k = 0; k < values.length; k++) {
        const score = scores.get(time(k)) ?? 0;
        for (const row of tally) if (score >= row.threshold) faulty[k] ? row.hits[fault]++ : row.falsePositives++;
      }
    }
  }

  const faultySamples = FAULTS.reduce((sum, fault) => sum + faultyByType[fault], 0);
  return {
    samples, faultySamples, runs: FAULTS.length * RUNS_PER_FAULT, seed,
    scores: tally.map(({ threshold, falsePositives, hits }) => {
      const truePositives = FAULTS.reduce((sum, fault) => sum + hits[fault], 0);
      const flagged = truePositives + falsePositives;
      return {
        threshold, truePositives, falsePositives, falseNegatives: faultySamples - truePositives,
        precision: flagged ? truePositives / flagged : null,
        recall: truePositives / faultySamples,
        falseAlarmsPer1000: 1000 * falsePositives / (samples - faultySamples),
        recallByFault: Object.fromEntries(FAULTS.map(fault => [fault, hits[fault] / faultyByType[fault]])) as Record<Fault, number>
      };
    })
  };
}
