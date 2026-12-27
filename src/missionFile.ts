/**
 * Turns a mission into a short code and back. The same code is kept in browser storage and carried by share
 * links, so there is one format and one validator. A code from a link was written by someone else: nothing
 * from it is used until every value has passed the checks below.
 */
import { orbitFromAltitude, orbitInputError, type Mission, type OrbitDesign, type Payload, type Spacecraft } from './engineering';

export type MissionDesign = {
  mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign;
  maneuver: { altitudeKm: number; inclinationDeg: number };
};

export const MISSION_TYPES = ['Earth Observation', 'Communications', 'Weather & Climate', 'Science', 'Technology Demonstration'];

const VERSION = 3;
const MAX_TEXT = 120;
/** A real mission is well under 2,000 characters, even with long names in a non-Latin script. */
const MAX_CODE = 8_000;
const LINK_PREFIX = '#mission=';

type TextField = { key: string; label: string; options?: string[] };
/** `added` marks an input that older missions do not hold: the first version with it, and the value that leaves an older mission's results unchanged. */
type NumberField = { key: string; label: string; unit: string; min: number; max: number; added?: { version: number; before: number } };
export type InputField = TextField | NumberField;
const text = (key: string, label: string, options?: string[]): TextField => ({ key, label, options });
const num = (key: string, label: string, unit: string, max: number, min = 0): NumberField => ({ key, label, unit, min, max });

/**
 * Every input of a design, in the order it is stored. Links already sent depend on this order: never reorder or
 * remove an entry. To insert one, raise VERSION and mark the entry with `added`. The limits only keep out
 * values that no page can use. Whether a design is any good is for Verification to say.
 */
export const INPUT_FIELDS = {
  mission: [
    text('name', 'Mission name'), text('type', 'Mission type', MISSION_TYPES), text('target', 'Target / region'),
    num('revisitDays', 'Revisit requirement', 'days', 10_000), num('lifetimeYears', 'Mission lifetime', 'years', 1_000),
    num('minElevationDeg', 'Min elevation', 'deg', 90), num('maxMassKg', 'Max mass', 'kg', 1e6), text('launchSite', 'Launch site')
  ],
  payload: [
    text('name', 'Payload name'), num('massKg', 'Payload mass', 'kg', 1e6), num('powerW', 'Payload power', 'W', 1e6),
    num('dataRateMbps', 'Data rate', 'Mbps', 1e6), num('fovDeg', 'Field of view', 'deg', 360),
    num('resolutionM', 'Ground resolution', 'm', 1e6), num('dutyCyclePct', 'Duty cycle', '%', 1_000),
    num('focalLengthMm', 'Focal length', 'mm', 1e6), num('detectorPitchUm', 'Detector pitch', 'µm', 1e6)
  ],
  spacecraft: [
    num('busWidthM', 'Bus width', 'm', 100, 0.01), num('busHeightM', 'Bus height', 'm', 100, 0.01), num('busDepthM', 'Bus depth', 'm', 100, 0.01),
    num('dryMassKg', 'Dry mass', 'kg', 1e6), num('panelAreaM2', 'Solar panel area', 'm²', 1e4), num('solarEfficiency', 'Solar efficiency', 'fraction', 100),
    num('batteryWh', 'Battery', 'Wh', 1e9), num('basePowerW', 'Base power', 'W', 1e6), num('txPowerW', 'TX power', 'W', 1e6),
    num('frequencyMHz', 'Frequency', 'MHz', 1e9), num('bandwidthMHz', 'Bandwidth', 'MHz', 1e6),
    num('txGainDb', 'TX gain', 'dBi', 200, -200), num('rxGainDb', 'RX gain', 'dBi', 200, -200),
    { ...num('codingGainDb', 'Coding gain', 'dB', 200, -200), added: { version: 2, before: 0 } }, { ...num('pointingLossDb', 'Pointing loss', 'dB', 200, -200), added: { version: 2, before: 0 } },
    num('downlinkMbps', 'Downlink rate', 'Mbps', 1e6), num('dataStorageGb', 'Data storage', 'GB', 1e9),
    num('thrustN', 'Thrust', 'N', 1e8), num('ispS', 'Isp', 's', 1e6), num('propellantKg', 'Propellant', 'kg', 1e7),
    num('inertiaX', 'Inertia X', 'kg·m²', 1e9), num('inertiaY', 'Inertia Y', 'kg·m²', 1e9), num('inertiaZ', 'Inertia Z', 'kg·m²', 1e9),
    num('pointingAccuracyDeg', 'Pointing accuracy', 'deg', 180), num('settlingTimeS', 'Settling time', 's', 1e6),
    num('thermalAreaM2', 'Thermal area', 'm²', 1e4), num('absorptivity', 'Absorptivity', 'fraction', 100), num('emissivity', 'Emissivity', 'fraction', 100),
    num('batteryEfficiencyPct', 'Battery efficiency', '%', 1_000), num('batteryDoDPct', 'Battery DoD', '%', 1_000),
    num('solarDegradationPct', 'Solar EOL degradation', '%', 1_000),
    { ...num('solarLossPct', 'Solar losses', '%', 1_000), added: { version: 3, before: 28 } }, { ...num('dragAreaM2', 'Known drag area (0 if not known)', 'm²', 1e4), added: { version: 3, before: 0 } },
    num('thermalHotFactor', 'Thermal hot factor', '×', 1_000), num('thermalColdFactor', 'Thermal cold factor', '×', 1_000)
  ],
  orbit: [
    num('altitudeKm', 'Altitude', 'km', 50_000), num('e', 'Eccentricity', '', 1), num('i', 'Inclination', 'deg', 180),
    num('raan', 'RAAN', 'deg', 36_000, -36_000), num('argp', 'Argument of perigee', 'deg', 36_000, -36_000), num('nu', 'True anomaly', 'deg', 36_000, -36_000)
  ],
  maneuver: [num('altitudeKm', 'Target altitude', 'km', 1e6, -1e6), num('inclinationDeg', 'Target inclination', 'deg', 36_000, -36_000)]
} satisfies Record<keyof MissionDesign, InputField[]>;

