import * as THREE from 'three';

/** Take a new picture once the ground below has moved about 100 km, but not more than twice a second. */
const MOVE_COSINE = Math.cos(100 / 6378);
const MINIMUM_GAP_MS = 500;
/** Preparing the first picture takes a moment, so the view appears before it is taken. */
const FRAMES_BEFORE_FIRST = 3;

/** The same textures and rotations the globe is drawn with, shared so both always match. */
export type EarthLook = {
  ground: { value: THREE.Texture };
  clouds: { value: THREE.Texture };
  sun: { value: THREE.Vector3 };
  earthRotation: { value: number };
  cloudRotation: { value: number };
};

/**
 * High-dynamic-range picture of what surrounds the spacecraft: Earth below as it is really lit, and black sky.
 * The spacecraft's surfaces are lit by it and reflect it, so blue sea, cloud and night all show in the foil.
 * Earth is drawn by one small shader here, because preparing the full one a second time would hold up the page.
 */
export function createSurroundings(renderer: THREE.WebGLRenderer, look: EarthLook, earthRadius: number, sunlight: number) {
  const generator = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    uniforms: { uGround: look.ground, uClouds: look.clouds, uSun: look.sun, uEarthRotation: look.earthRotation, uCloudRotation: look.cloudRotation, uSunlight: { value: sunlight } },
    vertexShader: 'varying vec3 vUp; varying vec3 vPlace; void main() { vUp = normal; vPlace = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D uGround, uClouds;
      uniform vec3 uSun;
      uniform float uEarthRotation, uCloudRotation, uSunlight;
      varying vec3 vUp;
      varying vec3 vPlace;
      vec2 mapAt(vec3 up, float turn) {
        float c = cos(turn), s = sin(turn);
        vec3 p = vec3(c * up.x - s * up.z, up.y, s * up.x + c * up.z);
        return vec2(fract(atan(p.z, -p.x) / 6.2831853), 0.5 + asin(clamp(p.y, -1.0, 1.0)) / 3.14159265);
      }
      void main() {
        vec3 up = normalize(vUp);
        vec3 ground = textureLod(uGround, mapAt(up, uEarthRotation), 3.0).rgb;
        vec4 cloud = textureLod(uClouds, mapAt(up, uCloudRotation), 2.0);
        float day = max(0.0, dot(up, uSun));
        float slant = 1.0 / max(0.15, dot(up, normalize(cameraPosition - vPlace)));
        // Sunlight on ground and cloud, plus the blue light scattered by the air, which grows towards the horizon.
        vec3 light = mix(ground, cloud.rgb, cloud.a * 0.8) * 0.3183 * day + vec3(0.012, 0.027, 0.058) * min(slant, 5.0) * smoothstep(-0.05, 0.3, dot(up, uSun));
        gl_FragColor = vec4(light * uSunlight, 1.0);
      }`,
  });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(earthRadius, 64, 48), material);
  scene.add(globe);
  scene.background = new THREE.Color(0x020306);
  let target: THREE.WebGLRenderTarget | null = null;
  let takenAt = -Infinity;
  let stale = true;
  let frames = 0;
  const place = new THREE.Vector3();
  const sunThen = new THREE.Vector3();
  return {
    get texture() { return target?.texture ?? null; },
    /** Call when Earth itself looks different, such as when its imagery has loaded. */
    invalidate() { stale = true; },
    update(position: THREE.Vector3, now: number) {
      if (++frames <= FRAMES_BEFORE_FIRST) return;
      const sun = look.sun.value;
      const moved = position.dot(place) < position.length() * place.length() * MOVE_COSINE || Math.abs(position.length() - place.length()) > 0.05 || sun.dot(sunThen) < 0.9999;
      if (!(stale || moved) || (target && now - takenAt < MINIMUM_GAP_MS)) return;
      const previous = target;
      target = generator.fromScene(scene, 0, 0.02, 60, { size: 64, position });
      previous?.dispose();
      place.copy(position);
      sunThen.copy(sun);
      takenAt = now;
      stale = false;
    },
    dispose() { target?.dispose(); generator.dispose(); globe.geometry.dispose(); material.dispose(); },
  };
}
