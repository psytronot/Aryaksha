import {
  adcsAnalysis, communicationsAnalysis, formatNumber as f, maneuverDeltaV, missionGeometry, powerAnalysis,
  propulsionAnalysis, SOLAR_CONSTANT, thermalAnalysis,
  type Mission, type OrbitDesign, type Payload, type Spacecraft
} from '../engineering';
import { solarSubpoint } from '../daynight';
import { MU, orbitalSummary, propagateState, SIMULATION_EPOCH, stateToLla } from '../orbit';
import { atmosphericDensity, EARTH_J2, EARTH_RADIUS_KM, j2Acceleration } from '../orbitalLabDynamics';
import { sunSynchronous } from '../missionOperations';
import { fallingAreaM2, reentryWindow } from '../reentry';
import type { ModelId } from '../evaluation/types';

export type Design = { mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign };
export type WorkspaceId = 'payload' | 'spacecraft' | 'orbit' | 'simulation' | 'tracking' | 'telemetry' | 'orbitalDynamics' | 'operations' | 'analysis';
export type WorkedStep = { label: string; working: string; result: string };

export type ModelCard = {
  id: ModelId;
  name: string;
  question: string;
  equation: string;
  symbols: string;
  assumptions: string[];
  useFor: string;
  doNotUseFor: string;
  /** Where the user meets this model. */
  usedIn: { view: WorkspaceId; label: string }[];
  sources: string[];
  /** The equation worked through with the user's own design. */
  worked: (design: Design) => WorkedStep[];
};

const VALLADO = 'Vallado, Fundamentals of Astrodynamics and Applications';
const SMAD = 'Wertz, Everett and Puschell, Space Mission Engineering: The New SMAD';
const speed = (radiusKm: number) => Math.sqrt(MU / radiusKm);

