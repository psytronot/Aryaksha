import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { eciToScene } from '../src/earth3dMath';
import { FLY_THROUGH_SECONDS, flyThroughPose, flyThroughShots } from '../src/earth3d/flyThrough';
import { placeLabels } from '../src/earth3d/partLabels';
import { STAR_COUNT, starAt, starDirection, sunlitFraction } from '../src/earth3d/sky';
import { spacecraftParts } from '../src/earth3d/spacecraft';
import { RELIEF_MAX_SLOPE, reliefSlope, ridgedNoise } from '../src/earth3d/terrain';
import { pathPositionAt } from '../src/earth3d/trail';
import { orbitFromAltitude } from '../src/engineering';
import { propagateState } from '../src/orbit';

const stars = Array.from({ length: STAR_COUNT }, (_, index) => starAt(index));

describe('Star catalogue', () => {
  it('holds real stars at their catalogued positions', () => {
    expect(STAR_COUNT).toBeGreaterThan(2500);
    const brightest = stars.reduce((a, b) => (b.magnitude < a.magnitude ? b : a));
    // Sirius: 6h 45m 09s, -16° 43', magnitude -1.46.
    expect(brightest.raDeg).toBeCloseTo(101.29, 1);
    expect(brightest.decDeg).toBeCloseTo(-16.72, 1);
    expect(brightest.magnitude).toBeCloseTo(-1.46, 2);
    // Polaris sits over the north pole, which is the scene's Y axis.
    const polaris = stars.find(star => star.decDeg > 89 && star.magnitude < 2.1)!;
    expect(starDirection(polaris)[1]).toBeGreaterThan(0.999);
    expect(stars.every(star => star.magnitude <= 5.5 && Number.isFinite(star.temperatureK))).toBe(true);
  });

  it('uses the same inertial frame as the orbit', () => {
    expect(starDirection({ raDeg: 90, decDeg: 0 })).toEqual(eciToScene(0, 1, 0).map(value => expect.closeTo(value, 12)));
  });
});

describe('Sunlight on the spacecraft', () => {
  const sun = new THREE.Vector3(1, 0, 0);
  it('goes dark only behind Earth', () => {
    expect(sunlitFraction(new THREE.Vector3(6, 0, 0), sun, 5)).toBe(1);
    expect(sunlitFraction(new THREE.Vector3(0, 6, 0), sun, 5)).toBe(1);
    expect(sunlitFraction(new THREE.Vector3(-6, 0, 0), sun, 5)).toBe(0);
    expect(sunlitFraction(new THREE.Vector3(-6, 5.5, 0), sun, 5)).toBe(1);
    expect(sunlitFraction(new THREE.Vector3(-6, 5, 0), sun, 5)).toBeCloseTo(0.5, 5);
  });
});

describe('Flown path', () => {
  const orbit = orbitFromAltitude(550, 51.6);
  const samples = Array.from({ length: 50 }, (_, index) => ({ t: index * 60, r: propagateState(orbit, index * 60).r }));
  it('follows the computed orbit between samples', () => {
    for (const t of [0, 90, 1234, 2939]) {
      const exact = propagateState(orbit, t).r;
      const drawn = pathPositionAt(samples, t)!;
      expect(Math.hypot(...exact.map((value: number, axis: number) => value - drawn[axis]))).toBeLessThan(1);
    }
  });
  it('invents nothing before the first or after the last sample', () => {
    expect(pathPositionAt(samples, -1)).toBeNull();
    expect(pathPositionAt(samples, 49 * 60 + 1)).toBeNull();
    expect(pathPositionAt([], 0)).toBeNull();
  });
});

