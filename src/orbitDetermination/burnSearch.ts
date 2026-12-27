import { EARTH_RADIUS_KM, MU_EARTH_KM3_S2, type OrbitState, type Vec3 } from '../orbitalLabDynamics';
import { fitBatch, reducedChiSquareLimits, sensitivityOf, type BatchFit, type EstimationSetup } from './batch';
import { burnMs, MAX_BURN_MS, type Burn, type Motion } from './burns';
import { initialOrbit } from './initialOrbit';
import { addMatrix, applyMatrix, invert, invertSpd, multiply, transpose, type Matrix } from './linalg';
import { combine, dot, norm, type Observation } from './observations';
import { DERIVATIVE_TOLERANCE, OFFSETS, propagate, propagateWithTransition, radialFrame, shifted, toVector, trajectory } from './trajectory';

/**
 * Looks for one engine burn that nobody entered.
 *
 * The orbit is fitted to the tracking before a moment and, separately, to the tracking after it. Without a burn
 * the two are the same orbit. With one, they cross where the engine fired: the position agrees there and the
 * velocity does not. The most likely crossings then start a fit of all the tracking, with the size and the
 * time of the burn estimated together with the orbit.
 */
export type FoundBurn = { timeMs: number; deltaVMS: Vec3 };
export type BurnSearch = {
  /**
   * `push`: a weak steady push explains the tracking as well as a burn does. `weak`: a burn improves the fit, but
   * forces that are not modelled could do the same. `unclear`: a burn improves the fit a lot but the data still
   * disagree. `untested`: too little tracking to split. Only `found` and `unclear` change the fitted orbit.
   */
  status: 'found' | 'none' | 'push' | 'weak' | 'unclear' | 'untested';
  burn?: FoundBurn & { sigmasMS: Vec3;
    /** Earliest and latest time that still match the tracking, at about 3 sigma. */
    rangeMs: [number, number] };
  /** Last observation before the burn and first one after it. */
  between?: [number, number];
  /** Other times that match the tracking almost as well. */
  alternatives: FoundBurn[];
};

/** Places to split long tracking at first. */
const FIRST_SPLITS = 12;
const PASS_GAP_MS = 600_000, LONG_PASS_MS = 1_800_000;
/** How much the total misfit must fall before a burn is believed. Four extra values alone take off about 4, and trying many times takes off more. */
const MIN_GAIN = 40;
/** A burn must also help this many times more than a second one would. If any burn helps, something else is missing from the model. */
const STAND_OUT = 5;
/** Candidates this much worse than the best are not worth a full fit. */
const CANDIDATE_MARGIN = 30, MAX_CANDIDATES = 6;
/** Times whose full fits differ by less than this are equally believable, at about 3 sigma. */
const SAME_FIT = 9;
/** A quick check that promises less than this ends the search. */
const QUICK_GAIN = 35;
/** A burn above this is possible but unlikely, m/s. The same as the starting uncertainty of a burn's size. */
const USUAL_SIZE_MS = 100;

/** Total misfit where one bad measurement counts no more than the set-aside limit, so fits that set aside different data can be compared. */
const misfit = (fit: BatchFit, limit: number) => fit.residuals.reduce((sum, r) => sum + Math.min(r.value ** 2, limit ** 2), 0);

/** At most this many observations of a pass are used while looking. The burn that is found is then fitted to all of them. */
const LOOK_AT = 5;
const thinned = (group: Observation[]) => (group.length <= LOOK_AT ? group : Array.from({ length: LOOK_AT }, (_, i) => group[Math.round(i * (group.length - 1) / (LOOK_AT - 1))]));

/** Groups of observations that are tried on one side of a burn or the other. A satellite that never sets is cut into parts. */
function arcs(observations: Observation[]): Observation[][] {
  const longest = Math.max(LONG_PASS_MS, (observations[observations.length - 1].timeMs - observations[0].timeMs) / 24), list: Observation[][] = [];
  for (const o of observations) {
    const open = list[list.length - 1];
    if (open && o.timeMs - open[open.length - 1].timeMs <= PASS_GAP_MS && o.timeMs - open[0].timeMs <= longest) open.push(o); else list.push([o]);
  }
  return list;
}

type Side = { fit: BatchFit; startMs: number; misfit: number };

/**
 * Fits the first `count` groups, or the last ones, for each of the rising counts, and adds the fits to `sides`.
 * Stops when what is added no longer belongs to the same orbit.
 */
