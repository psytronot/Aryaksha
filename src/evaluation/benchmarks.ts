import {
  adcsAnalysis, communicationsAnalysis, footprintCentralAngleDeg, G0, maneuverDeltaV, missionGeometry,
  orbitFromAltitude, powerAnalysis, propulsionAnalysis, SIGMA, thermalAnalysis,
  type Mission, type Payload, type Spacecraft
} from '../engineering';
import { greenwichMeanSiderealAngle, solarEciDirection, solarSubpoint } from '../daynight';
import { eciToEcef, ecefToLla, elementsToState, MU, EARTH_RADIUS, propagateState, SIMULATION_EPOCH } from '../orbit';
import {
  activityIndex, atmosphericDensity, EARTH_J2, inCylindricalEclipse, j2Acceleration, propagatePerturbed, type Vec3
} from '../orbitalLabDynamics';
import { parseTle, propagateSgp4 } from '../tracking';
import { contactWindows, countAccessPasses, type Station } from './accessSampling';
import { raanForAscendingHour, sunSynchronous } from '../missionOperations';
import { driftedState, elevationDeg, findWindows, opsDate, siteOnEllipsoid } from '../access';
import { decay } from '../reentry';
import { ERS2, RHESSI } from './realReentries';
import { secularRates } from '../fleet/walker';
import type { Benchmark, BenchmarkResult } from './types';

const RAD = Math.PI / 180;
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]
];
const length = (v: number[]) => Math.hypot(...v);
const specificEnergy = (r: number[], v: number[]) => length(v) ** 2 / 2 - MU / length(r);

// The worked examples were checked against published copies. See docs/REFERENCE_VALUES.md.
const VALLADO = 'Vallado, Fundamentals of Astrodynamics and Applications';

/** A fixed reference design, so results do not move when the user edits their mission. */
export const REFERENCE_MISSION: Mission = {
  name: 'Reference', type: 'Earth Observation', target: 'India', revisitDays: 2, lifetimeYears: 2,
  minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India'
};
export const REFERENCE_PAYLOAD: Payload = {
  name: 'Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25, fovDeg: 12, resolutionM: 5, dutyCyclePct: 20,
  focalLengthMm: 550, detectorPitchUm: 5
};
export const REFERENCE_SPACECRAFT: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25,
  batteryWh: 80, basePowerW: 12, txPowerW: 5, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0,
  downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2, inertiaX: 0.08, inertiaY: 0.09,
  inertiaZ: 0.1, pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7,
  emissivity: 0.85, batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: 28, dragAreaM2: 0,
  thermalHotFactor: 1.25, thermalColdFactor: 0.9
};
const referenceOrbit = () => orbitFromAltitude(550, 97.6);
export const SRIHARIKOTA: Station = { lat: 13.72, lon: 80.23 };

const TLE_00005 = [
  '1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753',
  '2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667'
] as const;
/** AIAA 2006-6753 times are minutes after the TLE epoch. A Date only keeps milliseconds, about 8 m of travel. */
function sgp4PositionAt(minutes: number) {
  const tracking = parseTle('00005', TLE_00005[0], TLE_00005[1]);
  return propagateSgp4(tracking, new Date(tracking.epoch.getTime() + minutes * 60000)).r;
}

const circularState = (radiusKm: number, inclinationDeg: number) => {
  const speed = Math.sqrt(MU / radiusKm);
  return {
    positionKm: [radiusKm, 0, 0] as Vec3,
    velocityKmS: [0, speed * Math.cos(inclinationDeg * RAD), speed * Math.sin(inclinationDeg * RAD)] as Vec3
  };
};

function j2Potential(p: number[]) {
  const r = length(p);
  return MU / r * EARTH_J2 * (EARTH_RADIUS / r) ** 2 * (1.5 * (p[2] / r) ** 2 - 0.5);
}

