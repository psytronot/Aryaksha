import { POINTING_SHARE_OF_VIEW, systemVerification, type Mission, type OrbitDesign, type Payload, type Spacecraft } from './engineering';
import { INPUT_FIELDS, type InputField } from './missionFile';
import { LIFETIME_DEFAULTS, lifetimeBudget } from './missionOperations';
import { EARTH_RADIUS } from './orbit';

/**
 * Calculates the mission many times with inputs that differ a little each time, to show how much the results could
 * move. It covers what is not known about the inputs. It says nothing about errors in the calculations themselves.
 * Method, starting spreads and limits: docs/RESULT_CONFIDENCE.md.
 */

export type Design = { mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign };

/** `percent` is a share of the design value, `amount` is in the input's own unit, `factor` multiplies and divides. */
export type SpreadKind = 'percent' | 'amount' | 'factor';
export type VariedInput = {
  id: string; part: 'payload' | 'spacecraft' | 'orbit' | 'air'; key: string; label: string; unit: string;
  kind: SpreadKind; start: number; min: number; max: number;
};

const varied = (part: 'payload' | 'spacecraft' | 'orbit', key: string, kind: SpreadKind, start: number, min = 0, max = Infinity): VariedInput => {
  const field = (INPUT_FIELDS[part] as InputField[]).find(item => item.key === key)!;
  return { id: `${part}.${key}`, part, key, label: field.label, unit: 'unit' in field ? field.unit : '', kind, start, min, max };
};

/**
 * What varies, and by how much to begin with. The true value is taken to lie within the spread 19 times out of 20.
 * The starting spreads are our own assumptions for an early design. Requirements and design choices, such as the
 * revisit time or the radio's data rate, are not varied.
 */
export const VARIED_INPUTS: VariedInput[] = [
  varied('payload', 'massKg', 'percent', 10), varied('payload', 'powerW', 'percent', 10), varied('payload', 'dataRateMbps', 'percent', 5),
  varied('payload', 'dutyCyclePct', 'percent', 10, 0, 100), varied('payload', 'focalLengthMm', 'percent', 1, 1e-6),
  varied('spacecraft', 'dryMassKg', 'percent', 10), varied('spacecraft', 'propellantKg', 'percent', 2), varied('spacecraft', 'ispS', 'percent', 2),
  varied('spacecraft', 'panelAreaM2', 'percent', 2), varied('spacecraft', 'solarEfficiency', 'percent', 5, 1e-6, 1),
  varied('spacecraft', 'solarDegradationPct', 'amount', 5, 0, 99.9), varied('spacecraft', 'batteryWh', 'percent', 5),
  varied('spacecraft', 'batteryEfficiencyPct', 'amount', 3, 1e-6, 100), varied('spacecraft', 'basePowerW', 'percent', 15),
  varied('spacecraft', 'txPowerW', 'percent', 10), varied('spacecraft', 'txGainDb', 'amount', 1, -Infinity), varied('spacecraft', 'rxGainDb', 'amount', 1, -Infinity),
  varied('spacecraft', 'pointingAccuracyDeg', 'percent', 20), varied('spacecraft', 'thermalAreaM2', 'percent', 5),
  varied('spacecraft', 'absorptivity', 'amount', 0.05, 0, 1), varied('spacecraft', 'emissivity', 'amount', 0.03, 1e-6, 1),
  varied('orbit', 'altitudeKm', 'amount', 10, 120, 50_000), varied('orbit', 'i', 'amount', 0.1, 0, 180),
  varied('orbit', 'raan', 'amount', 5, -Infinity), varied('orbit', 'nu', 'amount', 180, -Infinity),
  { id: 'air.density', part: 'air', key: 'density', label: 'Upper-air density', unit: '', kind: 'factor', start: 1.5, min: 0, max: Infinity }
];

