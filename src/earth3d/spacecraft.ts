/**
 * Spacecraft drawn from the mission design. Every mesh is generated in code.
 * Local axes: +Y along the velocity, -Z towards Earth, X across the track (the solar array boom).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createMaterials, disposeTree, type Materials } from '../brand3d/models';
import { ridgedNoise } from './terrain';

export type SpacecraftDesign = {
  busWidthM: number; busHeightM: number; busDepthM: number; panelAreaM2: number;
  payloadName?: string; payloadMassKg?: number; payloadPowerW?: number;
  batteryWh?: number; propellantKg?: number; txPowerW?: number;
  /** Printed on the body. */
  missionName?: string;
};
export type SpacecraftPart = { name: string; value: string };
export type SpacecraftKind = 'design' | 'reference' | 'iss';

const EARTH_UNITS_PER_METRE = 5.15 / 6378.137 / 1000;
export const SPACECRAFT_EXAGGERATION = 1_000_000;
/** The station is 109 m long. At the satellite scale it would be larger than Earth. */
export const ISS_EXAGGERATION = 25_000;

const plural = (value: number, digits: number) => value.toLocaleString('en-US', { maximumFractionDigits: digits });

/** The parts "Take apart" separates, with the values entered in the design. */
export function spacecraftParts(design: SpacecraftDesign): SpacecraftPart[] {
  const parts = [
    { name: 'Structure', value: `${plural(design.busWidthM, 2)} × ${plural(design.busHeightM, 2)} × ${plural(design.busDepthM, 2)} m` },
    { name: 'Solar arrays', value: `${plural(design.panelAreaM2, 2)} m² in total` },
  ];
  if (design.payloadName) parts.push({ name: design.payloadName, value: `${plural(design.payloadMassKg ?? 0, 1)} kg · ${plural(design.payloadPowerW ?? 0, 1)} W` });
  if (design.batteryWh !== undefined) parts.push({ name: 'Battery', value: `${plural(design.batteryWh, 1)} Wh` });
  if (design.txPowerW !== undefined) parts.push({ name: 'Radio and antenna', value: `${plural(design.txPowerW, 2)} W transmit` });
  if (design.propellantKg) parts.push({ name: 'Propellant tank', value: `${plural(design.propellantKg, 2)} kg` });
  return parts;
}

const box = (w: number, h: number, d: number, material: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
/** A box with rounded edges, which catch the light the way machined parts do. */
const machined = (w: number, h: number, d: number, material: THREE.Material) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.18), material);
const tube = (radius: number, length: number, material: THREE.Material, sides = 24) => new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, sides), material);

/** One draw call for every solar cell of a wing. Cells are 4 × 8 cm, the size of common space cells, until the count would be wasteful. */
function solarCells(width: number, height: number, unitsPerMetre: number, material: THREE.Material) {
  const fit = Math.max(1, Math.sqrt((width * height) / (0.04 * 0.08 * unitsPerMetre ** 2) / 480));
  const across = Math.max(2, Math.round(width / (0.04 * unitsPerMetre * fit)));
  const along = Math.max(2, Math.round(height / (0.08 * unitsPerMetre * fit)));
  const [cellW, cellH] = [width / across, height / along];
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(cellW * 0.92, cellH * 0.95), material, across * along);
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  for (let i = 0; i < across; i += 1) for (let j = 0; j < along; j += 1) {
    const index = i * along + j;
    mesh.setMatrixAt(index, matrix.makeTranslation((i + 0.5) * cellW - width / 2, (j + 0.5) * cellH - height / 2, 0));
    // Real cells differ slightly in shade from one to the next.
    mesh.setColorAt(index, tint.setScalar(0.86 + 0.14 * (((index * 7919) % 97) / 97)));
  }
  return mesh;
}

