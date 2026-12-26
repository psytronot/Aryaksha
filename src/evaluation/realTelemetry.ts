import { screenChannel } from '../telemetryDetector';
import { DEFAULT_THRESHOLD, THRESHOLDS } from './detectorEvaluation';

/**
 * Scores the Telemetry Intelligence detector on real telemetry from ESA's OPS-SAT satellite, where ESA engineers
 * marked each stretch as healthy or faulty. The results are stored in realTelemetryResults.json.
 * tests/realTelemetry.test.ts works them out again and fails when they no longer match the detector.
 */
export type Stretch = { channel: string; faulty: boolean; training: boolean; times: number[]; values: number[] };
export type Count = { faulty: number; found: number; healthy: number; falseAlarms: number };
export type SensorGroup = 'magnetometers' | 'photodiodes';
export type RealTelemetryResults = {
  readings: number; stretches: number; recordings: number;
  /** Test half only: the detector's settings were chosen on the training half. */
  scores: (Count & { threshold: number })[];
  trainingAtDefault: Count;
  byGroup: Record<SensorGroup, Count>;
};

/** A longer pause than this starts a new recording. Each recording is screened by itself, like one uploaded file. */
const PAUSE_SECONDS = 1800;
const MAGNETOMETERS = ['CADC0872', 'CADC0873', 'CADC0874'];

/** Reads the file made by tools/telemetry/ops_sat_fixture.py. Stretches are in order of channel and time. */
export function readStretches(text: string): Stretch[] {
  return text.trim().split('\n').map(line => {
    const [, channel, fault, train, start, steps, values] = line.split(',');
    const times = [Number(start) / 1000];
    for (const step of steps.split(' ')) times.push(times[times.length - 1] + Number(step) / 1000);
    return { channel, faulty: fault === '1', training: train === '1', times, values: values.split(' ').map(Number) };
  });
}

export function evaluateOnRealTelemetry(stretches: Stretch[]): RealTelemetryResults {
  const recordings: Stretch[][] = [];
  for (const stretch of stretches) {
    const open = recordings[recordings.length - 1], last = open?.[open.length - 1];
    if (last && last.channel === stretch.channel && stretch.times[0] - last.times[last.times.length - 1] <= PAUSE_SECONDS) open.push(stretch);
    else recordings.push([stretch]);
  }
  // The highest score in each stretch says at which thresholds it raises an alert.
  const peaks = new Map<Stretch, number>();
  for (const recording of recordings) {
    const { findings } = screenChannel(recording.flatMap(item => item.times), recording.flatMap(item => item.values), THRESHOLDS[0]);
    const scores = new Map(findings.map(finding => [finding.index, finding.score]));
    let index = 0;
    for (const stretch of recording) {
      let peak = 0;
      for (let k = 0; k < stretch.values.length; k++) peak = Math.max(peak, scores.get(index++) ?? 0);
      peaks.set(stretch, peak);
    }
  }
  const count = (items: Stretch[], threshold: number): Count => {
    const alerted = (faulty: boolean) => items.filter(item => item.faulty === faulty && peaks.get(item)! >= threshold).length;
    const faulty = items.filter(item => item.faulty).length;
    return { faulty, found: alerted(true), healthy: items.length - faulty, falseAlarms: alerted(false) };
  };
  const test = stretches.filter(item => !item.training), isMagnetometer = (item: Stretch) => MAGNETOMETERS.includes(item.channel);
  return {
    readings: stretches.reduce((sum, item) => sum + item.values.length, 0), stretches: stretches.length, recordings: recordings.length,
    scores: THRESHOLDS.map(threshold => ({ threshold, ...count(test, threshold) })),
    trainingAtDefault: count(stretches.filter(item => item.training), DEFAULT_THRESHOLD),
    byGroup: {
      magnetometers: count(test.filter(isMagnetometer), DEFAULT_THRESHOLD),
      photodiodes: count(test.filter(item => !isMagnetometer(item)), DEFAULT_THRESHOLD)
    }
  };
}
