/** Every model that has a knowledge card. Benchmarks and cards are joined on this id. */
export type ModelId =
  | 'two-body' | 'frames' | 'numerical' | 'atmosphere' | 'sgp4' | 'sun-eclipse' | 'access'
  | 'maneuver' | 'sun-sync' | 'propulsion' | 'adcs' | 'power' | 'thermal' | 'link' | 'telemetry' | 'reentry';

/**
 * How strong the evidence behind a benchmark is, strongest first.
 * PUBLISHED: a worked example or test vector printed by someone else.
 * EXACT: a closed-form result, worked out separately from the app's code.
 * CROSS-CHECK: a more detailed calculation, partly built on other parts of this app.
 * CONSISTENCY: the model agrees with its own equation. This cannot show that the equation is right.
 */
export type Evidence = 'PUBLISHED' | 'EXACT' | 'CROSS-CHECK' | 'CONSISTENCY';

export type Tolerance = { kind: 'relative' | 'absolute'; value: number };

export type Benchmark = {
  id: string;
  model: ModelId;
  quantity: string;
  setup: string;
  evidence: Evidence;
  source: string;
  unit: string;
  tolerance: Tolerance;
  /** What a disagreement means for someone using the model. Shown when the result is outside tolerance. */
  ifOutside: string;
  /** Vectors are compared by the length of their difference. */
  compute: () => { reference: number[]; model: number[] };
};

export type BenchmarkResult = Omit<Benchmark, 'compute'> & {
  verdict: 'AGREES' | 'OUTSIDE' | 'ERROR';
  reference: number[];
  modelValue: number[];
  /** Length of the difference, in the benchmark's unit. */
  error: number;
  /** Difference divided by the size of the reference. Null when the reference is zero. */
  relativeError: number | null;
  message?: string;
};