/** A blanket of insulation: thousands of small facets, creased along the ridges of the noise and flat at its pinned edges. */
function creasedFoil(w: number, h: number, thickness: number, seed: number) {
  const geometry = new THREE.BoxGeometry(w, h, thickness, 36, Math.round(THREE.MathUtils.clamp(36 * h / w, 24, 90)), 1);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const [x, y] = [p.getX(i) / w + 0.5, p.getY(i) / h + 0.5];
    const free = Math.min(1, 12 * Math.min(x, 1 - x, y, 1 - y));
    p.setZ(i, p.getZ(i) + (ridgedNoise(x * 0.5 + seed * 0.31, y * 0.5 * h / w + seed * 0.17, 4) - 0.3) * thickness * 2.4 * Math.max(0, free));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Silver fingers and busbars printed on a cell, repeated on every cell of the wing. */
function cellTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Solar cell texture could not be created.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 64, 128);
  context.fillStyle = 'rgba(150,165,205,0.55)';
  for (let y = 4; y < 128; y += 6) context.fillRect(2, y, 60, 1);
  context.fillStyle = 'rgb(205,212,232)';
  for (const x of [15, 47]) context.fillRect(x, 0, 2, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The mission's name as a decal, dark ink on a pale label. */
function nameDecal(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Name decal could not be created.');
  context.fillStyle = '#f5eedf';
  context.beginPath(); context.roundRect(8, 8, 1008, 240, 28); context.fill();
  context.fillStyle = '#10142e';
  context.textAlign = 'center'; context.textBaseline = 'middle';
  let text = name.trim();
  if (text.length > 28) text = text.slice(0, 27).trimEnd() + '…';
  let size = 150;
  do { context.font = `600 ${size}px "Anek Latin Variable", "Anek Latin", sans-serif`; size -= 6; } while (context.measureText(text).width > 920 && size > 30);
  context.fillText(text, 512, 136);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Places copies of one small part in a single draw call. */
function scatter(geometry: THREE.BufferGeometry, material: THREE.Material, places: [number, number, number][]) {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  const matrix = new THREE.Matrix4();
  places.forEach((place, index) => mesh.setMatrixAt(index, matrix.makeTranslation(...place)));
  return mesh;
}

type LabelledPart = SpacecraftPart & { anchor: THREE.Object3D };
type Built = {
  root: THREE.Group; wings: THREE.Group[]; radius: number;
  /** Size of the separated body without its wings, which is what the take-apart view frames. */
  bodyRadius: number;
  parts: LabelledPart[]; setApart: (amount: number) => void;
};

function buildDesign(design: SpacecraftDesign, u: number, m: Materials, cells: THREE.Material, frame: THREE.Material): Built {
  const root = new THREE.Group();
  const [w, h, d] = [design.busWidthM, design.busHeightM, design.busDepthM].map(value => Math.max(0.01, value) * u);
  const smallest = Math.min(w, h, d);
  const rail = smallest * 0.05;
  const moving: { object: THREE.Object3D; rest: THREE.Vector3; shift: THREE.Vector3 }[] = [];
  const move = (object: THREE.Object3D, x: number, y: number, z: number) => { moving.push({ object, rest: object.position.clone(), shift: new THREE.Vector3(x, y, z) }); };
  const inside = new THREE.Group();
  const values = spacecraftParts(design);
  const parts: LabelledPart[] = [];
  const tag = (name: string | undefined, anchor: THREE.Object3D) => {
    const part = values.find(item => item.name === name);
    if (part) parts.push({ ...part, anchor });
  };

  // Frame: corner rails and end plates carry everything and stay in place.
  for (const x of [1, -1]) for (const z of [1, -1]) {
    const post = machined(rail, h, rail, frame);
    post.position.set(x * (w - rail) / 2, 0, z * (d - rail) / 2);
    root.add(post);
  }
  const plates = [1, -1].map(side => {
    const plate = machined(w * 1.02, rail * 0.7, d * 1.02, frame);
    plate.position.y = side * h / 2;
    root.add(plate);
    return plate;
  });
  move(plates[0], 0, h * 0.35, 0);
  move(plates[1], 0, -h * 0.35, 0);
  // Fasteners round both end plates.
  const bolts = new THREE.InstancedMesh(new THREE.CylinderGeometry(rail * 0.18, rail * 0.18, rail * 0.3, 10), m.brassPale, 16);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 16; i += 1) {
    const side = i < 8 ? 1 : -1, step = (i % 8) / 8 * Math.PI * 2 + Math.PI / 8;
    const reach = 0.46 / Math.max(Math.abs(Math.cos(step)), Math.abs(Math.sin(step)));
    bolts.setMatrixAt(i, matrix.makeTranslation(Math.cos(step) * w * reach, side * h * 0.5, Math.sin(step) * d * reach));
  }
  plates[0].add(bolts); bolts.position.y = -h / 2;

  // Gold insulation closes the four long sides.
  const skins: [number, number, number, number][] = [[1, 0, d, w], [-1, 0, d, w], [0, 1, w, d], [0, -1, w, d]];
  for (const [x, z, span, offset] of skins) {
    const foil = creasedFoil(span - rail * 2, h - rail, rail * 0.4, skins.findIndex(item => item[0] === x && item[1] === z));
    if (x) foil.rotateY(Math.PI / 2);
    const skin = new THREE.Mesh(foil, m.foil);
    skin.position.set(x * (offset - rail) / 2, 0, z * (offset - rail) / 2);
    root.add(skin);
    // Studs that pin the insulation down.
    const studs: [number, number, number][] = [];
    for (const across of [-0.42, 0.42]) for (let step = 0; step < 6; step += 1) {
      const y = (step / 5 - 0.5) * h * 0.86, offsetOut = rail * 0.24;
      studs.push(x ? [x * offsetOut, y, across * (span - rail * 2)] : [across * (span - rail * 2), y, z * offsetOut]);
    }
    skin.add(scatter(new THREE.SphereGeometry(rail * 0.13, 12, 8), m.brassPale, studs));
    if (z === 1 && design.missionName?.trim()) {
      // On the side that faces away from Earth, so it is in view from above.
      const wide = Math.min(w * 0.72, h * 0.8), decal = new THREE.Mesh(new THREE.PlaneGeometry(wide, wide / 4), new THREE.MeshStandardMaterial({ map: nameDecal(design.missionName), roughness: 0.6, transparent: true }));
      decal.name = 'Mission name';
      decal.position.set(0, -h * 0.1, rail * 1.1);
      skin.add(decal);
    }
    move(skin, x * w * 0.55, 0, z * d * (z < 0 ? 0.6 : 1.1));
  }

  // Ring that held the spacecraft to its rocket.
  const ringRadius = Math.min(w, d) * 0.36;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, rail * 0.22, 14, 72), m.brassPale);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -rail * 0.5;
  plates[1].add(ring, scatter(new THREE.CylinderGeometry(rail * 0.12, rail * 0.12, rail * 0.3, 8), m.brassPale,
    Array.from({ length: 24 }, (_, i) => [Math.cos(i / 24 * Math.PI * 2) * ringRadius * 1.16, -rail * 0.42, Math.sin(i / 24 * Math.PI * 2) * ringRadius * 1.16])));

  // Solar wings turn about their boom to face the Sun.
  const side = Math.sqrt(Math.max(0.01, design.panelAreaM2) / 2) * u;
  const gap = Math.max(rail * 2, side * 0.08);
  const wings = [1, -1].map(direction => {
    const wing = new THREE.Group();
    wing.position.x = direction * w / 2;
    const boom = tube(rail * 0.35, gap * 1.4, m.brassPale, 14);
    boom.rotation.z = Math.PI / 2;
    boom.position.x = direction * gap * 0.6;
    const centre = direction * (gap + side / 2);
    const panel = machined(side, side, side * 0.018, frame);
    panel.position.x = centre;
    const front = solarCells(side * 0.96, side * 0.96, u, cells);
    front.position.set(centre, 0, side * 0.0105);
    for (const y of [-0.25, 0.25]) {
      const stiffener = box(side * 0.98, side * 0.02, side * 0.02, m.brassPale);
      stiffener.position.set(centre, y * side, -side * 0.018);
      wing.add(stiffener);
    }
    const hinge = box(gap * 0.25, side * 0.3, side * 0.03, m.brass);
    hinge.position.x = direction * gap * 0.95;
    // Cable that carries the power across the hinge, with some slack.
    const slack = [0, 0.35, 0.7, 1].map((f, i) => new THREE.Vector3(direction * gap * (0.1 + 1.05 * f), side * 0.06, -(i % 3 ? rail * 0.5 : rail * 0.1)));
    const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(slack), 24, rail * 0.09, 8), m.brassDark);
    const knuckles = scatter(new THREE.CylinderGeometry(side * 0.017, side * 0.017, side * 0.045, 16), m.brassPale, [-0.13, -0.045, 0.045, 0.13].map(y => [direction * gap * 0.95, y * side, 0]));
    wing.add(boom, panel, front, hinge, cable, knuckles);
    root.add(wing);
    move(wing, direction * w * 1.1, 0, 0);
    return wing;
  });
  // Near the inner edge, so the label's line still ends on the wing when its far end is out of view.
  const wingAnchor = new THREE.Object3D();
  wingAnchor.position.x = gap + side * 0.12;
  wings[0].add(wingAnchor);
  tag('Solar arrays', wingAnchor);

  // Payload looks down at Earth.
  const payload = new THREE.Group();
  const aperture = Math.min(w, h) * 0.3;
  const barrel = tube(aperture, d * 0.34, m.brass, 40);
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(aperture * 1.12, aperture * 1.12, d * 0.08, 40, 1, true), m.brassDark);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(aperture * 0.82, 32, 16), m.enamel);
  lens.scale.y = 0.35; lens.position.y = -d * 0.16; hood.position.y = -d * 0.17;
  payload.add(barrel, hood, lens);
  // Baffles in front of the lens stop stray light.
  for (const step of [0, 1]) {
    const baffle = new THREE.Mesh(new THREE.TorusGeometry(aperture * (0.96 - step * 0.06), aperture * 0.035, 10, 48), m.brassDark);
    baffle.rotation.x = Math.PI / 2;
    baffle.position.y = -d * (0.2 - step * 0.014);
    payload.add(baffle);
  }
  payload.rotation.x = Math.PI / 2;
  payload.position.set(0, h * 0.14, -(d / 2 + d * 0.1));
  root.add(payload);
  move(payload, 0, 0, -d * 1.5);
  tag(design.payloadName, payload);

  // Patch antenna and two whips.
  const antenna = new THREE.Group();
  const patch = box(w * 0.42, Math.min(w, h * 0.3) * 0.7, d * 0.05, m.ivory);
  const element = box(w * 0.28, Math.min(w, h * 0.3) * 0.45, d * 0.04, m.brass);
  element.position.z = -d * 0.035;
  antenna.add(patch, element);
  antenna.position.set(0, -h * 0.32, -(d / 2 + d * 0.03));
  root.add(antenna);
  move(antenna, 0, -h * 0.35, -d * 1.1);
  for (const x of [1, -1]) {
    const whip = tube(rail * 0.1, Math.max(h, w) * 0.7, m.brassPale, 8);
    whip.position.set(x * w * 0.42, -h / 2 - Math.max(h, w) * 0.3, d * 0.3);
    whip.rotation.z = x * 0.35;
    plates[1].add(whip);
    whip.position.y += h / 2;
  }
  tag('Radio and antenna', antenna);

  // Coarse Sun sensors on the corners facing away from Earth.
  const sensor = new THREE.SphereGeometry(rail * 0.42, 20, 12);
  for (const x of [1, -1]) for (const y of [1, -1]) {
    const eye = new THREE.Mesh(sensor, m.enamel);
    eye.position.set(x * (w - rail) / 2, y * h * 0.44, d / 2);
    root.add(eye);
  }

  // Star tracker looks away from Earth.
  const tracker = new THREE.Mesh(new THREE.CylinderGeometry(smallest * 0.13, smallest * 0.07, smallest * 0.24, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#23263a', roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide }));
  tracker.rotation.x = Math.PI / 2;
  tracker.position.set(w * 0.22, h * 0.28, d / 2 + smallest * 0.1);
  root.add(tracker);
  move(tracker, 0, 0, d * 1.1);

  // Inside: electronics, battery and tank. They only show once the skins move away.
  const boards = new THREE.Group();
  const boardMaterial = new THREE.MeshStandardMaterial({ color: '#1f5b4c', roughness: 0.55, metalness: 0.1 });
  for (let i = 0; i < 3; i += 1) {
    const board = box(w * 0.7, h * 0.012, d * 0.7, boardMaterial); board.position.y = i * h * 0.07;
    const chip = box(w * 0.2, h * 0.025, d * 0.2, m.enamel); chip.position.set(w * (0.15 - i * 0.12), i * h * 0.07 + h * 0.014, d * 0.1);
    boards.add(board, chip);
  }
  boards.position.y = h * 0.16;
  const battery = new THREE.Group();
  const cellRadius = Math.min(w * 0.13, d * 0.13, h * 0.1);
  for (let i = 0; i < 4; i += 1) {
    const cell = tube(cellRadius, w * 0.66, m.verdigris, 20);
    cell.rotation.z = Math.PI / 2; cell.position.set(0, (i % 2 - 0.5) * cellRadius * 2.1, (i < 2 ? -0.5 : 0.5) * cellRadius * 2.1);
    battery.add(cell);
  }
  battery.position.y = -h * 0.06;
  inside.add(boards, battery);
  tag('Battery', battery);
  if (design.propellantKg) {
    const tank = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w * 0.32, d * 0.32, h * 0.13), 32, 20), m.brassPale);
    tank.position.y = -h * 0.31;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(smallest * 0.05, smallest * 0.13, smallest * 0.2, 28, 1, true), new THREE.MeshStandardMaterial({ color: '#6d6a72', metalness: 0.9, roughness: 0.35, side: THREE.DoubleSide }));
    nozzle.position.y = -smallest * 0.12;
    plates[1].add(nozzle);
    inside.add(tank);
    tag('Propellant tank', tank);
  }
  tag('Structure', plates[0]);
  root.add(inside);

  const setApart = (amount: number) => {
    for (const { object, rest, shift } of moving) object.position.copy(rest).addScaledVector(shift, amount);
    inside.visible = amount > 0.02;
  };
  setApart(0);
  return { root, wings, radius: Math.hypot(w / 2 + gap + side, Math.max(side, h) / 2, d / 2), bodyRadius: Math.hypot(w * 1.1, h * 0.95, d * 2.1), parts, setApart };
}

