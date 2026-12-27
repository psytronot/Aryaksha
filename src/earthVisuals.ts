import * as THREE from 'three';
import { NIGHT_LIGHT_TWILIGHT_END, NIGHT_LIGHT_TWILIGHT_START } from './earth3dMath';
import { TERRAIN_NORMAL_GLSL, TERRAIN_UNIFORMS_GLSL, type EarthDetail } from './earth3d/terrain';

export function makeFallbackNightLightsTexture() {
  // A black 1x1 texture is intentionally used when NASA Black Marble cannot
  // be fetched. We never fabricate city lights or imply a data source.
  const texture = new THREE.DataTexture(
    new Uint8Array([0, 0, 0, 255]),
    1,
    1,
    THREE.RGBAFormat
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}


export const EARTH_ATMOSPHERE_MODEL = 'single-scattering-rayleigh-mie-v2';
/** The air is drawn this many times deeper than it is, or it would be thinner than a pixel. Its total density is unchanged. */
export const ATMOSPHERE_HEIGHT_EXAGGERATION = 3;
const EARTH_RADIUS_M = 6_378_137;
/** Published sea-level scattering coefficients (per metre) and scale heights (metres) for clear air. */
const RAYLEIGH_PER_M = [5.802e-6, 13.558e-6, 33.1e-6];
const MIE_PER_M = 3.996e-6;
const RAYLEIGH_HEIGHT_M = 8000;
const MIE_HEIGHT_M = 1200;
const AIR_TOP_M = 80_000;
/** Light scattered more than once is not traced. This is a rough allowance for it, chosen by eye. */
const MULTIPLE_SCATTERING = 1.4;
/** Outer radius of the drawn air, in Earth radii. */
export const ATMOSPHERE_TOP = 1 + (AIR_TOP_M * ATMOSPHERE_HEIGHT_EXAGGERATION) / EARTH_RADIUS_M;

/** Vertical optical depth of clear air for red, green and blue light. */
export const RAYLEIGH_OPTICAL_DEPTH = RAYLEIGH_PER_M.map(value => value * RAYLEIGH_HEIGHT_M);

const glsl = (value: number) => value.toExponential(6);
// Lengths are in Earth radii. Heights grow by the exaggeration and coefficients shrink by it, so optical depth is preserved.
const AIR_GLSL = `
  const float AIR_TOP = ${glsl(ATMOSPHERE_TOP)};
  const float RAYLEIGH_H = ${glsl(RAYLEIGH_HEIGHT_M * ATMOSPHERE_HEIGHT_EXAGGERATION / EARTH_RADIUS_M)};
  const float MIE_H = ${glsl(MIE_HEIGHT_M * ATMOSPHERE_HEIGHT_EXAGGERATION / EARTH_RADIUS_M)};
  const vec3 RAYLEIGH = vec3(${RAYLEIGH_PER_M.map(value => glsl(value * EARTH_RADIUS_M / ATMOSPHERE_HEIGHT_EXAGGERATION)).join(', ')});
  const float MIE = ${glsl(MIE_PER_M * EARTH_RADIUS_M / ATMOSPHERE_HEIGHT_EXAGGERATION)};
  // Schueler's closed-form fit of the Chapman function: the air mass along a ray leaving radius r at angle cosine mu.
  float airMass(float r, float mu, float scaleHeight) {
    float x = 1.0 / scaleHeight;
    float h = max(0.0, (r - 1.0) / scaleHeight);
    float c = sqrt(x + h);
    if (mu >= 0.0) return scaleHeight * c / (c * mu + 1.0) * exp(-h);
    float x0 = sqrt(max(0.0, 1.0 - mu * mu)) * (x + h);
    return max(0.0, scaleHeight * (2.0 * sqrt(x0) * exp(min(x - x0, 30.0)) - c / (1.0 - c * mu) * exp(-h)));
  }
  // Sunlight left after crossing the air to this point, including Earth's own shadow.
  vec3 sunlightThroughAir(float r, float mu) {
    float lowest = r * sqrt(max(0.0, 1.0 - mu * mu));
    float lit = mu >= 0.0 ? 1.0 : smoothstep(0.9985, 1.0005, lowest);
    if (lit <= 0.0) return vec3(0.0);
    return lit * exp(-RAYLEIGH * airMass(r, mu, RAYLEIGH_H) - vec3(1.11 * MIE * airMass(r, mu, MIE_H)));
  }`;

/** Air lit by the same Sun vector as the ground. It follows light through the volume instead of tinting a shell. */
export function createSunDrivenAtmosphereMaterial(
  sunDirectionUniform: { value: THREE.Vector3 },
  earthRadius: number,
  sunIntensity: number,
  steps = 14
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: { AIR_STEPS: Math.max(4, Math.min(32, Math.round(steps))) },
    uniforms: { uEarthSunDirection: sunDirectionUniform, uEarthRadius: { value: earthRadius }, uSunlight: { value: sunIntensity * MULTIPLE_SCATTERING } },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }`,
    fragmentShader: `
      uniform vec3 uEarthSunDirection;
      uniform float uEarthRadius;
      uniform float uSunlight;
      varying vec3 vWorldPosition;
      ${AIR_GLSL}
      void main() {
        vec3 origin = cameraPosition / uEarthRadius;
        vec3 ray = normalize(vWorldPosition - cameraPosition);
        vec3 sun = normalize(uEarthSunDirection);
        float b = dot(origin, ray);
        float closest = dot(origin, origin) - b * b;
        float halfTop = AIR_TOP * AIR_TOP - closest;
        if (halfTop <= 0.0) discard;
        halfTop = sqrt(halfTop);
        float near = max(0.0, -b - halfTop);
        float far = -b + halfTop;
        if (closest < 1.0 && b < 0.0) far = min(far, -b - sqrt(1.0 - closest));
        float span = max(0.0, far - near);
        bool ground = closest < 1.0 && b < 0.0;
        float cosine = dot(ray, sun);
        float rayleighPhase = 0.0596831 * (1.0 + cosine * cosine);
        float g = 0.76;
        float miePhase = 0.1193662 * (1.0 - g * g) * (1.0 + cosine * cosine) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * cosine, 1e-4), 1.5));
        vec3 light = vec3(0.0);
        vec3 depth = vec3(0.0);
        for (int i = 0; i < AIR_STEPS; i++) {
          // Samples crowd towards the densest air: the ground, or the lowest point of a ray that passes over the limb.
          float u = (float(i) + 0.5) / float(AIR_STEPS);
          float v = ground ? 1.0 - u : 2.0 * u - 1.0;
          float along = ground ? 1.0 - v * v : 0.5 + 0.5 * v * abs(v);
          float stepLength = span * 2.0 * abs(v) / float(AIR_STEPS);
          vec3 point = origin + ray * (near + along * span);
          float r = length(point);
          float height = max(0.0, r - 1.0);
          float rayleigh = exp(-height / RAYLEIGH_H) * stepLength;
          float mie = exp(-height / MIE_H) * stepLength;
          depth += RAYLEIGH * rayleigh + vec3(1.11 * MIE * mie);
          light += exp(-depth) * sunlightThroughAir(r, dot(point, sun) / r) * (RAYLEIGH * rayleigh * rayleighPhase + vec3(MIE * mie * miePhase));
        }
        vec3 through = exp(-depth);
        gl_FragColor = vec4(light * uSunlight, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = clamp(1.0 - dot(through, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Wind speed behind the drawn sea roughness. It is a typical value, not weather data. */
export const SEA_WIND_M_S = 7;

/**
 * Roughness of a wind-blown sea, from Cox and Munk's measured mean square slope of the waves.
 * This width is what turns the Sun's mirror image into the broad glint seen from orbit.
 */
export function seaRoughness(windMetresPerSecond = SEA_WIND_M_S) {
  return Math.pow(0.003 + 0.00512 * Math.max(0, windMetresPerSecond), 0.25);
}

/** Roughness map: open water from the wind, land fully matt. */
export function makeSeaRoughnessTexture(land: Uint8ClampedArray, width: number, height: number) {
  const water = Math.round(seaRoughness() * 255);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    // DataTexture rows run south to north; the mask runs north to south.
    const row = height - 1 - Math.floor(i / width);
    const alpha = land[(row * width + (i % width)) * 4 + 3];
    data[i * 4 + 1] = Math.round(water + (255 - water) * alpha / 255);
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Reddens direct sunlight near the terminator by the air it has crossed. */
export function applySunlightThroughAir(material: THREE.MeshLambertMaterial, sunDirectionUniform: { value: THREE.Vector3 }) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uEarthSunDirection = sunDirectionUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEarthWorldNormal;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvEarthWorldNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uEarthSunDirection;\nvarying vec3 vEarthWorldNormal;\n${AIR_GLSL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= sunlightThroughAir(1.0, dot(normalize(vEarthWorldNormal), uEarthSunDirection));`);
  };
  material.customProgramCacheKey = () => 'sunlight-through-air-v1';
}

const SEA_GLSL = `
  float seaHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float seaNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(seaHash(i), seaHash(i + vec3(1, 0, 0)), f.x), mix(seaHash(i + vec3(0, 1, 0)), seaHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(seaHash(i + vec3(0, 0, 1)), seaHash(i + vec3(1, 0, 1)), f.x), mix(seaHash(i + vec3(0, 1, 1)), seaHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float seaPatches(vec3 p, float time) {
    vec3 drift = vec3(time * 0.02, 0.0, time * 0.013);
    return 0.6 * seaNoise(p + drift) + 0.4 * seaNoise(p * 3.1 - drift * 2.0);
  }`;

/** Earth's surface: city lights only at night, sunlight filtered by the air, wind-roughened water, mountain relief and cloud shadows. */
export function applyEarthSurface(
  material: THREE.MeshStandardMaterial,
  sunDirectionUniform: { value: THREE.Vector3 },
  timeUniform: { value: number },
  detail: EarthDetail
) {
  if (detail.plain) material.defines = { ...material.defines, EARTH_PLAIN: '' };
  const newline = String.fromCharCode(10);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uEarthSunDirection = sunDirectionUniform;
    shader.uniforms.uSeaTime = timeUniform;
    shader.uniforms.uRelief = detail.relief;
    shader.uniforms.uRidges = detail.ridges;
    shader.uniforms.uCloudCover = detail.clouds;
    shader.uniforms.uCloudRotation = detail.cloudRotation;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      ['#include <common>', 'varying vec3 vEarthWorldNormal;', 'varying vec3 vEarthLocal;'].join(newline)
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      ['#include <beginnormal_vertex>', 'vEarthWorldNormal = normalize(mat3(modelMatrix) * objectNormal);', 'vEarthLocal = objectNormal;'].join(newline)
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      ['#include <common>', 'uniform vec3 uEarthSunDirection;', 'uniform float uSeaTime;', 'varying vec3 vEarthWorldNormal;', 'varying vec3 vEarthLocal;', AIR_GLSL, SEA_GLSL, TERRAIN_UNIFORMS_GLSL].join(newline)
    );
    const maskedEmissive = [
      '#include <emissivemap_fragment>',
      'float earthDaylight = smoothstep(' + NIGHT_LIGHT_TWILIGHT_START.toFixed(2) + ', '
        + NIGHT_LIGHT_TWILIGHT_END.toFixed(2)
        + ', dot(normalize(vEarthWorldNormal), normalize(uEarthSunDirection)));',
      'float nightLightLuminance = dot(totalEmissiveRadiance, vec3(0.2126, 0.7152, 0.0722));',
      'float nightLightSignal = smoothstep(0.012, 0.08, nightLightLuminance);',
      'totalEmissiveRadiance *= nightLightSignal * (1.0 - earthDaylight);'
    ].join(newline);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', maskedEmissive);
    // Calmer and rougher patches of sea break up the glint. Land has roughness 1 and is left alone.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      ['#include <roughnessmap_fragment>', 'if (roughnessFactor < 0.9) roughnessFactor *= 0.86 + 0.28 * seaPatches(vEarthLocal * 14.0, uSeaTime);'].join(newline)
    );
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + TERRAIN_NORMAL_GLSL);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      ['#include <lights_fragment_end>',
        'vec3 earthSunlight = sunlightThroughAir(1.0, dot(normalize(vEarthWorldNormal), normalize(uEarthSunDirection)))',
        '  * cloudShade(normalize(vEarthWorldNormal), normalize(uEarthSunDirection));',
        'reflectedLight.directDiffuse *= earthSunlight;',
        'reflectedLight.directSpecular *= earthSunlight;'].join(newline)
    );
  };
  material.customProgramCacheKey = () => 'earth-surface-v5';
}
