/**
 * What was unusual: a single reading, a sudden break in a smooth signal, a lasting shift or slow drift, or a value
 * that stopped changing.
 */
export type AnomalyKind = 'OUTLIER' | 'JUMP' | 'SHIFT' | 'FROZEN';
export type Finding = { index: number; kind: AnomalyKind; score: number };
export type ChannelScreen = {
  center: number; scale: number;
  /** Repeating cycle removed before judging the readings, such as an orbit. Null when none stands out. */
  cycleSeconds: number | null;
  findings: Finding[];
};

const MAX_FIT_SAMPLES = 1200;
const MIN_CYCLES = 3, SAMPLES_PER_CYCLE = 8, HARMONICS = 3, CANDIDATES = 6;
/** A cycle is only removed when that shrinks the usual spread to this fraction, so noise is never "explained". */
const CYCLE_GAIN = 0.6;
const MIN_FROZEN_RUN = 5;
/** Channels with this few different values are switches or counters of steps. A smooth cycle does not describe them. */
const FEW_VALUES = 10;
/** A level reached on this many separate occasions, for this share of the readings, is how the channel works. */
const USUAL_VISITS = 3, USUAL_SHARE = 0.02;
/** Steps on each side that say how fast the channel was already changing, and the longest gap that still counts as one step. */
const JUMP_NEIGHBOURS = 3, JUMP_GAP = 3;
/** Real sensors change pace far more often than pure noise would, so a jump must clear the larger steps by this factor. */
const JUMP_MARGIN = 2.5;
/** A jump back within this many readings ends the event. */
const JUMP_RETURN = 20;
/** How close readings must be to count as the same held level, as a share of the jump. */
const SWITCH_TOLERANCE = 0.01, HELD_SHARE = 0.01, HELD_ISLAND = 0.7;

export const median = (values: number[]): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b), m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
};
const spread = (values: number[], center = median(values)) => 1.4826 * median(values.map(value => Math.abs(value - center)));

/** Solves the small symmetric system of the weighted fit by Gaussian elimination. Null when it is singular. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length, m = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[pivot][i])) pivot = r;
    if (Math.abs(m[pivot][i]) < 1e-9) return null;
    [m[i], m[pivot]] = [m[pivot], m[i]];
    for (let r = 0; r < n; r++) if (r !== i) {
      const k = m[r][i] / m[i][i];
      for (let c = i; c <= n; c++) m[r][c] -= k * m[i][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

const waves = (t: number, period: number, harmonics: number) => {
  const row = [1];
  for (let h = 1; h <= harmonics; h++) { const angle = 2 * Math.PI * h * t / period; row.push(Math.sin(angle), Math.cos(angle)); }
  return row;
};

/** Fits a repeating curve that large faults cannot pull far (Cauchy weights). */
function fitWaves(times: number[], values: number[], period: number, harmonics: number, rounds: number) {
  const rows = times.map(t => waves(t, period, harmonics)), size = rows[0].length;
  const middle = median(values);
  let residuals = values.map(value => value - middle), coefficients: number[] = [];
  for (let round = 0; round < rounds; round++) {
    const limit = 2 * Math.max(spread(residuals, 0), 1e-12);
    const a = Array.from({ length: size }, () => new Array<number>(size).fill(0)), b = new Array<number>(size).fill(0);
    rows.forEach((row, k) => {
      const w = 1 / (1 + (residuals[k] / limit) ** 2);
      for (let i = 0; i < size; i++) { b[i] += w * row[i] * values[k]; for (let j = 0; j < size; j++) a[i][j] += w * row[i] * row[j]; }
    });
    const next = solveLinear(a, b);
    if (!next) return null;
    coefficients = next;
    residuals = values.map((value, k) => value - rows[k].reduce((sum, x, i) => sum + x * coefficients[i], 0));
  }
  return { coefficients, spread: spread(residuals, 0) };
}