const PARTS = Object.keys(INPUT_FIELDS) as (keyof MissionDesign)[];

/** Drops control characters and the direction overrides that can make a name read as something else. */
const cleanText = (value: string) => value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '');

function checkedValue(field: InputField, value: unknown): string | number {
  if ('min' in field) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max) {
      throw new Error(`${field.label} must be between ${field.min.toLocaleString('en-US')} and ${field.max.toLocaleString('en-US')}${field.unit ? ` ${field.unit}` : ''}.`);
    }
    return value;
  }
  if (typeof value !== 'string') throw new Error(`${field.label} must be text.`);
  const clean = cleanText(value);
  if (clean.length > MAX_TEXT) throw new Error(`${field.label} must be ${MAX_TEXT} characters or fewer.`);
  if (field.options && !field.options.includes(clean)) throw new Error(`${field.label} is not one Aryaksha knows.`);
  return clean;
}

/** Throws a message meant for the person if the design holds a value that could not be read back. */
export function encodeMission(design: MissionDesign): string {
  const issue = orbitInputError(design.orbit);
  if (issue) throw new Error(issue);
  const values = PARTS.map(part => INPUT_FIELDS[part].map(field => checkedValue(field, (design[part] as Record<string, unknown>)[field.key])));
  const bytes = new TextEncoder().encode(JSON.stringify([VERSION, ...values]));
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeMission(code: string): MissionDesign {
  if (!code || code.length > MAX_CODE || !/^[\w-]+$/.test(code)) throw new Error('The mission code is damaged.');
  const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  const stored: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!Array.isArray(stored) || !Number.isInteger(stored[0]) || stored[0] < 1 || stored[0] > VERSION || stored.length !== PARTS.length + 1) throw new Error('The mission code has an unknown format.');
  const version: number = stored[0], addedLater = (field: InputField) => 'min' in field && field.added !== undefined && field.added.version > version;
  // Only the keys listed above are ever created, so a code cannot add or replace anything else.
  const design = Object.fromEntries(PARTS.map((part, index) => {
    const fields: InputField[] = INPUT_FIELDS[part], values: unknown = stored[index + 1];
    const held = fields.filter(field => !addedLater(field));
    if (!Array.isArray(values) || values.length !== held.length) throw new Error('The mission code is incomplete.');
    return [part, Object.fromEntries(fields.map(field => [field.key, 'min' in field && addedLater(field) ? field.added!.before : checkedValue(field, values[held.indexOf(field)])]))];
  })) as unknown as MissionDesign;
  design.orbit = { ...orbitFromAltitude(design.orbit.altitudeKm, design.orbit.i), ...design.orbit };
  const issue = orbitInputError(design.orbit);
  if (issue) throw new Error(issue);
  return design;
}

