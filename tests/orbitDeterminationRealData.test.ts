import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estimateOrbit, type EstimationInput, type SolvedValue } from '../src/orbitDetermination/estimate';
import { parseObservationsCsv, parseStations } from '../src/orbitDetermination/observations';
import { propagate } from '../src/orbitDetermination/trajectory';
import type { OrbitState } from '../src/orbitalLabDynamics';

// Where the data come from: tests/fixtures/README.md.
const read = (name: string) => readFileSync('tests/fixtures/' + name, 'utf8');
const size = (v: number[]) => Math.hypot(...v);
const distanceKm = (a: OrbitState, b: OrbitState) => size(a.positionKm.map((x, i) => x - b.positionKm[i]));

describe('real tracking of the W3B satellite', { timeout: 60_000 }, () => {
  const stations = parseStations('Fucino, 41.977496, 13.600423, 671.35\nKumsan, 36.124762, 127.487167, 180.55\nUralla, -30.632948, 151.565053, 1163.27\nPretoria, -25.88549, 27.707449, 1566.63\nCastleRock, 39.276448, -104.806353, 2095.38');
  const observations = parseObservationsCsv(read('w3b-tracking.csv'));
  // Orekit's W3B test (NumericalOrbitDeterminationTest) with its full force model. State moved from EME2000 to TEME with Astropy.
  const orekit = {
    timeMs: Date.parse('2010-11-02T02:56:15.690Z'),
    state: { positionKm: [-40517.52604805, -10003.56470921, 162.82414204], velocityKmS: [0.76258425, -1.47467266, 0.05560879] } as OrbitState,
    pushMS2: 8.005e-6,
    // Station range bias plus the 5,969 m Orekit assigns to the satellite; azimuth and elevation bias.
    biases: { Fucino: [19436.8, -0.0535, 0.0755], Kumsan: [19481.5, -0.0236, -0.0545], Uralla: [19419.2, 0.1678, -0.1231], Pretoria: [19563.2, 0.0302, 0.0097], CastleRock: [17243.4, 0.0627, -0.0036] } as Record<string, number[]>
  };
  const run = (extra: Partial<EstimationInput>) => estimateOrbit({
    observations, stations, forces: { j2: true }, noise: { rangeM: 20, angleDeg: 0.02, rangeRateMS: 0.05 }, rejectSigma: 5, processNoiseUmS2: 0.1, signalEffects: true,
    startState: propagate(orekit.state, (observations[0].timeMs - orekit.timeMs) / 1000, { j2: true }), ...extra
  });
  const pushSize = (solved: SolvedValue[]) => size(solved.filter(s => s.type === 'push').map(s => s.value));

  it('cannot be explained without station biases', () => {
    const { batch, consistency } = run({});
    expect(consistency).toBe('larger');
    expect(batch.reducedChiSquare).toBeGreaterThan(1000);
  });

  it('gives the station biases, leak and orbit that Orekit finds', () => {
    const { batch, solved, consistency, epochMs, filter } = run({ solveFor: { stationBias: true, push: true } });
    expect(batch.converged).toBe(true);
    expect(consistency).not.toBe('larger');
    expect(batch.rejectedCount).toBeLessThan(5);
    for (const s of solved) if (s.type === 'bias') {
      const [range, azimuth, elevation] = orekit.biases[s.station];
      if (s.kind === 'range') expect(Math.abs(s.value * 1000 - range), s.station).toBeLessThan(200);
      if (s.kind === 'azimuth') expect(Math.abs(s.value - azimuth), s.station).toBeLessThan(0.005);
      if (s.kind === 'elevation') expect(Math.abs(s.value - elevation), s.station).toBeLessThan(0.025);
    }
    expect(solved.filter(s => s.type === 'bias')).toHaveLength(15);
    expect(pushSize(solved) / orekit.pushMS2).toBeGreaterThan(0.9);
    expect(pushSize(solved) / orekit.pushMS2).toBeLessThan(1.1);
    expect(distanceKm(propagate(batch.state, (orekit.timeMs - epochMs) / 1000, batch.forces), orekit.state)).toBeLessThan(5);
    expect(filter.lost).toBe(false);
  });
});

