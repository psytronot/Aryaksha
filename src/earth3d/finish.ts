import * as THREE from 'three';

/** Time the shutter is open, in seconds: half of a 30th, as on a film camera. A slow device keeps the same blur instead of smearing. */
const SHUTTER_SECONDS = 1 / 60;
/** Seconds for the look to fade in and out. */
const FADE_SECONDS = 0.8;
/** Longest blur, as a share of the picture's height, so a jump never smears the view. */
const LONGEST_BLUR = 0.05;

/**
 * Motion blur and colour grade for the fly-through only. The working views keep their exact colours and sharp edges.
 * The blur follows the camera's real movement: each pixel is placed on Earth or on the far sky, and its position one frame
 * earlier gives the direction. The spacecraft, which the camera follows, stays sharp.
 */
export function createFilmFinish(earthRadius: number) {
  let frame: THREE.FramebufferTexture | null = null;
  const size = new THREE.Vector2();
  const uniforms = {
    uFrame: { value: null as THREE.Texture | null },
    uInverse: { value: new THREE.Matrix4() },
    uPrevious: { value: new THREE.Matrix4() },
    uCamera: { value: new THREE.Vector3() },
    uEarthRadius: { value: earthRadius },
    uSharp: { value: new THREE.Vector4() },
    uShutter: { value: 0 },
    uAmount: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D uFrame;
      uniform mat4 uInverse, uPrevious;
      uniform vec3 uCamera;
      uniform float uEarthRadius, uShutter, uAmount;
      uniform vec4 uSharp; // Spacecraft on screen: centre, radius as a share of the height, aspect ratio.
      varying vec2 vUv;
      void main() {
        vec4 far = uInverse * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 ray = normalize(far.xyz / far.w - uCamera);
        float b = dot(uCamera, ray);
        float inside = b * b - dot(uCamera, uCamera) + uEarthRadius * uEarthRadius;
        float along = inside > 0.0 && b < 0.0 ? -b - sqrt(inside) : 3000.0;
        vec4 before = uPrevious * vec4(uCamera + ray * along, 1.0);
        vec2 moved = before.w > 0.0 ? vUv - (before.xy / before.w * 0.5 + 0.5) : vec2(0.0);
        moved *= uShutter;
        moved *= min(1.0, ${LONGEST_BLUR.toFixed(3)} / max(length(moved), 1e-6));
        float away = length((vUv - uSharp.xy) * vec2(uSharp.w, 1.0));
        moved *= smoothstep(uSharp.z, uSharp.z * 1.35 + 0.02, away);
        vec3 colour = vec3(0.0);
        for (int i = 0; i < 8; i++) colour += texture2D(uFrame, vUv + moved * ((float(i) + 0.5) / 8.0 - 0.5)).rgb;
        colour /= 8.0;
        // Grade: a little more contrast, cool shadows, warm highlights.
        float light = dot(colour, vec3(0.2126, 0.7152, 0.0722));
        vec3 graded = mix(colour, colour * colour * (3.0 - 2.0 * colour), 0.28);
        graded *= mix(vec3(0.95, 1.0, 1.07), vec3(1.045, 1.005, 0.95), smoothstep(0.05, 0.75, light));
        graded = mix(vec3(dot(graded, vec3(0.2126, 0.7152, 0.0722))), graded, 1.06);
        gl_FragColor = vec4(mix(colour, graded, uAmount), 1.0);
      }`,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  screen.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(screen);
  const view = new THREE.Camera();
  const current = new THREE.Matrix4();
  const previous = new THREE.Matrix4();
  const centre = new THREE.Vector3();
  let hasPrevious = false;
  let amount = 0;
  return {
    /** Call straight after the scene has been drawn to the canvas. */
    draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, spacecraft: THREE.Vector3, spacecraftRadius: number, wanted: boolean, deltaSeconds: number) {
      amount = THREE.MathUtils.clamp(amount + (wanted ? deltaSeconds : -deltaSeconds) / FADE_SECONDS, 0, 1);
      if (amount === 0) { hasPrevious = false; return; }
      current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      renderer.getDrawingBufferSize(size);
      if (!frame || frame.image.width !== size.x || frame.image.height !== size.y) {
        frame?.dispose();
        frame = new THREE.FramebufferTexture(size.x, size.y);
        frame.minFilter = frame.magFilter = THREE.LinearFilter;
      }
      renderer.copyFramebufferToTexture(frame);
      uniforms.uFrame.value = frame;
      uniforms.uInverse.value.copy(current).invert();
      uniforms.uPrevious.value.copy(hasPrevious ? previous : current);
      uniforms.uCamera.value.copy(camera.position);
      centre.copy(spacecraft).project(camera);
      const distance = camera.position.distanceTo(spacecraft);
      const share = centre.z < 1 ? spacecraftRadius / distance / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) : 0;
      uniforms.uSharp.value.set(centre.x * 0.5 + 0.5, centre.y * 0.5 + 0.5, share, camera.aspect);
      uniforms.uShutter.value = Math.min(0.5, SHUTTER_SECONDS / Math.max(deltaSeconds, 1e-3)) * amount;
      uniforms.uAmount.value = amount;
      renderer.render(scene, view);
      previous.copy(current);
      hasPrevious = true;
    },
    dispose() { frame?.dispose(); screen.geometry.dispose(); material.dispose(); },
  };
}
