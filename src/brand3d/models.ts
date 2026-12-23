/**
 * Original procedural 3D models for the Aryaksha identity.
 * Every mesh here is generated in code; no third-party models are used.
 * The globe's coastlines come from Natural Earth 1:110m land data (public domain).
 */
import * as THREE from 'three';
import land from './land.json';

export const AXIAL_TILT = THREE.MathUtils.degToRad(23.44);
export const PALETTE = { night: '#10142e', brass: '#d9a74a', brassPale: '#f0cf8a', ivory: '#f5eedf', verdigris: '#7fd6be' };

const TAU = Math.PI * 2;

export function createMaterials() {
  return {
    brass: new THREE.MeshStandardMaterial({ color: '#d39c3c', metalness: 1, roughness: 0.27 }),
    brassPale: new THREE.MeshStandardMaterial({ color: '#efcb84', metalness: 1, roughness: 0.2 }),
    brassDark: new THREE.MeshStandardMaterial({ color: '#4a3112', metalness: 0.7, roughness: 0.55 }),
    verdigris: new THREE.MeshStandardMaterial({ color: PALETTE.verdigris, metalness: 0.35, roughness: 0.35, emissive: '#2c8f78', emissiveIntensity: 0.55 }),
    ivory: new THREE.MeshStandardMaterial({ color: '#f1ead9', metalness: 0.05, roughness: 0.55 }),
    enamel: new THREE.MeshPhysicalMaterial({ color: '#1b2358', metalness: 0.1, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.16 }),
    foil: new THREE.MeshStandardMaterial({ color: '#dba03a', metalness: 0.95, roughness: 0.34, flatShading: true }),
  };
}
export type Materials = ReturnType<typeof createMaterials>;

/** Flat band ring lying in the XZ plane, with a rectangular cross-section. */
function bandGeometry(inner: number, outer: number, height: number, segments = 160) {
  const h = height / 2;
  const bevel = Math.min(height, outer - inner) * 0.14;
  const profile = [
    [inner, -h + bevel], [inner, h - bevel], [inner + bevel, h], [outer - bevel, h],
    [outer, h - bevel], [outer, -h + bevel], [outer - bevel, -h], [inner + bevel, -h], [inner, -h + bevel],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  // Lathe normals smooth the bevels, which gives the edges a cast-metal highlight.
  return new THREE.LatheGeometry(profile.reverse(), segments);
}

/** Degree marks: long every 30, medium every 10, short every 5. */
function graduations(inner: number, outer: number, height: number, material: THREE.Material) {
  const count = 72;
  const width = outer - inner;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, height * 1.03, 0.007), material, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const length = width * (i % 6 === 0 ? 0.8 : i % 2 === 0 ? 0.5 : 0.28);
    const angle = (i / count) * TAU;
    const radius = outer - width * 0.08 - length / 2;
    dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    dummy.rotation.set(0, -angle, 0);
    dummy.scale.set(length, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  return mesh;
}

function graduatedRing(inner: number, outer: number, height: number, material: THREE.Material, marks: THREE.Material) {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(bandGeometry(inner, outer, height), material), graduations(inner, outer, height, marks));
  return group;
}

function globeTextures(size: number) {
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size / 2;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is unavailable');
    return { canvas, context };
  };
  const color = make();
  const surface = make(); // G = roughness, B = metalness
  const s = size / 3600;
  const trace = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    for (const ring of land as number[][]) {
      for (let i = 0; i < ring.length; i += 2) {
        const x = (ring[i] + 1800) * s;
        const y = (900 - ring[i + 1]) * s;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.closePath();
    }
  };
  color.context.fillStyle = '#141b4a';
  color.context.fillRect(0, 0, size, size / 2);
  color.context.strokeStyle = 'rgba(214,170,90,.34)';
  color.context.lineWidth = size / 2048;
  for (let i = 0; i <= 24; i++) { const x = (i / 24) * size; color.context.beginPath(); color.context.moveTo(x, size / 24); color.context.lineTo(x, size / 2 - size / 24); color.context.stroke(); }
  for (let i = 1; i < 12; i++) { const y = (i / 24) * size; color.context.beginPath(); color.context.moveTo(0, y); color.context.lineTo(size, y); color.context.stroke(); }
  trace(color.context);
  color.context.fillStyle = '#d6a044';
  color.context.fill('evenodd');
  color.context.lineWidth = size / 900;
  color.context.strokeStyle = '#f3d594';
  color.context.stroke();

  surface.context.fillStyle = 'rgb(0,74,20)';
  surface.context.fillRect(0, 0, size, size / 2);
  trace(surface.context);
  surface.context.fillStyle = 'rgb(0,96,235)';
  surface.context.fill('evenodd');

  const map = new THREE.CanvasTexture(color.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const surfaceMap = new THREE.CanvasTexture(surface.canvas);
  surfaceMap.anisotropy = 4;
  return { map, surfaceMap };
}