function growingFits(groups: Observation[][], setup: EstimationSetup, fromEnd: boolean, counts: number[], sides: Map<number, Side>, whole?: Side) {
  let lastCount = Math.max(0, ...[...sides.keys()].filter(count => count < counts[0])), earlier = sides.get(lastCount) ?? whole;
  for (const count of counts) {
    if (sides.has(count)) { earlier = sides.get(count); lastCount = count; continue; }
    const window = (fromEnd ? groups.slice(-count) : groups.slice(0, count)).flat(), startMs = window[0].timeMs;
    const tracker = setup.tracker.startingAt(startMs), last = sides.get(lastCount);
    const starts: (() => OrbitState)[] = [];
    if (earlier) { const { fit, startMs: fromMs } = earlier; starts.push(() => propagate(fit.state, (startMs - fromMs) / 1000, fit.forces, fromMs)); }
    if (!last) starts.push(() => { const first = initialOrbit(window, tracker, setup.forces, setup.noise); return propagate(first.state, -first.timeS, setup.forces, startMs + first.timeS * 1000); });
    let best: Side | undefined;
    for (const start of starts) {
      try {
        const fit = fitBatch(start(), { ...setup, observations: window, tracker, cautious: true }), found = { fit, startMs, misfit: misfit(fit, setup.rejectSigma) };
        if (!best || found.misfit < best.misfit) best = found;
      } catch {
        // This much tracking does not fix an orbit from this start.
      }
    }
    if (!best) { if (last) return; continue; }
    const added = (fromEnd ? groups.slice(groups.length - count, groups.length - lastCount) : groups.slice(lastCount, count)).flat().length * 4;
    if (last && best.misfit - last.misfit > 3 * added + MIN_GAIN) return;
    sides.set(count, best);
    earlier = best; lastCount = count;
  }
}

/** Splits the tracking in two at different places and returns where the orbits of the two parts cross. */
function largeBurns(groups: Observation[][], setup: EstimationSetup, whole?: Side): Candidate[] {
  const total = groups.length, before = new Map<number, Side>(), after = new Map<number, Side>(), found = new Map<number, Candidate[]>();
  const split = (cuts: number[]) => {
    growingFits(groups, setup, false, cuts, before, whole);
    growingFits(groups, setup, true, cuts.map(cut => total - cut).reverse(), after, whole);
    for (const cut of cuts) {
      const first = before.get(cut), rest = after.get(total - cut);
      if (first && rest) found.set(cut, crossings(first, rest, groups[cut - 1][groups[cut - 1].length - 1].timeMs, groups[cut][0].timeMs));
    }
  };
  // Long tracking has many passes, so it is split at every few of them first and then at each one near the best place.
  const stride = Math.ceil(total / FIRST_SPLITS), all = Array.from({ length: total - 1 }, (_, i) => i + 1);
  split(all.filter(cut => cut % stride === 0));
  if (stride > 1) {
    const cheapest = (cut: number) => Math.min(...found.get(cut)!.map(c => c.cost)), [best] = [...found.keys()].sort((a, b) => cheapest(a) - cheapest(b));
    const ends = best === undefined ? [Math.max(0, ...before.keys()), total - Math.max(0, ...after.keys())] : [best, best];
    split(all.filter(cut => cut > Math.min(...ends) - stride && cut < Math.max(...ends) + stride));
  }
  return [...found.values()].flat();
}

/** Orbit and uncertainty at each time, from one fit, and how the orbit there depends on the one fitted. */
function follow({ fit, startMs }: Side, timesMs: number[]): { state: OrbitState; covariance: Matrix; transition: Matrix }[] {
  const seconds = timesMs.map(t => (t - timesMs[0]) / 1000);
  const toFirst = propagateWithTransition(fit.state, (timesMs[0] - startMs) / 1000, fit.forces, [], startMs);
  const atFirst = multiply(multiply(toFirst.transition, fit.covariance), transpose(toFirst.transition));
  const path = (start: OrbitState) => trajectory(start, seconds, fit.forces, timesMs[0], DERIVATIVE_TOLERANCE);
  const middle = path(toFirst.state);
  const columns = OFFSETS.map((offset, k) => {
    const plus = path(shifted(toFirst.state, k, offset)), minus = path(shifted(toFirst.state, k, -offset));
    return plus.map((s, i) => { const low = toVector(minus[i]); return toVector(s).map((v, row) => (v - low[row]) / (2 * offset)); });
  });
  return middle.map((state, i) => {
    const transition = Array.from({ length: 6 }, (_, row) => columns.map(column => column[i][row]));
    return { state, covariance: multiply(multiply(transition, atFirst), transpose(transition)), transition: multiply(transition, toFirst.transition) };
  });
}

type Candidate = { burn: Burn; cost: number; start: OrbitState };

