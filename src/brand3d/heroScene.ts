import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createArmillary, createLights, createMaterials, createSatellite, disposeTree } from './models';
import { createOrbitRing, HERO_POSE, placeSatellite } from './scene';

/** Software rasterisers (no usable GPU) keep the still image: animating there would only burn CPU. */
function usesSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) : false;
}

export function startHeroScene(host: HTMLElement, onReady: () => void, onLost: () => void): () => void {
  const small = window.matchMedia('(max-width: 800px)').matches;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  if (usesSoftwareRenderer(renderer.getContext()) && !(window as { __forceHero3d?: boolean }).__forceHero3d) {
    renderer.dispose();
    renderer.forceContextLoss();
    return () => {};
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.03);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.55;

  const materials = createMaterials();
  const instrument = new THREE.Group();
  const armillary = createArmillary(materials, small ? 1024 : 2048);
  const orbit = createOrbitRing(materials);
  const satellite = createSatellite(materials);
  orbit.add(satellite);
  instrument.add(armillary.root, orbit);
  scene.add(...createLights(), instrument);

  const camera = new THREE.PerspectiveCamera(HERO_POSE.fov, 1, 0.1, 50);
  camera.position.set(...HERO_POSE.camera);
  camera.lookAt(0, 0, 0);

  // Drag turns the instrument. It eases back so the composition always recovers.
  let targetX = 0, targetY = 0, x = 0, y = 0, dragging = false, lastX = 0, lastY = 0;
  let elapsed = 0, last = 0, frame = 0, visible = true, ready = false, disposed = false;

  const draw = () => {
    armillary.globe.rotation.y = HERO_POSE.globe + elapsed * 0.09;
    armillary.cage.rotation.y = HERO_POSE.cage - elapsed * 0.045;
    placeSatellite(satellite, HERO_POSE.satellite + elapsed * 0.22);
    instrument.rotation.set(x, y, 0);
    renderer.render(scene, camera);
    if (!ready) { ready = true; onReady(); }
  };
  const tick = (now: number) => {
    frame = 0;
    if (disposed || !visible || document.hidden) return;
    const delta = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    const moving = !reducedMotion.matches;
    if (moving) elapsed += delta;
    if (!dragging) { targetX *= 1 - Math.min(1, delta * 0.8); targetY *= 1 - Math.min(1, delta * 0.8); }
    const ease = 1 - Math.exp(-delta * 9);
    x += (targetX - x) * ease;
    y += (targetY - y) * ease;
    draw();
    if (moving || dragging || Math.abs(x) + Math.abs(y) > 0.002) request();
  };
  const request = () => { if (!frame && !disposed) frame = requestAnimationFrame(tick); };
  const wake = () => { last = 0; request(); };

  const resize = () => {
    const { clientWidth, clientHeight } = host;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    wake();
  };
  const onDown = (event: PointerEvent) => { dragging = true; lastX = event.clientX; lastY = event.clientY; canvas.setPointerCapture(event.pointerId); wake(); };
  const onMove = (event: PointerEvent) => {
    if (!dragging) return;
    targetY += (event.clientX - lastX) * 0.008;
    // Vertical touch drags belong to page scrolling, so only the mouse tilts the instrument.
    if (event.pointerType === 'mouse') targetX = THREE.MathUtils.clamp(targetX + (event.clientY - lastY) * 0.006, -0.8, 0.8);
    lastX = event.clientX; lastY = event.clientY;
    request();
  };
  const onUp = () => { dragging = false; };
  const onContextLost = (event: Event) => { event.preventDefault(); visible = false; onLost(); };

  const canvas = renderer.domElement;
  host.append(canvas);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('webglcontextlost', onContextLost);
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', wake);
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); });
  intersection.observe(host);

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', wake);
    reducedMotion.removeEventListener('change', wake);
    resizeObserver.disconnect();
    intersection.disconnect();
    canvas.removeEventListener('webglcontextlost', onContextLost);
    disposeTree(scene);
    environment.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
}
