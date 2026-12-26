import * as THREE from 'three';
import { eciToScene } from '../earth3dMath';

export const TRAIL_SECONDS = 600;
const PARTICLES = 160;

export type OrbitSample = { t: number; r: number[] };

/** ECI position on the propagated path at a past moment, between two samples. Null before the first sample. */
export function pathPositionAt(samples: OrbitSample[], t: number): [number, number, number] | null {
  if (samples.length < 2 || t < samples[0].t || t > samples[samples.length - 1].t) return null;
  let low = 0, high = samples.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (samples[middle].t <= t) low = middle; else high = middle;
  }
  const a = samples[low], b = samples[high];
  const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  const mixed = [0, 1, 2].map(axis => a.r[axis] + (b.r[axis] - a.r[axis]) * f);
  // A straight chord cuts inside the curve, so restore the radius.
  const radius = Math.hypot(...a.r) + (Math.hypot(...b.r) - Math.hypot(...a.r)) * f;
  const length = Math.hypot(...mixed) || 1;
  return mixed.map(value => value * radius / length) as [number, number, number];
}

/** Particles marking where the spacecraft really was over the last ten minutes of simulated flight. */
export function createTrail(scale: number) {
  const position = new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3);
  const age = new Float32Array(PARTICLES).map((_, i) => i / (PARTICLES - 1));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('age', new THREE.BufferAttribute(age, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: 1 }, uColour: { value: new THREE.Color('#f0cf8a') } },
    vertexShader: `
      attribute float age;
      uniform float uPixelRatio;
      varying float vFade;
      void main() {
        vFade = (1.0 - age) * (1.0 - age);
        gl_PointSize = uPixelRatio * mix(6.0, 1.5, age);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uColour;
      varying float vFade;
      void main() {
        float edge = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(uColour, edge * vFade * 0.85);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Flown path, last 10 minutes';
  points.frustumCulled = false;
  let drawnAt = Number.NaN;
  let drawnSamples: OrbitSample[] | null = null;
  return {
    points,
    update(samples: OrbitSample[], seconds: number, pixelRatio: number) {
      material.uniforms.uPixelRatio.value = pixelRatio;
      if (seconds === drawnAt && samples === drawnSamples) return;
      drawnAt = seconds;
      drawnSamples = samples;
      let count = 0;
      for (; count < PARTICLES; count += 1) {
        const past = pathPositionAt(samples, seconds - age[count] * TRAIL_SECONDS);
        if (!past) break;
        const [x, y, z] = eciToScene(...past);
        position.setXYZ(count, x * scale, y * scale, z * scale);
      }
      geometry.setDrawRange(0, count);
      position.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