/** Times when both orbits can be in the same place, judged against how well each is known. */
function crossings(before: Side, after: Side, fromMs: number, toMs: number): Candidate[] {
  const steps = Math.min(600, Math.max(4, Math.ceil((toMs - fromMs) / 60_000)));
  const times = Array.from({ length: steps + 1 }, (_, i) => fromMs + (toMs - fromMs) * i / steps);
  const first = follow(before, times), second = follow(after, times);
  const block = (m: Matrix, row: number) => m.slice(row, row + 3).map(r => r.slice(0, 3));
  const tried = times.map((timeMs, i): Candidate | null => {
    const a = first[i], b = second[i], gap = combine(b.state.positionKm, 1, a.state.positionKm, -1);
    const inverse = invertSpd(addMatrix(block(a.covariance, 0), block(b.covariance, 0)));
    if (!inverse) return null;
    const pull = applyMatrix(inverse, gap);
    // Closing the gap in position also moves both velocities, because the two are known together.
    const early = combine(a.state.velocityKmS, 1, applyMatrix(block(a.covariance, 3), pull) as Vec3, 1);
    const late = combine(b.state.velocityKmS, 1, applyMatrix(block(b.covariance, 3), pull) as Vec3, -1);
    const change = combine(late, 1000, early, -1000), size = norm(change);
    if (!(size <= MAX_BURN_MS)) return null;
    const deltaVMS = radialFrame({ positionKm: a.state.positionKm, velocityKmS: early }).map(axis => dot(axis, change)) as Vec3;
    return { burn: { timeMs: Math.round(timeMs), deltaVMS }, start: before.fit.state, cost: before.misfit + after.misfit + dot(gap, pull as Vec3) + (size / USUAL_SIZE_MS) ** 2 };
  });
  return tried.filter((c, i): c is Candidate => c !== null && c.cost <= (tried[i - 1]?.cost ?? Infinity) && c.cost <= (tried[i + 1]?.cost ?? Infinity));
}

const along = (a: number[], b: number[]) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };

/** Values set aside together in one pass can be the trace of a burn. Single bad readings are not. */
const passSetAside = (fit: BatchFit, groups: Observation[][]) => groups.some(group => {
  const inside = fit.residuals.filter(r => r.timeMs >= group[0].timeMs && r.timeMs <= group[group.length - 1].timeMs);
  return inside.filter(r => !r.used).length > Math.max(3, inside.length / 4);
});

/**
 * When one orbit nearly explains the tracking, a burn can only be small. Its effect is then proportional to its
 * size, so how much a burn at any time would improve the fit follows from the sensitivities already known.
 */
function smallBurns(plain: Side, setup: EstimationSetup, groups: Observation[][]): (Candidate & { gain: number })[] {
  const { fit } = plain, rows = sensitivityOf(fit, setup).map((row, i) => (fit.residuals[i].used ? row : row.map(() => 0)));
  // What is already estimated, as independent directions. The starting uncertainties count as extra measurements.
  const columns = transpose([...rows, ...fit.unknowns.map((u, i) => rows[0].map((_, k) => (k === 6 + i ? 1 / u.startSigma : 0)))]);
  const directions: number[][] = [];
  const beyond = (column: number[]) => {
    let left = column;
    // Twice, because the first pass leaves rounding errors when little remains.
    for (let pass = 0; pass < 2; pass++) for (const d of directions) { const part = along(d, left); left = left.map((v, i) => v - part * d[i]); }
    return left;
  };
  for (const column of columns) { const left = beyond(column), length = Math.sqrt(along(left, left)); if (length > 0) directions.push(left.map(v => v / length)); }
  const missed = [...fit.residuals.map(r => (r.used ? r.value : 0)), ...fit.unknowns.map((u, i) => -fit.values[i] / u.startSigma)];
  const gaps = groups.slice(1).map((group, g) => {
    const earlier = groups[g], fromMs = earlier[earlier.length - 1].timeMs, toMs = group[0].timeMs;
    // What a small burn would change varies slowly over an orbit, and the full fit then finds the exact time.
    const steps = Math.min(100, Math.max(4, Math.ceil((toMs - fromMs) / 240_000)));
    return { toMs, times: Array.from({ length: steps + 1 }, (_, i) => fromMs + (toMs - fromMs) * i / steps) };
  });
  const path = follow(plain, gaps.flatMap(gap => gap.times));
  const found: (Candidate & { gain: number })[] = [];
  let end = 0;
  for (const { toMs, times } of gaps) {
    const first = fit.residuals.findIndex(r => r.timeMs >= toMs), from = path.slice(end, end += times.length);
    const tried = times.map((timeMs, i) => {
      const { state, transition } = from[i], inverted = invert(transition);
      if (!inverted) return null;
      // A burn acts on what comes after it like a change of the orbit at the start.
      const effects = [3, 4, 5].map(k => missed.map((_, row) => (row < first || row >= rows.length ? 0 : inverted.reduce((sum, line, j) => sum + rows[row][j] * line[k], 0))));
      const open = effects.map(beyond), push = open.map(column => along(column, missed));
      const inverse = invertSpd(open.map((x, a) => open.map((y, b) => along(x, y) + (a === b ? (USUAL_SIZE_MS / 1000) ** -2 : 0))));
      if (!inverse) return null;
      const change = applyMatrix(inverse, push) as Vec3, gain = dot(change, push as Vec3);
      const deltaVMS = radialFrame(state).map(axis => dot(axis, change) * 1000) as Vec3;
      return { burn: { timeMs: Math.round(timeMs), deltaVMS }, start: fit.state, cost: plain.misfit - gain, gain };
    });
    found.push(...tried.filter((c, i) => c !== null && c.gain >= (tried[i - 1]?.gain ?? 0) && c.gain >= (tried[i + 1]?.gain ?? 0)) as typeof found);
  }
  return found;
}

