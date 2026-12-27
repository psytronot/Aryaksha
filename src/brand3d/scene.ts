import * as THREE from 'three';
import type { Materials } from './models';

export const ORBIT_RADIUS = 2.32;

/** A thin orbit track inclined like the ISS (51.6 degrees). */
export function createOrbitRing(m: Materials) {
  const plane = new THREE.Group();
  const track = new THREE.Mesh(new THREE.TorusGeometry(ORBIT_RADIUS, 0.009, 10, 220), m.verdigris);
  track.rotation.x = Math.PI / 2;
  plane.add(track);
  plane.rotation.set(0.35, 0, THREE.MathUtils.degToRad(51.6), 'YXZ');
  return plane;
}

/** Puts the satellite on the track, with its antenna pointing at the globe. */
export function placeSatellite(satellite: THREE.Object3D, angle: number) {
  satellite.scale.setScalar(0.33);
  satellite.position.set(Math.cos(angle) * ORBIT_RADIUS, 0, Math.sin(angle) * ORBIT_RADIUS);
  satellite.up.set(0, 1, 0);
  const outward = satellite.position.clone().normalize();
  const normal = new THREE.Vector3(0, 1, 0);
  const forward = new THREE.Vector3().crossVectors(normal, outward);
  satellite.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(normal.clone().negate(), outward, forward));
}

/** One pose shared by the live scene and the still image, so the swap between them is seamless. */
export const HERO_POSE = {
  fov: 35,
  camera: [0, 1.15, 9.2] as [number, number, number],
  globe: -2.95,
  cage: 0.5,
  satellite: 0.62,
};

/** True for software rasterisers (no usable GPU), where heavy effects would only burn CPU. */
export function usesSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) : false;
}