describe('the space station along NASA’s published orbit', { timeout: 120_000 }, () => {
  const reference = JSON.parse(read('iss-reference.json')) as { stations: Record<string, number[]>; states: ({ time: string } & OrbitState)[] };
  const stations = Object.entries(reference.stations).map(([name, [latDeg, lonDeg, altM]]) => ({ name, latDeg, lonDeg, altM }));
  const observations = parseObservationsCsv(read('iss-tracking.csv'));
  // Area and mass are NASA's. The noise is wide because gravity beyond J2 is not modelled and shifts the orbit by about 1 km.
  const run = (extra: Partial<EstimationInput>) => estimateOrbit({ observations, stations, forces: { j2: true }, noise: { rangeM: 1000, angleDeg: 0.1, rangeRateMS: 1.5 }, rejectSigma: 5, processNoiseUmS2: 10, ...extra });
  const errorAfterADayKm = ({ batch, epochMs }: ReturnType<typeof estimateOrbit>) => {
    const day = reference.states[3];
    return distanceKm(propagate(batch.state, (Date.parse(day.time) - epochMs) / 1000, batch.forces), day);
  };

  it('does not mistake the forces it leaves out for a manoeuvre', () => {
    const { burnSearch } = estimateOrbit({ observations: observations.filter(o => o.timeMs - observations[0].timeMs < 24 * 3_600_000), stations, forces: { j2: true }, noise: { rangeM: 1000, angleDeg: 0.1, rangeRateMS: 1.5 }, rejectSigma: 5, processNoiseUmS2: 10, findBurn: true });
    expect(burnSearch!.status).not.toBe('found');
  });

  it('estimating drag finds a coefficient near NASA’s and predicts the next day better', () => {
    // Starts from a coefficient nearly three times too large. NASA uses 1.40 with its own density model.
    const estimated = run({ forces: { j2: true, drag: { cd: 4, areaM2: 1209.7, massKg: 477610 } }, solveFor: { drag: true } });
    const [drag] = estimated.solved;
    expect(drag.determined).toBe(true);
    expect(drag.value).toBeGreaterThan(1.1);
    expect(drag.value).toBeLessThan(1.7);
    expect(errorAfterADayKm(estimated)).toBeLessThan(3);
    expect(errorAfterADayKm(run({}))).toBeGreaterThan(2 * errorAfterADayKm(estimated));
  });
});

describe('the space station through a real reboost', { timeout: 240_000 }, () => {
  it('finds the reboost when nobody enters it', () => {
    const { stations: sites } = JSON.parse(read('iss-reboost-reference.json')) as { stations: Record<string, number[]> };
    // The middle 24 hours, because every part of the search takes longer on longer tracking.
    const middle = Date.parse('2024-06-15T04:21:14Z'), observations = parseObservationsCsv(read('iss-reboost-tracking.csv')).filter(o => Math.abs(o.timeMs - middle) < 12 * 3_600_000);
    const { burnSearch } = estimateOrbit({
      observations, stations: Object.entries(sites).map(([name, [latDeg, lonDeg, altM]]) => ({ name, latDeg, lonDeg, altM })),
      forces: { j2: true }, noise: { rangeM: 1000, angleDeg: 0.1, rangeRateMS: 1.5 }, rejectSigma: 5, processNoiseUmS2: 10, findBurn: true
    });
    expect(burnSearch!.status).toBe('found');
    // The engines fired for 22 minutes, so the best single moment only has to fall inside that.
    expect(Math.abs(burnSearch!.burn!.timeMs - middle)).toBeLessThan(11 * 60_000);
    expect(Math.abs(burnSearch!.burn!.deltaVMS[1] - 2)).toBeLessThan(0.1);
  });
  it('sizes the burn NASA lists, from its time alone', () => {
    const { stations: sites } = JSON.parse(read('iss-reboost-reference.json')) as { stations: Record<string, number[]> };
    // NASA's file: 2.0 m/s, starting 15 June 2024 04:10:00 and lasting 22 min 29 s. The middle of the burn is entered.
    const { solved, batch, consistency } = estimateOrbit({
      observations: parseObservationsCsv(read('iss-reboost-tracking.csv')), stations: Object.entries(sites).map(([name, [latDeg, lonDeg, altM]]) => ({ name, latDeg, lonDeg, altM })),
      forces: { j2: true, drag: { cd: 2.45, areaM2: 1693.5, massKg: 473796.41 }, burns: [{ timeMs: Date.parse('2024-06-15T04:21:14Z'), deltaVMS: [0, 0, 0] }] },
      noise: { rangeM: 1000, angleDeg: 0.1, rangeRateMS: 1.5 }, rejectSigma: 5, processNoiseUmS2: 10, solveFor: { drag: true, burns: true }
    });
    expect(batch.converged).toBe(true);
    expect(consistency).not.toBe('larger');
    const along = solved.find(s => s.type === 'burn' && s.axis === 1)!;
    expect(Math.abs(along.value - 2)).toBeLessThan(0.1);
  });
});
