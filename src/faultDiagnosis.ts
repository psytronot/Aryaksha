/**
 * Model-based fault detection and isolation.
 *
 * 1. Learn each relation between channels from the healthy start of the log.
 * 2. Compare the rest of the log with it. A relation "breaks" when the difference stays beyond the threshold.
 * 3. Find the smallest set of faults that explains every broken relation and contradicts no healthy one.
 */
import { CHANNELS, FAULTS, RELATIONS, SUBSYSTEMS, type Effect, type FaultSpec, type RelationSpec, type Sample, type Subsystem } from './faultLibrary';
import { parseTelemetryCsv, sha256 } from './orbitalLabTelemetry';

export type RelationState = 'BROKEN' | 'WEAK' | 'HOLDS' | 'NOT_TESTED';
export type RelationResult = {
  id: string; name: string; subsystem: Subsystem; rule: string; unit: string; state: RelationState;
  /** Largest difference, in units of normal scatter, that lasted for the persistence period. */
  level: number | null; direction: '+' | '-' | null; onset: string | null; scatter: number | null; reason: string | null;
  points: { time: number; score: number }[];
};
export type Candidate = { id: string; name: string; subsystem: Subsystem; kind: FaultSpec['kind']; inEveryExplanation: boolean; explains: string[]; effect: string; nextCheck: string };
export type Verdict = 'NO_FAULT' | 'ISOLATED' | 'NARROWED' | 'UNEXPLAINED' | 'NOT_ASSESSED';
export type SubsystemStatus = 'FAULT' | 'POSSIBLE' | 'WATCH' | 'HEALTHY' | 'NOT_TESTED';
export type Diagnosis = {
  schema: 'aryaksha.fault-diagnosis.v1'; sourceName: string; sha256: string; rowCount: number; start: string; end: string; baselineEnd: string;
  settings: DiagnosisSettings; verdict: Verdict; onset: string | null; faultCount: number; candidates: Candidate[]; unexplained: string[];
  relations: RelationResult[]; subsystems: { subsystem: Subsystem; status: SubsystemStatus }[];
  coverage: { detectable: number; isolable: number; total: number; isolableIds: string[] }; channelsUsed: string[]; channelsMissing: string[]; warnings: string[];
};
export type DiagnosisSettings = { baselinePercent: number; threshold: number; persistence: number };
export const DEFAULT_SETTINGS: DiagnosisSettings = { baselinePercent: 30, threshold: 5, persistence: 5 };
const WEAK_FRACTION = 0.6;
const MAX_FAULTS = 3;
const MIN_BASELINE = 20;
/** Largest log accepted. Larger logs would hold the page for more than a few seconds. */
export const MAX_ROWS = 20_000;

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const dot = (a: number[], b: number[]) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };

function readSamples(rows: Record<string, unknown>[], epochMs: number[]): Sample[] {
  const order = epochMs.map((_, i) => i).sort((a, b) => epochMs[a] - epochMs[b]);
  const samples: Sample[] = [];
  for (const i of order) {
    const t = epochMs[i] / 1000, last = samples[samples.length - 1];
    if (last && last.t === t) continue;
    const v: Record<string, number> = {};
    for (const channel of CHANNELS) { const raw = rows[i][channel.id]; v[channel.id] = typeof raw === 'number' ? raw : NaN; }
    const dt = last ? t - last.t : 0;
    samples.push({ t, dt, v, prev: last?.v ?? null, firedSeconds: (last?.firedSeconds ?? 0) + (last && last.v.thruster_on > 0.5 ? dt : 0) });
  }
  return samples;
}

/** First-order lag with a zero-order hold, starting from zero. A gap in the input holds the last value. */
function lag(samples: Sample[], input: number[], tau: number): number[] {
  let state = 0, held = input.find(Number.isFinite) ?? 0;
  return samples.map((s, i) => {
    if (i) state += (1 - Math.exp(-s.dt / tau)) * (held - state);
    if (Number.isFinite(input[i])) held = input[i];
    return state;
  });
}

/** `spread` grows on rows far from anything seen while healthy, where the learned relation is less certain. */
type Fit = { residual: number[]; scatter: number; spread: number[]; misfit: number };
/**
 * Least squares by Gram-Schmidt on the rows in `train`. A regressor that never varied on its own there has an
 * unknown effect, so later rows where it does vary are returned as NaN (not testable) instead of guessed.
 */