/** How much of the squared variation one sine wave of this period explains. */
function wavePower(times: number[], values: number[], period: number) {
  let s = 0, c = 0, ss = 0, cc = 0, sc = 0, y = 0, ys = 0, yc = 0;
  const n = times.length, k = 2 * Math.PI / period;
  for (let i = 0; i < n; i++) {
    const sin = Math.sin(k * times[i]), cos = Math.cos(k * times[i]), value = values[i];
    s += sin; c += cos; ss += sin * sin; cc += cos * cos; sc += sin * cos; y += value; ys += value * sin; yc += value * cos;
  }
  ss -= s * s / n; cc -= c * c / n; sc -= s * c / n; ys -= y * s / n; yc -= y * c / n;
  const determinant = ss * cc - sc * sc;
  return determinant > 1e-9 * n * n ? (ys * ys * cc - 2 * ys * yc * sc + yc * yc * ss) / determinant : 0;
}

/** Finds the strongest repeating cycle, or null. Works on uneven sampling because it uses the timestamps. */
function findCycle(times: number[], values: number[], usual: number): { period: number; at: (t: number) => number } | null {
  const span = times[times.length - 1] - times[0];
  if (times.length < MIN_CYCLES * SAMPLES_PER_CYCLE || !(span > 0) || !(usual > 0)) return null;
  // Long files are thinned with block medians, which keeps the search quick and ignores single spikes.
  const block = Math.ceil(times.length / MAX_FIT_SAMPLES), t: number[] = [], v: number[] = [];
  for (let i = 0; i < times.length; i += block) { t.push(median(times.slice(i, i + block))); v.push(median(values.slice(i, i + block))); }
  const mostCycles = Math.min(100, t.length / SAMPLES_PER_CYCLE);
  let best = { cycles: 0, spread: Infinity };
  const consider = (cycles: number, rounds: number) => {
    const fit = fitWaves(t, v, span / cycles, 1, rounds);
    if (fit && fit.spread < best.spread) best = { cycles, spread: fit.spread };
  };
  // A plain least-squares sweep on limited values picks the candidates. Only those get the slower robust fit.
  const middle = median(v), limit = 3 * usual, limited = v.map(value => Math.max(-limit, Math.min(limit, value - middle)));
  const sweep: { cycles: number; power: number }[] = [];
  for (let cycles = MIN_CYCLES; cycles <= mostCycles; cycles += 0.25) sweep.push({ cycles, power: wavePower(t, limited, span / cycles) });
  sweep.filter((point, i) => point.power >= (sweep[i - 1]?.power ?? 0) && point.power >= (sweep[i + 1]?.power ?? 0))
    .sort((p, q) => q.power - p.power).slice(0, CANDIDATES).forEach(point => consider(point.cycles, 5));
  if (!best.cycles) return null;
  const coarse = best.cycles;
  best = { cycles: coarse, spread: Infinity };
  for (let step = -5; step <= 5; step++) if (coarse + step * 0.05 >= MIN_CYCLES) consider(coarse + step * 0.05, 5);
  const period = span / best.cycles, fit = fitWaves(t, v, period, HARMONICS, 10);
  if (!fit || fit.spread > CYCLE_GAIN * usual) return null;
  return { period, at: time => waves(time, period, HARMONICS).reduce((sum, x, i) => sum + x * fit.coefficients[i], 0) };
}

/**
 * Runs of one exact value that are too long to be chance. How often neighbouring readings repeat elsewhere in
 * the channel sets what is normal, so coarse sensors, on/off flags and constant channels are left alone.
 */
function frozenRuns(values: number[], threshold: number): Finding[] {
  const runs: { start: number; length: number }[] = [];
  for (let i = 0; i < values.length;) {
    let end = i + 1;
    while (end < values.length && values[end] === values[i]) end++;
    runs.push({ start: i, length: end - i });
    i = end;
  }
  if (runs.length < 3) return [];
  const pairs = values.length - 1, repeats = values.length - runs.length;
  return runs.flatMap(({ start, length }) => {
    if (length < MIN_FROZEN_RUN) return [];
    // A value that is often held this long, such as zero current in every eclipse, is how the channel works.
    if (runs.some(run => run.start !== start && values[run.start] === values[start] && run.length >= length / 2)) return [];
    const others = pairs - (length - 1), chance = (repeats - (length - 1) + 1) / (others + 2);
    const logChance = Math.min(0, (length - 1) * Math.log(chance) + Math.log(values.length));
    const score = Math.sqrt(-2 * logChance);
    return score >= threshold ? Array.from({ length }, (_, k) => ({ index: start + k, kind: 'FROZEN' as const, score })) : [];
  });
}