function densityBenchmark(altitudeKm: number, reference: number): Benchmark {
  return {
    id: `ATM-${altitudeKm}`, model: 'atmosphere', quantity: `Air density at ${altitudeKm} km`,
    setup: 'Standard density table against a world and season average at moderate solar activity (F10.7 = 140)',
    evidence: 'CROSS-CHECK', source: 'NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py)', unit: 'kg/m³',
    tolerance: { kind: 'relative', value: 0.25 },
    ifOutside: 'Drag is wrong by about the same fraction at this altitude.',
    compute: () => ({ reference: [reference], model: [atmosphericDensity(altitudeKm)] })
  };
}

function activityBenchmark(name: string, f107: number, ap: number, reference: number): Benchmark {
  return {
    ...densityBenchmark(500, reference), id: `ATM-500-${name}`, quantity: `Air density at 500 km, ${name.toLowerCase()} Sun`,
    setup: `Density table scaled for solar activity against a world and season average at F10.7 = ${f107}, Ap = ${ap}`,
    compute: () => ({ reference: [reference], model: [atmosphericDensity(500, activityIndex({ f107, f107Average: f107, ap }))] })
  };
}

export const benchmarks: Benchmark[] = [
  {
    id: 'ORB-STATE', model: 'two-body', quantity: 'Position from orbital elements',
    setup: 'p 11,067.79 km, e 0.83285, i 87.87°, RAAN 227.89°, ω 53.38°, ν 92.335°',
    evidence: 'PUBLISHED', source: `${VALLADO}, Example 2-6`, unit: 'km', tolerance: { kind: 'relative', value: 1e-5 },
    ifOutside: 'Every orbit view starts from this conversion, so none of them could be trusted.',
    compute: () => ({
      reference: [6525.344, 6861.535, 6449.125],
      model: elementsToState({ a: 11067.79 / (1 - 0.83285 ** 2), e: 0.83285, i: 87.87, raan: 227.89, argp: 53.38, nu: 92.335 }).r
    })
  },
  {
    id: 'ORB-PERIOD', model: 'two-body', quantity: 'Position after one full period',
    setup: '26,600 km orbit, e 0.74, i 63.4°. After one period it must be back where it started',
    evidence: 'EXACT', source: 'Periodicity of Kepler orbits', unit: 'km', tolerance: { kind: 'absolute', value: 0.001 },
    ifOutside: 'Kepler’s equation is not converging for eccentric orbits.',
    compute: () => {
      const orbit = { a: 26600, e: 0.74, i: 63.4, raan: 40, argp: 270, nu: 25 };
      return {
        reference: elementsToState(orbit).r,
        model: propagateState(orbit, 2 * Math.PI * Math.sqrt(orbit.a ** 3 / MU)).r
      };
    }
  },
  {
    id: 'FRM-GMST', model: 'frames', quantity: 'Earth rotation angle (GMST)', setup: '20 August 1992, 12:14 UT1',
    evidence: 'PUBLISHED', source: `${VALLADO}, Example 3-5`, unit: '°', tolerance: { kind: 'absolute', value: 0.001 },
    ifOutside: 'Ground tracks would be shifted east or west by this angle.',
    compute: () => ({
      reference: [152.57878781],
      model: [greenwichMeanSiderealAngle(new Date('1992-08-20T12:14:00Z')) / RAD]
    })
  },
  {
    id: 'FRM-WGS84', model: 'frames', quantity: 'Latitude, longitude from Earth-fixed position',
    setup: 'Earth-fixed position 6524.834, 6862.875, 6448.296 km',
    evidence: 'PUBLISHED', source: `${VALLADO}, Example 3-3`, unit: '°', tolerance: { kind: 'absolute', value: 0.0001 },
    ifOutside: 'Map positions and target access would be displaced.',
    compute: () => {
      const { lat, lon } = ecefToLla([6524.834, 6862.875, 6448.296]);
      return { reference: [34.352496, 46.4464], model: [lat, lon] };
    }
  },
  {
    id: 'NUM-KEPLER', model: 'numerical', quantity: 'Position after 40 minutes, central gravity only',
    setup: 'Start 1131.340, −2282.343, 6672.423 km', evidence: 'PUBLISHED', source: `${VALLADO}, Example 2-4`,
    unit: 'km', tolerance: { kind: 'relative', value: 1e-5 },
    ifOutside: 'The integrator itself is wrong, before any perturbation is added.',
    compute: () => ({
      reference: [-4219.7527, 4363.0292, -3958.7666],
      model: propagatePerturbed({
        positionKm: [1131.34, -2282.343, 6672.423], velocityKmS: [-5.64305, 4.30333, 2.42879]
      }, 2400).finalState.positionKm
    })
  },
  {
    id: 'NUM-ENERGY', model: 'numerical', quantity: 'Orbital energy after 24 hours',
    setup: '7,000 km circular orbit, central gravity only. Energy must not change',
    evidence: 'EXACT', source: 'Conservation of energy', unit: 'km²/s²', tolerance: { kind: 'relative', value: 1e-6 },
    ifOutside: 'The integrator adds or removes energy, so long runs would drift.',
    compute: () => {
      const start = circularState(7000, 51.6);
      const end = propagatePerturbed(start, 86400).finalState;
      return {
        reference: [specificEnergy(start.positionKm, start.velocityKmS)],
        model: [specificEnergy(end.positionKm, end.velocityKmS)]
      };
    }
  },
  {
    id: 'NUM-J2-FORCE', model: 'numerical', quantity: 'J2 acceleration',
    setup: 'At 4000, −3500, 4800 km, compared with the slope of the J2 potential',
    evidence: 'EXACT', source: 'Numerical gradient of the J2 potential', unit: 'km/s²',
    tolerance: { kind: 'relative', value: 1e-5 },
    ifOutside: 'The formula for Earth’s equatorial bulge has an error in it.',
    compute: () => {
      const p = [4000, -3500, 4800], h = 0.5;
      const gradient = p.map((_, axis) => {
        const up = [...p], down = [...p];
        up[axis] += h; down[axis] -= h;
        return -(j2Potential(up) - j2Potential(down)) / (2 * h);
      });
      return { reference: gradient, model: j2Acceleration(p) };
    }
  },
  {
    id: 'NUM-J2-NODE', model: 'numerical', quantity: 'Orbit plane drift from J2',
    setup: '7,000 km circular orbit at 98°, over 14 revolutions', evidence: 'EXACT',
    source: 'First-order secular rate, −3/2·n·J2·(R/a)²·cos i', unit: '°', tolerance: { kind: 'relative', value: 0.01 },
    ifOutside: 'Sun-synchronous behaviour would be wrong.',
    compute: () => {
      const a = 7000, i = 98, n = Math.sqrt(MU / a ** 3), seconds = 14 * 2 * Math.PI / n;
      const end = propagatePerturbed(circularState(a, i), seconds, { j2: true }).finalState;
      const h = cross(end.positionKm, end.velocityKmS);
      return {
        reference: [-1.5 * n * EARTH_J2 * (EARTH_RADIUS / a) ** 2 * Math.cos(i * RAD) * seconds / RAD],
        model: [Math.atan2(h[0], -h[1]) / RAD]
      };
    }
  },
  // 400 km is left out: the curve is anchored there, so it agrees by construction.
  densityBenchmark(200, 2.78e-10),
  densityBenchmark(300, 2.38e-11),
  densityBenchmark(400, 3.62e-12),
  densityBenchmark(500, 7.08e-13),
  densityBenchmark(600, 1.62e-13),
  densityBenchmark(800, 1.45e-14),
  activityBenchmark('QUIET', 70, 4, 9.20e-14),
  activityBenchmark('ACTIVE', 250, 15, 3.08e-12),
  ...([[0, [7022.46529266, -1400.08296755, 0.03995155]], [360, [-7154.03120202, -3783.17682504, -3536.19412294]],
    [1080, [5568.53901181, 4492.06992591, 3863.87641983]]] as const).map(([minutes, reference]): Benchmark => ({
    id: `SGP4-${minutes}`, model: 'sgp4', quantity: `Position ${minutes} min after epoch`,
    setup: 'Satellite 00005 (Vanguard 1)', evidence: 'PUBLISHED',
    source: 'AIAA 2006-6753, Revisiting Spacetrack Report #3', unit: 'km', tolerance: { kind: 'absolute', value: 0.05 },
    ifOutside: 'Live satellite positions would be wrong.',
    compute: () => ({ reference: [...reference], model: sgp4PositionAt(minutes) })
  })),
  {
    id: 'SUN-DIR', model: 'sun-eclipse', quantity: 'Sun right ascension, declination', setup: '2 April 2006, 00:00 UT',
    evidence: 'PUBLISHED', source: `${VALLADO}, Example 5-1`, unit: '°', tolerance: { kind: 'absolute', value: 0.05 },
    ifOutside: 'Day, night and eclipse times would be shifted.',
    compute: () => {
      const [x, y, z] = [0.9771945, 0.1924424, 0.0834308];
      const sun = solarSubpoint(new Date('2006-04-02T00:00:00Z'));
      return {
        reference: [Math.atan2(y, x) / RAD, Math.asin(z / Math.hypot(x, y, z)) / RAD],
        model: [sun.ra / RAD, sun.dec / RAD]
      };
    }
  },
  {
    id: 'ECL-TIME', model: 'sun-eclipse', quantity: 'Longest eclipse per orbit',
    setup: '550 km orbit with the Sun in the orbit plane, shadow tested at 20,000 points',
    evidence: 'CROSS-CHECK', source: 'Point-by-point cylindrical shadow test', unit: 'min',
    tolerance: { kind: 'relative', value: 0.005 },
    ifOutside: 'Battery sizing in Engineering Analysis would be wrong.',
    compute: () => {
      const orbit = referenceOrbit(), points = 20000;
      const power = powerAnalysis(REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, orbit);
      let dark = 0;
      for (let k = 0; k < points; k++) {
        const angle = 2 * Math.PI * k / points;
        if (inCylindricalEclipse([orbit.a * Math.cos(angle), orbit.a * Math.sin(angle), 0], [149597870.7, 0, 0])) dark++;
      }
      return { reference: [power.periodMin * dark / points], model: [power.eclipseMin] };
    }
  },
  ...[12, 60].map((fovDeg): Benchmark => ({
    id: `ACC-FOOT-${fovDeg}`, model: 'access', quantity: `Footprint radius, ${fovDeg}° field of view`, setup: 'From 550 km altitude',
    evidence: 'EXACT', source: 'Law of sines in the Earth–satellite–edge triangle', unit: 'km',
    tolerance: { kind: 'relative', value: 1e-6 }, ifOutside: 'Swath width and target access would be wrong.',
    compute: () => {
      const half = fovDeg / 2 * RAD;
      return {
        reference: [EARTH_RADIUS * (Math.asin((EARTH_RADIUS + 550) / EARTH_RADIUS * Math.sin(half)) - half)],
        model: [EARTH_RADIUS * footprintCentralAngleDeg(550, fovDeg) * RAD]
      };
    }
  })),
  {
    id: 'ACC-PASSES', model: 'access', quantity: 'Target passes found in 48 hours',
    setup: '550 km, 97.6°, 12° field of view, total over 56 targets spread around the world',
    evidence: 'CROSS-CHECK', source: 'A separate count, testing every target every 3 s', unit: 'passes',
    tolerance: { kind: 'relative', value: 0.05 },
    ifOutside: 'Passes are being missed or counted twice, so revisit time would be wrong.',
    compute: () => {
      const orbit = referenceOrbit(), { fovDeg } = REFERENCE_PAYLOAD;
      const targets = [-60, -40, -20, 0, 20, 40, 60].flatMap(lat => [-160, -115, -70, -25, 20, 65, 110, 155].map(lon => ({ lat, lon })));
      const found = targets.map(({ lat, lon }) =>
        missionGeometry({ ...REFERENCE_MISSION, target: `${lat}, ${lon}` }, REFERENCE_PAYLOAD, orbit).accessCount);
      return {
        reference: [countAccessPasses(orbit, targets, footprintCentralAngleDeg(550, fovDeg), 48 * 3600, 3)],
        model: [found.reduce((sum, count) => sum + count, 0)]
      };
    }
  },
  {
    id: 'ACC-WEEK', model: 'access', quantity: 'Largest shift of a pass time over 7 days',
    setup: '550 km, 97.6°, every pass over a station at 68° north', evidence: 'CROSS-CHECK',
    source: 'SGP4, the standard model for tracking data, started from the same average orbit with no drag', unit: 's', tolerance: { kind: 'absolute', value: 5 },
    ifOutside: 'Pass and contact times would move away from real ones within days.',
    compute: () => {
      const orbit = referenceOrbit(), site = siteOnEllipsoid(67.9, 21.1), week = 7 * 86400;
      const rates = secularRates(orbit.a, orbit.i * RAD, orbit.e), revolutions = (rates.argLat - rates.argPerigee) * 86400 / (2 * Math.PI);
      const angle = (value: number) => value.toFixed(4).padStart(8);
      const satellite = parseTle('Reference', '1 99999U 26001A   26001.00000000  .00000000  00000-0  00000-0 0  9990',
        `2 99999 ${angle(orbit.i)} ${angle(orbit.raan)} ${orbit.e.toFixed(7).slice(2)} ${angle(orbit.argp)} ${angle(orbit.nu)} ${revolutions.toFixed(8).padStart(11)}    10`);
      const passes = (position: (t: number) => number[]) =>
        findWindows(t => elevationDeg(site, eciToEcef(position(t) as [number, number, number], opsDate(t))) - 10, week, 60).map(w => (w.start + w.end) / 2);
      const real = passes(t => propagateSgp4(satellite, opsDate(t)).r), app = passes(t => driftedState(orbit, t).r);
      if (real.length !== app.length) throw new Error(`Found ${app.length} passes where SGP4 has ${real.length}.`);
      return { reference: [0], model: [Math.max(...real.map((time, k) => Math.abs(time - app[k])))] };
    }
  },
  {
    id: 'MAN-HOHMANN', model: 'maneuver', quantity: 'Hohmann transfer ΔV', setup: '191.34 km to 35,781.35 km, no plane change',
    evidence: 'PUBLISHED', source: `${VALLADO}, Example 6-1`, unit: 'm/s', tolerance: { kind: 'relative', value: 1e-5 },
    ifOutside: 'Maneuver budgets would be wrong.',
    compute: () => ({
      reference: [3935.224], model: [maneuverDeltaV(orbitFromAltitude(191.34411, 0), 35781.34857, 0).totalDvMs]
    })
  },
  {
    id: 'SSO-TILT', model: 'sun-sync', quantity: 'Tilt of a Sun-synchronous orbit in a year', setup: '705 km, 98.2°, crossing the equator at 22:15 local time going north, with the tide the Sun raises',
    evidence: 'EXACT', source: 'The Sun’s torque added up day by day, with the Sun’s true position', unit: '°',
    tolerance: { kind: 'relative', value: 0.03 }, ifOutside: 'The yearly propellant for holding the local time would be wrong.',
    compute: () => {
      const orbit = { ...orbitFromAltitude(705, 98.2), raan: raanForAscendingHour(22.25) }, i = orbit.i * Math.PI / 180;
      const n = Math.sqrt(MU / orbit.a ** 3), sunRate = 2 * Math.PI / (365.2422 * 86400);
      let tilt = 0;
      for (let day = 0; day < 365; day++) {
        const sun = solarEciDirection(new Date(Date.parse(SIMULATION_EPOCH) + day * 86400000)), node = orbit.raan * Math.PI / 180 + sunRate * day * 86400;
        const onNormal = Math.sin(i) * (Math.sin(node) * sun.x - Math.cos(node) * sun.y) + Math.cos(i) * sun.z;
        tilt += 1.5 * sunRate ** 2 / n * onNormal * (Math.cos(node) * sun.x + Math.sin(node) * sun.y) * 86400;
      }
      return { reference: [tilt * (1 + 0.3 * (6378.137 / orbit.a) ** 5) * 180 / Math.PI], model: [sunSynchronous(orbit)!.inclinationDegPerYear] };
    }
  },
  {
    id: 'PRO-ROCKET', model: 'propulsion', quantity: 'Available ΔV', setup: 'Reference spacecraft, burn integrated in 20,000 steps',
    evidence: 'EXACT', source: 'Thrust divided by mass, added up over the burn', unit: 'm/s',
    tolerance: { kind: 'relative', value: 1e-5 }, ifOutside: 'Propellant budgets would be wrong.',
    compute: () => {
      const { thrustN, ispS, propellantKg, dryMassKg } = REFERENCE_SPACECRAFT;
      const flow = thrustN / (ispS * G0), steps = 20000, dt = propellantKg / flow / steps;
      let mass = dryMassKg + REFERENCE_PAYLOAD.massKg + propellantKg, dv = 0;
      for (let k = 0; k < steps; k++) { dv += thrustN / (mass - flow * dt / 2) * dt; mass -= flow * dt; }
      return { reference: [dv], model: [propulsionAnalysis(REFERENCE_SPACECRAFT, REFERENCE_PAYLOAD.massKg).deltaVms] };
    }
  },
  {
    id: 'ADC-SLEW', model: 'adcs', quantity: 'Angle turned with the calculated torque',
    setup: '0.1 kg·m² turned 0.2° in 5 s, full torque then full braking', evidence: 'EXACT',
    source: 'Equation of motion for a rigid body, integrated', unit: '°', tolerance: { kind: 'relative', value: 0.001 },
    ifOutside: 'The torque requirement would not deliver the settling time.',
    compute: () => {
      const torque = adcsAnalysis(REFERENCE_SPACECRAFT, REFERENCE_PAYLOAD, referenceOrbit()).requiredTorqueNm;
      const steps = 10000, dt = REFERENCE_SPACECRAFT.settlingTimeS / steps;
      let rate = 0, angle = 0;
      for (let k = 0; k < steps; k++) {
        const acceleration = (k < steps / 2 ? 1 : -1) * torque / REFERENCE_SPACECRAFT.inertiaZ;
        angle += rate * dt + acceleration * dt * dt / 2;
        rate += acceleration * dt;
      }
      return { reference: [REFERENCE_SPACECRAFT.pointingAccuracyDeg], model: [angle / RAD] };
    }
  },
  {
    id: 'PWR-GEN', model: 'power', quantity: 'Average power balance',
    setup: 'Reference spacecraft, generation and load added up over one orbit', evidence: 'CONSISTENCY',
    source: 'Energy in minus energy out over one orbit', unit: 'W', tolerance: { kind: 'relative', value: 1e-6 },
    ifOutside: 'The power margin does not follow from its own inputs.',
    compute: () => {
      const p = powerAnalysis(REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, referenceOrbit());
      const inWh = p.sunlitGenerationW * (p.periodMin - p.eclipseMin) / 60, outWh = p.averageLoadW * p.periodMin / 60;
      return { reference: [(inWh - outWh) / (p.periodMin / 60)], model: [p.marginW] };
    }
  },
  {
    id: 'THM-BALANCE', model: 'thermal', quantity: 'Heat radiated at the calculated temperature', setup: 'Reference spacecraft, nominal case',
    evidence: 'CONSISTENCY', source: 'Stefan–Boltzmann law', unit: 'W', tolerance: { kind: 'relative', value: 1e-6 },
    ifOutside: 'The temperature does not balance the heat going in.',
    compute: () => {
      const t = thermalAnalysis(REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT);
      return {
        reference: [t.absorbedW],
        model: [REFERENCE_SPACECRAFT.emissivity * SIGMA * t.radiatingAreaM2 * (t.temperatureC + 273.15) ** 4]
      };
    }
  },
  {
    id: 'LNK-FSPL', model: 'link', quantity: 'Free-space path loss', setup: '437 MHz at the 10° slant range from 550 km',
    evidence: 'PUBLISHED', source: 'ITU-R P.525, 32.4 + 20 log f(MHz) + 20 log d(km)', unit: 'dB',
    tolerance: { kind: 'absolute', value: 0.1 }, ifOutside: 'Link margins would be wrong by the same number of dB.',
    compute: () => {
      const link = communicationsAnalysis(REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, referenceOrbit());
      // Slant range from the triangle's angles rather than the app's quadratic.
      const elevation = 10 * RAD, r = EARTH_RADIUS + 550;
      const nadir = Math.asin(EARTH_RADIUS * Math.cos(elevation) / r);
      const range = EARTH_RADIUS * Math.sin(Math.PI / 2 - elevation - nadir) / Math.sin(nadir);
      return { reference: [32.4 + 20 * Math.log10(437) + 20 * Math.log10(range)], model: [link.fsplDb] };
    }
  },
  {
    id: 'LNK-CONTACT', model: 'link', quantity: 'Ground contact time per day',
    setup: '550 km, 97.6°, Sriharikota above 10°, averaged over 5 days', evidence: 'CROSS-CHECK',
    source: 'Orbit propagated and elevation tested every 10 s', unit: 'min/day', tolerance: { kind: 'relative', value: 0.2 },
    ifOutside: 'Daily downlink capacity is contact time × data rate, so it would be off by the same factor.',
    compute: () => {
      const link = communicationsAnalysis(REFERENCE_MISSION, REFERENCE_PAYLOAD, REFERENCE_SPACECRAFT, referenceOrbit());
      const windows = contactWindows(referenceOrbit(), SRIHARIKOTA, 10, 5 * 86400, 10);
      return {
        reference: [windows.reduce((sum, w) => sum + w.end - w.start, 0) / 60 / 5],
        model: [link.contactMinutesPerDay]
      };
    }
  },
  ...[ERS2, RHESSI].map(({ id, name, setup, source, input, reentry }): Benchmark => ({
    id, model: 'reentry', quantity: `Years ${name} took to fall`, setup, evidence: 'PUBLISHED', source, unit: 'years', tolerance: { kind: 'relative', value: 0.1 },
    ifOutside: 'Re-entry dates, and the 5-year disposal check, would be further out than the page says.',
    compute: () => ({ reference: [(reentry.getTime() - input.start.getTime()) / (365.25 * 86400_000)], model: [decay(input).years] })
  }))
];