export function createGlobe(radius: number, textureSize = 2048) {
  const { map, surfaceMap } = globeTextures(textureSize);
  const material = new THREE.MeshPhysicalMaterial({
    map, metalnessMap: surfaceMap, roughnessMap: surfaceMap, metalness: 1, roughness: 1,
    clearcoat: 0.55, clearcoatRoughness: 0.2,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 64), material);
}

/** Celestial instrument: a globe on its tilted axis (aksha) inside the great circles of the sky. */
export function createArmillary(m: Materials, textureSize = 2048) {
  const root = new THREE.Group();
  const polar = new THREE.Group(); // everything that shares Earth's axis
  polar.rotation.z = -AXIAL_TILT;
  root.add(polar);

  const globe = createGlobe(0.92, textureSize);
  polar.add(globe);

  const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 4.25, 20), m.brassPale);
  polar.add(axis);
  for (const side of [1, -1]) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.09, 28), m.brass);
    collar.position.y = side * 1.76;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.062, 28, 20), m.brassPale);
    finial.position.y = side * 2.12;
    polar.add(collar, finial);
  }

  // The rotating celestial cage.
  const cage = new THREE.Group();
  polar.add(cage);
  cage.add(graduatedRing(1.5, 1.66, 0.045, m.brass, m.brassDark)); // celestial equator
  for (const turn of [0, Math.PI / 2]) {
    const colure = new THREE.Mesh(bandGeometry(1.52, 1.6, 0.05), m.brass);
    colure.rotation.set(Math.PI / 2, 0, turn, 'YXZ');
    colure.rotation.y = turn;
    cage.add(colure);
  }
  for (const latitude of [AXIAL_TILT, -AXIAL_TILT]) {
    const r = 1.56 * Math.cos(latitude);
    const tropic = new THREE.Mesh(bandGeometry(r - 0.025, r + 0.025, 0.035), m.brass);
    tropic.position.y = 1.56 * Math.sin(latitude);
    cage.add(tropic);
  }
  const ecliptic = graduatedRing(1.67, 1.79, 0.13, m.brassPale, m.brassDark);
  ecliptic.rotation.x = AXIAL_TILT;
  const sun = new THREE.Mesh(new THREE.SphereGeometry(0.075, 28, 20), new THREE.MeshStandardMaterial({ color: '#ffd98a', emissive: '#ff9d2e', emissiveIntensity: 1.6, roughness: 0.4 }));
  sun.position.set(1.83, 0, 0);
  ecliptic.add(sun);
  cage.add(ecliptic);

  // Fixed outer meridian that carries the axis.
  const meridian = graduatedRing(1.84, 2.02, 0.06, m.brass, m.brassDark);
  meridian.rotation.x = Math.PI / 2;
  polar.add(meridian);
  return { root, globe, cage };
}

function solarCellTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('2D canvas is unavailable');
  c.fillStyle = '#c9a35a'; c.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 4; y++) {
    const g = c.createLinearGradient(x * 64, y * 64, x * 64 + 64, y * 64 + 64);
    g.addColorStop(0, '#2b3a92'); g.addColorStop(1, '#131b52');
    c.fillStyle = g; c.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    c.fillStyle = 'rgba(200,215,255,.35)';
    for (let i = 1; i < 4; i++) c.fillRect(x * 64 + 2, y * 64 + i * 16, 60, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Thin parabolic reflector opening towards +Y. */
function dishGeometry(radius: number, depth: number) {
  const outer: THREE.Vector2[] = [];
  const inner: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const r = (i / 24) * radius;
    const y = depth * (r / radius) ** 2;
    outer.push(new THREE.Vector2(r, y));
    inner.push(new THREE.Vector2(r, y + 0.025));
  }
  return new THREE.LatheGeometry([...outer, ...inner.reverse()], 72);
}

function feedTripod(radius: number, rim: number, focus: number, m: Materials) {
  const group = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    group.add(strut(new THREE.Vector3(Math.cos(a) * radius * 0.94, rim, Math.sin(a) * radius * 0.94), new THREE.Vector3(0, focus, 0), 0.012, m.brassPale));
  }
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.13, 24), m.brass);
  feed.position.y = focus;
  group.add(feed);
  return group;
}

function strut(from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material) {
  const direction = to.clone().sub(from);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 14), material);
  mesh.position.copy(from).addScaledVector(direction, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  return mesh;
}

/** Box whose faces are gently crumpled, like multi-layer insulation. */
function foilGeometry(w: number, h: number, d: number) {
  const geometry = new THREE.BoxGeometry(w, h, d, 7, 8, 7);
  const p = geometry.attributes.position;
  const amount = Math.min(w, h, d) * 0.022;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // Position-based noise moves shared edge vertices together, so no seams open.
    const n = (k: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k) * 43758.5453; return (v - Math.floor(v) - 0.5) * 2 * amount; };
    p.setXYZ(i, x + n(1), y + n(2), z + n(3));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createSatellite(m: Materials) {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(foilGeometry(0.72, 0.92, 0.72), m.foil));
  for (const y of [0.49, -0.49]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.8), m.ivory);
    deck.position.y = y;
    root.add(deck);
  }
  const cells = new THREE.MeshPhysicalMaterial({ map: solarCellTexture(), metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
  for (const side of [1, -1]) {
    const wing = new THREE.Group();
    wing.position.x = side * 0.36;
    wing.scale.x = side;
    wing.rotation.x = -0.45;
    wing.add(strut(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.34, 0, 0), 0.028, m.brassPale));
    for (let i = 0; i < 2; i++) {
      const x = 0.34 + 0.52 + i * 1.08;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.72, 0.035), m.ivory);
      frame.position.x = x;
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.67, 0.045), cells);
      face.position.x = x;
      wing.add(frame, face);
      if (i) wing.add(strut(new THREE.Vector3(x - 0.56, 0.2, 0), new THREE.Vector3(x - 0.5, 0.2, 0), 0.02, m.brass));
    }
    root.add(wing);
  }
  const dish = new THREE.Group();
  dish.add(new THREE.Mesh(dishGeometry(0.42, 0.14), new THREE.MeshStandardMaterial({ color: '#f3ecdd', roughness: 0.5, side: THREE.DoubleSide })), feedTripod(0.42, 0.14, 0.36, m));
  dish.position.set(0, -0.56, 0.12);
  dish.rotation.x = Math.PI - 0.3;
  root.add(dish);
  const camera = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 36), m.brass);
  camera.rotation.x = Math.PI / 2; camera.position.set(0, 0.12, 0.46);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.115, 32, 16), m.enamel);
  lens.scale.z = 0.4; lens.position.set(0, 0.12, 0.59);
  const antenna = strut(new THREE.Vector3(0.24, 0.5, -0.2), new THREE.Vector3(0.24, 0.95, -0.2), 0.012, m.brassPale);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 20, 14), m.verdigris);
  tip.position.set(0.24, 0.96, -0.2);
  root.add(camera, lens, antenna, tip);
  return root;
}

