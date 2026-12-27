import { csvCell } from './files';
import { EARTH_RADIUS, MU, SIMULATION_EPOCH } from './orbit';
import { elevationDeg, findWindows, opsDate, orbitTrack, REFERENCE_STATIONS, siteOnEllipsoid, stationMaskDeg, type Site, type Station, type TimeWindow } from './access';
import { solarEciDirection, solarSubpoint } from './daynight';
import { atmosphericDensity, EARTH_J2 } from './orbitalLabDynamics';
import { orbitInputError, powerAnalysis, propulsionAnalysis, targetCoordinates, type Mission, type OrbitDesign, type Payload, type Spacecraft } from './engineering';

/**
 * Mission operations: when the spacecraft can see its target and its ground stations, what it should
 * do in each window, and what that does to battery, recorder and propellant over the plan.
 * All times are seconds from SIMULATION_EPOCH, the same epoch the Simulation workspace uses.
 */

export type Priority = 'image' | 'downlink' | 'both';
export type CaptureMode = 'target' | 'duty';

export type OpsSettings = {
  days: number;
  stations: Station[];
  captureMode: CaptureMode;
  maxOffNadirDeg: number;
  daylightOnly: boolean;
  priority: Priority;
  contactSetupS: number;
  maxContactGapH: number;
};

export type LifetimeSettings = {
  avoidanceMsPerYear: number; disposalPerigeeKm: number; reservePct: number;
  /** Counts the fuel a Sun-synchronous orbit needs to keep crossing the equator at the same time of day. */
  holdLocalTime: boolean;
  /** ΔV spent before the work starts: correcting the launcher's error and reaching the first orbit. */
  arrivalMs: number;
  /** Panels that turn with the Sun meet the wind at every angle. `false` holds them flat to it, the worst case. */
  panelsTurn: boolean;
  /** Tank pressure when full divided by when empty. 1 means the pressure is held constant. */
  pressureRatio: number;
  /** Share of a burn for which the average thruster is on. Thrusters that also steer switch off part of the time. */
  thrusterOnPct: number;
};
export const LIFETIME_DEFAULTS: LifetimeSettings = {
  avoidanceMsPerYear: 2, disposalPerigeeKm: 200, reservePct: 10, holdLocalTime: true, arrivalMs: 0, panelsTurn: true, pressureRatio: 3, thrusterOnPct: 100
};

/** Approximate locations of well-known ground-station sites. Listing one does not mean it can be booked. */
export const STATION_PRESETS: Station[] = [
  ...REFERENCE_STATIONS,
  { id: 'svalbard', name: 'Svalbard', lat: 78.23, lon: 15.39 },
  { id: 'fairbanks', name: 'Fairbanks', lat: 64.86, lon: -147.85 },
  { id: 'hartebeesthoek', name: 'Hartebeesthoek', lat: -25.89, lon: 27.69 },
  { id: 'punta-arenas', name: 'Punta Arenas', lat: -52.94, lon: -70.85 }
];

export const MIN_SUN_ELEVATION_DEG = 10;
export const MIN_ACTIVITY_S = 5;
export const DRAG_COEFFICIENT = 2.2;
/** Drag above this altitude is negligible for a budget. */
export const DRAG_CEILING_KM = 1000;
const STORAGE_RAISE_KM = 300;
const LOW_ORBIT_CEILING_KM = 2000;
const YEAR_S = 365.25 * 86400;
const RAD = Math.PI / 180;