export const missionName = (design: MissionDesign) => design.mission.name.trim() || 'Untitled mission';

/** The mission sits after the #, which browsers do not send to the server. */
export const missionLink = (design: MissionDesign, page: string) => page.split('#')[0] + LINK_PREFIX + encodeMission(design);

export const isMissionHash = (hash: string) => hash.startsWith(LINK_PREFIX);

/** Null when the address holds no mission. */
export function readMissionHash(hash: string): { design: MissionDesign } | { error: string } | null {
  if (!isMissionHash(hash)) return null;
  try { return { design: decodeMission(hash.slice(LINK_PREFIX.length)) }; }
  catch { return { error: 'This mission link is damaged or incomplete, so it was not opened. Ask for the link again and copy all of it.' }; }
}

const STORAGE_KEY = 'aryaksha-saved-missions';
type StoredMission = { id: string; savedAt: string; code: string };
export type SavedMission = { id: string; savedAt: Date; design: MissionDesign };
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const isStored = (value: unknown): value is StoredMission => {
  const entry = value as Partial<StoredMission> | null;
  return typeof entry === 'object' && entry !== null && typeof entry.id === 'string' && typeof entry.savedAt === 'string' && typeof entry.code === 'string';
};

function readStored(store: Store): unknown[] {
  let list: unknown;
  try { list = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]'); } catch { list = null; }
  if (!Array.isArray(list)) throw new Error('The missions saved in this browser cannot be read, so nothing was changed.');
  return list;
}

function writeStored(store: Store, list: unknown[]) {
  try { store.setItem(STORAGE_KEY, JSON.stringify(list)); }
  catch { throw new Error('This browser did not allow the change. Its storage may be full or turned off. A share link still works.'); }
}

/** Newest first. Entries that cannot be read are counted and left in place, never deleted. */
export function savedMissions(store: Store): { missions: SavedMission[]; unreadable: number } {
  const list = readStored(store);
  const missions = list.flatMap(entry => {
    if (!isStored(entry)) return [];
    const savedAt = new Date(entry.savedAt);
    if (Number.isNaN(savedAt.getTime())) return [];
    try { return [{ id: entry.id, savedAt, design: decodeMission(entry.code) }]; } catch { return []; }
  });
  missions.sort((a, b) => b.savedAt.getTime() - a.savedAt.getTime());
  return { missions, unreadable: list.length - missions.length };
}

/** Updates the mission with this id, or adds a new one when the id is null. Returns the id it was saved under. */
export function saveMission(store: Store, design: MissionDesign, id: string | null, now = new Date()): string {
  // randomUUID is missing on plain-http pages, and an id only has to be unique within one browser.
  const entry: StoredMission = { id: id ?? `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, savedAt: now.toISOString(), code: encodeMission(design) };
  writeStored(store, [...readStored(store).filter(other => !isStored(other) || other.id !== entry.id), entry]);
  return entry.id;
}

export function deleteMission(store: Store, id: string) {
  writeStored(store, readStored(store).filter(entry => !isStored(entry) || entry.id !== id));
}