/** Simplified station with its published main dimensions: 109 m truss, eight 35 m array wings, about 51 m of modules. */
function buildStation(u: number, m: Materials, cells: THREE.Material): Built {
  const root = new THREE.Group();
  const metre = (value: number) => value * u;
  const truss = box(metre(94), metre(3), metre(3), m.ivory);
  truss.position.z = metre(3);
  root.add(truss);
  const modules: [number, number, number, number][] = [[0, 0, 4.2, 9], [0, 9, 4.4, 8.5], [0, 17, 4.4, 6.5], [0, -10, 4.1, 12], [0, -23, 4.1, 13]];
  for (const [x, y, diameter, length] of modules) {
    const module = tube(metre(diameter / 2), metre(length * 0.94), m.ivory, 32);
    module.position.set(metre(x), metre(y), 0);
    const collar = tube(metre(diameter * 0.3), metre(length * 1.04), m.brassPale, 24);
    collar.position.copy(module.position);
    root.add(module, collar);
  }
  for (const [x, length] of [[7, 11], [-6, 7]]) {
    const lab = tube(metre(2.2), metre(length), m.ivory, 32);
    lab.rotation.z = Math.PI / 2; lab.position.set(metre(x), metre(17), 0);
    root.add(lab);
  }
  for (const x of [-12, 12]) {
    const radiator = box(metre(10), metre(0.3), metre(22), m.ivory);
    radiator.position.set(metre(x), metre(-3), metre(14));
    root.add(radiator);
  }
  const wings: THREE.Group[] = [];
  for (const x of [-48, -33, 33, 48]) {
    const wing = new THREE.Group();
    wing.position.set(metre(x), 0, metre(3));
    for (const direction of [1, -1]) {
      const blanket = box(metre(11.6), metre(33), metre(0.15), m.brassDark);
      blanket.position.y = direction * metre(20);
      const front = solarCells(metre(11.2), metre(32.4), u * 14, cells);
      front.position.set(0, direction * metre(20), metre(0.1));
      const mast = tube(metre(0.5), metre(36), m.brassPale, 10);
      mast.position.set(0, direction * metre(18.5), -metre(0.6));
      wing.add(blanket, front, mast);
    }
    root.add(wing);
    wings.push(wing);
  }
  return { root, wings, radius: metre(62), bodyRadius: metre(62), parts: [], setApart: () => {} };
}