/** Explains why a plan cannot be made, or returns null when it can. */
export function opsInputError(mission: Mission, payload: Payload, spacecraft: Spacecraft, orbit: OrbitDesign, settings: OpsSettings): string | null {
  const orbitError = orbitInputError(orbit);
  if (orbitError) return orbitError;
  const positive: [number, string][] = [
    [spacecraft.batteryWh, 'Battery capacity'], [spacecraft.dataStorageGb, 'Data storage'],
    [spacecraft.batteryDoDPct, 'Battery DoD'], [spacecraft.batteryEfficiencyPct, 'Battery efficiency']
  ];
  for (const [value, name] of positive) if (!Number.isFinite(value) || value <= 0) return `${name} must be greater than 0. Change it on the Spacecraft page.`;
  if (spacecraft.batteryDoDPct > 100 || spacecraft.batteryEfficiencyPct > 100) return 'Battery DoD and efficiency cannot be more than 100%. Change them on the Spacecraft page.';
  const nonNegative: [number, string][] = [
    [spacecraft.basePowerW, 'Base power'], [spacecraft.txPowerW, 'Transmitter power'], [spacecraft.downlinkMbps, 'Downlink rate'],
    [spacecraft.panelAreaM2, 'Solar panel area'], [spacecraft.solarEfficiency, 'Solar efficiency'], [spacecraft.solarDegradationPct, 'Solar degradation'], [spacecraft.solarLossPct, 'Solar losses'], [spacecraft.dragAreaM2, 'Drag area'],
    [spacecraft.settlingTimeS, 'Settling time'], [payload.powerW, 'Payload power'], [payload.dataRateMbps, 'Payload data rate']
  ];
  for (const [value, name] of nonNegative) if (!Number.isFinite(value) || value < 0) return `${name} cannot be negative.`;
  if (!Number.isFinite(payload.dutyCyclePct) || payload.dutyCyclePct < 0 || payload.dutyCyclePct > 100) return 'Payload duty cycle must be between 0 and 100%.';
  if (!Number.isFinite(mission.minElevationDeg) || mission.minElevationDeg < 0 || mission.minElevationDeg >= 90) return 'Minimum elevation must be at least 0° and less than 90°. Change it on the Mission page.';
  if (!Number.isFinite(mission.revisitDays) || mission.revisitDays <= 0) return 'The revisit requirement must be greater than 0. Change it on the Mission page.';
  if (!Number.isFinite(settings.days) || settings.days <= 0 || settings.days > 7) return 'The plan can cover up to 7 days.';
  if (!Number.isFinite(settings.maxOffNadirDeg) || settings.maxOffNadirDeg <= 0 || settings.maxOffNadirDeg > 60) return 'Maximum tilt must be more than 0° and at most 60°.';
  if (!Number.isFinite(settings.contactSetupS) || settings.contactSetupS < 0 || settings.contactSetupS > 600) return 'Contact set-up time must be between 0 and 600 seconds.';
  if (!Number.isFinite(settings.maxContactGapH) || settings.maxContactGapH <= 0) return 'The longest allowed contact gap must be greater than 0.';
  for (const station of settings.stations) {
    if (!Number.isFinite(station.lat) || Math.abs(station.lat) > 90 || !Number.isFinite(station.lon) || Math.abs(station.lon) > 180) return `${station.name} needs a latitude from −90 to 90 and a longitude from −180 to 180.`;
  }
  return null;
}

// ---------------------------------------------------------------- geometry

/** Angle at the spacecraft between straight down (towards Earth's centre) and the site. */
export function offNadirDeg(site: Site, ecef: number[]): number {
  const d = [site.position[0] - ecef[0], site.position[1] - ecef[1], site.position[2] - ecef[2]];
  const cos = -(d[0] * ecef[0] + d[1] * ecef[1] + d[2] * ecef[2]) / (Math.hypot(d[0], d[1], d[2]) * Math.hypot(ecef[0], ecef[1], ecef[2]));
  return Math.acos(Math.max(-1, Math.min(1, cos))) / RAD;
}

export function sunElevationDeg(lat: number, lon: number, date: Date): number {
  const sun = solarSubpoint(date);
  return Math.asin(Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) + Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD)) / RAD;
}

/** Local solar time in hours: 12 when the Sun is due north or south. */
export function localSolarHours(lon: number, date: Date): number {
  return (((lon - solarSubpoint(date).lon) / 15 + 12) % 24 + 24) % 24;
}

export type Contact = TimeWindow & { station: string; maxElevationDeg: number };
export type Opportunity = TimeWindow & { sunElevationDeg: number; localSolarHours: number };
export type Access = { durationS: number; periodS: number; eclipses: TimeWindow[]; contacts: Contact[]; opportunities: Opportunity[]; targetKnown: boolean };

/** Turning the orbit plane east by raanShift looks the same as moving the target west by that angle. */
function targetPasses(track: ReturnType<typeof orbitTrack>, target: { lat: number; lon: number }, mission: Mission, settings: Pick<OpsSettings, 'days' | 'maxOffNadirDeg'>, raanShift = 0): Opportunity[] {
  const site = siteOnEllipsoid(target.lat, target.lon - raanShift);
  return findWindows(t => {
    const { ecef } = track.position(t);
    return Math.min(settings.maxOffNadirDeg - offNadirDeg(site, ecef), elevationDeg(site, ecef) - mission.minElevationDeg);
  }, settings.days * 86400, track.step).map(window => {
    const middle = opsDate((window.start + window.end) / 2);
    return { ...window, sunElevationDeg: sunElevationDeg(target.lat, target.lon, middle), localSolarHours: localSolarHours(target.lon, middle) };
  });
}

const isUsable = (pass: Opportunity, daylightOnly: boolean) => pass.end - pass.start >= MIN_ACTIVITY_S && (!daylightOnly || pass.sunElevationDeg >= MIN_SUN_ELEVATION_DEG);

