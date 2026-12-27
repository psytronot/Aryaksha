import { powerAnalysis, type Mission, type OrbitDesign, type Payload, type Spacecraft } from '../engineering';
import { solarEciDirection } from '../daynight';
import { elementsToState, propagateState, SIMULATION_EPOCH } from '../orbit';
import { compareTwoBodyPerturbed, inCylindricalEclipse, type Vec3 } from '../orbitalLabDynamics';

/** The simplified models the design pages use, set beside a more detailed calculation of the user's own mission. */
export type MissionCheck = { id: string; title: string; simple: string; detailed: string; meaning: string };

const DAY = 86400;
const km = (value: number) => `${value >= 100 ? Math.round(value).toLocaleString('en-US') : value.toFixed(1)} km`;

export function missionChecks(mission: Mission, payload: Payload, spacecraft: Spacecraft, orbit: OrbitDesign): MissionCheck[] {
  const state = elementsToState(orbit);
  const initial = { positionKm: state.r as Vec3, velocityKmS: state.v as Vec3 };
  const power = powerAnalysis(mission, payload, spacecraft, orbit);
  const orbitDrift = compareTwoBodyPerturbed(initial, power.periodMin * 60, { j2: true }).positionDifferenceKm;
  const dayDrift = compareTwoBodyPerturbed(initial, DAY, { j2: true }).positionDifferenceKm;

  const direction = solarEciDirection(new Date(SIMULATION_EPOCH));
  const sun: Vec3 = [direction.x * 149597870.7, direction.y * 149597870.7, direction.z * 149597870.7];
  const points = 3600;
  let dark = 0;
  for (let k = 0; k < points; k++) {
    if (inCylindricalEclipse(propagateState(orbit, power.periodMin * 60 * k / points).r, sun)) dark++;
  }
  const eclipseMin = power.periodMin * dark / points;

  return [
    {
      id: 'orbit', title: 'Where the satellite is after 24 hours',
      simple: 'Two-body orbit: no drift', detailed: `${km(dayDrift)} away once Earth’s bulge (J2) is included`,
      meaning: `The gap is already ${km(orbitDrift)} after one orbit. The Simulation and the pass times include the steady part of this. Advanced Orbital Dynamics also shows the wobble within each orbit.`
    },
    {
      id: 'eclipse', title: 'Time in shadow each orbit',
      simple: `${power.eclipseMin.toFixed(1)} min, assuming the longest possible eclipse`,
      detailed: `${eclipseMin.toFixed(1)} min on 1 January 2026 for this orbit plane`,
      meaning: 'The power budget sizes the battery for the worst case, so a shorter real eclipse is extra margin.'
    }
  ];
}