/** Light reaching the spacecraft: direct Sun, less any part hidden by Earth, and sunlight bounced off Earth below. */
function applyOrbitLight(material: THREE.Material, sunlit: { value: number }) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uSunlit = sunlit;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSunlit;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= uSunlit;
        reflectedLight.directSpecular *= uSunlit;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= uSunlit;
        #endif`);
  };
  material.customProgramCacheKey = () => 'orbit-light-v1';
}

/** Paint worn thin along rounded edges, showing bare aluminium. The wear is broken up so it does not look drawn on. */
function wornFrame(ivory: THREE.MeshStandardMaterial, sunlit: { value: number }) {
  const material = ivory.clone();
  applyOrbitLight(material, sunlit);
  const orbitLight = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    orbitLight(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPartNormal;\nvarying vec3 vPartPosition;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvPartNormal = normal;\nvPartPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPartNormal;
        varying vec3 vPartPosition;
        float wear() {
          vec3 n = abs(normalize(vPartNormal));
          float edge = 1.0 - max(n.x, max(n.y, n.z));
          float patches = 0.5 + 0.5 * sin(vPartPosition.x * 190.0 + 3.0 * sin(vPartPosition.y * 83.0)) * sin(vPartPosition.y * 131.0 + 2.0 * sin(vPartPosition.z * 97.0));
          return smoothstep(0.1, 0.24, edge * (0.55 + 0.75 * patches));
        }`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        float bare = wear();
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.79, 0.81), bare);
        roughnessFactor = mix(roughnessFactor, 0.32, bare);
        metalnessFactor = mix(metalnessFactor, 0.95, bare);`);
  };
  material.customProgramCacheKey = () => 'worn-frame-v1';
  return material;
}

