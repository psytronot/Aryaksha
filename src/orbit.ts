import { validateStateVector, type CartesianStateVector, type StateModel } from './stateContract';

export const MU = 398600.4418;
export const EARTH_RADIUS = 6378.137;
export const EARTH_E2 = 0.00669437999014;
export const SIMULATION_EPOCH = '2026-01-01T00:00:00.000Z';
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export type Elements = {
  a: number;
  e: number;
  i: number;
  raan: number;
  argp: number;
  nu: number;
};
export type State = { r: number[]; v: number[]; elements: Elements };
const mat = (m: number[][], v: number[]) =>
  m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

function validateElements(el: Elements): void {
  if (!el) throw new Error('Keplerian elements are required.');
  if (!Number.isFinite(el.a) || el.a <= 0) throw new Error('Semi-major axis must be finite and positive.');
  if (!Number.isFinite(el.e) || el.e < 0 || el.e >= 1) throw new Error('Eccentricity must be finite and in [0, 1) for the elliptic propagator.');
  if (!Number.isFinite(el.i) || el.i < 0 || el.i > 180) throw new Error('Inclination must be finite and in [0, 180] degrees.');
  if (![el.raan, el.argp, el.nu].every(Number.isFinite)) {
    throw new Error('RAAN, argument of perigee and true anomaly must be finite degrees.');
  }
}

export function elementsToState(el: Elements) {
  validateElements(el);
  const i = rad(el.i),
    O = rad(el.raan),
    w = rad(el.argp),
    nu = rad(el.nu);
  const p = el.a * (1 - el.e * el.e),
    r = p / (1 + el.e * Math.cos(nu));
  const rp = [r * Math.cos(nu), r * Math.sin(nu), 0];
  const vp = [
    -Math.sqrt(MU / p) * Math.sin(nu),
    Math.sqrt(MU / p) * (el.e + Math.cos(nu)),
    0,
  ];
  const cO = Math.cos(O),
    sO = Math.sin(O),
    ci = Math.cos(i),
    si = Math.sin(i),
    cw = Math.cos(w),
    sw = Math.sin(w);
  const R = [
    [cO * cw - sO * sw * ci, -cO * sw - sO * cw * ci, sO * si],
    [sO * cw + cO * sw * ci, -sO * sw + cO * cw * ci, -cO * si],
    [sw * si, cw * si, ci],
  ];
  return { r: mat(R, rp), v: mat(R, vp) };
}
function solveKepler(M: number, e: number) {
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 30; k++) {
    const f = E - e * Math.sin(E) - M,
      d = f / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}