function fit(y: number[], regressors: number[][], train: number[], floor: number): Fit | null {
  const usable = (i: number) => Number.isFinite(y[i]) && regressors.every(r => Number.isFinite(r[i]));
  let rows = train.filter(usable);
  let result: Fit | null = null;
  for (let pass = 0; pass < 2; pass++) {
    if (rows.length < Math.max(MIN_BASELINE, 5 * (regressors.length + 1))) return result;
    const pick = (v: number[]) => rows.map(i => v[i]);
    // Every vector is kept both on all rows and on training rows, so one projection updates both.
    const basis: { all: number[]; train: number[]; norm: number }[] = [];
    const project = (v: number[]) => {
      const out = [...v];
      for (const b of basis) { const k = dot(pick(out), b.train) / b.norm; for (let i = 0; i < out.length; i++) out[i] -= k * b.all[i]; }
      return out;
    };
    const ones = y.map(() => 1);
    basis.push({ all: ones, train: pick(ones), norm: rows.length });
    const blocked = new Set<number>();
    const unknown: { left: number[]; tolerance: number }[] = [];
    for (const r of regressors) {
      const left = project(r), leftTrain = pick(left), norm = dot(leftTrain, leftTrain);
      const size = Math.max(...pick(r).map(Math.abs), 1e-12);
      if (Math.sqrt(norm / rows.length) > 1e-3 * size) basis.push({ all: left, train: leftTrain, norm });
      else unknown.push({ left, tolerance: 0.02 * Math.max(size, 1e-6) });
    }
    for (const u of unknown) u.left.forEach((value, i) => { if (Math.abs(value) > u.tolerance) blocked.add(i); });
    const residual = project(y.map((value, i) => usable(i) ? value : NaN)).map((value, i) => blocked.has(i) ? NaN : value);
    const trained = pick(residual), centre = median(trained);
    const scatter = Math.max(floor, 1.4826 * median(trained.map(v => Math.abs(v - centre))) * Math.sqrt(rows.length / (rows.length - basis.length)));
    const spread = y.map((_, i) => Math.sqrt(1 + basis.reduce((sum, b) => sum + b.all[i] ** 2 / b.norm, 0)));
    const misfit = train.reduce((sum, i) => Number.isFinite(residual[i]) ? sum + Math.min(Math.abs(residual[i]), 6 * scatter) ** 2 : sum, 0);
    result = { residual, scatter, spread, misfit };
    rows = rows.filter(i => Math.abs(residual[i]) <= 6 * scatter);
  }
  return result;
}

const highest = (level: number[], rows: number[]) => rows.reduce((top, i) => level[i] > top ? level[i] : top, 0);
const hasBothEnds = (level: number[], train: number[]) => {
  const top = highest(level, train);
  return train.filter(i => level[i] < 0.1 * top).length >= MIN_BASELINE && train.filter(i => level[i] > 0.5 * top).length >= MIN_BASELINE;
};

/** Learns the scatter apart for rows where `level` is near zero and rows where it is not, and moves smoothly between them. */
function splitScatter(fitted: Fit, level: number[], train: number[], floor: number): Fit {
  const rows = train.filter(i => Number.isFinite(fitted.residual[i]) && Number.isFinite(level[i])), edge = 0.1 * highest(level, rows);
  const scatterOf = (group: number[]) => Math.max(floor, 1.4826 * median(group.map(i => Math.abs(fitted.residual[i]))));
  const lit = rows.filter(i => level[i] >= edge), quiet = scatterOf(rows.filter(i => level[i] < edge)), noisy = Math.max(quiet, scatterOf(lit));
  const typical = median(lit.map(i => level[i]));
  const spread = fitted.spread.map((value, i) => value * (quiet + (noisy - quiet) * Math.min(1, Math.max(0, level[i] / typical))) / noisy);
  return { ...fitted, scatter: noisy, spread };
}