/**
 * Takes away what still repeats at the same point of every cycle, such as the sharp corner when a battery starts
 * to charge, which a smooth curve cannot follow. It only ever makes a reading look more usual.
 */
function removeRepeatingShape(times: number[], residuals: number[], period: number): number[] {
  const cycles = (times[times.length - 1] - times[0]) / period, bins = Math.floor(times.length / cycles / 2);
  if (cycles < 4 || bins < 4) return residuals;
  const binOf = (t: number) => Math.min(bins - 1, Math.floor((((t - times[0]) / period) % 1) * bins));
  const groups = Array.from({ length: bins }, () => [] as number[]);
  residuals.forEach((value, i) => groups[binOf(times[i])].push(value));
  const usual = groups.map(median);
  return residuals.map((value, i) => { const left = value - usual[binOf(times[i])]; return Math.abs(left) < Math.abs(value) ? left : value; });
}

/** Tells whether the channel keeps coming back to a level, such as zero solar current in every eclipse. */
function usualLevels(residuals: number[], usual: number) {
  const away: { value: number; visit: number }[] = [];
  let visit = 0;
  // Between the two limits is neither: noise around a small shift must not look like many visits.
  for (const value of residuals) { if (Math.abs(value) < usual) visit++; else if (Math.abs(value) >= 1.5 * usual) away.push({ value, visit }); }
  const known = new Map<number, boolean>();
  return (level: number) => {
    const key = Math.round(level / usual);
    let answer = known.get(key);
    if (answer === undefined) {
      const near = away.filter(item => Math.abs(item.value - key * usual) <= Math.max(2.5 * usual, 0.15 * Math.abs(key * usual)));
      answer = near.length >= USUAL_SHARE * residuals.length && new Set(near.map(item => item.visit)).size >= USUAL_VISITS;
      known.set(key, answer);
    }
    return answer;
  };
}

/**
 * Sudden breaks in a signal, such as a smooth magnetometer curve that drops to zero for a minute. The value itself can
 * be well inside the usual range, so each step is compared with the steps around it and not with the channel's level.
 */
function jumps(times: number[], values: number[], threshold: number): Finding[] {
  const gaps = times.map((t, i) => i ? t - times[i - 1] : 0), longest = JUMP_GAP * median(gaps.slice(1));
  const isStep = (i: number) => i > 0 && i < values.length && gaps[i] > 0 && gaps[i] <= longest;
  const slope = (i: number) => (values[i] - values[i - 1]) / gaps[i];
  const steps: { index: number; excess: number }[] = [];
  for (let i = 1; i < values.length; i++) {
    if (!isStep(i)) continue;
    const near: number[] = [];
    for (let k = i - 1; k >= i - JUMP_NEIGHBOURS && isStep(k); k--) near.push(slope(k));
    for (let k = i + 1; k <= i + JUMP_NEIGHBOURS && isStep(k); k++) near.push(slope(k));
    if (near.length >= JUMP_NEIGHBOURS) steps.push({ index: i, excess: values[i] - values[i - 1] - median(near) * gaps[i] });
  }
  if (steps.length < 20) return [];
  const sizes = steps.map(step => Math.abs(step.excess)).sort((a, b) => a - b);
  // The 90th percentile counts too, because corners and peaks make the larger steps of a healthy channel uneven.
  const usual = JUMP_MARGIN * Math.max(median(sizes) / 0.6745, sizes[Math.floor(0.9 * (sizes.length - 1))] / 1.645);
  if (!(usual > 0)) return [];
  const large = steps.filter(step => Math.abs(step.excess) >= threshold * usual);
  // Going between two levels the channel often sits at is switching, such as a heater or an array entering eclipse.
  const noise = 4 * median(sizes) / 0.6745, sorted = [...values].sort((a, b) => a - b);
  const below = (limit: number) => { let low = 0, high = sorted.length; while (low < high) { const m = (low + high) >> 1; if (sorted[m] < limit) low = m + 1; else high = m; } return low; };
  // A held level is an island: many readings at it and few just beside it. A smooth curve passes through values without one.
  const heldLevel = (level: number, jump: number) => {
    const near = Math.max(noise, SWITCH_TOLERANCE * jump), within = (reach: number) => below(level + reach) - below(level - reach);
    return within(near) >= HELD_SHARE * values.length && within(near) >= HELD_ISLAND * within(3 * near);
  };
  const switching = ({ index }: { index: number }) => {
    const jump = Math.abs(values[index] - values[index - 1]);
    return heldLevel(values[index], jump) && heldLevel(values[index - 1], jump);
  };
  const found: Finding[] = [], odd = large.filter(step => !switching(step));
  for (let k = 0; k < odd.length; k++) {
    const { index, excess } = odd[k], back = odd[k + 1], score = Math.abs(excess) / usual;
    // A jump away and back is one event. The readings in between are the odd ones, not the first good one after it.
    const returns = back && back.index - index <= JUMP_RETURN && back.excess * excess < 0;
    for (let i = index; i < (returns ? back.index : index + 1); i++) found.push({ index: i, kind: 'JUMP', score });
    if (returns) k++;
  }
  return found;
}

