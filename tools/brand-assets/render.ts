import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createArmillary, createCubeSat, createGroundStation, createGyroscope, createLights, createMaterials, createSatellite } from '../../src/brand3d/models';
import { createOrbitRing, HERO_POSE, placeSatellite } from '../../src/brand3d/scene';

type Shot = { width: number; height: number; camera: [number, number, number]; fov: number; build: () => THREE.Object3D };
const m = createMaterials();
const turned = (object: THREE.Object3D, x: number, y: number, z = 0) => { const g = new THREE.Group(); object.rotation.order = 'YXZ'; g.add(object); g.rotation.set(x, y, z); return g; };

const shots: Record<string, Shot> = {
  hero: { width: 1400, height: 1400, camera: HERO_POSE.camera, fov: HERO_POSE.fov, build: () => {
    const g = new THREE.Group(); const a = createArmillary(m, 4096); a.globe.rotation.y = HERO_POSE.globe; a.cage.rotation.y = HERO_POSE.cage; g.add(a.root);
    const ring = createOrbitRing(m); const satellite = createSatellite(m); placeSatellite(satellite, HERO_POSE.satellite); ring.add(satellite); g.add(ring); return g; } },
  satellite: { width: 1200, height: 900, camera: [0, 0, 8], fov: 32, build: () => turned(createSatellite(m), 0.28, -0.62, 0.32) },
  'icon-track': { width: 384, height: 384, camera: [0, 0, 7], fov: 24, build: () => turned(createGroundStation(m), 0.12, 0.35) },
  'icon-orbit': { width: 384, height: 384, camera: [0, 1, 11], fov: 23, build: () => { const a = createArmillary(m, 2048); a.globe.rotation.y = -2.95; a.cage.rotation.y = 0.5; return a.root; } },
  'icon-simulate': { width: 384, height: 384, camera: [0, 1.4, 6.6], fov: 24, build: () => turned(createGyroscope(m), 0, 0.5) },
  'icon-build': { width: 384, height: 384, camera: [0, 2.3, 6.6], fov: 21, build: () => { const c = turned(createCubeSat(m), 0, 0.62); c.position.y = -0.08; return c; } },
};

declare global { interface Window { renderShot: (name: string) => string; shotNames: string[] } }
window.shotNames = Object.keys(shots);
window.renderShot = name => {
  const shot = shots[name];
  const scale = 2; // supersample, then downscale for clean edges
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(shot.width * scale, shot.height * scale, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.55;
  scene.add(...createLights(), shot.build());
  const camera = new THREE.PerspectiveCamera(shot.fov, shot.width / shot.height, 0.1, 50);
  camera.position.set(...shot.camera); camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
  const out = document.createElement('canvas'); out.width = shot.width; out.height = shot.height;
  const c = out.getContext('2d')!; c.imageSmoothingQuality = 'high'; c.drawImage(renderer.domElement, 0, 0, shot.width, shot.height);
  renderer.dispose(); renderer.forceContextLoss();
  return out.toDataURL('image/webp', 0.86);
};
document.body.dataset.ready = 'true';