/** Finds eclipses, station contacts and target passes on the propagated orbit. */
export function computeAccess(mission: Mission, orbit: OrbitDesign, settings: Pick<OpsSettings, 'days' | 'stations' | 'maxOffNadirDeg'>): Access {
  const durationS = settings.days * 86400;
  const track = orbitTrack(orbit), { position, step } = track;
  const eclipses = findWindows(t => {
    const { eci } = position(t), sun = solarEciDirection(opsDate(t));
    const along = eci[0] * sun.x + eci[1] * sun.y + eci[2] * sun.z;
    const across = Math.hypot(eci[0] - along * sun.x, eci[1] - along * sun.y, eci[2] - along * sun.z);
    return Math.min(EARTH_RADIUS - across, -along);
  }, durationS, step);

  const stationMask = stationMaskDeg(mission.minElevationDeg);
  const contacts = settings.stations.flatMap(station => {
    const site = siteOnEllipsoid(station.lat, station.lon);
    return findWindows(t => elevationDeg(site, position(t).ecef) - stationMask, durationS, step).map(window => {
      let maxElevationDeg = 0;
      for (let i = 0; i <= 40; i++) maxElevationDeg = Math.max(maxElevationDeg, elevationDeg(site, position(window.start + (window.end - window.start) * i / 40).ecef));
      return { ...window, station: station.name, maxElevationDeg };
    });
  }).sort((a, b) => a.start - b.start);

  const target = targetCoordinates(mission.target);
  const opportunities = target ? targetPasses(track, target, mission, settings) : [];
  return { durationS, periodS: 2 * Math.PI * Math.sqrt(orbit.a ** 3 / MU), eclipses, contacts, opportunities, targetKnown: target !== null };
}

// ---------------------------------------------------------------- plan

export type SkipReason = 'dark' | 'short' | 'contact' | 'battery' | 'recorder';
export type ImageActivity = TimeWindow & {
  status: 'planned' | 'skipped'; reason?: SkipReason;
  /** Data the camera produces, and the part that did not fit in the recorder. */
  producedGb: number; lostGb: number;
  /** When the last byte reached the ground, or null if that is after the plan ends. */
  deliveredAt: number | null;
};
export type ContactActivity = Contact & { usableS: number };
export type ResourcePoint = { t: number; batteryWh: number; storageGb: number; recordedGb: number; lostGb: number; deliveredGb: number; unmetWh: number };
export type PlanCase = { solarFactor: number; storageFactor: number; noContactUntilS: number };
export const NOMINAL_CASE: PlanCase = { solarFactor: 1, storageFactor: 1, noContactUntilS: 0 };

/** Removes the cuts from each window, keeping pieces of at least the minimum length. */
export function subtractWindows(windows: TimeWindow[], cuts: TimeWindow[], minimum = 0): TimeWindow[] {
  let pieces = windows;
  for (const cut of cuts) {
    pieces = pieces.flatMap(piece => cut.end <= piece.start || cut.start >= piece.end ? [piece] : [
      { start: piece.start, end: Math.max(piece.start, cut.start) }, { start: Math.min(piece.end, cut.end), end: piece.end }
    ].filter(part => part.end > part.start));
  }
  return pieces.filter(piece => piece.end - piece.start >= minimum && piece.end > piece.start);
}

export type ResourceModel = {
  durationS: number; batteryWh: number; storageGb: number; generationW: number; chargeEfficiency: number;
  baseW: number; payloadW: number; txW: number; imageGbPerS: number; downlinkGbPerS: number;
};

/**
 * Battery and recorder over the plan, starting with a full battery and an empty recorder. Power and data
 * rates are constant between events, so each stretch is integrated exactly, including the moment a limit is hit.
 */
export function simulateResources(model: ResourceModel, eclipses: TimeWindow[], images: TimeWindow[], downlinks: TimeWindow[]): ResourcePoint[] {
  type Change = { t: number; dark: number; imaging: number; sending: number };
  const changes: Change[] = [];
  const add = (windows: TimeWindow[], key: 'dark' | 'imaging' | 'sending') => {
    for (const window of windows) for (const [t, delta] of [[window.start, 1], [window.end, -1]]) changes.push({ t, dark: 0, imaging: 0, sending: 0, [key]: delta });
  };
  add(eclipses, 'dark'); add(images, 'imaging'); add(downlinks, 'sending');
  changes.push({ t: model.durationS, dark: 0, imaging: 0, sending: 0 });
  changes.sort((a, b) => a.t - b.t);

  let state: ResourcePoint = { t: 0, batteryWh: model.batteryWh, storageGb: 0, recordedGb: 0, lostGb: 0, deliveredGb: 0, unmetWh: 0 };
  const points = [state];
  let dark = 0, imaging = 0, sending = 0;
  const advance = (until: number) => {
    while (until - state.t > 1e-9) {
      const net = (dark > 0 ? 0 : model.generationW) - model.baseW - (imaging > 0 ? model.payloadW : 0) - (sending > 0 ? model.txW : 0);
      let batteryRate = (net > 0 ? net * model.chargeEfficiency : net) / 3600, unmetRate = 0;
      if (batteryRate > 0 && state.batteryWh >= model.batteryWh) batteryRate = 0;
      if (batteryRate < 0 && state.batteryWh <= 0) { unmetRate = -batteryRate; batteryRate = 0; }
      const incoming = imaging > 0 ? model.imageGbPerS : 0, link = sending > 0 ? model.downlinkGbPerS : 0;
      const full = state.storageGb >= model.storageGb, empty = state.storageGb <= 0;
      const outgoing = empty ? Math.min(link, incoming) : link;
      const recording = full ? Math.min(incoming, outgoing) : incoming;
      const storageRate = recording - outgoing;
      let dt = until - state.t;
      let hit: Partial<ResourcePoint> = {};
      const limit = (time: number, value: Partial<ResourcePoint>) => { if (time < dt) { dt = time; hit = value; } else if (time === dt) hit = { ...hit, ...value }; };
      if (batteryRate > 0) limit((model.batteryWh - state.batteryWh) / batteryRate, { batteryWh: model.batteryWh });
      if (batteryRate < 0) limit(state.batteryWh / -batteryRate, { batteryWh: 0 });
      if (storageRate > 0) limit((model.storageGb - state.storageGb) / storageRate, { storageGb: model.storageGb });
      if (storageRate < 0) limit(state.storageGb / -storageRate, { storageGb: 0 });
      state = {
        t: state.t + dt, batteryWh: state.batteryWh + batteryRate * dt, storageGb: state.storageGb + storageRate * dt,
        recordedGb: state.recordedGb + recording * dt, lostGb: state.lostGb + (incoming - recording) * dt,
        deliveredGb: state.deliveredGb + outgoing * dt, unmetWh: state.unmetWh + unmetRate * dt, ...hit
      };
      points.push(state);
    }
  };
  for (const change of changes) {
    advance(Math.min(change.t, model.durationS));
    dark += change.dark; imaging += change.imaging; sending += change.sending;
  }
  return points;
}