function fitRelation(relation: RelationSpec, samples: Sample[], train: number[]): Fit | null {
  const y = samples.map(relation.y), x = relation.x.map(f => samples.map(f));
  if (!relation.lagged) {
    if (!relation.range) return fit(y, x, train, relation.floor);
    const level = samples.map(relation.range.of), top = highest(level, train);
    // With only the two ends to learn from, noise alone would decide the bend.
    if (train.filter(i => level[i] > 0.2 * top && level[i] < 0.8 * top).length >= MIN_BASELINE) x.push(level.map(v => v * v));
    const fitted = fit(y, x, train, relation.floor);
    return fitted && splitScatter(fitted, level, train, relation.floor);
  }
  const span = samples[train[train.length - 1]].t - samples[0].t, models: Fit[] = [];
  for (let k = 0; k < 48; k++) {
    const tau = span / 100 * 100 ** (k / 47);
    // The unknown starting temperature decays with the same time constant.
    const start = samples.map(s => Math.exp(-(s.t - samples[0].t) / tau));
    const model = fit(y, [...x.map(v => lag(samples, v, tau)), start], train, relation.floor);
    if (model) models.push(model);
  }
  if (!models.length) return null;
  const best = models.reduce((a, b) => b.misfit < a.misfit ? b : a);
  // Several time constants can fit the healthy period equally well (likelihood ratio within 3 sigma).
  // Keep the smallest difference any of them leaves, so a poorly known time constant is not reported as a fault.
  const limit = Math.max(best.misfit, train.length * relation.floor ** 2) * Math.exp(9 / train.length);
  const accepted = models.filter(m => m.misfit <= limit);
  const residual = best.residual.map((value, i) => {
    const all = accepted.map(m => m.residual[i]);
    if (!all.every(Number.isFinite)) return NaN;
    const low = Math.min(...all), high = Math.max(...all);
    return accepted.length ? (low > 0 ? low : high < 0 ? high : 0) : value;
  });
  return { ...best, residual };
}

type Persistent = { level: number; direction: '+' | '-'; onset: number | null };
/** Highest score held, with one sign, by `length` tested rows in a row. */
function persistent(score: number[], rows: number[], length: number, threshold: number): Persistent | null {
  const tested = rows.filter(i => Number.isFinite(score[i]));
  if (tested.length < length) return null;
  let level = 0, direction: '+' | '-' = '+';
  const onset: Record<'+' | '-', number | null> = { '+': null, '-': null };
  for (let i = 0; i + length <= tested.length; i++) {
    let low = Infinity, high = -Infinity;
    for (let j = i; j < i + length; j++) { const s = score[tested[j]]; if (s < low) low = s; if (s > high) high = s; }
    if (low >= threshold && onset['+'] === null) onset['+'] = tested[i];
    if (high <= -threshold && onset['-'] === null) onset['-'] = tested[i];
    if (low > level) { level = low; direction = '+'; }
    if (-high > level) { level = -high; direction = '-'; }
  }
  return { level, direction, onset: onset[direction] };
}

const isCertain = (effect: Effect | undefined) => effect !== undefined && !effect.endsWith('?');
const canCause = (effect: Effect | undefined, direction: '+' | '-') => effect !== undefined && (effect[0] === '±' || effect[0] === direction);

type Evidence = { id: string; state: RelationState; direction: '+' | '-' | null };
/** Every smallest set of faults that explains all broken relations without needing a healthy one to be broken. */
export function explain(evidence: Evidence[], faults: FaultSpec[] = FAULTS): FaultSpec[][] {
  const broken = evidence.filter(e => e.state === 'BROKEN');
  if (!broken.length) return [];
  const healthy = new Set(evidence.filter(e => e.state === 'HOLDS').map(e => e.id));
  const possible = faults.filter(f =>
    Object.entries(f.signature).every(([id, effect]) => !(isCertain(effect) && healthy.has(id)))
    && broken.some(b => canCause(f.signature[b.id], b.direction!)));
  const covers = (set: FaultSpec[]) => broken.every(b => set.some(f => canCause(f.signature[b.id], b.direction!)));
  let sets: FaultSpec[][] = possible.map(f => [f]);
  for (let size = 1; size <= MAX_FAULTS; size++) {
    const found = sets.filter(covers);
    if (found.length || size === MAX_FAULTS) return found;
    sets = sets.flatMap(set => possible.slice(possible.indexOf(set[set.length - 1]) + 1).map(f => [...set, f]));
  }
  return [];
}

/** Which faults the available relations can detect, and which they can always tell apart from every other single fault. */
export function faultCoverage(testable: Set<string>, faults: FaultSpec[] = FAULTS) {
  const visible = (f: FaultSpec) => Object.entries(f.signature).filter(([id, effect]) => isCertain(effect) && testable.has(id));
  const detectable = faults.filter(f => visible(f).length > 0);
  // Judge each fault on the effects it is certain to have, because the others may be too small to see.
  const isolable = detectable.filter(f => {
    const effects = visible(f);
    return faults.every(g => {
      if (g === f) return true;
      const coversAll = effects.every(([id, effect]) => effect === '±' ? canCause(g.signature[id], '+') || canCause(g.signature[id], '-') : canCause(g.signature[id], effect as '+' | '-'));
      const needsMore = visible(g).some(([id]) => f.signature[id] === undefined);
      return !coversAll || needsMore;
    });
  });
  return { detectable: detectable.length, isolable: isolable.length, total: faults.length, isolableIds: isolable.map(f => f.id) };
}