function trueToE(nu: number, e: number) {
  const t = rad(nu);
  return (
    2 *
    Math.atan2(
      Math.sqrt(1 - e) * Math.sin(t / 2),
      Math.sqrt(1 + e) * Math.cos(t / 2)
    )
  );
}
function EToTrue(E: number, e: number) {
  return (
    2 *
    Math.atan2(
      Math.sqrt(1 + e) * Math.sin(E / 2),
      Math.sqrt(1 - e) * Math.cos(E / 2)
    )
  );
}
export function propagate(el: Elements, dt: number): Elements {
  validateElements(el);
  if (!Number.isFinite(dt)) throw new Error('Elapsed time must be finite seconds.');
  const n = Math.sqrt(MU / el.a ** 3),
    E0 = trueToE(el.nu, el.e),
    M0 = E0 - el.e * Math.sin(E0);
  let M = M0 + n * dt;
  M = ((M + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return { ...el, nu: deg(EToTrue(solveKepler(M, el.e), el.e)) };
}
export function propagateState(el: Elements, dt: number): State {
  const elements = propagate(el, dt),
    s = elementsToState(elements);
  return { ...s, elements };
}

const EARTH_J2 = 1.08262668e-3;

/** First-order secular J2 model; short-period terms and higher zonals are omitted. */
function propagateStateJ2Secular(el: Elements, elapsedSeconds: number): State {
  validateElements(el);
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new Error('Elapsed propagation time must be finite and non-negative.');
  }
  const inclination = rad(el.i);
  const cosine = Math.cos(inclination);
  const n = Math.sqrt(MU / el.a ** 3);
  const p = el.a * (1 - el.e ** 2);
  const factor = 1.5 * EARTH_J2 * n * (EARTH_RADIUS / p) ** 2;
  const nodeRate = -factor * cosine;
  const perigeeRate = 0.5 * factor * (5 * cosine * cosine - 1);
  const meanAnomalyRate = n
    + 0.5 * factor * Math.sqrt(1 - el.e ** 2) * (3 * cosine * cosine - 1);
  const eccentricAnomaly0 = trueToE(el.nu, el.e);
  const meanAnomaly0 = eccentricAnomaly0 - el.e * Math.sin(eccentricAnomaly0);
  const meanAnomaly = ((meanAnomaly0 + meanAnomalyRate * elapsedSeconds) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const adjusted: Elements = {
    ...el,
    raan: el.raan + deg(nodeRate * elapsedSeconds),
    argp: el.argp + deg(perigeeRate * elapsedSeconds),
    nu: deg(EToTrue(solveKepler(meanAnomaly, el.e), el.e)),
  };
  const state = elementsToState(adjusted);
  return { ...state, elements: adjusted };
}

export function propagateStateAtEpoch(
  el: Elements,
  elapsedSeconds: number,
  epoch: Date,
  model: StateModel = 'classicalKeplerian',
): State & { stateVector: CartesianStateVector } {
  if (!(epoch instanceof Date) || !Number.isFinite(epoch.getTime())) {
    throw new Error('Propagation epoch must be a valid Date.');
  }
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new Error('Elapsed propagation time must be finite and non-negative.');
  }
  if (model !== 'classicalKeplerian' && model !== 'j2SecularKeplerian') {
    throw new Error('Keplerian orbit propagation supports only classical or first-order secular J2 models.');
  }
  const state = model === 'j2SecularKeplerian'
    ? propagateStateJ2Secular(el, elapsedSeconds)
    : propagateState(el, elapsedSeconds);
  const contract = model === 'j2SecularKeplerian'
    ? { frame: 'KEPLERIAN_J2_SECULAR_APPROX', timeScale: 'UTC' }
    : { frame: 'KEPLERIAN_ECI_APPROX', timeScale: 'UTC' };
  const stateVector = validateStateVector({
    positionKm: state.r,
    velocityKmS: state.v,
    ...contract,
    epoch: new Date(epoch.getTime() + elapsedSeconds * 1000).toISOString(),
  }, model);
  return { ...state, stateVector };
}
export function orbitalSummary(el: Elements) {
  const s = elementsToState(el),
    rp = el.a * (1 - el.e),
    ra = el.a * (1 + el.e),
    period = 2 * Math.PI * Math.sqrt(el.a ** 3 / MU);
  const h = Math.hypot(
    s.r[1] * s.v[2] - s.r[2] * s.v[1],
    s.r[2] * s.v[0] - s.r[0] * s.v[2],
    s.r[0] * s.v[1] - s.r[1] * s.v[0]
  );
  return {
    rp,
    ra,
    period,
    speed: Math.hypot(...s.v),
    energy: -MU / (2 * el.a),
    e: el.e,
    i: el.i,
    h,
  };
}
function gmstApproximationRad(date: Date) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new Error('Earth-rotation epoch must be a valid Date.');
  }
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const degrees = (280.46061837
    + 360.98564736629 * (jd - 2451545)
    + 0.000387933 * T * T
    - (T * T * T) / 38710000) % 360;
  return rad((degrees + 360) % 360);
}