export function resourceAt(points: ResourcePoint[], t: number): ResourcePoint {
  let low = 0, high = points.length - 1;
  while (high - low > 1) { const middle = (low + high) >> 1; if (points[middle].t <= t) low = middle; else high = middle; }
  const a = points[low], b = points[high], f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  const mix = (key: keyof ResourcePoint) => a[key] + (b[key] - a[key]) * f;
  return { t, batteryWh: mix('batteryWh'), storageGb: mix('storageGb'), recordedGb: mix('recordedGb'), lostGb: mix('lostGb'), deliveredGb: mix('deliveredGb'), unmetWh: mix('unmetWh') };
}

export type OperationsPlan = {
  durationS: number; images: ImageActivity[]; contacts: ContactActivity[]; eclipses: TimeWindow[]; points: ResourcePoint[];
  batteryCapacityWh: number; batteryFloorPct: number; lowestBatteryPct: number; unmetWh: number;
  storageCapacityGb: number; peakStorageGb: number; endStorageGb: number;
  demandGb: number; recordedGb: number; lostGb: number; refusedGb: number; deliveredGb: number; downlinkCapacityGb: number;
  contactSeconds: number; longestContactGapS: number; longestImageGapS: number; worstDeliveryDelayS: number | null; undeliveredImages: number;
};

const longestGap = (windows: TimeWindow[], duration: number) => {
  let previous = 0, gap = 0;
  for (const window of windows) { gap = Math.max(gap, window.start - previous); previous = Math.max(previous, window.end); }
  return Math.max(gap, duration - previous);
};