export type Spreads = Record<string, number>;
export const startingSpreads = (): Spreads => Object.fromEntries(VARIED_INPUTS.map(input => [input.id, input.start]));
export const spreadUnit = (input: VariedInput) => input.kind === 'percent' ? '± %' : input.kind === 'factor' ? '× or ÷' : input.unit === '%' ? '± points' : input.unit === 'fraction' ? '±' : `± ${input.unit}`;

/** The design value of an input. Air density is a multiplier, so its design value is 1. */
export const designValue = (design: Design, input: VariedInput) => input.part === 'air' ? 1 : (design[input.part] as Record<string, unknown>)[input.key] as number;

/** The lowest and highest values that 19 of 20 runs stay between. */
export function inputRange(value: number, input: VariedInput, spread: number): [number, number] {
  if (input.kind === 'factor') return [value / spread, value * spread];
  const size = input.kind === 'percent' ? Math.abs(value) * spread / 100 : spread;
  // A design value outside the limits still has to be inside its own range.
  return [Math.max(Math.min(input.min, value), value - size), Math.min(Math.max(input.max, value), value + size)];
}

/** Explains what is wrong with the spreads, or returns null. */
export function spreadError(spreads: Spreads): string | null {
  for (const input of VARIED_INPUTS) {
    const spread = spreads[input.id];
    if (!Number.isFinite(spread)) return `Enter a number for ${input.label}. Use ${input.kind === 'factor' ? 1 : 0} to hold it fixed.`;
    if (input.kind === 'factor' ? spread < 1 || spread > 10 : spread < 0) return input.kind === 'factor' ? `${input.label} must be between 1 and 10.` : `The spread of ${input.label} cannot be negative.`;
    if (input.kind === 'percent' && spread > 100) return `The spread of ${input.label} cannot be more than 100%.`;
  }
  return null;
}

/** Explains why this design cannot be studied, or returns null when it can. */
export function designError({ mission, payload, spacecraft, orbit }: Design): string | null {
  const inputs = systemVerification(mission, payload, spacecraft, orbit).checks.find(check => check.id === 'SYS-INPUT')!;
  return inputs.pass ? null : 'Some design inputs are missing or impossible. Verification marks them as failed. Correct them first.';
}

// ---------------------------------------------------------------- random numbers

/** Mulberry32. Each run has its own seed, so a run gives the same numbers whichever worker does it. */
function random(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = state + 0x6D2B79F5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return (((t ^ t >>> 14) >>> 0) + 0.5) / 4294967296;
  };
}

/** Area under the normal curve up to z. Abramowitz and Stegun 7.1.26, within 1.5e-7. */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const tail = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x) / 2;
  return z < 0 ? tail : 1 - tail;
}

/** The z below which a share p of the normal curve lies. Acklam's approximation, within 1.2e-9 relative. */
export function normalQuantile(p: number): number {
  if (p > 0.5) return -normalQuantile(1 - p);
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(Math.max(p, 1e-300)));
    return (((((-7.784894002430293e-3 * q - 3.223964580411365e-1) * q - 2.400758277161838) * q - 2.549732539343734) * q + 4.374664141464968) * q + 2.938163982698783)
      / ((((7.784695709041462e-3 * q + 3.224671290700398e-1) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1);
  }
  const q = p - 0.5, r = q * q;
  return (((((-3.969683028665376e1 * r + 2.209460984245205e2) * r - 2.759285104469687e2) * r + 1.383577518672690e2) * r - 3.066479806614716e1) * r + 2.506628277459239) * q
    / (((((-5.447609879822406e1 * r + 1.615858368580409e2) * r - 1.556989798598866e2) * r + 6.680131188771972e1) * r - 1.328068155288572e1) * r + 1);
}

/** 95% of a normal curve lies within this many standard deviations. */
const Z95 = 1.959964;

/** One value of an input, for a u between 0 and 1. The normal curve is cut off at the input's physical limits. */
export function sampleInput(value: number, input: VariedInput, spread: number, u: number): number {
  if (input.kind === 'factor') return value * spread ** (normalQuantile(u) / Z95);
  const sigma = (input.kind === 'percent' ? Math.abs(value) * spread / 100 : spread) / Z95;
  if (!(sigma > 0)) return value;
  const min = Math.min(input.min, value), max = Math.max(input.max, value);
  const low = normalCdf((min - value) / sigma), high = normalCdf((max - value) / sigma);
  return Math.min(max, Math.max(min, value + sigma * normalQuantile(low + u * (high - low))));
}

