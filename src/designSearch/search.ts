import {
  communicationsAnalysis, footprintCentralAngleDeg, groundStation, missionContacts, missionGeometry, SOLAR_CONSTANT, systemVerification, targetCoordinates,
  type OrbitDesign, type Payload, type Spacecraft
} from '../engineering';
import type { MissionDesign } from '../missionFile';
import { LIFETIME_DEFAULTS, lifetimeBudget, sunSynchronous } from '../missionOperations';
import { approaches, dailyRepeatAltitude, longestWaitDays, sunSynchronousInclination, timedOrbit, type Approach } from './orbits';

/**
 * Tries many designs with the calculations behind Verification and keeps the ones that pass the most checks.
 * The mission's requirements are never changed. Plain data in and out: the page runs this in a worker.
 */

export type SearchOptions = { orbit: boolean; sunSynchronousOnly: boolean; camera: boolean; imagingTime: boolean; power: boolean; radio: boolean };
export const DEFAULT_OPTIONS: SearchOptions = { orbit: true, sunSynchronousOnly: false, camera: true, imagingTime: true, power: true, radio: true };

/** Revisit is checked again over this many days, because two days can look good by luck. */
export const LONG_CHECK_DAYS = 60;
/** The time of day given to a new orbit's first pass: mid-morning light, as imaging satellites often use. */
export const PASS_HOUR = 10.5;

// Verification lets a battery, camera or radio grow for free, so the search charges mass for them. These are round
// figures from our own reading of NASA's Small Spacecraft Technology report (power and communications chapters), where
// battery packs run from about 58 to 250 Wh/kg and deployable panels from about 31 to 140 W/kg.
export const BATTERY_WH_PER_KG = 120;
export const PANEL_W_PER_KG = 70;
export const RADIO_MASS_KG = 0.3;
export const DISH_M = 3.7;

type RadioInputs = Pick<Spacecraft, 'txPowerW' | 'frequencyMHz' | 'bandwidthMHz' | 'txGainDb' | 'rxGainDb' | 'downlinkMbps'>;
export type Radio = { name: string; dish: boolean; inputs: RadioInputs };
/** Gain of a round dish that is 60% efficient. */
export const dishGainDb = (frequencyMHz: number) => Math.round(10 * (20 * Math.log10(Math.PI * DISH_M * frequencyMHz * 1e6 / 299792458) + 10 * Math.log10(0.6))) / 10;
const radio = (name: string, frequencyMHz: number, downlinkMbps: number, txGainDb: number): Radio => ({
  name, dish: true, inputs: { txPowerW: 2, frequencyMHz, bandwidthMHz: downlinkMbps, txGainDb, rxGainDb: dishGainDb(frequencyMHz), downlinkMbps }
});
export const RADIOS = [radio('S-band radio', 2250, 5, 6), radio('X-band radio', 8200, 25, 16), radio('Fast X-band radio', 8200, 100, 16)];

const RECORDERS_GB = [8, 16, 32, 64, 128, 256, 512, 1024, 2048];
const SCALES = [0.5, 0.75, 1, 1.5, 2];

export type Metrics = {
  massKg: number; detailM: number; waitDays: number; viewKm: number; dataGbPerDay: number; sentGbPerDay: number; sparePowerW: number; batteryLeftPct: number; propellantYears: number;
};
export type Candidate = {
  design: MissionDesign;
  metrics: Metrics;
  checks: { id: string; name: string; pass: boolean }[];
  passCount: number;
  /** The revisit requirement also holds over LONG_CHECK_DAYS, in daylight for an Earth observation mission. */
  holds: boolean;
  /** The propellant covers the mission's lifetime and disposal, as budgeted in Operations & Resources. */
  fuelLasts: boolean;
  radio: string | null; dish: boolean; sunSynchronous: boolean; repeatsDaily: boolean;
};
export type PickReason = 'closest' | 'lightest' | 'sharpest' | 'shortest' | 'most';
export type DesignPick = { reasons: PickReason[]; candidate: Candidate };
export type SearchResult = {
  tried: number; orbits: number; cameras: number;
  /** Designs that pass every check. */
  passing: number;
  base: Candidate; picks: DesignPick[];
  /** How many designs fail each check, most first. */
  failures: { name: string; count: number }[];
  daylight: boolean;
};

const round = (value: number, digits: number) => Number(value.toFixed(digits));
const unique = <T,>(items: T[], key: (item: T) => unknown = item => item) => [...new Map(items.map(item => [key(item), item])).values()];

