/** What every real-mission comparison shares: the same limits and the same verdicts, whichever satellite it is. */
export const MATCH_LIMIT = 0.05, CLOSE_LIMIT = 0.2;
export type Verdict = 'MATCHES' | 'CLOSE' | 'MISSES';
export type Comparison<S extends string = string> = {
  id: string; group: string; quantity: string; unit: string; published: number; app: number;
  /** (app − published) / published */
  difference: number; verdict: Verdict; meaning: string; sources: S[];
  /** Decimals to show. Left out, it depends on the size of the number. */
  digits?: number;
};

export function compareRow<S extends string>(id: string, group: string, quantity: string, unit: string, published: number, app: number, meaning: string, sources: S[], digits?: number): Comparison<S> {
  const difference = (app - published) / Math.abs(published), size = Math.abs(difference);
  return { id, group, quantity, unit, published, app, difference: published < 0 ? -difference : difference, verdict: size <= MATCH_LIMIT ? 'MATCHES' : size <= CLOSE_LIMIT ? 'CLOSE' : 'MISSES', meaning, sources, digits };
}