function checkSettings(settings: DiagnosisSettings) {
  const { baselinePercent, threshold, persistence } = settings;
  if (!Number.isFinite(baselinePercent) || baselinePercent < 10 || baselinePercent > 80) throw new Error('Healthy period must be between 10 and 80 percent of the log.');
  if (!Number.isFinite(threshold) || threshold < 3 || threshold > 20) throw new Error('Detection threshold must be between 3 and 20.');
  if (!Number.isInteger(persistence) || persistence < 2 || persistence > 100) throw new Error('Samples in a row must be a whole number between 2 and 100.');
}

/** Channels that stopped changing although they varied throughout the healthy period. */
function frozenChannels(samples: Sample[], baseline: number): string[] {
  return CHANNELS.filter(c => c.unit !== '0 or 1').flatMap(({ id }) => {
    const longest = (from: number, to: number) => {
      let best = 0, run = 0;
      for (let i = from; i < to; i++) { run = i > from && Number.isFinite(samples[i].v[id]) && samples[i].v[id] === samples[i - 1].v[id] ? run + 1 : 0; best = Math.max(best, run); }
      return best;
    };
    const normal = longest(0, baseline);
    return normal < baseline / 10 && longest(baseline, samples.length) >= Math.max(10, 3 * normal) ? [id] : [];
  });
}