export type SearchResult = { search: BurnSearch; fit?: BatchFit };

/**
 * Size of burn, in m/s, that the forces left out of this model can imitate. Finer detail in Earth's gravity moves
 * a low satellite by about a kilometre, and the Sun and Moon pull harder the higher it is. Checked on the space
 * station's published orbit, where two days without a burn look like one of 0.6 m/s.
 */
function imitated({ positionKm, velocityKmS }: OrbitState): number {
  const radiusKm = norm(positionKm), semiMajorKm = 1 / (2 / radiusKm - dot(velocityKmS, velocityKmS) / MU_EARTH_KM3_S2);
  const turnRate = Math.sqrt(MU_EARTH_KM3_S2 / semiMajorKm ** 3), sunAndMoonMS2 = 2.5e-13 * semiMajorKm * 1000;
  return turnRate * 1000 * (EARTH_RADIUS_KM / semiMajorKm) ** 2 + 2 * sunAndMoonMS2 / turnRate;
}

/**
 * `plain` is the fit without an unknown burn, or undefined when there was none. `complete` says that nothing but
 * the modelled forces acts on the satellite, which is only true of simulated tracking.
 */
export function searchForBurn(setup: EstimationSetup, plain: BatchFit | undefined, complete = false): SearchResult {
  const { observations, rejectSigma } = setup, groups = arcs(observations), firstMs = observations[0].timeMs, lastMs = observations[observations.length - 1].timeMs;
  const nothing = (status: BurnSearch['status']): SearchResult => ({ search: { status, alternatives: [] } });
  if (groups.length < 3) return nothing('untested');
  const whole = plain && { fit: plain, startMs: firstMs, misfit: misfit(plain, rejectSigma) };
  let candidates: Candidate[] = [];
  if (whole && plain.reducedChiSquare <= reducedChiSquareLimits(plain.degreesOfFreedom)[1] && !passSetAside(plain, groups)) {
    const small = smallBurns(whole, setup, groups).filter(c => c.gain >= QUICK_GAIN);
    if (!small.length) return nothing('none');
    candidates = small;
  } else {
    candidates = largeBurns(groups.map(thinned), setup, whole);
    if (!candidates.length) return nothing(plain ? 'none' : 'unclear');
  }
  candidates.sort((a, b) => a.cost - b.cost);
  const scale = Math.max(1, candidates[0].cost / (4 * observations.length));
  candidates = candidates.filter(c => c.cost <= candidates[0].cost + CANDIDATE_MARGIN * scale).slice(0, MAX_CANDIDATES);

  const known = setup.forces.burns ?? [];
  const fits = candidates.flatMap(({ burn, start }) => {
    // The time names the burn, so it must differ from the ones already entered.
    while (known.some(other => other.timeMs === burn.timeMs)) burn.timeMs += 1;
    const forces: Motion = { ...setup.forces, burns: [...known, burn] };
    try {
      const fit = fitBatch(start, { ...setup, forces, solveFor: { ...setup.solveFor, unplannedBurnMs: burn.timeMs } });
      const solved = fit.forces.burns!.find(b => b.timeMs === burn.timeMs)!, timeMs = burnMs(solved);
      return timeMs > firstMs && timeMs < lastMs ? [{ fit, timeMs, deltaVMS: solved.deltaVMS, misfit: misfit(fit, rejectSigma) }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => a.misfit - b.misfit);
  const best = fits[0];
  if (!best) return nothing(plain ? 'none' : 'unclear');

  const index = best.fit.unknowns.findIndex(u => u.type === 'burnDelay'), sigma = (i: number) => Math.sqrt(best.fit.fullCovariance[6 + i][6 + i]);
  const sigmasMS: Vec3 = [sigma(index - 3), sigma(index - 2), sigma(index - 1)];
  let without = whole?.misfit ?? Infinity;
  if (best.deltaVMS.every((v, i) => Math.abs(v) < 5 * sigmasMS[i])) {
    try {
      // The plain fit may have settled on a wrong orbit. Give it the same start before blaming a burn this small.
      without = Math.min(without, misfit(fitBatch(best.fit.state, setup), rejectSigma));
    } catch {
      // It does not settle from there either.
    }
  }
  const noise = Math.max(1, best.misfit / best.fit.degreesOfFreedom);
  if (without - best.misfit < MIN_GAIN * noise) return nothing('none');
  if (!setup.solveFor?.push && whole) {
    // Drag, sunlight or a leak that nobody modelled bends the orbit a little all the time and can pass for a small burn.
    try {
      const pushed = fitBatch(plain!.state, { ...setup, solveFor: { ...setup.solveFor, push: true } });
      if (misfit(pushed, rejectSigma) < best.misfit + SAME_FIT * noise) return nothing('push');
    } catch {
      // A steady push does not explain the tracking.
    }
  }

  const second = Math.max(0, ...smallBurns({ fit: best.fit, startMs: firstMs, misfit: best.misfit }, setup, groups).map(c => c.gain));
  const later = observations.findIndex(o => o.timeMs >= best.timeMs), between: [number, number] = [observations[later - 1].timeMs, observations[later].timeMs];
  const reach = (direction: -1 | 1) => {
    // The time is not always known as evenly as its sigma says, so it is moved away until the fit suffers.
    const limitMs = between[direction < 0 ? 0 : 1];
    let step = Math.max(1, 3.2 * sigma(index)) * 1000, at = best.timeMs, state = best.fit.state, deltaVMS = best.deltaVMS, loss = 0;
    for (let i = 0; i < 12 && at !== limitMs; i++) {
      let timeMs = direction < 0 ? Math.max(limitMs, Math.round(at - step)) : Math.min(limitMs, Math.round(at + step));
      // A burn at the exact time of an observation counts as before it.
      if (timeMs === limitMs && direction < 0) timeMs += 1;
      while (known.some(other => other.timeMs === timeMs)) timeMs += 1;
      let moved: BatchFit;
      try {
        moved = fitBatch(state, { ...setup, forces: { ...best.fit.forces, burns: [...known, { timeMs, deltaVMS }] }, solveFor: { ...setup.solveFor, unplannedBurnMs: timeMs, holdBurnTime: true } });
      } catch {
        return at;
      }
      const now = misfit(moved, rejectSigma) - best.misfit;
      if (now >= SAME_FIT * noise) return at + (timeMs - at) * Math.min(1, Math.max(0, (Math.sqrt(SAME_FIT * noise) - Math.sqrt(Math.max(0, loss))) / (Math.sqrt(now) - Math.sqrt(Math.max(0, loss)))));
      if (timeMs - 1 === limitMs || timeMs === limitMs) return limitMs;
      at = timeMs; state = moved.state; deltaVMS = moved.forces.burns!.find(b => b.timeMs === timeMs)!.deltaVMS; loss = now; step *= 1.5;
    }
    return at;
  };
  const rangeMs: [number, number] = [reach(-1), reach(1)];
  const alternatives = fits.slice(1).filter((other, i, list) => other.misfit - best.misfit < SAME_FIT * noise && (other.timeMs < rangeMs[0] || other.timeMs > rangeMs[1])
    && list.slice(0, i).every(kept => Math.abs(kept.timeMs - other.timeMs) > 600_000));
  const weak = plain && (without - best.misfit < MIN_GAIN * noise + STAND_OUT * second || (!complete && norm(best.deltaVMS) < imitated(best.fit.state)));
  return {
    fit: weak ? undefined : best.fit,
    search: {
      status: weak ? 'weak' : best.fit.converged && best.fit.reducedChiSquare <= reducedChiSquareLimits(best.fit.degreesOfFreedom)[1] ? 'found' : 'unclear',
      burn: { timeMs: best.timeMs, deltaVMS: best.deltaVMS, rangeMs, sigmasMS },
      between,
      alternatives: alternatives.map(({ timeMs, deltaVMS }) => ({ timeMs, deltaVMS }))
    }
  };
}