export function runBenchmark({ compute, ...benchmark }: Benchmark): BenchmarkResult {
  try {
    const { reference, model } = compute();
    if (reference.length !== model.length || ![...reference, ...model].every(Number.isFinite)) {
      throw new Error('The model returned a value that is not a number.');
    }
    const error = length(model.map((value, k) => value - reference[k]));
    const size = length(reference);
    const relativeError = size > 0 ? error / size : error === 0 ? 0 : null;
    const { kind, value } = benchmark.tolerance;
    const measured = kind === 'relative' ? relativeError ?? Infinity : error;
    return { ...benchmark, verdict: measured <= value ? 'AGREES' : 'OUTSIDE', reference, modelValue: model, error, relativeError };
  } catch (cause) {
    return {
      ...benchmark, verdict: 'ERROR', reference: [], modelValue: [], error: NaN, relativeError: null,
      message: cause instanceof Error ? cause.message : 'The benchmark did not run.'
    };
  }
}

/** Runs every benchmark, handing control back between them so the page stays responsive. */
export async function runBenchmarks(onProgress?: (done: number) => void): Promise<BenchmarkResult[]> {
  const results: BenchmarkResult[] = [];
  for (const benchmark of benchmarks) {
    results.push(runBenchmark(benchmark));
    onProgress?.(results.length);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return results;
}