type OrbitOption = { orbit: OrbitDesign; repeatsDaily: boolean };

export function orbitOptions(base: MissionDesign, options: SearchOptions): OrbitOption[] {
  const current: OrbitOption = { orbit: base.orbit, repeatsDaily: false };
  const place = targetCoordinates(base.mission.target);
  if (!options.orbit || !place) return [current];
  const isSunSynchronous = (orbit: OrbitDesign) => sunSynchronous(orbit) !== null;
  const nearTarget = Math.ceil(Math.max(Math.abs(place.lat), groundStation(base.mission.launchSite).lat) + 0.5);
  // Fly Sun-synchronous, as now, or just far enough north and south to pass the target many times a day.
  const inclinations: ((altitudeKm: number) => number | null)[] = [sunSynchronousInclination];
  if (!options.sunSynchronousOnly) {
    if (!isSunSynchronous(base.orbit)) inclinations.push(() => base.orbit.i);
    if (nearTarget < 80 && nearTarget !== base.orbit.i) inclinations.push(() => nearTarget);
  }
  const found: OrbitOption[] = options.sunSynchronousOnly && !isSunSynchronous(base.orbit) ? [] : [current];
  for (const inclinationAt of inclinations) {
    const repeats = [14, 15, 16].map(orbits => dailyRepeatAltitude(orbits, inclinationAt)).filter((altitude): altitude is number => altitude !== null && altitude >= 350 && altitude <= 1000);
    for (const altitudeKm of unique([base.orbit.altitudeKm, 450, 500, 600, 700, ...repeats])) {
      const inclination = inclinationAt(altitudeKm);
      if (inclination !== null) found.push({ orbit: timedOrbit(altitudeKm, inclination, place, PASS_HOUR), repeatsDaily: repeats.includes(altitudeKm) });
    }
  }
  return found;
}

const detailM = (payload: Payload, altitudeKm: number) => altitudeKm * 1000 * payload.detectorPitchUm * 1e-6 / (payload.focalLengthMm * 1e-3);

/** Cameras for one altitude: today's, one just sharp enough, and one sharper by half, each with up to twice the detector width. */
export function cameraOptions(base: MissionDesign, altitudeKm: number, options: SearchOptions): Payload[] {
  const { payload } = base;
  if (!options.camera) return [payload];
  const needed = altitudeKm * payload.detectorPitchUm / payload.resolutionM;
  const lengths = unique([payload.focalLengthMm, Math.ceil(needed / 5) * 5, Math.ceil(needed * 1.5 / 5) * 5]);
  const halfWidth = payload.focalLengthMm * Math.tan(payload.fovDeg * Math.PI / 360);
  return lengths.flatMap(focalLengthMm => [1, 1.5, 2].map(width => {
    if (focalLengthMm === payload.focalLengthMm && width === 1) return payload;
    const camera = { ...payload, focalLengthMm, fovDeg: round(2 * Math.atan(halfWidth * width / focalLengthMm) * 180 / Math.PI, 2) };
    // Optics kept to the same proportions grow in all three directions. A wider detector needs wider optics and more power.
    camera.massKg = round(payload.massKg * (focalLengthMm / payload.focalLengthMm) ** 3 * width, 2);
    camera.powerW = round(payload.powerW * width, 1);
    // More dots across, and more lines a second when each line covers less ground.
    camera.dataRateMbps = round(payload.dataRateMbps * width * detailM(payload, base.orbit.altitudeKm) / detailM(camera, altitudeKm), 1);
    return camera;
  }));
}

/** A known drag area belongs to today's panels. Other panels, turning with the Sun, add or take away 2/π of the difference. */
export const dragAreaWith = ({ dragAreaM2, panelAreaM2 }: Spacecraft, newPanelAreaM2: number) =>
  dragAreaM2 > 0 && newPanelAreaM2 !== panelAreaM2 ? Math.max(0.001, round(dragAreaM2 + 2 / Math.PI * (newPanelAreaM2 - panelAreaM2), 3)) : dragAreaM2;

const REASONS: { reason: PickReason; value: (candidate: Candidate) => number }[] = [
  { reason: 'closest', value: () => 0 },
  { reason: 'lightest', value: candidate => round(candidate.metrics.massKg, 1) },
  { reason: 'sharpest', value: candidate => round(candidate.metrics.detailM, 1) },
  { reason: 'shortest', value: candidate => round(candidate.metrics.waitDays, 1) },
  { reason: 'most', value: candidate => -round(candidate.metrics.sentGbPerDay, 2) }
];

