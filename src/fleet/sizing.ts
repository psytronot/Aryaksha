import { targetCoverage, type GroundPoint, type PointCoverage, type Sensor } from './coverage';
import type { WalkerDesign } from './walker';

export type SizingOption = { design: WalkerDesign; coverage: PointCoverage; meets: boolean };
export type SizingResult = { options: SizingOption[]; best: SizingOption | null };

export const SIZES = [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 15, 16, 18, 20, 24, 28, 30, 32, 36, 40, 45, 48, 54, 60];

/** Even splits into planes, fewest planes first, with a spread of phasings for each. */
export function patternsFor(total: number): { planes: number; phasing: number }[] {
  const out: { planes: number; phasing: number }[] = [];
  for (let planes = 1; planes <= Math.min(total, 12); planes++) {
    if (total % planes) continue;
    const phasings = planes < 4 ? Array.from({ length: planes }, (_, f) => f) : [0, 1, Math.floor(planes / 2), planes - 1];
    for (const phasing of new Set(phasings)) out.push({ planes, phasing });
  }
  return out;
}

/**
 * Tries larger and larger constellations at one altitude and inclination until one meets the longest-gap
 * requirement. The best pattern of each size is kept so the trade can be shown.
 */
export function* sizeSearch(base: Pick<WalkerDesign, 'kind' | 'inclinationDeg' | 'altitudeKm'>, sensor: Sensor, target: GroundPoint, durationS: number, requiredGapS: number): Generator<number, SizingResult> {
  const options: SizingOption[] = [];
  let slice = Date.now();
  for (let index = 0; index < SIZES.length; index++) {
    let best: SizingOption | null = null;
    for (const pattern of patternsFor(SIZES[index])) {
      const design: WalkerDesign = { ...base, ...pattern, total: SIZES[index] };
      const coverage = targetCoverage(design, sensor, target, durationS, best ? best.coverage.longestGapS : Infinity);
      if (!best || coverage.longestGapS < best.coverage.longestGapS) best = { design, coverage, meets: coverage.longestGapS <= requiredGapS };
      if (Date.now() - slice > 30) { yield index / SIZES.length; slice = Date.now(); }
      if (best.meets) break;
    }
    options.push(best!);
    if (best!.meets) return { options, best };
  }
  return { options, best: null };
}