export const modelCards: ModelCard[] = [
  {
    id: 'two-body', name: 'Two-body orbit', question: 'Where is the satellite, if only Earth’s gravity acts on it?',
    equation: 'T = 2π·√(a³/μ)     M = E − e·sin E',
    symbols: 'T period, a semi-major axis, μ Earth’s gravity constant, M mean anomaly, E eccentric anomaly, e eccentricity',
    assumptions: ['Earth is a perfect sphere', 'No air drag, Sun, Moon or thrust', 'The orbit keeps its shape and direction forever'],
    useFor: 'Orbit period, speed, altitude range and how elements shape a ground track.',
    doNotUseFor: 'Predicting a position more than a few orbits ahead. Earth’s bulge alone moves a low satellite by hundreds of kilometres in a day, so Simulation and pass times add its steady effect.',
    usedIn: [{ view: 'orbit', label: 'Orbit & Maneuver' }],
    sources: [`${VALLADO}, chapter 2`],
    worked: ({ orbit }) => {
      const s = orbitalSummary(orbit);
      return [
        { label: 'Semi-major axis', working: `${EARTH_RADIUS_KM} + ${orbit.altitudeKm}`, result: `${f(orbit.a, 1)} km` },
        { label: 'Period', working: `2π·√(${f(orbit.a, 1)}³ ÷ ${MU})`, result: `${f(s.period / 60)} min` },
        { label: 'Orbits per day', working: `1440 ÷ ${f(s.period / 60)}`, result: f(86400 / s.period) }
      ];
    }
  },
  {
    id: 'frames', name: 'Coordinates and Earth rotation', question: 'Which place on the map is under the satellite?',
    equation: 'x′ = x·cos θ + y·sin θ     y′ = −x·sin θ + y·cos θ',
    symbols: 'x, y position in space, x′, y′ position fixed to Earth, θ sidereal angle (GMST)',
    assumptions: ['Earth’s axis does not wobble or precess', 'UTC and UT1 are the same, at most 0.9 s apart', 'Ground height follows the WGS84 ellipsoid'],
    useFor: 'Ground tracks, target access and look angles.',
    doNotUseFor: 'Precise pointing or surveying. Leaving out precession, nutation and polar motion shifts positions by up to tens of kilometres when mixing J2000 and true-of-date data.',
    usedIn: [{ view: 'simulation', label: 'Simulation' }, { view: 'tracking', label: 'Satellite Tracking' }],
    sources: [`${VALLADO}, chapter 3`, 'NIMA TR8350.2, World Geodetic System 1984'],
    worked: ({ orbit }) => {
      const { r } = propagateState(orbit, 0), { lla } = stateToLla(r, new Date(SIMULATION_EPOCH));
      return [
        { label: 'Position in space', working: 'From your orbital elements at 1 January 2026, 00:00 UTC', result: `${r.map(v => f(v, 0)).join(', ')} km` },
        { label: 'Place on the map', working: 'Turn by θ, then convert to WGS84', result: `${f(lla.lat)}°, ${f(lla.lon)}°` }
      ];
    }
  },
  {
    id: 'numerical', name: 'Orbit with perturbations', question: 'How do Earth’s bulge, air and sunlight change the orbit?',
    equation: 'a = −μ·r/r³ + a(J2) + a(drag) + a(Sun, Moon) + a(sunlight)',
    symbols: 'a acceleration, r position. Each extra term can be switched on or off',
    assumptions: ['Earth’s shape is described by J2 only', 'Sun and Moon stand still at example positions', 'The step size adapts to keep the error below the chosen tolerance'],
    useFor: 'Seeing the size and direction of each effect, one at a time.',
    doNotUseFor: 'Operational prediction or long-term Sun and Moon effects, because their positions are fixed examples.',
    usedIn: [{ view: 'orbitalDynamics', label: 'Advanced Orbital Dynamics' }],
    sources: [`${VALLADO}, chapters 8 and 9`],
    worked: ({ orbit }) => {
      const p = orbit.a * (1 - orbit.e ** 2), n = Math.sqrt(MU / orbit.a ** 3);
      const rate = -1.5 * n * EARTH_J2 * (EARTH_RADIUS_KM / p) ** 2 * Math.cos(orbit.i * Math.PI / 180) * 86400 * 180 / Math.PI;
      const pull = MU / orbit.a ** 2, bulge = Math.hypot(...j2Acceleration([orbit.a, 0, 0]));
      return [
        { label: 'J2 next to central gravity', working: `${bulge.toExponential(2)} ÷ ${pull.toExponential(2)} km/s²`, result: `${f(100 * bulge / pull, 3)} %` },
        { label: 'Orbit plane drift', working: '−3/2 · n · J2 · (R/p)² · cos i', result: `${f(rate, 3)}° per day` },
        { label: 'Needed to stay Sun-synchronous', working: '360° ÷ 365.24 days', result: '0.986° per day' }
      ];
    }
  },
  {
    id: 'atmosphere', name: 'Upper-air density and drag', question: 'How much does thin air slow the satellite?',
    equation: 'ρ = ρ₀·exp(−(h − h₀)/H)·S     a = ½·ρ·v²·Cd·A/m',
    symbols: 'ρ density, h altitude, h₀ and ρ₀ the nearest table altitude below and its density, H scale height for that layer, S change with solar activity (1 at medium activity), v speed through the air, Cd drag coefficient, A area, m mass',
    assumptions: ['Average density for medium solar activity, from a table of 28 altitudes', 'S comes from the measured solar flux F10.7 and magnetic index Ap, through a table fitted to NRLMSISE-00', 'Density does not change with season, place or time of day', 'The air turns with Earth'],
    useFor: 'Comparing designs at any altitude, and first drag estimates.',
    doNotUseFor: 'Predicting when a satellite comes down. For NASA’s EO-1 the drag budget came within 4% of the height tracking showed it lost over 15 years, but it was given the solar activity that was measured. Nobody has that in advance. For NASA’s TRMM the area from its outer size was more than twice too large, so enter the real drag area if you know it. For the CubeSat MinXSS-1 it was 17% too large, and the app had it down 56 days early after a year in orbit. The Sun changes over its 11-year cycle: at 500 km, density is about 8 times lower than medium when it is quiet and 4 times higher when it is very active.',
    usedIn: [{ view: 'orbitalDynamics', label: 'Advanced Orbital Dynamics' }, { view: 'operations', label: 'Operations & Resources' }],
    sources: [`${VALLADO}, section 8.6 and Table 8-4`, 'NRLMSISE-00, for the change with solar activity and the comparison', 'CelesTrak space weather data, for the live readings'],
    worked: ({ orbit, spacecraft, payload }) => {
      const rho = atmosphericDensity(orbit.altitudeKm), v = speed(orbit.a) * 1000;
      const area = spacecraft.busWidthM * spacecraft.busHeightM + spacecraft.panelAreaM2;
      const mass = propulsionAnalysis(spacecraft, payload.massKg).wetMassKg;
      return [
        { label: 'Density', working: `Standard table at ${orbit.altitudeKm} km, medium solar activity`, result: `${rho.toExponential(2)} kg/m³` },
        { label: 'Drag', working: `½ · ρ · ${f(v, 0)}² · 2.2 · ${f(area)} ÷ ${f(mass, 1)}`, result: `${(0.5 * rho * v * v * 2.2 * area / mass).toExponential(2)} m/s²` },
        { label: 'What was assumed', working: 'Panels and one bus face flat to the airflow, Cd 2.2, still air', result: 'Upper estimate of area' }
      ];
    }
  },
  {
    id: 'sgp4', name: 'SGP4 satellite tracking', question: 'Where is a real satellite in the catalogue now?',
    equation: 'position, velocity = SGP4(two-line elements, minutes since epoch)',
    symbols: 'The elements are averages fitted for this method. B* stands for drag',
    assumptions: ['The element set is recent', 'The satellite has not manoeuvred since the epoch', 'Drag is described by one number, B*'],
    useFor: 'Pass times and live positions for catalogued satellites.',
    doNotUseFor: 'Collision warnings, or element sets more than a few days old in low orbit.',
    usedIn: [{ view: 'tracking', label: 'Satellite Tracking' }],
    sources: ['Hoots and Roehrich, Spacetrack Report No. 3', 'Vallado et al., AIAA 2006-6753'],
    worked: ({ orbit }) => {
      const v = speed(orbit.a);
      return [
        { label: 'Typical error at epoch', working: 'General experience with two-line elements', result: 'about 1 km' },
        { label: 'Pass time error from 1 km', working: `1 ÷ ${f(v)} km/s at your altitude`, result: `${f(1 / v)} s` }
      ];
    }
  },
  {
    id: 'sun-eclipse', name: 'Sun direction and eclipse', question: 'Is the satellite in sunlight or in shadow?',
    equation: 'in shadow when r·s < 0 and |r − (r·s)·s| < R',
    symbols: 'r satellite position, s direction to the Sun, R Earth’s radius',
    assumptions: ['The shadow is a cylinder, with no partial shade', 'Sunlight does not bend in the atmosphere', 'Sun position from a short formula, good to about 0.01°'],
    useFor: 'Eclipse length, day and night on the map, and battery sizing.',
    doNotUseFor: 'The exact second a satellite enters shadow. In low orbit partial shade lasts around 10 s.',
    usedIn: [{ view: 'simulation', label: 'Simulation' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: [`${VALLADO}, sections 5.1 and 5.3`, 'Meeus, Astronomical Algorithms, chapter 25'],
    worked: ({ mission, payload, spacecraft, orbit }) => {
      const sun = solarSubpoint(new Date(SIMULATION_EPOCH)), p = powerAnalysis(mission, payload, spacecraft, orbit);
      return [
        { label: 'Sun is overhead at', working: '1 January 2026, 00:00 UTC', result: `${f(sun.lat, 1)}°, ${f(sun.lon, 1)}°` },
        { label: 'Longest eclipse', working: `asin(${EARTH_RADIUS_KM} ÷ ${f(orbit.a, 1)}) ÷ π × ${f(p.periodMin, 1)} min`, result: `${f(p.eclipseMin, 1)} min` }
      ];
    }
  },
  {
    id: 'access', name: 'Footprint and revisit', question: 'What can the camera see, and how often?',
    equation: 'λ = asin((R + h)/R · sin η) − η',
    symbols: 'λ half-angle at Earth’s centre, η half the field of view, h altitude, R Earth’s radius',
    assumptions: ['The camera points straight down', 'The footprint is a circle on a round Earth', 'Passes are searched for 48 hours from 1 January 2026, on an orbit that turns steadily with Earth’s bulge'],
    useFor: 'Swath width, and a first estimate of revisit.',
    doNotUseFor: 'Scheduling. The camera is not tilted towards the target, and 48 hours is too short to show the full repeat pattern of most orbits.',
    usedIn: [{ view: 'payload', label: 'Payload' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: [`${SMAD}, space mission geometry`],
    worked: ({ mission, payload, orbit }) => {
      const g = missionGeometry(mission, payload, orbit);
      return [
        { label: 'Half-angle λ', working: `h = ${orbit.altitudeKm} km, η = ${payload.fovDeg / 2}°`, result: `${f(g.footprintDeg, 3)}°` },
        { label: 'Footprint width', working: `2 × ${f(g.footprintRadiusKm, 1)} km`, result: `${f(2 * g.footprintRadiusKm, 0)} km` },
        { label: 'Passes over the target', working: `${mission.target}, 48 hours`, result: `${g.accessCount}, ${f(g.accessSeconds, 0)} s in view` }
      ];
    }
  },
  {
    id: 'maneuver', name: 'Orbit change', question: 'How much ΔV does it take to move to another orbit?',
    equation: 'ΔV = Hohmann transfer + 2·v₂·sin(Δi/2)',
    symbols: 'v₂ speed in the final orbit, Δi change of inclination',
    assumptions: ['Both orbits are circular', 'Burns are instant', 'The plane change is a separate burn in the final orbit'],
    useFor: 'A first ΔV budget.',
    doNotUseFor: 'Low-thrust transfers. Combining the plane change with the second burn also needs less ΔV than shown.',
    usedIn: [{ view: 'orbit', label: 'Orbit & Maneuver' }],
    sources: [`${VALLADO}, chapter 6`],
    worked: ({ orbit }) => {
      const up = maneuverDeltaV(orbit, orbit.altitudeKm + 100, orbit.i), tilt = maneuverDeltaV(orbit, orbit.altitudeKm, orbit.i + 1);
      return [
        { label: 'Raise your orbit by 100 km', working: `${orbit.altitudeKm} to ${orbit.altitudeKm + 100} km`, result: `${f(up.totalDvMs, 1)} m/s` },
        { label: 'Turn the plane by 1°', working: `2 × ${f(speed(orbit.a) * 1000, 0)} × sin(0.5°)`, result: `${f(tilt.totalDvMs, 1)} m/s` }
      ];
    }
  },
  {
    id: 'sun-sync', name: 'Keeping a Sun-synchronous orbit', question: 'What does it cost to pass overhead at the same time every day?',
    equation: 'di/dt = ¾·(n☉²/n)·cos⁴(ε/2)·sin i·sin 2(Ω − α☉)·(1 + k₂·(R/a)⁵)     ΔV = v·Δi',
    symbols: 'i inclination, n☉ Earth’s rate around the Sun, n orbit rate, ε tilt of Earth’s axis, Ω orbit node, α☉ mean direction of the Sun, k₂ = 0.30 how strongly the solid Earth answers a tide, R Earth’s radius, a orbit size, v orbit speed',
    assumptions: ['The Sun’s pull is averaged over a year', 'The local time is held, so the Sun always pulls from the same side', 'The tide the Sun raises in the solid Earth is counted. The Moon, ocean tides and small wobbles are left out', 'Each burn is instant and turns only the plane'],
    useFor: 'A yearly propellant allowance for a Sun-synchronous orbit.',
    doNotUseFor: 'Planning real burns. NASA’s EO-1 tilted about 3% slower than this once its fuel had run out.',
    usedIn: [{ view: 'operations', label: 'Operations & Resources' }],
    sources: ['The Sun’s torque on a circular orbit, averaged by us', 'McKinley, ISSFD 2007, for the tide in the solid Earth', 'Checked against EO-1’s tracked orbit and Landsat 7’s published local times: docs/REAL_MISSION_COMPARISON.md'],
    worked: ({ orbit }) => {
      const s = sunSynchronous(orbit);
      if (!s) return [{ label: 'Your orbit', working: 'Its plane does not turn with the Sun', result: 'Not Sun-synchronous' }];
      return [
        { label: 'Local time going north', working: '12 h + (Ω − α☉) ÷ 15° per hour', result: `${f(s.ascendingHour, 1)} h` },
        { label: 'Tilt in one year', working: 'The equation above over 365.25 days', result: `${f(s.inclinationDegPerYear, 3)}°` },
        { label: 'ΔV to undo it', working: `${f(speed(orbit.a) * 1000, 0)} m/s × tilt in radians`, result: `${f(s.upkeepMsPerYear, 1)} m/s per year` }
      ];
    }
  },
  {
    id: 'propulsion', name: 'Rocket equation', question: 'How much ΔV does the propellant give?',
    equation: 'ΔV = Isp·g₀·ln(m₀/m₁)',
    symbols: 'Isp specific impulse, g₀ standard gravity, m₀ mass before and m₁ mass after the burn',
    assumptions: ['Constant thrust and specific impulse', 'All propellant can be used', 'No losses from gravity, steering or drag'],
    useFor: 'Comparing propellant loads and engines.',
    doNotUseFor: 'Launch vehicles without adding losses, or tanks with trapped propellant.',
    usedIn: [{ view: 'spacecraft', label: 'Spacecraft' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: [`${SMAD}, space propulsion`],
    worked: ({ spacecraft, payload }) => {
      const p = propulsionAnalysis(spacecraft, payload.massKg);
      return [
        { label: 'Mass before and after', working: 'Dry + payload + propellant, then without propellant', result: `${f(p.wetMassKg)} kg, ${f(p.dryPlusPayloadKg)} kg` },
        { label: 'Available ΔV', working: `${spacecraft.ispS} × 9.80665 × ln(${f(p.wetMassKg)} ÷ ${f(p.dryPlusPayloadKg)})`, result: `${f(p.deltaVms, 1)} m/s` }
      ];
    }
  },
  {
    id: 'adcs', name: 'Pointing and torque', question: 'Can the satellite turn and hold its aim well enough?',
    equation: 'τ = 4·I·θ/t²     pass if θ ≤ 0.1·FOV',
    symbols: 'τ torque, I largest moment of inertia, θ pointing angle, t settling time, FOV field of view',
    assumptions: ['Rigid body turning about one axis', 'Full torque for half the time, then full braking', 'Actuator torque is fixed at 0.002 N·m', 'The aim may be off by a tenth of the field of view. This share is our own choice, not a published standard'],
    useFor: 'Checking that the target lands inside the picture.',
    doNotUseFor: 'Judging image sharpness: the steadiness needed is shown, but there is no input to check it against. Sizing reaction wheels. Disturbances, momentum build-up, flexible panels and sensor noise are left out.',
    usedIn: [{ view: 'spacecraft', label: 'Spacecraft' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: [`${SMAD}, attitude determination and control`],
    worked: ({ spacecraft, payload, orbit }) => {
      const a = adcsAnalysis(spacecraft, payload, orbit);
      return [
        { label: 'Ground error from pointing', working: `${orbit.altitudeKm} km × tan(${spacecraft.pointingAccuracyDeg}°)`, result: `${f(a.pointingGroundErrorM, 0)} m` },
        { label: 'Pointing needed', working: `A tenth of the ${payload.fovDeg}° field of view`, result: `${a.requiredPointingDeg.toPrecision(2)}°` },
        { label: 'Steadiness needed while imaging', working: '½ × ground speed ÷ altitude, half a pixel of drift per line', result: `${a.steadinessDegPerS.toPrecision(2)}° per second` }
      ];
    }
  },
  {
    id: 'power', name: 'Power balance', question: 'Do the solar panels and battery cover the load?',
    equation: 'P = S·A·η·(1 − d)·(1 − L)·(sunlit fraction)',
    symbols: 'S sunlight at 1361 W/m², A panel area, η cell efficiency, d loss by end of life, L loss to heat, angle and wiring',
    assumptions: ['One loss covers panel angle, heat and wiring. It starts at 28% and you can change it', 'The eclipse is always the longest possible', 'The transmitter is on 10% of the time'],
    useFor: 'First sizing of panels and battery.',
    doNotUseFor: 'Final panel area. This is the most the panels can make at their best voltage. Panels joined straight to a battery give less: NASA’s EO-1 produced about 619 W where this model gives 794 W, though its voltage is not published. Satellites whose panels do not face the Sun, unless the loss is raised to match.',
    usedIn: [{ view: 'spacecraft', label: 'Spacecraft' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: [`${SMAD}, spacecraft power`],
    worked: ({ mission, payload, spacecraft, orbit }) => {
      const p = powerAnalysis(mission, payload, spacecraft, orbit);
      return [
        { label: 'In sunlight', working: `${SOLAR_CONSTANT} × ${spacecraft.panelAreaM2} × ${spacecraft.solarEfficiency} × ${f(1 - spacecraft.solarDegradationPct / 100)} × ${f(1 - spacecraft.solarLossPct / 100)}`, result: `${f(p.sunlitGenerationW, 1)} W` },
        { label: 'Orbit average', working: `× ${f(p.sunlightFraction, 3)} sunlit`, result: `${f(p.generationW, 1)} W` },
        { label: 'Margin', working: `minus average load of ${f(p.averageLoadW, 1)} W`, result: `${f(p.marginW, 1)} W` }
      ];
    }
  },
  {
    id: 'thermal', name: 'Average temperature', question: 'Roughly how hot or cold does the satellite get?',
    equation: 'T = (Q/(ε·σ·A))^¼',
    symbols: 'Q heat coming in, ε emissivity, σ Stefan–Boltzmann constant, A radiating area',
    assumptions: ['The whole satellite has one temperature', 'Fixed shares of the area face the Sun and Earth', 'Temperature has settled'],
    useFor: 'Seeing how surface finish and heat load move the temperature.',
    doNotUseFor: 'Component temperatures or hot spots. The app’s checks only show the heat balance is consistent, not that the area shares fit your satellite.',
    usedIn: [{ view: 'spacecraft', label: 'Spacecraft' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: ['Gilmore, Spacecraft Thermal Control Handbook'],
    worked: ({ payload, spacecraft }) => {
      const t = thermalAnalysis(payload, spacecraft);
      return [
        { label: 'Heat in', working: 'Sunlight + reflected light + Earth’s heat + payload power', result: `${f(t.absorbedW, 0)} W` },
        { label: 'Temperature', working: `(${f(t.absorbedW, 0)} ÷ (${spacecraft.emissivity} × σ × ${f(t.radiatingAreaM2)}))^¼`, result: `${f(t.temperatureC, 1)} °C` },
        { label: 'Cold and hot case', working: 'Less sunlight, and extra heat', result: `${f(t.coldTemperatureC, 1)} to ${f(t.hotTemperatureC, 1)} °C` }
      ];
    }
  },
  {
    id: 'link', name: 'Radio link', question: 'Is the signal strong enough, and how much data gets down?',
    equation: 'margin = P + G(tx) + G(rx) − path loss − pointing loss − noise − (10 dB − coding gain)',
    symbols: 'All in decibels. Path loss = 20·log₁₀(4π·d·f/c)',
    assumptions: ['Clear air, with no rain or polarisation loss', 'Coding gain and pointing loss are the values you enter, and both start at 0', 'Receiver noise at room temperature', 'Range taken at the minimum elevation', 'Contact time is averaged over 3 days with one station'],
    useFor: 'Comparing transmitters, antennas and frequencies.',
    doNotUseFor: 'Booking real contacts. Operations & Resources plans them one by one and takes set-up time into account.',
    usedIn: [{ view: 'spacecraft', label: 'Spacecraft' }, { view: 'analysis', label: 'Engineering Analysis' }],
    sources: ['ITU-R Recommendation P.525', `${SMAD}, communications`, 'CCSDS 130.1-G-3 for typical coding gains'],
    worked: ({ mission, payload, spacecraft, orbit }) => {
      const c = communicationsAnalysis(mission, payload, spacecraft, orbit);
      return [
        { label: 'Path loss', working: `${f(c.rangeKm, 0)} km at ${spacecraft.frequencyMHz} MHz`, result: `${f(c.fsplDb, 1)} dB` },
        { label: 'Link margin', working: `Received ${f(c.receivedDbm, 1)} dBm, noise ${f(c.noiseDbm, 1)} dBm, ${f(c.requiredCnrDb, 1)} dB required`, result: `${f(c.marginDb, 1)} dB` },
        { label: 'Daily capacity', working: `${f(c.contactMinutesPerDay, 1)} min of contact with ${c.groundStation} × ${spacecraft.downlinkMbps} Mbps`, result: `${f(c.capacityGb, 3)} GB` }
      ];
    }
  },
  {
    id: 'telemetry', name: 'Telemetry anomaly screening', question: 'Which readings are unusual for this channel?',
    equation: 'score = |x − median| ÷ (1.4826 × median |x − median|)',
    symbols: 'x one reading. A score of 4.5 or more is flagged',
    assumptions: ['Each channel is judged on its own', 'Most readings in the file are healthy', 'A repeating cycle, such as an orbit, is found and removed first', 'A level the channel returns to at least three times is normal', 'A sudden jump is judged against the steps around it, and switching between two levels the channel often holds is normal', 'Lasting shifts are looked for in a running median, and frozen values by how long one exact value repeats'],
    useFor: 'Finding spikes, sudden jumps and shifts, slow drift and frozen sensors.',
    doNotUseFor: 'Relying on it alone: on real satellite telemetry it missed about a quarter of the faults. Also a drift that runs through the whole file, telling a planned change from a fault, or finding the cause of a fault. This is a fixed statistical rule, not a trained machine-learning model.',
    usedIn: [{ view: 'telemetry', label: 'Telemetry Intelligence' }],
    sources: ['Iglewicz and Hoaglin, How to Detect and Handle Outliers'],
    worked: () => [
      { label: 'Example readings', working: '20, 21, 20, 22, 21, 35 °C', result: 'median 21' },
      { label: 'Usual spread', working: '1.4826 × median of 1, 0, 1, 1, 0, 14', result: '1.48' },
      { label: 'Score of the last reading', working: '14 ÷ 1.48', result: '9.4, flagged' }
    ]
  },
  {
    id: 'reentry', name: 'Falling back to Earth', question: 'When does a satellite come down after its mission ends?',
    equation: 'da/dt = −(2a²v/μ) · ½ρ·(Cd·A/m)·v²     averaged over each orbit',
    symbols: 'a average distance from Earth’s centre, v speed through the air, ρ air density, A area facing the wind, m mass. The shape of the orbit changes in the same way',
    assumptions: ['The satellite tumbles, so it shows a quarter of its body’s surface and half of its panel area on average, unless you enter its drag area', 'Cd is 2.2', 'The Sun’s activity is measured, then predicted to 2041, then follows the last five measured solar cycles', 'The air is the same at every longitude and turns with Earth', 'It has fallen when its lowest point reaches 120 km'],
    useFor: 'Checking a low orbit against the 5-year disposal rule, and comparing disposal burns.',
    doNotUseFor: 'Saying where or on which day something lands. Orbits that reach above 2,000 km, where the Sun and Moon matter. Dates decades ahead are rough: for EO-1 this method says about 2064, anywhere from 2046 to 2090, while NASA expects about 2056.',
    usedIn: [{ view: 'operations', label: 'Operations & Resources' }],
    sources: ['King-Hele, Satellite Orbits in an Atmosphere', 'CelesTrak space weather data'],
    worked: ({ mission, payload, spacecraft, orbit }) => {
      const massKg = spacecraft.dryMassKg + payload.massKg, areaM2 = fallingAreaM2(spacecraft);
      const end = new Date(Date.parse(SIMULATION_EPOCH) + mission.lifetimeYears * 365.25 * 86400_000);
      const low = orbit.a * (1 + orbit.e) <= EARTH_RADIUS_KM + 2000;
      const fall = low && massKg > 0 ? reentryWindow({ a: orbit.a, e: orbit.e, i: orbit.i, start: end, massKg, areaM2 }).likely : null;
      return [
        { label: 'Area facing the wind', working: spacecraft.dragAreaM2 > 0 ? 'As entered on the Spacecraft page' : 'Body surface ÷ 4 + panel area ÷ 2', result: `${f(areaM2, 3)} m²` },
        { label: 'Drag area per mass', working: `2.2 × ${f(areaM2, 3)} ÷ ${f(massKg, 1)}`, result: `${(2.2 * areaM2 / massKg).toPrecision(2)} m²/kg` },
        { label: 'Time to fall with no burn', working: `From ${end.getUTCFullYear()}, month by month`, result: !low ? 'Orbit too high for this method' : fall?.reentry ? `${f(fall.years, 1)} years` : 'Over 200 years' }
      ];
    }
  }
];