/** How far a design is from the current one: a step for every input that changes, plus how much it changes. */
function distance(base: MissionDesign, design: MissionDesign) {
  const pairs: [number, number][] = [
    [base.orbit.altitudeKm, design.orbit.altitudeKm], [base.payload.focalLengthMm, design.payload.focalLengthMm],
    [base.payload.powerW, design.payload.powerW], [base.payload.dutyCyclePct, design.payload.dutyCyclePct],
    [base.spacecraft.batteryWh, design.spacecraft.batteryWh], [base.spacecraft.panelAreaM2, design.spacecraft.panelAreaM2],
    [base.spacecraft.downlinkMbps, design.spacecraft.downlinkMbps]
  ];
  let sum = Math.abs(base.orbit.i - design.orbit.i) / 20 + (Math.abs(base.orbit.i - design.orbit.i) > 1 ? 1 : 0) + (base.orbit.raan === design.orbit.raan ? 0 : 0.25);
  for (const [from, to] of pairs) if (from !== to) sum += 1 + Math.abs(Math.log2(Math.max(to, 1e-6) / Math.max(from, 1e-6))) / 2;
  return sum;
}

export function* searchDesigns(base: MissionDesign, options: SearchOptions): Generator<{ fraction: number; tried: number }, SearchResult> {
  const { mission } = base, place = targetCoordinates(mission.target);
  const daylight = mission.type === 'Earth Observation';
  const orbits = orbitOptions(base, options);

  const duties = options.imagingTime ? [1, 0.5, 0.2, 0.1, 0.05, 0.02].map(share => round(base.payload.dutyCyclePct * share, 2)) : [base.payload.dutyCyclePct];
  const scaled = (value: number, digits: number) => unique(SCALES.map(scale => round(value * scale, digits)));
  const batteries = options.power ? scaled(base.spacecraft.batteryWh, 0) : [base.spacecraft.batteryWh];
  const panels = options.power ? scaled(base.spacecraft.panelAreaM2, 2) : [base.spacecraft.panelAreaM2];
  const radios: (Radio | null)[] = options.radio ? [null, ...RADIOS] : [null];
  const panelKgPerM2 = SOLAR_CONSTANT * Math.max(0, base.spacecraft.solarEfficiency) / PANEL_W_PER_KG;

  type OrbitFacts = OrbitOption & { contacts: ReturnType<typeof missionContacts>; passes: Approach[]; sunSynchronous: boolean };
  type CameraFacts = { geometry: ReturnType<typeof missionGeometry>; waitDays: number };
  const orbitFacts = (option: OrbitOption, widestDeg: number): OrbitFacts => ({
    ...option, contacts: missionContacts(mission, option.orbit), sunSynchronous: sunSynchronous(option.orbit) !== null,
    passes: place ? approaches(option.orbit, place, LONG_CHECK_DAYS, widestDeg) : []
  });
  const cameraFacts = ({ orbit, passes }: OrbitFacts, payload: Payload): CameraFacts => {
    const geometry = missionGeometry(mission, payload, orbit);
    return { geometry, waitDays: geometry.accessFraction >= 1 && !daylight ? 0 : longestWaitDays(passes, Math.min(geometry.footprintDeg, geometry.horizonDeg), LONG_CHECK_DAYS, daylight) };
  };
  const assess = (facts: OrbitFacts, camera: CameraFacts, payload: Payload, spacecraft: Spacecraft, chosen: Radio | null): Candidate => {
    const { orbit } = facts, verification = systemVerification(mission, payload, spacecraft, orbit, undefined, { geometry: camera.geometry, contacts: facts.contacts });
    const fuel = lifetimeBudget(mission, payload, spacecraft, orbit, LIFETIME_DEFAULTS);
    return {
      design: { ...base, payload, spacecraft, orbit },
      metrics: {
        massKg: verification.massKg, detailM: verification.performance.gsdM, waitDays: camera.waitDays, viewKm: 2 * camera.geometry.footprintRadiusKm,
        dataGbPerDay: verification.comms.generatedGbPerDay,
        // Without enough signal nothing gets through, however long the contact.
        sentGbPerDay: verification.comms.marginDb < 0 ? 0 : Math.min(verification.comms.capacityGb, verification.comms.generatedGbPerDay),
        sparePowerW: verification.power.marginW, batteryLeftPct: verification.power.batteryMarginPct, propellantYears: fuel.supportedYears
      },
      checks: verification.checks.map(({ id, name, pass }) => ({ id, name, pass })), passCount: verification.passCount,
      holds: camera.waitDays <= mission.revisitDays + 1e-3, fuelLasts: fuel.marginMs >= 0,
      radio: chosen?.name ?? null, dish: chosen?.dish ?? false, sunSynchronous: facts.sunSynchronous, repeatsDaily: facts.repeatsDaily
    };
  };

  const baseFacts = orbitFacts({ orbit: base.orbit, repeatsDaily: false }, footprintCentralAngleDeg(base.orbit.altitudeKm, base.payload.fovDeg));
  const baseCandidate = assess(baseFacts, cameraFacts(baseFacts, base.payload), base.payload, base.spacecraft, null);

  let tried = 0, passing = 0, cameras = 0, bestScore = -1;
  let best: { candidate: Candidate; value: number; distance: number }[] = [];
  const failures = new Map<string, number>();

  for (const [index, option] of orbits.entries()) {
    const payloads = cameraOptions(base, option.orbit.altitudeKm, options);
    const facts = orbitFacts(option, Math.max(...payloads.map(payload => footprintCentralAngleDeg(option.orbit.altitudeKm, payload.fovDeg))));
    for (const camera of payloads) {
      cameras++;
      const seen = cameraFacts(facts, camera);
      for (const dutyCyclePct of duties) {
        const payload = dutyCyclePct === camera.dutyCyclePct ? camera : { ...camera, dutyCyclePct };
        const dailyGb = communicationsAnalysis(mission, payload, base.spacecraft, option.orbit, facts.contacts).generatedGbPerDay;
        const dataStorageGb = !options.radio || dailyGb <= base.spacecraft.dataStorageGb ? base.spacecraft.dataStorageGb : RECORDERS_GB.find(size => size >= dailyGb) ?? Math.ceil(dailyGb);
        for (const chosen of radios) for (const batteryWh of batteries) for (const panelAreaM2 of panels) {
          const addedKg = (batteryWh - base.spacecraft.batteryWh) / BATTERY_WH_PER_KG + (panelAreaM2 - base.spacecraft.panelAreaM2) * panelKgPerM2 + (chosen ? RADIO_MASS_KG : 0);
          // The rest of the bus cannot weigh less than nothing, so a much smaller battery stops saving mass there.
          const spacecraft: Spacecraft = { ...base.spacecraft, ...chosen?.inputs, batteryWh, panelAreaM2, dragAreaM2: dragAreaWith(base.spacecraft, panelAreaM2), dataStorageGb, dryMassKg: addedKg ? Math.max(0, round(base.spacecraft.dryMassKg + addedKg, 2)) : base.spacecraft.dryMassKg };
          const candidate = assess(facts, seen, payload, spacecraft, chosen);
          tried++;
          if (candidate.passCount === candidate.checks.length) passing++;
          for (const check of candidate.checks) if (!check.pass) failures.set(check.id, (failures.get(check.id) ?? 0) + 1);
          const score = candidate.passCount * 4 + (candidate.holds ? 2 : 0) + (candidate.fuelLasts ? 1 : 0);
          if (score < bestScore) continue;
          const away = distance(base, candidate.design);
          if (away === 0) continue;
          if (score > bestScore) { bestScore = score; best = []; }
          REASONS.forEach(({ value }, k) => {
            const own = value(candidate), kept = best[k];
            if (!kept || own < kept.value || (own === kept.value && away < kept.distance)) best[k] = { candidate, value: own, distance: away };
          });
        }
      }
    }
    yield { fraction: (index + 1) / orbits.length, tried };
  }

  const picks: DesignPick[] = [];
  best.forEach(({ candidate }, k) => {
    const same = picks.find(pick => pick.candidate === candidate);
    if (same) same.reasons.push(REASONS[k].reason); else picks.push({ reasons: [REASONS[k].reason], candidate });
  });
  const names = new Map(baseCandidate.checks.map(check => [check.id, check.name]));
  return {
    tried, orbits: orbits.length, cameras, passing, base: baseCandidate, picks, daylight,
    failures: [...failures].map(([id, count]) => ({ name: id === 'EPS-MARGIN' ? 'Power and battery margin' : names.get(id) ?? id, count })).sort((a, b) => b.count - a.count)
  };
}