function sampleDesign(design: Design, spreads: Spreads, run: number): { design: Design; airFactor: number } {
  const next = random(run + 1), varied: Design = { ...design, payload: { ...design.payload }, spacecraft: { ...design.spacecraft }, orbit: { ...design.orbit } };
  let airFactor = 1;
  for (const input of VARIED_INPUTS) {
    // Always draw, so that changing one spread leaves every other input as it was.
    const sample = sampleInput(designValue(design, input), input, spreads[input.id], next());
    if (input.part === 'air') airFactor = sample; else (varied[input.part] as Record<string, unknown>)[input.key] = sample;
  }
  varied.orbit.a = EARTH_RADIUS + varied.orbit.altitudeKm;
  return { design: varied, airFactor };
}

// ---------------------------------------------------------------- results

export type Quantity = {
  id: string; name: string; unit: string; digits: number;
  /** Which side of the limit is good. */
  good: 'low' | 'high';
  limit: (design: Design) => number;
};
export type CheckInfo = { id: string; name: string; quantities: Quantity[] };

const above = (id: string, name: string, unit: string, digits: number): Quantity => ({ id, name, unit, digits, good: 'high', limit: () => 0 });

/** Verification's checks, plus the propellant check from Operations & Resources. */
export const CHECKS: CheckInfo[] = [
  { id: 'SYS-MASS', name: 'Spacecraft mass limit', quantities: [{ id: 'mass', name: 'Mass at launch', unit: 'kg', digits: 1, good: 'low', limit: d => d.mission.maxMassKg }] },
  { id: 'MIS-REV', name: 'Target revisit', quantities: [{ id: 'revisit', name: 'Longest gap between passes', unit: 'days', digits: 2, good: 'low', limit: d => d.mission.revisitDays }] },
  { id: 'PAY-GSD', name: 'Payload GSD', quantities: [{ id: 'gsd', name: 'Ground size of one pixel', unit: 'm', digits: 2, good: 'low', limit: d => d.payload.resolutionM }] },
  { id: 'ADCS-POINT', name: 'Pointing error against field of view', quantities: [{ id: 'pointing', name: 'Pointing error', unit: 'deg', digits: 3, good: 'low', limit: d => POINTING_SHARE_OF_VIEW * d.payload.fovDeg }] },
  { id: 'EPS-MARGIN', name: 'Power and battery', quantities: [above('power', 'Average power margin', 'W', 1), above('battery', 'Battery margin in eclipse', 'Wh', 1)] },
  { id: 'THM-HOT', name: 'Thermal hot-case margin', quantities: [above('hot', 'Margin below 70 °C', '°C', 1)] },
  { id: 'THM-COLD', name: 'Thermal cold-case margin', quantities: [above('cold', 'Margin above −40 °C', '°C', 1)] },
  { id: 'COMMS-LINK', name: 'Communications/data capacity', quantities: [above('data', 'Daily downlink margin', 'GB/day', 2), above('link', 'Radio link margin', 'dB', 1), above('storage', 'Storage left after one day', 'GB', 1)] },
  { id: 'PROP-DV', name: 'Available propulsion ΔV', quantities: [above('dv', 'ΔV left after a 100 km raise', 'm/s', 0)] },
  { id: 'OPS-PROPELLANT', name: 'Propellant lasts the mission', quantities: [{ id: 'years', name: 'Propellant lasts', unit: 'years', digits: 1, good: 'high', limit: d => d.mission.lifetimeYears }] }
];
export const QUANTITIES = CHECKS.flatMap(check => check.quantities);

/** Values follow QUANTITIES and passes follow CHECKS. Plain data, because workers send it back to the page. */
export type Outcome = { values: number[]; passes: boolean[]; validInputs: boolean };
/** Beyond this many years the propellant is as good as endless. */
export const LONG_YEARS = 100;

