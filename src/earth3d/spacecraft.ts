/**
 * Spacecraft drawn from the mission design. Every mesh is generated in code.
 * Local axes: +Y along the velocity, -Z towards Earth, X across the track (the solar array boom).
 */
import * as THREE from 'three';
import { createMaterials, disposeTree, foilGeometry, type Materials } from '../brand3d/models';

export type SpacecraftDesign = {
  busWidthM: number; busHeightM: number; busDepthM: number; panelAreaM2: number;
  payloadName?: string; payloadMassKg?: number; payloadPowerW?: number;
  batteryWh?: number; propellantKg?: number; txPowerW?: number;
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

type LabelledPart = SpacecraftPart & { anchor: THREE.Object3D };
type Built = {
  root: THREE.Group; wings: THREE.Group[]; radius: number;
  /** Size of the separated body without its wings, which is what the take-apart view frames. */
  bodyRadius: number;
  parts: LabelledPart[]; setApart: (amount: number) => void;
};

function buildDesign(design: SpacecraftDesign, u: number, m: Materials, cells: THREE.Material): Built {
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
    const post = box(rail, h, rail, m.ivory);
    post.position.set(x * (w - rail) / 2, 0, z * (d - rail) / 2);
    root.add(post);
  }
  const plates = [1, -1].map(side => {
    const plate = box(w * 1.02, rail * 0.7, d * 1.02, m.ivory);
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
    const skin = new THREE.Mesh(foilGeometry(x ? rail * 0.4 : span - rail * 2, h - rail, x ? span - rail * 2 : rail * 0.4), m.foil);
    skin.position.set(x * (offset - rail) / 2, 0, z * (offset - rail) / 2);
    root.add(skin);
    move(skin, x * w * 0.55, 0, z * d * (z < 0 ? 0.6 : 1.1));
  }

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
    const panel = box(side, side, side * 0.018, m.ivory);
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
    wing.add(boom, panel, front, hinge);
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

/** What a spacecraft in low orbit sees: bright Earth filling most of the view below, black sky above. */
export function createEarthshineEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vDirection; void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vDirection;
      void main() {
        float down = -normalize(vDirection).y;
        vec3 earth = mix(vec3(0.62, 0.82, 1.15), vec3(0.75, 0.84, 0.95), smoothstep(0.45, 0.9, down));
        gl_FragColor = vec4(mix(vec3(0.012, 0.014, 0.02), earth, smoothstep(0.34, 0.4, down)), 1.0);
      }`,
  }));
  scene.add(sphere);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.02);
  generator.dispose();
  sphere.geometry.dispose();
  sphere.material.dispose();
  return target;
}

export function createSpacecraft(kind: SpacecraftKind, design: SpacecraftDesign, environment: THREE.Texture) {
  const materials = createMaterials();
  // Blue-black multi-junction cells under cover glass.
  const cells = new THREE.MeshPhysicalMaterial({ color: '#1a2a66', metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06 });
  const exaggeration = kind === 'iss' ? ISS_EXAGGERATION : SPACECRAFT_EXAGGERATION;
  const unitsPerMetre = EARTH_UNITS_PER_METRE * exaggeration;
  const built = kind === 'iss' ? buildStation(unitsPerMetre, materials, cells) : buildDesign(design, unitsPerMetre, materials, cells);
  const { root, wings, radius, bodyRadius, setApart } = built;

  const sunlit = { value: 1 };
  const lit = new Set<THREE.MeshStandardMaterial>();
  root.traverse(object => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) lit.add(object.material);
  });
  const all = new Set<THREE.Material>([...lit, ...Object.values(materials), cells]);
  for (const material of lit) {
    material.envMap = environment;
    applyOrbitLight(material, sunlit);
  }

  const down = new THREE.Vector3();
  const environmentDown = new THREE.Vector3(0, -1, 0);
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const localSun = new THREE.Vector3();
  return {
    root, radius, bodyRadius, setApart,
    /** Only the user's own design has values to show. */
    parts: kind === 'design' ? built.parts : [],
    /** Call after the root has its position and attitude. */
    update(sun: THREE.Vector3, sunlight: number) {
      down.copy(root.position).normalize().negate();
      sunlit.value = sunlight;
      // Earth below is only bright where it is day.
      const earthshine = 0.1 + 1.15 * THREE.MathUtils.smoothstep(-down.dot(sun), -0.12, 0.7);
      euler.setFromQuaternion(turn.setFromUnitVectors(down, environmentDown));
      for (const material of lit) {
        // Three.js negates each angle of this rotation before using it.
        material.envMapRotation.set(-euler.x, -euler.y, -euler.z);
        material.envMapIntensity = earthshine;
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