export async function diagnoseTelemetryCsv(csv: string, sourceName = 'telemetry.csv', settings: DiagnosisSettings = DEFAULT_SETTINGS): Promise<Diagnosis> {
  checkSettings(settings);
  const { headers, rows, epochMs } = parseTelemetryCsv(csv);
  if (rows.length > MAX_ROWS) throw new Error(`The file has ${rows.length} rows. The limit is ${MAX_ROWS}. Split the log or lower its sampling rate.`);
  const channelsUsed = CHANNELS.map(c => c.id).filter(id => headers.includes(id) && rows.some(row => typeof row[id] === 'number'));
  if (!channelsUsed.length) throw new Error('No known channel was found in this file. Rename its columns to match the channel list on this page.');
  const samples = readSamples(rows, epochMs);
  const baseline = Math.floor(samples.length * settings.baselinePercent / 100);
  if (baseline < MIN_BASELINE) throw new Error(`The healthy period has ${baseline} rows. At least ${MIN_BASELINE} are needed.`);
  const train = samples.slice(0, baseline).map((_, i) => i), monitored = samples.slice(baseline).map((_, i) => i + baseline);
  const iso = (i: number) => new Date(samples[i].t * 1000).toISOString();
  const warnings: string[] = [];
  if (samples.length < rows.length) warnings.push(`${rows.length - samples.length} rows repeat an earlier timestamp and were ignored.`);

  const scores = new Map<string, number[]>();
  const onsets = new Map<string, number>();
  const complete = (spec: RelationSpec) => spec.channels.every(id => channelsUsed.includes(id));
  const relations: RelationResult[] = RELATIONS.filter(spec => !spec.insteadOf || (complete(spec) && !complete(RELATIONS.find(r => r.id === spec.insteadOf)!))).map(listed => {
    const extra = (listed.optional ?? []).filter(id => channelsUsed.includes(id)).map(id => (s: Sample) => s.v[id]);
    const spec = extra.length ? { ...listed, x: [...listed.x, ...extra] } : listed;
    const result: RelationResult = { id: spec.id, name: spec.name, subsystem: spec.subsystem, rule: spec.rule, unit: spec.unit, state: 'NOT_TESTED', level: null, direction: null, onset: null, scatter: null, reason: null, points: [] };
    const missing = spec.channels.filter(id => !channelsUsed.includes(id));
    if (missing.length) return { ...result, reason: `Missing ${missing.join(', ')}` };
    if (spec.range && !hasBothEnds(samples.map(spec.range.of), train)) return { ...result, reason: `The healthy period must include ${spec.range.needs}` };
    const fitted = fitRelation(spec, samples, train);
    if (!fitted) return { ...result, reason: 'Too few complete rows in the healthy period' };
    const score = fitted.residual.map((v, i) => v / (fitted.scatter * fitted.spread[i])), length = spec.event ? 1 : settings.persistence;
    result.scatter = fitted.scatter;
    result.points = score.flatMap((value, i) => Number.isFinite(value) ? [{ time: samples[i].t * 1000, score: value }] : []);
    const learned = persistent(score, train, length, settings.threshold);
    if (!learned || learned.level >= settings.threshold) return { ...result, reason: 'The healthy period is not steady enough to learn from' };
    const seen = persistent(score, monitored, length, settings.threshold);
    if (!seen) return { ...result, reason: 'The conditions it needs did not occur after the healthy period' };
    scores.set(spec.id, score);
    result.level = seen.level;
    if (seen.level >= settings.threshold) {
      onsets.set(spec.id, seen.onset!);
      return { ...result, state: 'BROKEN', direction: seen.direction, onset: iso(seen.onset!) };
    }
    return { ...result, state: seen.level >= WEAK_FRACTION * settings.threshold ? 'WEAK' : 'HOLDS' };
  });

  // A relation only clears a fault if it was tested again after the faults had appeared.
  if (onsets.size) {
    const latest = Math.max(...onsets.values());
    for (const r of relations) {
      if (r.state !== 'HOLDS') continue;
      const length = RELATIONS.find(s => s.id === r.id)!.event ? 1 : settings.persistence;
      if (scores.get(r.id)!.slice(latest).filter(Number.isFinite).length < length) { r.state = 'NOT_TESTED'; r.reason = 'Not tested again after the fault appeared'; }
    }
  }

  const broken = relations.filter(r => r.state === 'BROKEN');
  const unsteady = relations.filter(r => r.reason?.startsWith('The healthy period'));
  if (unsteady.length) warnings.push(`The start of the log is not steady for: ${unsteady.map(r => r.name).join(', ')}. It may already contain a fault.`);
  if (broken.some(r => r.id === 'P7')) warnings.push('This log has no load current. Equipment that was switched on or off as planned changes the battery current in the same way as a fault, so compare the time with the command log.');
  const frozen = frozenChannels(samples, baseline);
  if (frozen.length) warnings.push(`These channels stopped changing: ${frozen.join(', ')}. Check for frozen telemetry before you trust the diagnosis.`);

  const sets = explain(relations);
  const members = [...new Set(sets.flat())];
  const candidates: Candidate[] = members.map(f => ({
    id: f.id, name: f.name, subsystem: f.subsystem, kind: f.kind, effect: f.effect, nextCheck: f.nextCheck,
    inEveryExplanation: sets.every(set => set.includes(f)),
    explains: broken.filter(b => canCause(f.signature[b.id], b.direction!)).map(b => b.id)
  })).sort((a, b) => Number(b.inEveryExplanation) - Number(a.inEveryExplanation) || b.explains.length - a.explains.length);
  const testable = new Set(relations.filter(r => r.state !== 'NOT_TESTED').map(r => r.id));
  const verdict: Verdict = !testable.size ? 'NOT_ASSESSED' : !broken.length ? 'NO_FAULT' : !sets.length ? 'UNEXPLAINED' : sets.length === 1 ? 'ISOLATED' : 'NARROWED';
  const subsystems = SUBSYSTEMS.map(subsystem => {
    const own = relations.filter(r => r.subsystem === subsystem), suspects = candidates.filter(c => c.subsystem === subsystem);
    const status: SubsystemStatus = suspects.some(c => c.inEveryExplanation) || (sets.length > 0 && sets.every(set => set.some(f => f.subsystem === subsystem))) ? 'FAULT'
      : suspects.length || (verdict === 'UNEXPLAINED' && own.some(r => r.state === 'BROKEN')) ? 'POSSIBLE'
        : own.some(r => r.state === 'WEAK') ? 'WATCH' : own.some(r => testable.has(r.id)) ? 'HEALTHY' : 'NOT_TESTED';
    return { subsystem, status };
  });
  return {
    schema: 'aryaksha.fault-diagnosis.v1', sourceName, sha256: await sha256(csv), rowCount: rows.length, start: iso(0), end: iso(samples.length - 1), baselineEnd: iso(baseline),
    settings, verdict, onset: onsets.size ? iso(Math.min(...onsets.values())) : null, faultCount: sets[0]?.length ?? 0, candidates,
    unexplained: verdict === 'UNEXPLAINED' ? broken.map(b => b.id) : [], relations, subsystems,
    coverage: faultCoverage(testable), channelsUsed, channelsMissing: CHANNELS.map(c => c.id).filter(id => !channelsUsed.includes(id)), warnings
  };
}
