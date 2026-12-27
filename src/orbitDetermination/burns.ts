import type { DynamicsConfig, Vec3 } from '../orbitalLabDynamics';

/** A short engine burn, treated as an instant change of velocity: m/s away from Earth, along the motion and across the orbit. */
export type Burn = { timeMs: number; deltaVMS: Vec3;
  /** Seconds after timeMs that it really happened. Used while the time itself is being estimated, so timeMs still names the burn. */
  delayS?: number };
export const burnMs = (burn: Burn) => burn.timeMs + (burn.delayS ?? 0) * 1000;
/** Forces that act all the time, plus burns at fixed times. */
export type Motion = DynamicsConfig & { burns?: Burn[] };

export const MAX_BURNS = 5, MAX_BURN_MS = 500;

/** Burns passed when moving between two times, in the order they are met. One at the later time counts and one at the earlier time does not. */
export const burnsBetween = (burns: Burn[], fromMs: number, toMs: number): Burn[] => {
  const low = Math.min(fromMs, toMs), high = Math.max(fromMs, toMs);
  return burns.filter(b => burnMs(b) > low && burnMs(b) <= high).sort((a, b) => (toMs >= fromMs ? burnMs(a) - burnMs(b) : burnMs(b) - burnMs(a)));
};

/** One burn per line: UTC time, then optionally the change of velocity in m/s, radial, along and across. */
export function parseBurns(text: string): Burn[] {
  const burns = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map((line, i): Burn => {
    const [time, ...parts] = line.split(',').map(part => part.trim());
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(time) || !Number.isFinite(Date.parse(time))) throw new Error(`Manoeuvre ${i + 1}: the time must be UTC, such as 2026-01-01T06:00:00Z.`);
    const values = parts.map(part => (part === '' ? NaN : Number(part)));
    if (values.length !== 0 && (values.length !== 3 || !values.every(Number.isFinite))) throw new Error(`Manoeuvre ${i + 1}: after the time, enter three speeds in m/s (radial, along, across), or nothing.`);
    if (Math.hypot(...values) > MAX_BURN_MS) throw new Error(`Manoeuvre ${i + 1}: the change of speed must be at most ${MAX_BURN_MS} m/s.`);
    return { timeMs: Date.parse(time), deltaVMS: values.length ? values as Vec3 : [0, 0, 0] };
  });
  if (burns.length > MAX_BURNS) throw new Error(`Enter at most ${MAX_BURNS} manoeuvres.`);
  if (new Set(burns.map(b => b.timeMs)).size < burns.length) throw new Error('Two manoeuvres have the same time. Combine them into one.');
  return burns.sort((a, b) => a.timeMs - b.timeMs);
}