/** Chooses what to do in each window, then follows battery and recorder through the plan. */
export function planOperations(access: Access, mission: Mission, payload: Payload, spacecraft: Spacecraft, orbit: OrbitDesign, settings: OpsSettings, planCase: PlanCase = NOMINAL_CASE): OperationsPlan {
  const { durationS } = access;
  const imageGbPerS = payload.dataRateMbps / 8000, downlinkGbPerS = spacecraft.downlinkMbps / 8000;
  const model: ResourceModel = {
    durationS, batteryWh: spacecraft.batteryWh, storageGb: spacecraft.dataStorageGb * planCase.storageFactor,
    generationW: powerAnalysis(mission, payload, spacecraft, orbit).sunlitGenerationW * planCase.solarFactor,
    chargeEfficiency: spacecraft.batteryEfficiencyPct / 100, baseW: spacecraft.basePowerW, payloadW: payload.powerW, txW: spacecraft.txPowerW,
    imageGbPerS, downlinkGbPerS
  };
  const batteryFloorPct = 100 - spacecraft.batteryDoDPct, floorWh = model.batteryWh * batteryFloorPct / 100;

  // One transmitter: where stations overlap, stay with the first until it sets.
  let linkFreeAt = planCase.noContactUntilS;
  const links = access.contacts.map(contact => {
    const start = Math.max(contact.start, linkFreeAt) + settings.contactSetupS;
    if (contact.end <= start) return { contact, link: null };
    linkFreeAt = contact.end;
    return { contact, link: { start, end: contact.end } };
  });
  const linkWindows = links.flatMap(({ link }) => link ? [link] : []);

  const requested: (TimeWindow & { reason?: SkipReason })[] = settings.captureMode === 'target'
    ? access.opportunities.map(({ start, end, sunElevationDeg: sun }) => ({ start, end, reason: settings.daylightOnly && sun < MIN_SUN_ELEVATION_DEG ? 'dark' as const : undefined }))
    : payload.dutyCyclePct > 0
      ? Array.from({ length: Math.ceil(durationS / access.periodS) }, (_, k) => ({ start: k * access.periodS, end: Math.min(durationS, (k + payload.dutyCyclePct / 100) * access.periodS) }))
      : [];
  const images: ImageActivity[] = requested.map(window => {
    const activity = (w: TimeWindow, reason?: SkipReason): ImageActivity => ({ start: w.start, end: w.end, status: reason ? 'skipped' : 'planned', reason, producedGb: (w.end - w.start) * imageGbPerS, lostGb: 0, deliveredAt: null });
    if (window.reason) return activity(window, window.reason);
    if (window.end - window.start < MIN_ACTIVITY_S) return activity(window, 'short');
    if (settings.priority !== 'downlink') return activity(window);
    const pad = spacecraft.settlingTimeS;
    const free = subtractWindows([window], linkWindows.map(link => ({ start: link.start - pad, end: link.end + pad })), MIN_ACTIVITY_S);
    if (!free.length) return activity(window, 'contact');
    return activity(free.reduce((best, piece) => piece.end - piece.start > best.end - best.start ? piece : best));
  });

  const run = () => {
    const planned = images.filter(image => image.status === 'planned');
    const pad = spacecraft.settlingTimeS;
    const downlinks = settings.priority === 'image' ? subtractWindows(linkWindows, planned.map(image => ({ start: image.start - pad, end: image.end + pad }))) : linkWindows;
    return { downlinks, points: simulateResources(model, access.eclipses, planned, downlinks) };
  };
  let result = run();
  // Dropping an image only changes what follows it, so settle the earliest problem first and look again.
  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    if (image.status !== 'planned') continue;
    const before = resourceAt(result.points, image.start);
    const lowest = Math.min(before.batteryWh, resourceAt(result.points, image.end).batteryWh, ...result.points.filter(p => p.t > image.start && p.t < image.end).map(p => p.batteryWh));
    const reason: SkipReason | null = lowest < floorWh - 1e-9 ? 'battery' : imageGbPerS > 0 && before.storageGb >= model.storageGb * (1 - 1e-6) ? 'recorder' : null;
    if (reason) { image.status = 'skipped'; image.reason = reason; result = run(); }
  }

  const { points, downlinks } = result, end = points[points.length - 1];
  let worstDeliveryDelayS: number | null = null, undeliveredImages = 0;
  for (const image of images) {
    if (image.status !== 'planned') continue;
    const after = resourceAt(points, image.end);
    image.lostGb = after.lostGb - resourceAt(points, image.start).lostGb;
    // The recorder is first in, first out: an image is down once everything recorded up to its end is down.
    const tolerance = 1e-9 * Math.max(1, after.recordedGb);
    const index = points.findIndex(p => p.t >= image.end && p.deliveredGb >= after.recordedGb - tolerance);
    if (index < 0) { undeliveredImages++; continue; }
    const b = points[index], a = points[Math.max(0, index - 1)];
    const crossing = b.deliveredGb > a.deliveredGb ? a.t + (b.t - a.t) * Math.max(0, Math.min(1, (after.recordedGb - a.deliveredGb) / (b.deliveredGb - a.deliveredGb))) : b.t;
    image.deliveredAt = Math.max(image.end, crossing);
    worstDeliveryDelayS = Math.max(worstDeliveryDelayS ?? 0, image.deliveredAt - image.end);
  }
  const contacts = links.map(({ contact, link }) => ({ ...contact, usableS: link ? downlinks.reduce((sum, d) => sum + Math.max(0, Math.min(d.end, link.end) - Math.max(d.start, link.start)), 0) : 0 }));
  const planned = images.filter(image => image.status === 'planned');
  const refusedGb = images.filter(image => image.reason === 'recorder').reduce((sum, image) => sum + image.producedGb, 0);
  const contactSeconds = contacts.reduce((sum, contact) => sum + contact.usableS, 0);
  return {
    durationS, images, contacts, eclipses: access.eclipses, points,
    batteryCapacityWh: model.batteryWh, batteryFloorPct, lowestBatteryPct: Math.min(...points.map(p => p.batteryWh)) / model.batteryWh * 100, unmetWh: end.unmetWh,
    storageCapacityGb: model.storageGb, peakStorageGb: Math.max(...points.map(p => p.storageGb)), endStorageGb: end.storageGb,
    demandGb: end.recordedGb + end.lostGb + refusedGb, recordedGb: end.recordedGb, lostGb: end.lostGb, refusedGb, deliveredGb: end.deliveredGb,
    downlinkCapacityGb: contactSeconds * downlinkGbPerS, contactSeconds,
    longestContactGapS: longestGap(contacts.filter(contact => contact.usableS > 0), durationS), longestImageGapS: longestGap(planned, durationS),
    worstDeliveryDelayS, undeliveredImages
  };
}

/**
 * Tries orbit planes every 10° and returns the one with the most usable target passes in the plan,
 * or null when none beats the current orbit.
 */