/** Screens one channel. Times are in seconds and must not decrease. */
export function screenChannel(times: number[], values: number[], threshold: number): ChannelScreen {
  const center = median(values);
  let scale = spread(values, center);
  if (scale === 0 && values.length > 1) {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    scale = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
  }
  if (!(scale > 0)) return { center, scale, cycleSeconds: null, findings: [] };

  const cycle = new Set(values).size > FEW_VALUES ? findCycle(times, values, scale) : null;
  const raw = cycle ? values.map((value, i) => value - cycle.at(times[i])) : values.map(value => value - center);
  const offset = cycle ? median(raw) : 0, centred = raw.map(value => value - offset);
  const residuals = cycle ? removeRepeatingShape(times, centred, cycle.period) : centred;
  // A noiseless cycle would leave a spread near zero and make tiny mismatches look huge.
  const usual = cycle ? Math.max(spread(residuals, 0), 0.25 * scale) : scale;
  const isUsualLevel = usualLevels(residuals, usual);

  const best = new Map<number, Finding>();
  const keep = (finding: Finding) => { if (finding.score >= threshold && finding.score > (best.get(finding.index)?.score ?? 0)) best.set(finding.index, finding); };
  residuals.forEach((value, index) => { const score = Math.abs(value) / usual; if (score >= threshold && !isUsualLevel(value)) keep({ index, kind: 'OUTLIER', score }); });

  // Averaging neighbours makes a small lasting change stand out from the noise.
  const half = Math.max(3, Math.min(12, Math.round(values.length / 80))), width = 2 * half + 1;
  if (values.length >= 4 * width) {
    const running = residuals.map((_, i) => { const from = Math.max(0, Math.min(residuals.length - width, i - half)); return median(residuals.slice(from, from + width)); });
    const middle = median(running), smooth = running.map(value => value - middle);
    const isUsualShift = usualLevels(smooth, usual);
    const smoothUsual = Math.max(spread(smooth, 0), usual * 1.2533 / Math.sqrt(width));
    for (let i = 0; i < smooth.length;) {
      let end = i;
      while (end < smooth.length && Math.abs(smooth[end]) / smoothUsual >= threshold && Math.sign(smooth[end]) === Math.sign(smooth[i])) end++;
      if (end - i >= width && !isUsualShift(median(smooth.slice(i, end)))) for (let k = i; k < end; k++) {
        const score = Math.abs(smooth[k]) / smoothUsual;
        best.set(k, { index: k, kind: 'SHIFT', score: Math.max(score, best.get(k)?.score ?? 0) });
      }
      i = Math.max(end, i + 1);
    }
  }
  for (const finding of jumps(times, values, threshold)) if (!best.has(finding.index)) best.set(finding.index, finding);
  for (const finding of frozenRuns(values, threshold)) best.set(finding.index, { ...finding, score: Math.max(finding.score, best.get(finding.index)?.score ?? 0) });
  return { center, scale, cycleSeconds: cycle ? cycle.period : null, findings: [...best.values()].sort((a, b) => a.index - b.index) };
}
