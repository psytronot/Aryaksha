import * as THREE from 'three';

/** Land slopes built from USGS GMTED2010 and NOAA ETOPO1 elevation by tools/earth-relief/build.py. */
export const RELIEF_URL = '/earth/relief.webp';
/** Steepest slope the map can hold. The build script uses the same value. */
export const RELIEF_MAX_SLOPE = 0.25;
/** Real slopes, averaged over 20 km, are too gentle to see from orbit. Only their shading is made stronger; the ground stays a sphere. */
export const RELIEF_EXAGGERATION = 10;

/** Ground slope held by one byte of the relief map. */
export function reliefSlope(byte: number) {
  const packed = (byte - 128) / 127;
  return Math.sign(packed) * packed * packed * RELIEF_MAX_SLOPE;
}

/** Repeating value noise on a lattice of `cells` by `cells`, from 0 to 1. */
function tileNoise(x: number, y: number, cells: number, seed: number) {
  const at = (i: number, j: number) => {
    const v = Math.sin(((i + cells) % cells) * 127.1 + ((j + cells) % cells) * 311.7 + seed * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const [u, v] = [smooth(x - i), smooth(y - j)];
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), u), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
}

/** Ridged multifractal noise: folding the noise at its middle gives sharp crests, and finer ridges grow mostly on high ones. */
export function ridgedNoise(x: number, y: number, octaves = 5, baseCells = 4) {
  let height = 0, amplitude = 0.5, weight = 1;
  for (let octave = 0; octave < octaves; octave += 1) {
    const cells = baseCells * 2 ** octave;
    const crest = (1 - Math.abs(2 * tileNoise(x * cells, y * cells, cells, octave) - 1)) ** 2 * weight;
    weight = Math.min(1, crest * 2);
    height += crest * amplitude;
    amplitude *= 0.5;
  }
  return height;
}

/** Repeating slope map of ridged noise. It adds ridges finer than the elevation data, only where that data shows mountains. */
export function createRidgeTexture(size = 256) {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) height[y * size + x] = ridgedNoise(x / size, y / size);
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const index = (y * size + x) * 4;
    data[index] = THREE.MathUtils.clamp(128 + (at(x + 1, y) - at(x - 1, y)) * 700, 0, 255);
    data[index + 1] = THREE.MathUtils.clamp(128 + (at(x, y + 1) - at(x, y - 1)) * 700, 0, 255);
    data[index + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Flat ground, used until the relief map has loaded and if it cannot load. */
export function flatRelief() {
  const texture = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

export async function loadRelief() {
  const texture = await new THREE.TextureLoader().loadAsync(RELIEF_URL);
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

export type EarthDetail = {
  relief: { value: THREE.Texture };
  ridges: { value: THREE.Texture };
  clouds: { value: THREE.Texture };
  /** Leaves out the fine ridges and cloud shadows, for computers without a graphics card. */
  plain?: boolean;
  /** World rotation of the cloud layer about Earth's axis. */
  cloudRotation: { value: number };
};

export const TERRAIN_UNIFORMS_GLSL = `
  uniform sampler2D uRelief;
  uniform sampler2D uRidges;
  uniform sampler2D uCloudCover;
  uniform float uCloudRotation;
  const float CLOUD_RADIUS = 1.012;
  // Light left on the ground after the clouds between it and the Sun, on the same shell the clouds are drawn on.
  float cloudShade(vec3 ground, vec3 sun) {
    #ifdef EARTH_PLAIN
      return 1.0;
    #endif
    float mu = dot(ground, sun);
    if (mu <= 0.0) return 1.0;
    vec3 p = normalize(ground + sun * (sqrt(mu * mu + CLOUD_RADIUS * CLOUD_RADIUS - 1.0) - mu));
    float c = cos(uCloudRotation), s = sin(uCloudRotation);
    p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    vec2 uv = vec2(fract(atan(p.z, -p.x) / 6.2831853), 0.5 + asin(clamp(p.y, -1.0, 1.0)) / 3.14159265);
    return 1.0 - 0.6 * textureLod(uCloudCover, uv, 0.0).a;
  }`;

/** Tilts the shading normal by the measured slope, plus ridges where the ground is rugged. */
export const TERRAIN_NORMAL_GLSL = `
  {
    vec3 relief = texture2D(uRelief, vMapUv).rgb;
    vec2 packedSlope = (relief.rg * 255.0 - 128.0) / 127.0;
    vec2 slope = sign(packedSlope) * packedSlope * packedSlope * ${RELIEF_MAX_SLOPE.toFixed(3)};
    #ifndef EARTH_PLAIN
    vec2 ridge = texture2D(uRidges, vMapUv * vec2(48.0, 24.0)).rg - 0.502;
    ridge += 0.6 * (texture2D(uRidges, vMapUv.yx * vec2(61.0, 122.0)).gr - 0.502);
    slope += ridge * 0.11 * relief.b * relief.b;
    #endif
    vec3 up = normalize(vEarthWorldNormal);
    vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), up) + vec3(1e-5, 0.0, 0.0));
    vec3 north = cross(up, east);
    vec3 tilted = normalize(up - ${RELIEF_EXAGGERATION.toFixed(1)} * (slope.x * east + slope.y * north));
    normal = normalize((viewMatrix * vec4(tilted, 0.0)).xyz);
  }`;