export function createSpacecraft(kind: SpacecraftKind, design: SpacecraftDesign, plain = false) {
  const materials = createMaterials();
  // Blue-black multi-junction cells under cover glass.
  const cells = new THREE.MeshPhysicalMaterial({ color: '#1f3278', map: cellTexture(), metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06 });
  const sunlit = { value: 1 };
  // The worn edges need a shader of their own, which is slow to prepare without a graphics card.
  const frame = plain ? materials.ivory : wornFrame(materials.ivory, sunlit);
  const exaggeration = kind === 'iss' ? ISS_EXAGGERATION : SPACECRAFT_EXAGGERATION;
  const unitsPerMetre = EARTH_UNITS_PER_METRE * exaggeration;
  const built = kind === 'iss' ? buildStation(unitsPerMetre, materials, cells) : buildDesign(design, unitsPerMetre, materials, cells, frame);
  const { root, wings, radius, bodyRadius, setApart } = built;

  const lit = new Set<THREE.MeshStandardMaterial>();
  root.traverse(object => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) lit.add(object.material);
  });
  const all = new Set<THREE.Material>([...lit, ...Object.values(materials), cells, frame]);
  for (const material of lit) if (plain || material !== frame) applyOrbitLight(material, sunlit);
  // Parts shade each other: the wings on the body, the body on the wings.
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.receiveShadow = true;
    object.castShadow = object.material !== cells && object.name !== 'Mission name';
  });

  const localSun = new THREE.Vector3();
  return {
    root, radius, bodyRadius, setApart,
    /** Only the user's own design has values to show. */
    parts: kind === 'design' ? built.parts : [],
    /** Call after the root has its position and attitude. */
    update(sun: THREE.Vector3, sunlight: number, surroundings: THREE.Texture | null) {
      sunlit.value = sunlight;
      for (const material of lit) {
        material.envMap = surroundings;
        // A little over 1 allows for sunlight bounced from part to part, which is not traced. Chosen by eye.
        material.envMapIntensity = 1.3;
      }
      localSun.copy(sun).applyQuaternion(root.quaternion.clone().invert());
      const angle = kind === 'iss' ? null : Math.atan2(-localSun.y, localSun.z);
      for (const wing of wings) {
        if (angle === null) wing.rotation.y = Math.atan2(localSun.x, localSun.z);
        else wing.rotation.x = angle;
      }
    },
    dispose() {
      for (const material of all) if (material instanceof THREE.MeshStandardMaterial) material.envMap = null;
      root.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
      disposeTree(root);
      all.forEach(material => material.dispose());
    },
  };
}
export type SpacecraftModel = ReturnType<typeof createSpacecraft>;