export function evaluate({ mission, payload, spacecraft, orbit }: Design, airFactor = 1): Outcome {
  const result = systemVerification(mission, payload, spacecraft, orbit), { geometry, power, thermal, comms } = result;
  const budget = lifetimeBudget(mission, payload, spacecraft, orbit, LIFETIME_DEFAULTS, undefined, airFactor);
  const passed = (id: string) => result.checks.find(check => check.id === id)!.pass;
  const values: Record<string, number> = {
    mass: result.massKg,
    // With fewer than two passes in the two days searched, the gap is only known to be longer than that.
    revisit: geometry.revisitStatus === 'UNKNOWN_TARGET' ? NaN : geometry.revisitStatus === 'MEASURED' ? geometry.revisitDays : Infinity,
    gsd: result.performance.gsdM, pointing: spacecraft.pointingAccuracyDeg,
    power: power.marginW, battery: power.batteryMarginWh, hot: thermal.hotMarginC, cold: thermal.coldMarginC,
    data: comms.dataMarginGbPerDay, link: comms.marginDb, storage: spacecraft.dataStorageGb - comms.generatedGbPerDay,
    dv: result.propulsion.deltaVms - result.maneuver.totalDvMs, years: budget.supportedYears > LONG_YEARS ? Infinity : budget.supportedYears
  };
  return {
    values: QUANTITIES.map(quantity => values[quantity.id]),
    passes: CHECKS.map(check => check.id === 'OPS-PROPELLANT' ? budget.marginMs >= 0 : passed(check.id)),
    validInputs: passed('SYS-INPUT')
  };
}

export type StudyRequest = { design: Design; spreads: Spreads; first: number; count: number };
export const evaluateRun = (request: StudyRequest, run: number): Outcome => {
  const { design, airFactor } = sampleDesign(request.design, request.spreads, run);
  return evaluate(design, airFactor);
};

export type QuantitySummary = { quantity: Quantity; design: number; limit: number; low: number; high: number };
export type CheckSummary = { info: CheckInfo; designPasses: boolean; passed: number; quantities: QuantitySummary[] };
export type Study = { runs: number; allPassed: number; impossible: number; checks: CheckSummary[] };

/** The middle 95% of the runs, as two of the values that came up. NaN when any run has no value. */
export function likelyRange(values: number[]): [number, number] {
  if (values.some(Number.isNaN)) return [NaN, NaN];
  const sorted = [...values].sort((a, b) => a < b ? -1 : a > b ? 1 : 0), cut = Math.floor(sorted.length * 0.025);
  return [sorted[cut], sorted[sorted.length - 1 - cut]];
}

export function summarise(design: Design, outcomes: Outcome[]): Study {
  const own = evaluate(design);
  return {
    runs: outcomes.length,
    allPassed: outcomes.filter(outcome => outcome.validInputs && outcome.passes.every(Boolean)).length,
    impossible: outcomes.filter(outcome => !outcome.validInputs).length,
    checks: CHECKS.map((info, c) => ({
      info, designPasses: own.passes[c], passed: outcomes.filter(outcome => outcome.passes[c]).length,
      quantities: info.quantities.map(quantity => {
        const q = QUANTITIES.indexOf(quantity), [low, high] = likelyRange(outcomes.map(outcome => outcome.values[q]));
        return { quantity, design: own.values[q], limit: quantity.limit(design), low, high };
      })
    }))
  };
}

/** A chance in words. A finite number of runs cannot show that something never or always happens. */
export function chanceText(passed: number, runs: number): string {
  // With no failure in n runs, the chance of one is under 3/n (95% confidence).
  const edge = Math.max(1, Math.ceil(300 / runs)), percent = Math.round(passed / runs * 100);
  if (percent < edge) return `Under ${edge}%`;
  if (percent > 100 - edge) return `Over ${100 - edge}%`;
  return `${percent}%`;
}