export function suggestRaan(mission: Mission, orbit: OrbitDesign, settings: OpsSettings): { raan: number; passes: number } | null {
  const target = targetCoordinates(mission.target);
  if (!target) return null;
  const track = orbitTrack(orbit);
  const rate = (raan: number) => {
    const passes = targetPasses(track, target, mission, settings, raan - orbit.raan).filter(pass => isUsable(pass, settings.daylightOnly));
    return { raan, passes: passes.length, seconds: passes.reduce((sum, pass) => sum + pass.end - pass.start, 0) };
  };
  let best = rate(orbit.raan);
  const current = best.passes;
  for (let raan = 0; raan < 360; raan += 10) {
    const candidate = rate(raan);
    if (candidate.passes > best.passes || (candidate.passes === best.passes && best.passes > current && candidate.seconds > best.seconds)) best = candidate;
  }
  return best.passes > current ? { raan: best.raan, passes: best.passes } : null;
}

// ---------------------------------------------------------------- propellant

export type SunSynchronous = {
  /** Local solar time at which the satellite crosses the equator going north, in hours. */
  ascendingHour: number;
  /** How fast the Sun's gravity tilts the orbit while the local time is held. Negative lowers the inclination. */
  inclinationDegPerYear: number;
  /** ΔV to undo that tilt. */
  upkeepMsPerYear: number;
};

const SUN_DEG_PER_DAY = 360 / 365.2422;
/** k₂: how strongly the solid Earth's own gravity answers a tide (IERS Conventions 2010: 0.30). */
export const EARTH_LOVE_NUMBER = 0.3;
/** The poles are this much closer to Earth's centre than the equator. */
const POLE_DROP_KM = 21.385;
/** The Sun's mean direction along the equator at the start of the simulation, in degrees. Local time follows it. */
const MEAN_SUN_DEG = 280.46646 + 0.98564736 * (Date.parse(SIMULATION_EPOCH) / 86400000 + 2440587.5 - 2451545);
/** The node that makes an orbit cross the equator going north at this local time. */
export const raanForAscendingHour = (hour: number) => ((MEAN_SUN_DEG + (hour - 12) * 15) % 360 + 360) % 360;

/**
 * A Sun-synchronous orbit turns with the Sun, so the Sun always pulls on it from the same side and slowly tilts it.
 * The tilt then lets the local time drift. The Sun's torque, averaged over one orbit and then over one year, gives
 * di/dt = ¾·(n☉²/n)·cos⁴(ε/2)·sin i·sin 2(node − Sun)·(1 + k₂·(R/a)⁵). The last factor is the bulge the Sun raises
 * in the solid Earth: its pull has the same shape as the Sun's own, k₂·(R/a)⁵ times the size. McKinley (ISSFD 2007)
 * shows it matters for Sun-synchronous orbits. Ocean tides are left out. The Moon is not locked to the orbit in this
 * way, so it mostly averages out and is left out. Null when the orbit does not turn within 5% of the Sun's rate.
 */
export function sunSynchronous(orbit: OrbitDesign): SunSynchronous | null {
  const meanMotion = Math.sqrt(MU / orbit.a ** 3), i = orbit.i * Math.PI / 180, day = 86400, degrees = 180 / Math.PI;
  const nodeDegPerDay = -1.5 * meanMotion * EARTH_J2 * (EARTH_RADIUS / (orbit.a * (1 - orbit.e ** 2))) ** 2 * Math.cos(i) * day * degrees;
  if (!(Math.abs(nodeDegPerDay / SUN_DEG_PER_DAY - 1) <= 0.05)) return null;
  const ahead = (orbit.raan - MEAN_SUN_DEG) / degrees, sunMotion = SUN_DEG_PER_DAY / degrees / day, tilt = 23.439 / degrees;
  const perYear = 0.75 * sunMotion ** 2 / meanMotion * Math.cos(tilt / 2) ** 4 * Math.sin(i) * Math.sin(2 * ahead) * (1 + EARTH_LOVE_NUMBER * (EARTH_RADIUS / orbit.a) ** 5) * YEAR_S;
  return {
    ascendingHour: ((12 + ahead * degrees / 15) % 24 + 24) % 24,
    inclinationDegPerYear: perYear * degrees,
    upkeepMsPerYear: Math.abs(perYear) * Math.sqrt(MU / orbit.a) * 1000
  };
}

export type LifetimeBudget = {
  availableMs: number; arrivalMs: number; dragMsPerYear: number; dragAreaM2: number; dragMs: number; avoidanceMs: number;
  /** Null when the orbit is not Sun-synchronous. `planeMs` is 0 when the local time is left to drift. */
  sunSynchronous: SunSynchronous | null; planeMs: number;
  disposalMs: number; disposalKind: 'lower' | 'raise'; reserveMs: number; requiredMs: number; marginMs: number; supportedYears: number;
};

/**
 * Splits the available ΔV over reaching the first orbit, drag make-up, avoidance manoeuvres, disposal and a reserve. `activity` is the
 * activity index to hold for the whole mission; left out, air density is for medium solar activity. `dragFactor` multiplies the drag.
 */
