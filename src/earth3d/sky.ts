import * as THREE from 'three';
import { eciToScene } from '../earth3dMath';
import stars from './stars.json';

const STAR_RADIUS = 3200;
const SUN_DISTANCE = 3000;
/** Half of the Sun's 0.533° mean apparent diameter. */
const SUN_ANGULAR_RADIUS = THREE.MathUtils.degToRad(0.2666);

export const STAR_COUNT = stars.length / 4;

export type Star = { raDeg: number; decDeg: number; magnitude: number; temperatureK: number };

/** The catalogue packs each star as right ascension and declination (0.01°), magnitude (0.01) and temperature (50 K). */
export function starAt(index: number): Star {
  const [ra, dec, magnitude, temperature] = stars.slice(index * 4, index * 4 + 4);
  return { raDeg: ra / 100, decDeg: dec / 100, magnitude: magnitude / 100, temperatureK: temperature * 50 };
}

/** Unit direction in the scene for an equatorial (J2000) position. */
export function starDirection({ raDeg, decDeg }: Pick<Star, 'raDeg' | 'decDeg'>): [number, number, number] {
  const ra = THREE.MathUtils.degToRad(raDeg), dec = THREE.MathUtils.degToRad(decDeg);
  return eciToScene(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
}

/** Approximate colour of a black body, softened because the eye sees most stars as nearly white. */
function starColour(temperatureK: number, target: THREE.Color) {
  const t = THREE.MathUtils.clamp(temperatureK, 2500, 20000) / 100;
  const r = t <= 66 ? 1 : Math.min(1, 1.293 * Math.pow(t - 60, -0.1332));
  const g = t <= 66 ? Math.min(1, 0.39 * Math.log(t) - 0.632) : Math.min(1, 1.13 * Math.pow(t - 60, -0.0755));
  const b = t >= 66 ? 1 : Math.max(0, 0.5432 * Math.log(t - 10) - 1.196);
  return target.setRGB(r, g, b, THREE.SRGBColorSpace).lerp(new THREE.Color(1, 1, 1), 0.35);
}

function createStars() {
  const position = new Float32Array(STAR_COUNT * 3);
  const colour = new Float32Array(STAR_COUNT * 3);
  const magnitude = new Float32Array(STAR_COUNT);
  const tint = new THREE.Color();
  for (let i = 0; i < STAR_COUNT; i += 1) {
    const star = starAt(i);
    starDirection(star).forEach((value, axis) => { position[i * 3 + axis] = value * STAR_RADIUS; });
    starColour(star.temperatureK, tint).toArray(colour, i * 3);
    magnitude[i] = star.magnitude;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  geometry.setAttribute('magnitude', new THREE.BufferAttribute(magnitude, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: 1 } },
    vertexShader: `
      attribute float magnitude;
      uniform float uPixelRatio;
      varying vec3 vColour;
      varying float vLight;
      void main() {
        // A magnitude step is a factor of 2.512 in light. The range is compressed so faint stars stay visible.
        float light = pow(2.512, -0.55 * magnitude);
        vColour = color;
        vLight = clamp(0.38 + light, 0.0, 1.0);
        gl_PointSize = uPixelRatio * (1.7 + 2.2 * min(light, 1.5));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vColour;
      varying float vLight;
      void main() {
        float edge = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColour, edge * vLight);
        #include <colorspace_fragment>
      }`,
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Stars from the Yale Bright Star Catalogue';
  points.frustumCulled = false;
  points.renderOrder = -10;
  return { points, material };
}

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Sun glow could not be created.');
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  // Falls like the light scattered inside a camera lens: a tight core and a long faint skirt.
  for (let i = 0; i <= 24; i += 1) {
    const x = i / 24;
    gradient.addColorStop(x, `rgba(255,244,226,${(0.85 / (1 + 260 * x * x) * (1 - x)).toFixed(4)})`);
  }
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Share of the Sun's disc visible past Earth (at the origin), from 0 to 1. Cylindrical shadow with a soft edge. */
export function sunlitFraction(point: THREE.Vector3, sunDirection: THREE.Vector3, earthRadius: number) {
  const along = point.dot(sunDirection);
  if (along >= 0) return 1;
  const across = Math.sqrt(Math.max(0, point.lengthSq() - along * along));
  return THREE.MathUtils.smoothstep(across, earthRadius * 0.99, earthRadius * 1.01);
}

/** Real star positions and a Sun at its true apparent size. Both follow the camera, so they never show parallax. */
export function createSky() {
  const group = new THREE.Group();
  const { points, material } = createStars();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(SUN_DISTANCE * Math.tan(SUN_ANGULAR_RADIUS), 48),
    new THREE.MeshBasicMaterial({ color: 0xfffaf0, toneMapped: false, depthWrite: false, fog: false })
  );
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  glow.scale.setScalar(SUN_DISTANCE * 0.5);
  disc.renderOrder = -8;
  glow.renderOrder = -9;
  group.add(points, glow, disc);
  return {
    group,
    update(camera: THREE.Camera, sunDirection: THREE.Vector3, earthRadius: number, showSun: boolean, pixelRatio: number) {
      group.position.copy(camera.position);
      material.uniforms.uPixelRatio.value = pixelRatio;
      disc.visible = glow.visible = showSun;
      if (!showSun) return;
      disc.position.copy(sunDirection).multiplyScalar(SUN_DISTANCE);
      disc.lookAt(camera.position);
      glow.position.copy(disc.position);
      glow.material.opacity = sunlitFraction(camera.position, sunDirection, earthRadius);
    },
    dispose() {
      points.geometry.dispose(); material.dispose();
      disc.geometry.dispose(); disc.material.dispose();
      glow.material.map?.dispose(); glow.material.dispose();
    },
  };
}