describe('Fly-through', () => {
  const directions = [[1, 0, 0], [-1, 0, 0], [0, 0.4, 0.9], [0.3, -0.4, -0.86]].map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
  const input = (sun: THREE.Vector3) => ({ spacecraft: new THREE.Vector3(5.6, 0, 0), velocity: new THREE.Vector3(0, 0.6, 0.8), sun, earthRadius: 5.15, spacecraftRadius: 0.7, name: 'Test' });
  it('stays above the ground and moves without jumps, wherever the Sun is', () => {
    for (const sun of directions) {
      let last: THREE.Vector3 | null = null;
      for (let t = 0; t <= FLY_THROUGH_SECONDS; t += 1 / 30) {
        const { camera } = flyThroughPose(input(sun), t);
        expect(camera.toArray().every(Number.isFinite)).toBe(true);
        expect(camera.length()).toBeGreaterThan(5.15 * 1.05);
        if (last) expect(camera.distanceTo(last)).toBeLessThan(1);
        last = camera;
      }
    }
  });
  it('holds each view still when reduced motion is on', () => {
    const cameras = new Set<string>();
    for (let t = 0; t <= FLY_THROUGH_SECONDS; t += 0.5) cameras.add(flyThroughPose(input(directions[0]), t, true).camera.toArray().join());
    expect(cameras.size).toBe(flyThroughShots(input(directions[0])).length);
  });
});

describe('Take apart', () => {
  it('shows the values entered in the design', () => {
    expect(spacecraftParts({ busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1, panelAreaM2: 0.6, payloadName: 'Camera', payloadMassKg: 4.2, payloadPowerW: 18, batteryWh: 80, txPowerW: 5, propellantKg: 2 }))
      .toEqual([
        { name: 'Structure', value: '0.1 × 0.2 × 0.1 m' },
        { name: 'Solar arrays', value: '0.6 m² in total' },
        { name: 'Camera', value: '4.2 kg · 18 W' },
        { name: 'Battery', value: '80 Wh' },
        { name: 'Radio and antenna', value: '5 W transmit' },
        { name: 'Propellant tank', value: '2 kg' },
      ]);
    expect(spacecraftParts({ busWidthM: 1, busHeightM: 1, busDepthM: 1, panelAreaM2: 2, propellantKg: 0 }).map(part => part.name)).toEqual(['Structure', 'Solar arrays']);
  });

  it('keeps labels apart and inside the picture', () => {
    for (const y of [0, 200, 600]) {
      const placed = placeLabels(Array.from({ length: 6 }, (_, index) => ({ x: 180 + index, y: y + index })), 390, 600, 48, 8, 70, 60);
      for (const right of [false, true]) {
        const rows = placed.filter(label => label.right === right).map(label => label.y).sort((a, b) => a - b);
        expect(rows).toHaveLength(3);
        expect(rows[0]).toBeGreaterThanOrEqual(94);
        expect(rows[2]).toBeLessThanOrEqual(516);
        expect(rows[1] - rows[0]).toBeGreaterThanOrEqual(48);
        expect(rows[2] - rows[1]).toBeGreaterThanOrEqual(48);
      }
    }
  });
});

describe('Mountain relief', () => {
  it('reads flat ground and both slope directions from the packed map', () => {
    expect(reliefSlope(128)).toBeCloseTo(0, 12);
    expect(reliefSlope(255)).toBeCloseTo(RELIEF_MAX_SLOPE, 12);
    expect(reliefSlope(1)).toBeCloseTo(-RELIEF_MAX_SLOPE, 12);
  });
  it('makes ridges that repeat without a seam', () => {
    let highest = 0;
    for (let i = 0; i < 40; i += 1) {
      const y = i / 40;
      expect(ridgedNoise(0, y)).toBeCloseTo(ridgedNoise(1, y), 8);
      expect(ridgedNoise(y, 0)).toBeCloseTo(ridgedNoise(y, 1), 8);
      highest = Math.max(highest, ridgedNoise(y, 0.37));
      expect(ridgedNoise(y, 0.37)).toBeGreaterThanOrEqual(0);
    }
    expect(highest).toBeLessThanOrEqual(1);
    expect(highest).toBeGreaterThan(0.3);
  });
});