export function lifetimeBudget(mission: Mission, payload: Payload, spacecraft: Spacecraft, orbit: OrbitDesign, settings: LifetimeSettings, activity?: number, dragFactor = 1): LifetimeBudget {
  const propulsion = propulsionAnalysis(spacecraft, payload.massKg);
  const perigeeKm = orbit.a * (1 - orbit.e) - EARTH_RADIUS, apogeeRadius = orbit.a * (1 + orbit.e);
  const faces = [spacecraft.busWidthM * spacecraft.busHeightM, spacecraft.busWidthM * spacecraft.busDepthM, spacecraft.busHeightM * spacecraft.busDepthM];
  // A panel that faces the Sun turns once per orbit against the wind, so it shows 2/π of its area on average. That is
  // for the Sun in the orbit plane; at any other angle it shows less.
  const dragAreaM2 = spacecraft.dragAreaM2 > 0 ? spacecraft.dragAreaM2 : Math.max(0, spacecraft.panelAreaM2) * (settings.panelsTurn ? 2 / Math.PI : 1) + Math.max(0, ...faces);
  // Air density depends on the height above the ground, and the ground is lower away from the equator.
  const airHeightKm = perigeeKm + POLE_DROP_KM * Math.sin(orbit.i * Math.PI / 180) ** 2 / 2;
  const speedMs = Math.sqrt(MU / (perigeeKm + EARTH_RADIUS)) * 1000;
  // Perigee density for the whole orbit and the lighter end-of-life mass both overestimate drag.
  const dragMsPerYear = perigeeKm > DRAG_CEILING_KM || propulsion.dryPlusPayloadKg <= 0 ? 0
    : dragFactor * 0.5 * atmosphericDensity(airHeightKm, activity) * speedMs ** 2 * DRAG_COEFFICIENT * dragAreaM2 / propulsion.dryPlusPayloadKg * YEAR_S;
  const speed = (radius: number, a: number) => Math.sqrt(MU * (2 / radius - 1 / a)) * 1000;
  const disposalKind = perigeeKm <= LOW_ORBIT_CEILING_KM ? 'lower' : 'raise';
  let disposalMs: number;
  if (disposalKind === 'lower') {
    const newPerigee = EARTH_RADIUS + settings.disposalPerigeeKm;
    disposalMs = settings.disposalPerigeeKm >= perigeeKm ? 0 : speed(apogeeRadius, orbit.a) - speed(apogeeRadius, (apogeeRadius + newPerigee) / 2);
  } else {
    const r1 = orbit.a, r2 = orbit.a + STORAGE_RAISE_KM, transfer = (r1 + r2) / 2;
    disposalMs = speed(r1, transfer) - speed(r1, r1) + speed(r2, r2) - speed(r2, transfer);
  }
  const synchronous = sunSynchronous(orbit), planeMsPerYear = settings.holdLocalTime && synchronous ? synchronous.upkeepMsPerYear : 0;
  const years = Math.max(0, mission.lifetimeYears), yearly = dragMsPerYear + settings.avoidanceMsPerYear + planeMsPerYear, factor = 1 + settings.reservePct / 100;
  const dragMs = dragMsPerYear * years, avoidanceMs = settings.avoidanceMsPerYear * years, planeMs = planeMsPerYear * years;
  const arrivalMs = settings.arrivalMs;
  const reserveMs = (arrivalMs + dragMs + avoidanceMs + planeMs + disposalMs) * settings.reservePct / 100;
  const requiredMs = arrivalMs + dragMs + avoidanceMs + planeMs + disposalMs + reserveMs;
  const forUpkeep = propulsion.deltaVms / factor - disposalMs - arrivalMs;
  return {
    availableMs: propulsion.deltaVms, arrivalMs, dragMsPerYear, dragAreaM2, dragMs, avoidanceMs, sunSynchronous: synchronous, planeMs, disposalMs, disposalKind, reserveMs, requiredMs,
    marginMs: propulsion.deltaVms - requiredMs, supportedYears: forUpkeep <= 0 ? 0 : yearly > 0 ? forUpkeep / yearly : Infinity
  };
}

/**
 * Seconds of burning to use the first `usedKg` of propellant. In a simple tank the gas behind the propellant expands
 * as it empties (p·V constant), and flow falls with the pressure: flow = full-tank flow ÷ (1 + (ratio − 1)·used/total).
 * `thrustN` is the thrust with a full tank. Specific impulse is held constant.
 */
export function thrusterTimeS(spacecraft: Spacecraft, usedKg: number, { pressureRatio, thrusterOnPct }: Pick<LifetimeSettings, 'pressureRatio' | 'thrusterOnPct'>): number {
  const { massFlowKgs } = propulsionAnalysis(spacecraft, 0);
  if (!(massFlowKgs > 0) || !(usedKg > 0)) return 0;
  return usedKg / (massFlowKgs * thrusterOnPct / 100) * (1 + (pressureRatio - 1) * usedKg / spacecraft.propellantKg / 2);
}

export function lifetimeInputError(settings: LifetimeSettings): string | null {
  if (!Number.isFinite(settings.avoidanceMsPerYear) || settings.avoidanceMsPerYear < 0) return 'The avoidance allowance cannot be negative.';
  if (!Number.isFinite(settings.disposalPerigeeKm) || settings.disposalPerigeeKm < 0) return 'The disposal perigee cannot be negative.';
  if (!Number.isFinite(settings.reservePct) || settings.reservePct < 0) return 'The reserve cannot be negative.';
  if (!Number.isFinite(settings.arrivalMs) || settings.arrivalMs < 0) return 'The ΔV for reaching the first orbit cannot be negative.';
  if (!Number.isFinite(settings.pressureRatio) || settings.pressureRatio < 1) return 'The tank pressure drop must be 1 or more.';
  if (!(settings.thrusterOnPct > 0 && settings.thrusterOnPct <= 100)) return 'Thruster on-time must be above 0% and at most 100%.';
  return null;
}

