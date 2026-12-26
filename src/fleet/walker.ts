import { EARTH_RADIUS, MU } from '../orbit';
import { EARTH_J2 } from '../orbitalLabDynamics';

const RAD = Math.PI / 180;
const TWO_PI = 2 * Math.PI;

/** Links that dip below this height are treated as blocked by the atmosphere. */
export const LINK_CLEARANCE_KM = 80;
export const MAX_SATELLITES = 200;

export type WalkerKind = 'delta' | 'star';
export type WalkerDesign = {
  kind: WalkerKind;
  total: number;
  planes: number;
  phasing: number;
  inclinationDeg: number;
  altitudeKm: number;
};
export type Slot = { id: string; plane: number; slot: number; raanRad: number; argLatRad: number };

export function walkerError(design: WalkerDesign): string | null {
  const { total, planes, phasing, inclinationDeg, altitudeKm } = design;
  if (!Number.isInteger(total) || total < 1 || total > MAX_SATELLITES) return `Satellites must be a whole number from 1 to ${MAX_SATELLITES}.`;
  if (!Number.isInteger(planes) || planes < 1 || planes > total) return 'Orbital planes must be a whole number from 1 up to the number of satellites.';
  if (total % planes) return `${total} satellites cannot be shared equally between ${planes} planes.`;
  if (!Number.isInteger(phasing) || phasing < 0 || phasing >= planes) return `Phasing must be a whole number from 0 to ${planes - 1}.`;
  if (!Number.isFinite(inclinationDeg) || inclinationDeg < 0 || inclinationDeg > 180) return 'Inclination must be between 0 and 180 degrees.';
  if (!Number.isFinite(altitudeKm) || altitudeKm < 160 || altitudeKm > 36000) return 'Altitude must be between 160 and 36,000 km.';
  return null;
}

/** Walker pattern i:T/P/F. Delta spreads the planes over 360 degrees and star over 180. */
export function walkerSlots(design: WalkerDesign): Slot[] {
  const perPlane = design.total / design.planes;
  const spread = design.kind === 'star' ? Math.PI : TWO_PI;
  const slots: Slot[] = [];
  for (let plane = 0; plane < design.planes; plane++) {
    for (let slot = 0; slot < perPlane; slot++) {
      slots.push({
        id: `P${plane + 1}-S${slot + 1}`,
        plane,
        slot,
        raanRad: plane * spread / design.planes,
        argLatRad: (slot * TWO_PI / perPlane + plane * design.phasing * TWO_PI / design.total) % TWO_PI
      });
    }
  }
  return slots;
}

/** Mean rates of an orbit under Earth's gravity with secular J2 terms, in rad/s. */
export function secularRates(semiMajorKm: number, inclinationRad: number, eccentricity = 0) {
  const n = Math.sqrt(MU / semiMajorKm ** 3);
  const eta2 = 1 - eccentricity ** 2;
  const k = 1.5 * EARTH_J2 * (EARTH_RADIUS / (semiMajorKm * eta2)) ** 2 * n;
  const sin2 = Math.sin(inclinationRad) ** 2;
  return {
    meanMotion: n,
    raan: -k * Math.cos(inclinationRad),
    argPerigee: k * (2 - 2.5 * sin2),
    /** Rate of argument of perigee plus mean anomaly. */
    argLat: n + k * (2 - 2.5 * sin2) + k * Math.sqrt(eta2) * (1 - 1.5 * sin2)
  };
}

const unit = (raan: number, inclination: number, u: number): [number, number, number] => {
  const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(raan), sO = Math.sin(raan), ci = Math.cos(inclination);
  return [cO * cu - sO * su * ci, sO * cu + cO * su * ci, su * Math.sin(inclination)];
};

/**
 * Smallest and largest angle between two satellites on circular orbits of equal size and speed.
 * Closed form: with plane angle g and in-plane offset D, cos(angle) swings by sin²(g/2) around cos²(g/2)·cos(D).
 */
export function angularSeparation(a: Slot, b: Slot, inclinationRad: number): { minRad: number; maxRad: number } {
  const [p1, q1, p2, q2] = [
    unit(a.raanRad, inclinationRad, a.argLatRad), unit(a.raanRad, inclinationRad, a.argLatRad + Math.PI / 2),
    unit(b.raanRad, inclinationRad, b.argLatRad), unit(b.raanRad, inclinationRad, b.argLatRad + Math.PI / 2)
  ];
  const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  // Position k is p·cos(t) + q·sin(t), so the dot product is a constant plus one sinusoid at twice the orbit rate.
  const pp = dot(p1, p2), qq = dot(q1, q2), pq = dot(p1, q2), qp = dot(q1, p2);
  const mean = (pp + qq) / 2, swing = Math.hypot((pp - qq) / 2, (pq + qp) / 2);
  const angle = (cosine: number) => Math.acos(Math.max(-1, Math.min(1, cosine)));
  return { minRad: angle(mean + swing), maxRad: angle(mean - swing) };
}

export type PatternGeometry = {
  periodMinutes: number;
  nodeDriftDegPerDay: number;
  closest: { km: number; a: string; b: string } | null;
  inPlaneLink: { km: number; clear: boolean } | null;
  crossPlaneLink: { km: number; clear: boolean } | null;
  /** Links hold all the time and join every plane into one network. */
  connected: boolean;
};

export function patternGeometry(design: WalkerDesign): PatternGeometry {
  const slots = walkerSlots(design), a = EARTH_RADIUS + design.altitudeKm, i = design.inclinationDeg * RAD;
  const rates = secularRates(a, i), perPlane = design.total / design.planes;
  const chord = (angle: number) => 2 * a * Math.sin(angle / 2);
  const isClear = (angle: number) => a * Math.cos(angle / 2) >= EARTH_RADIUS + LINK_CLEARANCE_KM;

  let closest: PatternGeometry['closest'] = null;
  for (let x = 0; x < slots.length; x++) for (let y = x + 1; y < slots.length; y++) {
    const km = chord(angularSeparation(slots[x], slots[y], i).minRad);
    if (!closest || km < closest.km - 1e-6) closest = { km, a: slots[x].id, b: slots[y].id };
  }

  const inAngle = TWO_PI / perPlane;
  const inPlaneLink = perPlane > 1 ? { km: chord(inAngle), clear: isClear(inAngle) } : null;

  // Best permanent partner in the next plane, for the worst-placed satellite.
  // A star pattern has a seam where the last and first planes run in opposite directions; no link is assumed there.
  let worst = 0;
  const joins = design.planes < 2 ? 0 : design.kind === 'star' || design.planes === 2 ? design.planes - 1 : design.planes;
  for (let plane = 0; plane < joins; plane++) {
    const next = (plane + 1) % design.planes;
    for (let s = 0; s < perPlane; s++) {
      let best = Math.PI;
      for (let t = 0; t < perPlane; t++) {
        best = Math.min(best, angularSeparation(slots[plane * perPlane + s], slots[next * perPlane + t], i).maxRad);
      }
      worst = Math.max(worst, best);
    }
  }
  const crossPlaneLink = joins ? { km: chord(worst), clear: isClear(worst) } : null;
  return {
    periodMinutes: TWO_PI / rates.argLat / 60,
    nodeDriftDegPerDay: rates.raan / RAD * 86400,
    closest,
    inPlaneLink,
    crossPlaneLink,
    connected: design.total > 1 && (inPlaneLink?.clear ?? true) && (crossPlaneLink?.clear ?? true)
  };
}