function validateCartesianVector(vector: number[]) {
  if (!Array.isArray(vector) || vector.length !== 3 || !vector.every(Number.isFinite)) {
    throw new Error('Coordinate vector must contain exactly three finite components.');
  }
}

export function eciToEcef(r: number[], date: Date) {
  validateCartesianVector(r);
  const theta = gmstApproximationRad(date);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [c * r[0] + s * r[1], -s * r[0] + c * r[1], r[2]];
}

/** Inverse of the same GMST-only rotation used by eciToEcef. */
export function ecefToEci(r: number[], date: Date) {
  validateCartesianVector(r);
  const theta = gmstApproximationRad(date);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [c * r[0] - s * r[1], s * r[0] + c * r[1], r[2]];
}
export function ecefToLla(vector: number[]) {
  validateCartesianVector(vector);
  const [x, y, z] = vector;
  const lon = Math.atan2(y, x), p = Math.hypot(x, y);
  if (p < 1e-9) {
    return { lat: z >= 0 ? 90 : -90, lon: 0, alt: Math.abs(z) - EARTH_RADIUS * Math.sqrt(1 - EARTH_E2) };
  }
  let lat = Math.atan2(z, p * (1 - EARTH_E2));
  for (let k = 0; k < 15; k++) {
    const sl = Math.sin(lat), N = EARTH_RADIUS / Math.sqrt(1 - EARTH_E2 * sl * sl);
    const next = Math.atan2(z + EARTH_E2 * N * sl, p);
    if (Math.abs(next - lat) < 1e-13) { lat = next; break; }
    lat = next;
  }
  const sl = Math.sin(lat), N = EARTH_RADIUS / Math.sqrt(1 - EARTH_E2 * sl * sl);
  return { lat: deg(lat), lon: deg(lon), alt: p / Math.cos(lat) - N };
}
export function stateToLla(r: number[], date: Date) {
  const ecef = eciToEcef(r, date);
  return { ecef, lla: ecefToLla(ecef) };
}
/**
 * Sample an orbit against Earth-fixed coordinates using an explicit UTC epoch.
 * The epoch is the instant corresponding to elapsed time t = 0; elapsed times
 * and step are seconds. This routine uses the existing GMST/UTC approximation
 * in eciToEcef and is not an ITRF/EOP-grade transformation.
 */
export function sampleOrbitAtEpoch(el: Elements, duration: number, epoch: Date, step = 30, model: StateModel = 'classicalKeplerian') {
  if (!(epoch instanceof Date) || !Number.isFinite(epoch.getTime())) {
    throw new Error('Ground-track analysis epoch must be a valid Date.');
  }
  if (!Number.isFinite(duration) || duration < 0) {
    throw new Error('Ground-track duration must be finite and non-negative.');
  }
  if (!Number.isFinite(step) || step <= 0) {
    throw new Error('Ground-track sample step must be finite and positive.');
  }
  const requestedSamples = Math.ceil(duration / step) + 1;
  if (!Number.isSafeInteger(requestedSamples) || requestedSamples > 100_000) {
    throw new Error('Ground-track request exceeds the 100,000-sample budget; increase the sample step or reduce duration.');
  }

  const sampleTimes: number[] = [0];
  for (let t = step; t < duration; t += step) sampleTimes.push(t);
  if (duration > 0) sampleTimes.push(duration);

  return sampleTimes.map(t => {
    const state = propagateStateAtEpoch(el, t, epoch, model);
    const sampleEpoch = new Date(state.stateVector.epoch);
    return { t, ...state, ...stateToLla(state.r, sampleEpoch) };
  });
}

/**
 * @deprecated Supply the analysis epoch explicitly with sampleOrbitAtEpoch.
 * Retained temporarily for older callers; new engineering paths must not use
 * this fixed-epoch compatibility wrapper.
 */
export function sampleOrbit(el: Elements, duration: number, step = 30) {
  return sampleOrbitAtEpoch(el, duration, new Date(SIMULATION_EPOCH), step);
}
