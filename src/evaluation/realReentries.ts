import { EARTH_RADIUS } from '../orbit';
import type { DecayInput } from '../reentry';

/**
 * Two satellites that really fell, with nobody steering them. Sources, and what had to be assumed: docs/REENTRY.md.
 * Nothing in the method was adjusted to fit them.
 */
type RealReentry = { id: string; name: string; setup: string; source: string; input: DecayInput; reentry: Date };

export const ERS2: RealReentry = {
  id: 'REE-ERS2', name: 'ESA’s ERS-2', setup: 'From 573 km when it was switched off on 5 September 2011. Body size assumed',
  source: 'ESA, ERS-2 re-entry, 21 February 2024',
  // Solar array 11.7 × 2.4 m and radar antenna 10 × 1 m, half of each on average, plus a 2 × 2 × 3 m body (assumed).
  input: { a: EARTH_RADIUS + 573, e: 0.001, i: 98.5, start: new Date('2011-09-05T00:00:00Z'), massKg: 2294, areaM2: 11.7 * 2.4 / 2 + 10 / 2 + (2 * 2 + 2 * 3 + 2 * 3) / 2 },
  reentry: new Date('2024-02-21T17:17:00Z')
};

const CYLINDER = { diameterM: 1.1, lengthM: 2.16 };
export const RHESSI: RealReentry = {
  id: 'REE-RHESSI', name: 'NASA’s RHESSI', setup: 'From its launch orbit of 579 × 607 km on 5 February 2002. It had no thrusters. Panel area assumed',
  source: 'NASA, RHESSI re-entry, 20 April 2023',
  // A quarter of the cylinder's surface, plus half of 2.3 m² of panels: the area that gives its 534 W with this app's own power model.
  input: { a: EARTH_RADIUS + (579 + 607) / 2, e: (607 - 579) / 2 / (EARTH_RADIUS + 593), i: 38.04, start: new Date('2002-02-05T00:00:00Z'), massKg: 293,
    areaM2: (Math.PI * CYLINDER.diameterM * CYLINDER.lengthM + Math.PI * CYLINDER.diameterM ** 2 / 2) / 4 + 2.3 / 2 },
  reentry: new Date('2023-04-20T00:21:00Z')
};