// ---------------------------------------------------------------- assessment

export type OpsCheck = { id: string; name: string; value: string; limit: string; pass: boolean | null };

export function assessPlan(plan: OperationsPlan, mission: Mission, settings: OpsSettings, budget: LifetimeBudget | null): OpsCheck[] {
  const missedGb = plan.lostGb + plan.refusedGb;
  const imagesApply = settings.captureMode === 'target' && plan.durationS >= mission.revisitDays * 86400;
  return [
    { id: 'OPS-BATTERY', name: 'Lowest battery charge', value: `${plan.lowestBatteryPct.toFixed(1)}%`, limit: `at least ${plan.batteryFloorPct.toFixed(0)}%`, pass: plan.lowestBatteryPct >= plan.batteryFloorPct - 1e-6 && plan.unmetWh === 0 },
    { id: 'OPS-RECORDER', name: 'Data with no room on board', value: `${missedGb.toFixed(2)} GB`, limit: 'none', pass: missedGb < 1e-9 },
    { id: 'OPS-DOWNLINK', name: 'Downlink capacity', value: `${plan.downlinkCapacityGb.toFixed(2)} GB`, limit: `at least ${plan.demandGb.toFixed(2)} GB`, pass: plan.downlinkCapacityGb >= plan.demandGb - 1e-9 },
    { id: 'OPS-CONTACT', name: 'Longest time without contact', value: `${(plan.longestContactGapS / 3600).toFixed(1)} h`, limit: `at most ${settings.maxContactGapH} h`, pass: plan.longestContactGapS <= settings.maxContactGapH * 3600 },
    { id: 'OPS-IMAGING', name: 'Longest time without a target image', value: imagesApply ? `${(plan.longestImageGapS / 86400).toFixed(2)} days` : settings.captureMode === 'duty' ? 'Not tied to the target' : 'Plan is too short', limit: `at most ${mission.revisitDays} days`, pass: imagesApply ? plan.images.some(image => image.status === 'planned') && plan.longestImageGapS <= mission.revisitDays * 86400 : null },
    { id: 'OPS-PROPELLANT', name: 'Lifetime ΔV margin', value: budget ? `${budget.marginMs.toFixed(0)} m/s` : 'Check the inputs', limit: 'at least 0 m/s', pass: budget ? budget.marginMs >= 0 : null }
  ];
}

export const CONTINGENCIES: { id: string; name: string; planCase: PlanCase }[] = [
  { id: 'nominal', name: 'Everything works', planCase: NOMINAL_CASE },
  { id: 'no-contact', name: 'No contact on day 1', planCase: { ...NOMINAL_CASE, noContactUntilS: 86400 } },
  { id: 'half-solar', name: 'Half the solar power', planCase: { ...NOMINAL_CASE, solarFactor: 0.5 } },
  { id: 'half-recorder', name: 'Half the recorder', planCase: { ...NOMINAL_CASE, storageFactor: 0.5 } }
];

export const SKIP_REASONS: Record<SkipReason, string> = {
  dark: 'Target too dark', short: 'Pass too short', contact: 'Ground contact has priority', battery: 'Battery below reserve', recorder: 'Recorder full'
};

export function planCsv(plan: OperationsPlan): string {
  const iso = (t: number) => opsDate(t).toISOString().slice(0, 19) + 'Z';
  const rows = [
    ...plan.contacts.map(c => ({ start: c.start, cells: ['Ground contact', iso(c.start), iso(c.end), (c.end - c.start).toFixed(0), c.usableS > 0 ? 'Planned' : 'Skipped', `${c.station}; peak ${c.maxElevationDeg.toFixed(0)} deg; ${c.usableS.toFixed(0)} s sending data`] })),
    ...plan.images.map(i => ({ start: i.start, cells: ['Image', iso(i.start), iso(i.end), (i.end - i.start).toFixed(0), i.status === 'planned' ? 'Planned' : 'Skipped', i.reason ? SKIP_REASONS[i.reason] : `${i.producedGb.toFixed(3)} GB; ${i.deliveredAt === null ? 'not on the ground by the end of the plan' : 'on the ground ' + iso(i.deliveredAt)}`] })),
    ...plan.eclipses.map(e => ({ start: e.start, cells: ['Eclipse', iso(e.start), iso(e.end), (e.end - e.start).toFixed(0), '', ''] }))
  ].sort((a, b) => a.start - b.start);
  return [['Activity', 'Start (UTC)', 'End (UTC)', 'Duration (s)', 'Status', 'Details'], ...rows.map(row => row.cells)].map(cells => cells.map(csvCell).join(',')).join('\r\n');
}
