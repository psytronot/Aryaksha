import { describe, expect, it } from 'vitest';
import { orbitFromAltitude, systemVerification } from '../src/engineering';
import { decodeMission, deleteMission, encodeMission, INPUT_FIELDS, missionLink, readMissionHash, savedMissions, saveMission, type MissionDesign } from '../src/missionFile';
import { fileName } from '../src/files';

const design: MissionDesign = {
  mission: { name: 'AgriWatch-01', type: 'Earth Observation', target: 'India', revisitDays: 2, lifetimeYears: 2, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India' },
  payload: { name: 'Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25, fovDeg: 12, resolutionM: 5, dutyCyclePct: 20, focalLengthMm: 550, detectorPitchUm: 5 },
  spacecraft: {
    busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12, txPowerW: 5, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0,
    downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2, inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1, pointingAccuracyDeg: 0.2, settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7, emissivity: 0.85,
    batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: 28, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
  },
  orbit: { ...orbitFromAltitude(550, 97.6), raan: 40 },
  maneuver: { altitudeKm: 700, inclinationDeg: 98 }
};
const pack = (value: unknown) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const unpack = () => JSON.parse(Buffer.from(encodeMission(design), 'base64url').toString()) as unknown[][];
const memory = (initial?: string) => {
  const data = new Map<string, string>(initial === undefined ? [] : [['aryaksha-saved-missions', initial]]);
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
};

describe('mission codes', () => {
  it('returns exactly the design that went in', () => {
    expect(decodeMission(encodeMission(design))).toEqual(design);
    const named = { ...design, mission: { ...design.mission, name: 'कृषि दृष्टि 🛰️ "<b>' } };
    expect(decodeMission(encodeMission(named)).mission.name).toBe('कृषि दृष्टि 🛰️ "<b>');
  });

  it('stores every input of a design', () => {
    for (const [part, fields] of Object.entries(INPUT_FIELDS)) {
      const keys = Object.keys(design[part as keyof MissionDesign]).filter(key => key !== 'a').sort();
      expect(fields.map(field => field.key).sort()).toEqual(keys);
    }
  });

  // This code was made by the first version. It must open forever.
  it('still opens a version 1 link', () => {
    const v1 = [1, ['AgriWatch-01', 'Earth Observation', 'India', 2, 2, 10, 50, 'Sriharikota, India'], ['Camera', 4.2, 18, 25, 12, 5, 20, 550, 5],
      [0.1, 0.2, 0.1, 8, 0.6, 0.25, 80, 12, 5, 437, 2, 5, 5, 1, 8, 0.5, 220, 2, 0.08, 0.09, 0.1, 0.2, 5, 1.2, 0.7, 0.85, 90, 80, 15, 1.25, 0.9], [550, 0.001, 97.6, 40, 0, 0], [700, 98]];
    expect(decodeMission(pack(v1))).toEqual(design);
    // A link cannot claim to be older than the values it holds.
    expect(readMissionHash(`#mission=${pack([1, ...unpack().slice(1)])}`)).toHaveProperty('error');
  });

  it('makes a link that can be read back and leaves out any earlier link', () => {
    const link = missionLink(design, 'https://example.org/#mission=old');
    expect(link).toMatch(/^https:\/\/example\.org\/#mission=[\w-]+$/);
    expect(link.length).toBeLessThan(1000);
    expect(readMissionHash(new URL(link).hash)).toEqual({ design });
    expect(readMissionHash('#about')).toBeNull();
  });

  it('says which input stops a mission from being saved', () => {
    expect(() => encodeMission({ ...design, payload: { ...design.payload, massKg: -1 } })).toThrow('Payload mass must be between 0 and 1,000,000 kg.');
    expect(() => encodeMission({ ...design, mission: { ...design.mission, name: 'x'.repeat(121) } })).toThrow('Mission name must be 120 characters or fewer.');
    expect(() => encodeMission({ ...design, orbit: { ...design.orbit, e: 0.5 } })).toThrow('hits Earth at perigee');
  });
});

describe('solar losses and drag area', () => {
  it('keeps both', () => {
    const measured = { ...design, spacecraft: { ...design.spacecraft, solarLossPct: 14, dragAreaM2: 0.35 } };
    expect(decodeMission(encodeMission(measured))).toEqual(measured);
  });

  // This code was made by the second version. It must open forever, with the results it had.
  it('still opens a version 2 link', () => {
    const v2 = [2, ['AgriWatch-01', 'Earth Observation', 'India', 2, 2, 10, 50, 'Sriharikota, India'], ['Camera', 4.2, 18, 25, 12, 5, 20, 550, 5],
      [0.1, 0.2, 0.1, 8, 0.6, 0.25, 80, 12, 5, 437, 2, 5, 5, 6, 1, 1, 8, 0.5, 220, 2, 0.08, 0.09, 0.1, 0.2, 5, 1.2, 0.7, 0.85, 90, 80, 15, 1.25, 0.9], [550, 0.001, 97.6, 40, 0, 0], [700, 98]];
    expect(decodeMission(pack(v2))).toEqual({ ...design, spacecraft: { ...design.spacecraft, codingGainDb: 6, pointingLossDb: 1 } });
  });
});

describe('link settings', () => {
  it('keeps coding gain and pointing loss', () => {
    const coded = { ...design, spacecraft: { ...design.spacecraft, codingGainDb: 5.2, pointingLossDb: 0.5 } };
    expect(decodeMission(encodeMission(coded))).toEqual(coded);
  });
});

describe('links from strangers', () => {
  const changed = (part: number, position: number, value: unknown) => { const values = unpack(); values[part][position] = value; return pack(values); };

  it.each([
    ['nothing', ''], ['bad characters', '<script>'], ['not JSON', pack('hello')], ['invalid UTF-8', Buffer.from([0xff, 0xfe]).toString('base64url')],
    ['too long', 'A'.repeat(8001)], ['null', pack('null')], ['an object', pack({ mission: {} })], ['a newer version', pack([4, ...unpack().slice(1)])],
    ['a missing part', pack(unpack().slice(0, 4))], ['a missing value', pack(unpack().map((part, i) => i === 1 ? part.slice(1) : part))],
    ['a cut-off code', encodeMission(design).slice(0, -20)], ['text for a number', changed(2, 1, '4')], ['null for a number', changed(2, 1, null)],
    ['an infinite number', pack(JSON.stringify(unpack()).replace('4.2', '1e999'))], ['an object for text', changed(1, 0, { toString: 'x' })],
    ['an unknown mission type', changed(1, 1, 'Phishing')], ['a huge bus', changed(3, 0, 1e9)], ['an orbit inside Earth', changed(4, 1, 0.9)], ['a very high orbit', changed(4, 0, 1e6)]
  ])('refuses %s', (_name, code) => {
    expect(readMissionHash(`#mission=${code}`)).toHaveProperty('error');
  });

  it('cannot add properties to objects', () => {
    const code = pack('[2,{"__proto__":{"polluted":1},"length":8},[],[],[],[]]');
    expect(readMissionHash(`#mission=${code}`)).toHaveProperty('error');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('removes characters that disguise a name', () => {
    expect(decodeMission(changed(1, 0, 'Safe\u202egpj.\u0000\n')).mission.name).toBe('Safegpj.');
  });

  it('can calculate a design at either end of every limit', () => {
    for (const end of ['min', 'max'] as const) {
      const values = unpack();
      (['mission', 'payload', 'spacecraft'] as const).forEach((part, index) => INPUT_FIELDS[part].forEach((field, position) => { if (end in field) values[index + 1][position] = (field as { min: number; max: number })[end]; }));
      const read = decodeMission(pack(values));
      expect(systemVerification(read.mission, read.payload, read.spacecraft, read.orbit).checks).toHaveLength(10);
    }
  });
});

describe('missions saved in the browser', () => {
  it('saves, updates, copies and deletes', () => {
    const store = memory();
    const first = saveMission(store, design, null, new Date('2026-01-01'));
    saveMission(store, { ...design, maneuver: { altitudeKm: 800, inclinationDeg: 98 } }, first, new Date('2026-01-02'));
    const copy = saveMission(store, design, null, new Date('2026-01-03'));
    expect(savedMissions(store).missions.map(item => [item.id, item.design.maneuver.altitudeKm])).toEqual([[copy, 700], [first, 800]]);
    deleteMission(store, copy);
    expect(savedMissions(store).missions.map(item => item.id)).toEqual([first]);
  });

  it('counts entries it cannot read and never deletes them', () => {
    const store = memory(JSON.stringify([null, { id: 'x', savedAt: '2026-01-01', code: 'broken' }]));
    saveMission(store, design, null);
    expect(savedMissions(store)).toMatchObject({ unreadable: 2, missions: [{ design }] });
    expect(JSON.parse(store.getItem('aryaksha-saved-missions')!)).toHaveLength(3);
  });

  it('does not overwrite storage it does not understand, and explains a full disk', () => {
    const store = memory('{oops');
    expect(() => saveMission(store, design, null)).toThrow('cannot be read');
    expect(store.getItem('aryaksha-saved-missions')).toBe('{oops');
    expect(() => saveMission({ getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } }, design, null)).toThrow('did not allow the change');
  });
});

it('makes a file name from any mission name', () => {
  expect(fileName('../../a:b?')).toBe('-..-a-b-');
  expect(fileName('  ')).toBe('mission');
  expect(fileName('कृषि')).toBe('कृषि');
});
