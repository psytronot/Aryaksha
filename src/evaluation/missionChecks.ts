import { communicationsAnalysis, powerAnalysis, type Mission, type OrbitDesign, type Payload, type Spacecraft } from '../engineering';
import { solarEciDirection } from '../daynight';
import { elementsToState, propagateState, SIMULATION_EPOCH } from '../orbit';
import { compareTwoBodyPerturbed, inCylindricalEclipse, type Vec3 } from '../orbitalLabDynamics';
import { contactWindows, type Station } from './accessSampling';

/** The simplified models the design pages use, set beside a more detailed calculation of the user's own mission. */
export type MissionCheck = { id: string; title: string; simple: string; detailed: string; meaning: string };

/** The same reference stations that communicationsAnalysis picks from the launch site. */
const STATIONS: Record<string, Station> = {
  Sriharikota: { lat: 13.72, lon: 80.23 }, Bengaluru: { lat: 12.97, lon: 77.59 }, Chennai: { lat: 13.08, lon: 80.27 },
  Mumbai: { lat: 19.08, lon: 72.88 }, 'India reference station': { lat: 22.5, lon: 78.96 }
};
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

  const link = communicationsAnalysis(mission, payload, spacecraft, orbit);
  const windows = contactWindows(orbit, STATIONS[link.groundStation], link.referenceElevationDeg, 3 * DAY, 10);
  const contactPerDay = windows.reduce((sum, window) => sum + window.end - window.start, 0) / 60 / 3;
  const simpleContact = link.referenceContactMinutes * link.contactsPerDay;

  return [
    {
      id: 'orbit', title: 'Where the satellite is after 24 hours',
      simple: 'Two-body orbit: no drift', detailed: `${km(dayDrift)} away once Earth’s bulge (J2) is included`,
      meaning: `The gap is already ${km(orbitDrift)} after one orbit. Use the Simulation for shape and timing, and Advanced Orbital Dynamics when position matters.`
    },
    {
      id: 'eclipse', title: 'Time in shadow each orbit',
      simple: `${power.eclipseMin.toFixed(1)} min, assuming the longest possible eclipse`,
      detailed: `${eclipseMin.toFixed(1)} min on 1 January 2026 for this orbit plane`,
      meaning: 'The power budget sizes the battery for the worst case, so a shorter real eclipse is extra margin.'
    },
    {
      id: 'contact', title: `Contact with ${link.groundStation} each day`,
      simple: `${simpleContact.toFixed(1)} min, from ${link.contactsPerDay} full overhead ${link.contactsPerDay === 1 ? 'pass' : 'passes'}`,
      detailed: `${contactPerDay.toFixed(1)} min, from ${(windows.length / 3).toFixed(1)} passes a day found over 3 days`,
      meaning: simpleContact > contactPerDay * 1.2
        ? `The daily downlink capacity in Engineering Analysis is optimistic for this orbit. With the detailed contact time it would be ${(link.capacityGb * contactPerDay / simpleContact).toFixed(2)} GB instead of ${link.capacityGb.toFixed(2)} GB.`
        : simpleContact < contactPerDay / 1.2
          ? 'The daily downlink capacity in Engineering Analysis is pessimistic for this orbit.'
          : 'The daily downlink capacity in Engineering Analysis is a fair estimate for this orbit.'
    }
  ];
}