export function createGroundStation(m: Materials) {
  const root = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.14, 8), m.enamel);
  base.position.y = -1;
  const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.54, 0.07, 8), m.brass);
  trim.position.y = -0.9;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, 0.8, 32), m.ivory);
  mast.position.y = -0.5;
  root.add(base, trim, mast);
  const head = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.5, 32), m.brass);
  hub.rotation.z = Math.PI / 2;
  head.add(hub);
  const reflector = new THREE.Group();
  reflector.add(new THREE.Mesh(dishGeometry(1.12, 0.36), new THREE.MeshStandardMaterial({ color: '#f3ecdd', roughness: 0.45, side: THREE.DoubleSide })));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.026, 14, 96), m.brass);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.37;
  reflector.add(rim, feedTripod(1.12, 0.36, 0.95, m));
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14), m.verdigris);
  beacon.position.y = 1.06;
  reflector.add(beacon);
  reflector.position.y = 0.16;
  head.add(reflector);
  head.rotation.set(0.62, 0, -0.5);
  root.add(head);
  return root;
}

export function createGyroscope(m: Materials) {
  const root = new THREE.Group();
  const outer = new THREE.Mesh(bandGeometry(1.12, 1.24, 0.13), m.brass);
  outer.rotation.x = Math.PI / 2;
  const middle = new THREE.Group();
  middle.add(new THREE.Mesh(bandGeometry(0.93, 1.03, 0.12), m.brassPale));
  middle.rotation.set(0.35, 0, 0.28);
  const rotor = new THREE.Group();
  rotor.add(new THREE.Mesh(bandGeometry(0.5, 0.78, 0.2), m.enamel), new THREE.Mesh(bandGeometry(0.76, 0.81, 0.22), m.brass));
  rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.28, 32), m.brass));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; rotor.add(strut(new THREE.Vector3(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12), new THREE.Vector3(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55), 0.04, m.brassPale)); }
  rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 18), m.brassPale));
  middle.add(rotor);
  root.add(outer, middle);
  for (const s of [1, -1]) { const knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 18), m.verdigris); knob.position.y = s * 1.27; root.add(knob); }
  root.rotation.z = -AXIAL_TILT;
  return root;
}

/** A CubeSat opened into its layers. */
export function createCubeSat(m: Materials) {
  const root = new THREE.Group();
  const layer = (y: number, h: number, material: THREE.Material, inset = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1 - inset, h, 1.1 - inset), material);
    mesh.position.y = y;
    root.add(mesh);
    return mesh;
  };
  const cells = solarCellTexture();
  cells.repeat.set(0.5, 1);
  const top = new THREE.MeshPhysicalMaterial({ map: cells, metalness: 0.3, roughness: 0.25, clearcoat: 1 });
  layer(1.02, 0.07, top); layer(0.965, 0.04, m.ivory);
  layer(0.5, 0.06, m.enamel, 0.1);
  for (const [x, z, w, d] of [[-0.25, -0.2, 0.3, 0.24], [0.2, 0.18, 0.36, 0.36], [0.24, -0.28, 0.16, 0.16], [-0.28, 0.26, 0.2, 0.3]]) {
    const chip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), m.brass); chip.position.set(x, 0.57, z); root.add(chip);
  }
  const box = new THREE.Mesh(foilGeometry(0.98, 0.42, 0.98), m.foil); box.position.y = 0.02; root.add(box);
  layer(-0.48, 0.06, m.ivory);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.3, 48), m.brass); barrel.position.y = -0.66;
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.24, 36, 20), m.enamel); lens.scale.y = 0.4; lens.position.y = -0.82;
  root.add(barrel, lens);
  for (const x of [0.5, -0.5]) for (const z of [0.5, -0.5]) root.add(strut(new THREE.Vector3(x, -0.48, z), new THREE.Vector3(x, 0.98, z), 0.024, m.brassPale));
  return root;
}

/** Soft studio light: one warm key, one cool rim, plus an image-based fill set by the caller. */
export function createLights() {
  const key = new THREE.DirectionalLight('#ffe7bd', 3.2); key.position.set(-3.5, 4.5, 5);
  const rim = new THREE.DirectionalLight('#8fa6ff', 2.6); rim.position.set(5, 1.5, -4);
  const low = new THREE.DirectionalLight('#7fd6be', 0.7); low.position.set(2, -4, 2);
  return [key, rim, low];
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}
