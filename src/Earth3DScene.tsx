import { memo, useEffect, useRef, useState } from 'react';
import { tabKeys } from './tabKeys';
import * as THREE from 'three';
import { Maximize2, Minimize2, Pause, Play } from 'lucide-react';
import { dayNightSnapshot, greenwichMeanSiderealAngle, solarEciDirection } from './daynight';
import { applyEarthSurface, applySunlightThroughAir, ATMOSPHERE_TOP, createSunDrivenAtmosphereMaterial, EARTH_ATMOSPHERE_MODEL, makeFallbackNightLightsTexture, makeSeaRoughnessTexture } from './earthVisuals';
import { usesSoftwareRenderer } from './brand3d/scene';
import { createSky, STAR_COUNT, sunlitFraction } from './earth3d/sky';
import { createRidgeTexture, flatRelief, loadRelief, RELIEF_EXAGGERATION, type EarthDetail } from './earth3d/terrain';
import { createPartLabels } from './earth3d/partLabels';
import { createTrail } from './earth3d/trail';
import { FLY_THROUGH_SECONDS, flyThroughPose, keepAboveGround } from './earth3d/flyThrough';
import { createFrameBudget } from './earth3d/frameBudget';
import { createFilmFinish } from './earth3d/finish';
import { createSurroundings } from './earth3d/surroundings';
import { createSpacecraft, ISS_EXAGGERATION, SPACECRAFT_EXAGGERATION, spacecraftParts, type SpacecraftDesign, type SpacecraftModel } from './earth3d/spacecraft';
import { EARTH_IMAGERY_SOURCES, loadEarthImagery } from './earthImagery';
import { loadPlanetaryImagery, PLANETARY_IMAGERY_SOURCES } from './planetaryImagery';
import { formatIstDateTime } from './time';
import { createSpaceEnvironment } from './solarSystem';
import { cloudRelativeRotation, eciToScene, earthCameraDistance, fitCameraDistance, MOON_CAMERA_MARGIN, MOON_ORBIT_PERIOD_SECONDS, moonCameraYaw, PLANETARY_BODY_SPECS, SYSTEM_CAMERA_MARGIN, SYSTEM_DISPLAY_DISTANCE_RATIO, type PlanetaryBodyName } from './earth3dMath';
import { disposeObjectResources, updateFootprint } from './earth3dGeometry';
import NumberInput from './NumberInput';
import { worldLandPath } from './worldLand';
import './earth3d-upgrade.css';

type Earth3DSceneProps = {
  model: any[];
  current: any;
  seconds: number;
  name: string;
  propagator: 'KEPLER' | 'SGP4';
  objectStatus?: 'TRACKED' | 'SIMULATED';
  footprintAngleDeg?: number;
  busWidthM?: number;
  busHeightM?: number;
  busDepthM?: number;
  altitudeKm?: number;
  eccentricity?: number;
  inclinationDeg?: number;
  raanDeg?: number;
  argumentOfPerigeeDeg?: number;
  trueAnomalyDeg?: number;
  periodMin?: number;
  panelAreaM2?: number;
  missionType?: string;
  missionTarget?: string;
  payloadName?: string;
  payloadMassKg?: number;
  payloadPowerW?: number;
  spacecraftDryMassKg?: number;
  batteryWh?: number;
  txPowerW?: number;
  propellantKg?: number;
  selectedPreset?: string;
  onApplyPreset?: (name: string, altitudeKm: number, inclinationDeg: number) => void;
  onUpdateOrbit?: (patch: { altitudeKm?: number; i?: number; raan?: number }) => void;
  onOpenMissionSetup?: () => void;
  onOpenOrbitDesign?: () => void;
  running: boolean;
  setRunning: (value: boolean) => void;
  playback: number;
  setPlayback: (value: number) => void;
  duration: number;
  setSeconds: (value: number) => void;
};

const SUNLIGHT = 4.6;
type CameraMode = 'TRACK' | 'EARTH' | 'SATELLITE' | 'MOON' | 'SYSTEM' | 'PLANETS';
type PlanetaryTarget = PlanetaryBodyName | 'Moon' | 'Overview';

type MissionSetupPreset = { label: string; name: string; altitudeKm: number; inclinationDeg: number; detail: string };
const MISSION_SETUP_PRESETS: MissionSetupPreset[] = [
  { label: 'ISS', name: 'ISS-class', altitudeKm: 420, inclinationDeg: 51.6, detail: '~420 km LEO' },
  { label: 'Polar', name: 'Weather / Polar', altitudeKm: 820, inclinationDeg: 98.7, detail: '~820 km polar reference' },
  { label: 'Sun-sync', name: 'Sun-Synchronous Reference', altitudeKm: 550, inclinationDeg: 97.6, detail: '~550 km SSO reference' },
  { label: 'GEO', name: 'GEO Communications', altitudeKm: 35786, inclinationDeg: 0, detail: '35,786 km GEO reference' },
];

type SimulationControlsProps = {
  running: boolean;
  setRunning: (value: boolean) => void;
  playback: number;
  setPlayback: (value: number) => void;
  simulationTimeRef: { current: string };
  secondsRef: { current: number };
};

type SimulationClockProps = {
  simulationTimeRef: { current: string };
  secondsRef: { current: number };
};

// Keep the one-second display clock isolated from the interactive playback
// controls. Updating telemetry must not detach their DOM hit targets.
const SimulationClock = memo(function SimulationClock({ simulationTimeRef, secondsRef }: SimulationClockProps) {
  const [simulationUtcLabel, setSimulationUtcLabel] = useState('2026-01-01 00:00:00.000 UTC');
  const [elapsedSeconds, setElapsedSeconds] = useState(secondsRef.current);

  useEffect(() => {
    const updateClock = () => {
      const date = new Date(simulationTimeRef.current || '2026-01-01T00:00:00.000Z');
      setSimulationUtcLabel(
        Number.isFinite(date.getTime())
          ? date.toISOString().replace('T', ' ').replace('Z', ' UTC')
          : 'UTC unavailable'
      );
      setElapsedSeconds(secondsRef.current);
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, [simulationTimeRef, secondsRef]);

  return <div className="earth3d-simulation-clock"><small>Simulation time (UTC)</small><b>{simulationUtcLabel}</b><span>T+ {Number(elapsedSeconds || 0).toFixed(1)} s</span></div>;
});

const SimulationControls = memo(function SimulationControls({
  running,
  setRunning,
  playback,
  setPlayback,
  simulationTimeRef,
  secondsRef,
}: SimulationControlsProps) {
  return (
    <div className="earth3d-hud-card earth3d-simulation-controls-card" data-testid="earth3d-simulation-controls">
      <small>Simulation controls</small>
      <div className="earth3d-control-actions">
        <button type="button" className="earth3d-play-control" aria-label={running ? 'Pause simulation' : 'Play simulation'} onClick={() => setRunning(!running)}>{running ? <Pause size={13} /> : <Play size={13} />}<span>{running ? 'Pause' : 'Play'}</span></button>
        <div className="earth3d-speed-presets" role="group" aria-label="Simulation playback speed">
          {[1, 10, 20, 60, 120].map(rate => <button key={rate} type="button" aria-label={`Set playback speed ${rate}x`} aria-pressed={playback === rate} className={playback === rate ? 'active' : ''} onClick={() => setPlayback(rate)}>{rate}×</button>)}
        </div>
      </div>
      <SimulationClock simulationTimeRef={simulationTimeRef} secondsRef={secondsRef} />
    </div>
  );
});

type SceneGalleryProps = {
  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  setShowSpaceEnvironment: (visible: boolean) => void;
  setShowPlanets: (visible: boolean) => void;
  setSelectedBody: (body: PlanetaryTarget) => void;
};

// The scene buttons are intentionally independent of the 4 Hz simulation
// timeline updates so their DOM nodes remain stable during hit-testing/clicks.
const SceneGallery = memo(function SceneGallery({ cameraMode, setCameraMode, setShowSpaceEnvironment, setShowPlanets, setSelectedBody }: SceneGalleryProps) {
  return (
    <div className="earth3d-scene-gallery" tabIndex={0} role="group" aria-label="Scene gallery">
      <button type="button" className={`earth3d-gallery-item ${cameraMode === "EARTH" ? "active" : ""}`} aria-label="Earth scene" aria-pressed={cameraMode === "EARTH"} onClick={() => setCameraMode("EARTH")}><span className="earth3d-gallery-thumb" data-scene="earth" aria-hidden="true" /><b>Earth</b></button>
      <button type="button" className={`earth3d-gallery-item ${cameraMode === "MOON" ? "active" : ""}`} aria-label="Moon scene" aria-pressed={cameraMode === "MOON"} onClick={() => { setShowSpaceEnvironment(true); setCameraMode("MOON"); }}><span className="earth3d-gallery-thumb" data-scene="moon" aria-hidden="true" /><b>Moon</b></button>
      <button type="button" className={`earth3d-gallery-item ${cameraMode === "SYSTEM" ? "active" : ""}`} aria-label="Earth and Moon scene" aria-pressed={cameraMode === "SYSTEM"} onClick={() => { setShowSpaceEnvironment(true); setCameraMode("SYSTEM"); }}><span className="earth3d-gallery-thumb" data-scene="system" aria-hidden="true" /><b>Earth + Moon</b></button>
      <button type="button" className={`earth3d-gallery-item ${cameraMode === "PLANETS" ? "active" : ""}`} aria-label="Solar system scene" aria-pressed={cameraMode === "PLANETS"} onClick={() => { setShowPlanets(true); setSelectedBody("Overview"); setCameraMode("PLANETS"); }}><span className="earth3d-gallery-thumb" data-scene="planets" aria-hidden="true" /><b>Solar system</b></button>
    </div>
  );
});

function systemCameraDistance(width: number, height: number) {
  const earthRadius = 5.15;
  const moonRadius = earthRadius * (1737.4 / 6378.137);
  const moonDistance = earthRadius * (384400 / 6378.137);
  return Math.max(2, Math.min(2600,
    fitCameraDistance(width, height, moonDistance * SYSTEM_DISPLAY_DISTANCE_RATIO + moonRadius, 42, SYSTEM_CAMERA_MARGIN)
  ));
}

function moonCameraDistance(width: number, height: number) {
  const moonRadius = 5.15 * (1737.4 / 6378.137);
  return Math.max(2, Math.min(2600,
    fitCameraDistance(width, height, moonRadius, 42, MOON_CAMERA_MARGIN)
  ));
}

function planetCameraDistance(width: number, height: number, selectedBody: PlanetaryTarget) {
  const spec = PLANETARY_BODY_SPECS.find(body => body.name === selectedBody);
  const extent = selectedBody === 'Overview' ? 55 : selectedBody === 'Sun' ? 4 : Math.max(3, (spec?.radius || 1) * (spec?.ringed ? 2.2 : 1.5));
  return Math.max(2, Math.min(2600, fitCameraDistance(width, height, extent, 42, 1.15)));
}

function fbm(x: number, y: number) {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let octave = 0; octave < 5; octave += 1) {
    value += amplitude * (
      Math.sin((x * 2.13 + y * 1.37) * frequency) * 0.55 +
      Math.sin((x * -1.71 + y * 2.47) * frequency + 1.2) * 0.3 +
      Math.cos((x * 3.31 - y * 1.19) * frequency - 0.7) * 0.15
    );
    amplitude *= 0.5;
    frequency *= 2;
  }
  return value;
}

function makeLandMask(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Earth land mask could not be created.');
  ctx.fill(new Path2D(worldLandPath(width, height)), 'evenodd');
  return ctx.getImageData(0, 0, width, height).data;
}

function makeEarthTexture(land: Uint8ClampedArray, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Earth texture could not be created.');
  const image = ctx.createImageData(width, height);
  const data = image.data;
  for (let y = 0; y < height; y += 1) {
    const lat = (0.5 - y / height) * Math.PI;
    const latNorm = lat / (Math.PI / 2);
    for (let x = 0; x < width; x += 1) {
      const lon = (x / width - 0.5) * Math.PI * 2;
      const base = fbm(lon, lat);
      const detail = fbm(lon * 2.2 + 2.5, lat * 2.0 - 0.8);
      const i = (y * width + x) * 4;
      const continent = land[i + 3] > 127;
      const polar = continent && Math.abs(latNorm) > 0.72;
      if (continent) {
        const moisture = Math.max(0, Math.min(1, 0.55 + fbm(lon * 3.2 - 1.5, lat * 3.1 + 2.7) * 0.7));
        const elevation = Math.max(0, Math.min(1, 0.55 + detail));
        data[i] = Math.round(46 + 50 * elevation);
        data[i + 1] = Math.round(104 + 70 * moisture);
        data[i + 2] = Math.round(56 + 38 * (1 - moisture));
      } else {
        const depth = Math.max(0, Math.min(1, 0.52 + base * 0.55));
        data[i] = Math.round(6 + 8 * depth);
        data[i + 1] = Math.round(34 + 28 * depth);
        data[i + 2] = Math.round(65 + 46 * depth);
      }
      if (polar || Math.abs(latNorm) > 0.93) {
        const ice = Math.min(1, Math.max(0, (Math.abs(latNorm) - 0.78) / 0.22));
        data[i] = Math.round(140 + 95 * ice);
        data[i + 1] = Math.round(184 + 58 * ice);
        data[i + 2] = Math.round(202 + 44 * ice);
      }
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function makeCloudTexture() {
  const width = 768;
  const height = 384;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cloud texture could not be created.');
  const image = ctx.createImageData(width, height);
  const data = image.data;
  for (let y = 0; y < height; y += 1) {
    const lat = (0.5 - y / height) * Math.PI;
    for (let x = 0; x < width; x += 1) {
      const lon = (x / width - 0.5) * Math.PI * 2;
      const cloud = fbm(lon * 2.8 + 0.8, lat * 4.5 - 1.7) + Math.sin(lon * 9 + lat * 2.4) * 0.08;
      const alpha = Math.max(0, Math.min(210, Math.round((cloud - 0.05) * 260)));
      const i = (y * width + x) * 4;
      data[i] = 235;
      data[i + 1] = 245;
      data[i + 2] = 250;
      data[i + 3] = alpha;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const REFERENCE_SPACECRAFT: Record<string, SpacecraftDesign> = {
  cubesat1u: { busWidthM: 0.1, busHeightM: 0.1, busDepthM: 0.1, panelAreaM2: 0.04 },
  cubesat3u: { busWidthM: 0.1, busHeightM: 0.34, busDepthM: 0.1, panelAreaM2: 0.12 },
  cubesat6u: { busWidthM: 0.2, busHeightM: 0.34, busDepthM: 0.1, panelAreaM2: 0.24 },
  microsat: { busWidthM: 0.3, busHeightM: 0.4, busDepthM: 0.3, panelAreaM2: 1.2 },
};
/** Seconds the camera takes to move between views. */
const CAMERA_MOVE_SECONDS = 1.3;

function scenePosition(r: number[], scale: number) {
  return new THREE.Vector3(...eciToScene(r[0], r[1], r[2])).multiplyScalar(scale);
}

export default function Earth3DScene({ model, current, seconds, name, propagator, objectStatus = 'SIMULATED', footprintAngleDeg = 0.52, busWidthM = 0.1, busHeightM = 0.2, busDepthM = 0.1, altitudeKm = 550, eccentricity = 0, inclinationDeg = 0, raanDeg = 0, argumentOfPerigeeDeg = 0, trueAnomalyDeg = 0, periodMin = 95, panelAreaM2 = 0.6, missionType = 'Earth Observation', missionTarget = '–', payloadName = 'Payload', payloadMassKg = 0, payloadPowerW = 0, spacecraftDryMassKg = 0, batteryWh, txPowerW, propellantKg, selectedPreset = 'Sun-Synchronous Reference', onApplyPreset, onUpdateOrbit, onOpenMissionSetup, onOpenOrbitDesign, running, setRunning, playback, setPlayback, duration, setSeconds }: Earth3DSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const modelRef = useRef(model);
  const currentRef = useRef(current);
  const design: SpacecraftDesign = { busWidthM, busHeightM, busDepthM, panelAreaM2, payloadName, payloadMassKg, payloadPowerW, batteryWh, txPowerW, propellantKg, missionName: name };
  const designRef = useRef(design);
  const nameRef = useRef(name);
  const secondsRef = useRef(seconds);
  const simulationTimeRef = useRef<string>('2026-01-01T00:00:00.000Z');
  const initialCameraMode: CameraMode = typeof window !== 'undefined' && window.matchMedia('(max-width: 800px)').matches ? 'EARTH' : 'TRACK';
  const cameraModeRef = useRef<CameraMode>(initialCameraMode);
  const previousCameraModeRef = useRef<CameraMode>('TRACK');
  const showFootprintRef = useRef(true);
  const showVectorsRef = useRef(true);
  const showTrailRef = useRef(true);
  const apartRef = useRef(false);
  const flyThroughRef = useRef(false);
  const showAxesRef = useRef(false);
  const showGridRef = useRef(false);
  const showSpaceEnvironmentRef = useRef(true);
  const showPlanetsRef = useRef(true);
  const selectedBodyRef = useRef<PlanetaryTarget>('Overview');
  const selectedSatelliteRef = useRef('design');
  const footprintAngleRef = useRef(footprintAngleDeg);
  const frameRef = useRef<number | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialCameraMode);
  const [showFootprint, setShowFootprint] = useState(true);
  const [showVectors, setShowVectors] = useState(true);
  const [showTrail, setShowTrail] = useState(true);
  const [apart, setApart] = useState(false);
  const aimSatelliteRef = useRef(false);
  const [flyThrough, setFlyThrough] = useState(false);
  const [showAxes, setShowAxes] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showSpaceEnvironment, setShowSpaceEnvironment] = useState(true);
  const [showPlanets, setShowPlanets] = useState(true);
  const [selectedBody, setSelectedBody] = useState<PlanetaryTarget>('Overview');
  const [selectedSatellite, setSelectedSatellite] = useState('design');
  const [errorState, setErrorState] = useState('');
  const [imageryState, setImageryState] = useState<'loading' | 'nasa' | 'partial' | 'fallback'>('loading');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileHudOpen, setMobileHudOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [missionSetupTab, setMissionSetupTab] = useState<'presets' | 'custom'>('presets');
  const [imageryStatus, setImageryStatus] = useState('Loading NASA Earth, cloud and lunar imagery…');
  const [wallTime, setWallTime] = useState(() => new Date());
  const cameraState = useRef({ yaw: 0.65, pitch: 0.26, distance: 11 });
  const systemZoomRatioRef = useRef(1);
  const moonZoomRatioRef = useRef(1);
  const earthZoomRatioRef = useRef(1);
  const planetZoomRatioRef = useRef(1);

  modelRef.current = model;
  currentRef.current = current;
  simulationTimeRef.current = String(current?.time || '2026-01-01T00:00:00.000Z');
  designRef.current = design;
  nameRef.current = name;

  useEffect(() => {
    const timer = window.setInterval(() => setWallTime(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(document.fullscreenElement === workspaceRef.current);
    document.addEventListener('fullscreenchange', syncFullscreenState);
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState);
  }, []);
  secondsRef.current = seconds;
  cameraModeRef.current = cameraMode;
  showFootprintRef.current = showFootprint;
  showVectorsRef.current = showVectors;
  showTrailRef.current = showTrail;
  apartRef.current = apart;
  flyThroughRef.current = flyThrough;
  showAxesRef.current = showAxes;
  showGridRef.current = showGrid;
  showSpaceEnvironmentRef.current = showSpaceEnvironment;
  showPlanetsRef.current = showPlanets;
  selectedBodyRef.current = selectedBody;
  selectedSatelliteRef.current = selectedSatellite;
  footprintAngleRef.current = footprintAngleDeg;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    // AppDeploy injects a fixed <pwa-install> host outside the React tree. Keep it
    // out of the interactive Earth 3D workspace so it cannot intercept controls.
    document.documentElement.classList.add('earth3d-active');
    let mounted = true;
    let cleanup = () => {};
    const imageryAbortController = new AbortController();
    let earthImagerySummary = 'Loading NASA Earth imagery…';
    let planetaryImagerySummary = 'Loading NASA cloud and lunar maps…';
    const refreshImageryStatus = () => {
      if (mounted) setImageryStatus(earthImagerySummary + ' · ' + planetaryImagerySummary);
    };
    try {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#01040a');
      const sceneFog = new THREE.Fog('#01040a', 24, 52);
      scene.fog = sceneFog;
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 3500);
      const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
      // Large Earth imagery plus several transparent orbital layers can saturate
      // software/virtualized GPUs at high DPR. Bound the backing buffer while
      // retaining crisp rendering on standard and high-density displays.
      const frameBudget = createFrameBudget();
      const pixelRatioForViewport = () => frameBudget.scale * Math.min(window.devicePixelRatio || 1, window.matchMedia('(max-width: 720px)').matches ? 1 : 1.25);
      renderer.setPixelRatio(pixelRatioForViewport());
      renderer.setSize(Math.max(container.clientWidth, 1), Math.max(container.clientHeight, 1), false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      const caption = document.createElement('p');
      caption.className = 'earth3d-fly-caption';
      caption.setAttribute('aria-live', 'polite');
      container.replaceChildren(renderer.domElement, caption);
      const partLabels = createPartLabels(container);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.touchAction = 'none';

      const onContextLost = (event: Event) => {
        event.preventDefault();
        console.warn('Aryaksha: WebGL context lost.');
        setErrorState('GPU WebGL context was lost. Reload to reinitialize the 3D viewport.');
        if (frameRef.current !== null) {
          cancelAnimationFrame(frameRef.current);
          frameRef.current = null;
        }
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

      // A faint fill keeps the night side readable. Everything else is lit by the Sun, or by sunlight off Earth.
      const ambient = new THREE.HemisphereLight(0x8fa6d8, 0x0a0c18, 0.16);
      const sun = new THREE.DirectionalLight(0xffffff, SUNLIGHT);
      scene.add(ambient, sun, sun.target);
      const softwareRenderer = usesSoftwareRenderer(renderer.getContext());
      // Computers without a graphics card get a lighter picture: no part shadows, worn edges, fine ridges, cloud shadows or fly-through finish.
      renderer.shadowMap.enabled = !softwareRenderer;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      // Only the spacecraft casts shadows, so the map is redrawn just when it is large enough to see them.
      renderer.shadowMap.autoUpdate = false;
      sun.castShadow = !softwareRenderer;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      const shadowSize = window.matchMedia('(max-width: 720px)').matches ? 1024 : 2048;
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      const sky = createSky();
      scene.add(sky.group);
      container.dataset.starCount = String(STAR_COUNT);

      const earthRadius = 5.15;
      const scale = earthRadius / 6378.137;
      const moonRadius = earthRadius * (1737.4 / 6378.137);
      const moonDistance = earthRadius * (384400 / 6378.137);
      const earth = new THREE.Group();
      const [maskWidth, maskHeight] = [768, 384];
      let earthTexture: THREE.Texture = makeEarthTexture(makeLandMask(maskWidth, maskHeight), maskWidth, maskHeight);
      const seaTexture = makeSeaRoughnessTexture(makeLandMask(2048, 1024), 2048, 1024);
      let nightTexture: THREE.Texture = makeFallbackNightLightsTexture();
      let cloudTexture: THREE.Texture = makeCloudTexture();
      const earthMaterial = new THREE.MeshPhysicalMaterial({ map: earthTexture, emissive: 0xffffff, emissiveMap: nightTexture, emissiveIntensity: 1.25, roughness: 1, roughnessMap: seaTexture, metalness: 0, ior: 1.333 });
      const earthSunUniform = { value: new THREE.Vector3(1, 0, 0) };
      const seaTime = { value: 0 };
      const detail: EarthDetail = { relief: { value: flatRelief() }, ridges: { value: softwareRenderer ? flatRelief() : createRidgeTexture() }, clouds: { value: cloudTexture }, cloudRotation: { value: 0 }, plain: softwareRenderer };
      applyEarthSurface(earthMaterial, earthSunUniform, seaTime, detail);
      const look = { ground: { value: earthTexture }, clouds: detail.clouds, sun: earthSunUniform, earthRotation: { value: 0 }, cloudRotation: detail.cloudRotation };
      container.dataset.earthRelief = 'loading';
      loadRelief().then(relief => {
        if (!mounted) { relief.dispose(); return; }
        detail.relief.value.dispose();
        detail.relief.value = relief;
        container.dataset.earthRelief = 'gmted2010-etopo1';
      }).catch(() => {
        // The globe stays smooth, as it was before the relief map existed.
        if (mounted) container.dataset.earthRelief = 'flat-fallback';
      });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(earthRadius, 128, 96), earthMaterial);
      earth.add(sphere);
      const cloudMaterial = new THREE.MeshLambertMaterial({ map: cloudTexture, transparent: true, opacity: 0.8, depthWrite: false });
      applySunlightThroughAir(cloudMaterial, earthSunUniform);
      const clouds = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.012, 96, 64), cloudMaterial);
      earth.add(clouds);
      const grid = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.004, 72, 48), new THREE.MeshBasicMaterial({ color: 0x9bdefe, wireframe: true, transparent: true, opacity: 0.035, depthWrite: false }));
      grid.visible = false;
      earth.add(grid);
      // The air uses the same world-space Sun vector as the surface terminator and the city lights.
      const atmosphere = new THREE.Mesh(
        new THREE.SphereGeometry(earthRadius * ATMOSPHERE_TOP * 1.002, 96, 64),
        createSunDrivenAtmosphereMaterial(earthSunUniform, earthRadius, SUNLIGHT, softwareRenderer ? 8 : 14)
      );
      atmosphere.name = 'earth-atmosphere';
      atmosphere.renderOrder = 3;
      earth.add(atmosphere);
      container.dataset.earthAtmosphereModel = EARTH_ATMOSPHERE_MODEL;
      container.dataset.earthAtmospherePolarLighting = 'solar-incidence';
      scene.add(earth);

      container.dataset.earthImageryState = 'loading';
      container.dataset.earthImageryAlbedo = 'cartographic-fallback';
      container.dataset.earthImageryNightLights = 'transparent-fallback';
      void loadEarthImagery(imageryAbortController.signal).then(({ albedo, nightLights, failures }) => {
        if (!mounted || imageryAbortController.signal.aborted) {
          albedo?.dispose();
          nightLights?.dispose();
          return;
        }

        if (albedo) {
          const fallback = earthTexture;
          earthTexture = albedo;
          earthMaterial.map = albedo;
          look.ground.value = albedo;
          fallback.dispose();
        }
        if (nightLights) {
          const fallback = nightTexture;
          nightTexture = nightLights;
          earthMaterial.emissiveMap = nightLights;
          fallback.dispose();
        }
        earthMaterial.needsUpdate = true;
        surroundings.invalidate();

        const nextState = albedo && nightLights ? 'nasa' : albedo || nightLights ? 'partial' : 'fallback';
        const albedoSource = albedo ? EARTH_IMAGERY_SOURCES.albedo.id : 'cartographic-fallback';
        const nightLightsSource = nightLights ? EARTH_IMAGERY_SOURCES.nightLights.id : 'transparent-fallback';
        container.dataset.earthImageryState = nextState;
        container.dataset.earthImageryAlbedo = albedoSource;
        container.dataset.earthImageryNightLights = nightLightsSource;
        container.dataset.earthImageryFailures = Object.keys(failures).join(',');
        setImageryState(nextState);
        earthImagerySummary = `${albedo ? 'NASA Blue Marble' : 'Cartographic fallback'} · ${nightLights ? 'NASA Black Marble' : 'No night-light layer'}`;
        refreshImageryStatus();
        if (Object.keys(failures).length > 0) {
          console.warn('Aryaksha: one or more NASA Earth imagery layers used their safe fallback.', failures);
        }
      }).catch((error) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        if (!mounted) return;
        container.dataset.earthImageryState = 'fallback';
        container.dataset.earthImageryAlbedo = 'cartographic-fallback';
        container.dataset.earthImageryNightLights = 'transparent-fallback';
        setImageryState('fallback');
        earthImagerySummary = 'Cartographic fallback · No night-light layer';
        refreshImageryStatus();
        console.warn('Aryaksha: NASA Earth imagery could not be loaded; safe fallback textures remain active.', error);
      });

      // The Moon and planet layer use a deliberately compressed display scale;
      // they are illustrative context, not ephemeris-grade planetary positions.
      const spaceEnvironment = createSpaceEnvironment(moonRadius, moonDistance);
      scene.add(spaceEnvironment.group, spaceEnvironment.planetaryGroup);
      container.dataset.planetaryLayer = 'schematic';
      container.dataset.planetaryBodyCount = String(spaceEnvironment.bodies.length);
      container.dataset.planetaryOrbitCount = String(spaceEnvironment.bodies.filter(body => body.name !== 'Sun').length);
      container.dataset.planetaryRingCount = String(spaceEnvironment.bodies.filter(body => body.spec.ringed).length);
      container.dataset.planetaryScaleDisclosure = 'schematic-not-to-scale-not-ephemeris';
      container.dataset.planetaryProvenance = 'simulated-reference-bodies';

      container.dataset.earthImageryCloud = 'procedural-cloud-fallback';
      container.dataset.earthImageryMoonColor = 'procedural-lunar-fallback';
      container.dataset.earthImageryMoonElevation = 'no-elevation-fallback';
      void loadPlanetaryImagery(imageryAbortController.signal).then(({ clouds: nasaClouds, moonColor, moonElevation, failures }) => {
        if (!mounted || imageryAbortController.signal.aborted) {
          nasaClouds?.dispose(); moonColor?.dispose(); moonElevation?.dispose();
          return;
        }
        if (nasaClouds) {
          const fallback = cloudTexture;
          cloudTexture = nasaClouds;
          cloudMaterial.map = nasaClouds;
          detail.clouds.value = nasaClouds;
          surroundings.invalidate();
          cloudMaterial.needsUpdate = true;
          fallback.dispose();
        }
        if (moonColor) spaceEnvironment.setLunarColorTexture(moonColor);
        if (moonElevation) spaceEnvironment.setLunarElevationTexture(moonElevation);
        container.dataset.earthImageryCloud = nasaClouds ? PLANETARY_IMAGERY_SOURCES.clouds.id : 'procedural-cloud-fallback';
        container.dataset.earthImageryMoonColor = moonColor ? PLANETARY_IMAGERY_SOURCES.moonColor.id : 'procedural-lunar-fallback';
        container.dataset.earthImageryMoonElevation = moonElevation ? PLANETARY_IMAGERY_SOURCES.moonElevation.id : 'no-elevation-fallback';
        container.dataset.earthImageryPlanetaryFailures = Object.entries(failures)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([layer, message]) => layer + ':' + message)
          .join(';');
        planetaryImagerySummary = (nasaClouds ? 'NASA/NOAA CPC clouds (2014)' : 'Procedural cloud fallback') + ' · ' + (moonColor ? 'NASA LROC Moon (2025)' : 'Procedural lunar fallback') + ' · ' + (moonElevation ? 'LOLA elevation' : 'No LOLA elevation map');
        refreshImageryStatus();
        if (Object.keys(failures).length) console.warn('Aryaksha: NASA cloud/lunar layers used safe fallbacks.', failures);
      }).catch((error) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        if (!mounted) return;
        container.dataset.earthImageryCloud = 'procedural-cloud-fallback';
        container.dataset.earthImageryMoonColor = 'procedural-lunar-fallback';
        container.dataset.earthImageryMoonElevation = 'no-elevation-fallback';
        container.dataset.earthImageryPlanetaryFailures = 'load-error';
        planetaryImagerySummary = 'Procedural cloud fallback · Procedural lunar fallback · No LOLA elevation map';
        refreshImageryStatus();
        console.warn('Aryaksha: NASA cloud/lunar imagery could not be loaded; safe fallbacks remain active.', error);
      });

      let orbitGeometry = new THREE.BufferGeometry();
      const orbitGlow = new THREE.Line(orbitGeometry, new THREE.LineBasicMaterial({ color: 0x1c97bc, transparent: true, opacity: 0.24 }));
      const orbitLine = new THREE.Line(orbitGeometry, new THREE.LineBasicMaterial({ color: 0x62e7ff, transparent: true, opacity: 0.95 }));
      scene.add(orbitGlow, orbitLine);

      const surroundings = createSurroundings(renderer, look, earthRadius, SUNLIGHT);
      // Blurring the whole picture is too slow without a graphics card, and moving pictures are what reduced motion asks to avoid.
      const film = softwareRenderer ? null : createFilmFinish(earthRadius);
      const buildSpacecraft = (choice: string): SpacecraftModel => choice === 'iss'
        ? createSpacecraft('iss', designRef.current, softwareRenderer)
        : choice === 'design'
          ? createSpacecraft('design', designRef.current, softwareRenderer)
          : createSpacecraft('reference', REFERENCE_SPACECRAFT[choice] ?? designRef.current, softwareRenderer);
      let satellite = buildSpacecraft(selectedSatelliteRef.current);
      let builtFrom = JSON.stringify(designRef.current);
      const trail = createTrail(scale);
      scene.add(trail.points);
      // Shows where the spacecraft is when the view is too wide to make it out.
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.0125, 0.015, 40),
        new THREE.MeshBasicMaterial({ color: 0x7fd6be, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, fog: false })
      );
      scene.add(marker);
      let appliedSatellitePreset = selectedSatelliteRef.current;
      scene.add(satellite.root);

      const nadirGeometry = new THREE.BufferGeometry();
      const nadirPosition = new THREE.BufferAttribute(new Float32Array(6), 3);
      nadirGeometry.setAttribute('position', nadirPosition);
      nadirGeometry.setDrawRange(0, 2);
      const nadir = new THREE.Line(nadirGeometry, new THREE.LineBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.68 }));
      nadir.frustumCulled = false;
      scene.add(nadir);

      const footprintGeometry = new THREE.BufferGeometry();
      const footprintSegments = 64;
      const footprintPosition = new THREE.BufferAttribute(new Float32Array((footprintSegments + 1) * 3), 3);
      footprintGeometry.setAttribute('position', footprintPosition);
      footprintGeometry.setDrawRange(0, footprintSegments + 1);
      const footprintTangent = new THREE.Vector3();
      const footprintBitangent = new THREE.Vector3();
      const footprintUnitCircle = new Float32Array((footprintSegments + 1) * 2);
      for (let i = 0; i < footprintSegments; i += 1) {
        const angle = (i / footprintSegments) * Math.PI * 2;
        footprintUnitCircle[i * 2] = Math.cos(angle);
        footprintUnitCircle[i * 2 + 1] = Math.sin(angle);
      }
      footprintUnitCircle[footprintSegments * 2] = footprintUnitCircle[0];
      footprintUnitCircle[footprintSegments * 2 + 1] = footprintUnitCircle[1];
      const footprint = new THREE.LineLoop(footprintGeometry, new THREE.LineBasicMaterial({ color: 0xffbf5a, transparent: true, opacity: 0.86 }));
      footprint.frustumCulled = false;
      scene.add(footprint);

      const groundPoint = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffc857, toneMapped: false, transparent: true }));
      groundPoint.renderOrder = 4;
      scene.add(groundPoint);

      const velocityArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1.5, 0x64e8ff, 0.22, 0.12);
      const nadirArrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 1.3, 0xffc857, 0.2, 0.11);
      scene.add(velocityArrow, nadirArrow);

      const axes = new THREE.AxesHelper(7.1);
      const axesMaterials = Array.isArray(axes.material) ? axes.material : [axes.material];
      axesMaterials.forEach(material => {
        material.transparent = true;
        material.opacity = 0.16;
      });
      scene.add(axes);

      const resize = () => {
        const width = Math.max(container.clientWidth, 1);
        const height = Math.max(container.clientHeight, 1);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(pixelRatioForViewport());
        renderer.setSize(width, height, false);
        container.dataset.cameraViewport = `${width}x${height}`;
        if (cameraModeRef.current === 'SYSTEM') cameraState.current.distance = Math.max(2, Math.min(2600, systemCameraDistance(width, height) * systemZoomRatioRef.current));
        if (cameraModeRef.current === 'MOON') cameraState.current.distance = Math.max(2, Math.min(2600, moonCameraDistance(width, height) * moonZoomRatioRef.current));
        if (cameraModeRef.current === 'EARTH') cameraState.current.distance = Math.max(2, Math.min(2600, earthCameraDistance(width, height) * earthZoomRatioRef.current));
        if (cameraModeRef.current === 'PLANETS') cameraState.current.distance = Math.max(2, Math.min(2600, planetCameraDistance(width, height, selectedBodyRef.current) * planetZoomRatioRef.current));
      };
      let resizeFrame: number | null = null;
      const scheduleResize = () => {
        if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = null;
          resize();
        });
      };
      const observer = new ResizeObserver(resize);
      observer.observe(container);
      window.addEventListener('resize', scheduleResize, { passive: true });
      window.addEventListener('orientationchange', scheduleResize, { passive: true });
      window.visualViewport?.addEventListener('resize', scheduleResize, { passive: true });

      const activePointers = new Map<number, { x: number; y: number }>();
      let dragging = false;
      let lastX = 0;
      let lastY = 0;
      let lastPinchDistance = 0;
      const pointerPairDistance = () => {
        const points = [...activePointers.values()];
        if (points.length < 2) return 0;
        return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      };
      const updateZoomRatio = () => {
        const width = Math.max(container.clientWidth, 1);
        const height = Math.max(container.clientHeight, 1);
        if (cameraModeRef.current === 'SYSTEM') systemZoomRatioRef.current = cameraState.current.distance / systemCameraDistance(width, height);
        if (cameraModeRef.current === 'MOON') moonZoomRatioRef.current = cameraState.current.distance / moonCameraDistance(width, height);
        if (cameraModeRef.current === 'EARTH') earthZoomRatioRef.current = cameraState.current.distance / earthCameraDistance(width, height);
        if (cameraModeRef.current === 'PLANETS') planetZoomRatioRef.current = cameraState.current.distance / planetCameraDistance(width, height, selectedBodyRef.current);
      };
      let lastCameraDistance = Number.NaN;
      let lastCameraYaw = Number.NaN;
      let lastCameraPitch = Number.NaN;
      let lastMoonFacingDiagnosticAt = 0;
      const syncCameraDiagnostics = () => {
        const state = cameraState.current;
        if (!Number.isFinite(lastCameraDistance) || Math.abs(state.distance - lastCameraDistance) > 1e-6) {
          container.dataset.cameraDistance = state.distance.toFixed(6);
          lastCameraDistance = state.distance;
        }
        if (!Number.isFinite(lastCameraYaw) || Math.abs(state.yaw - lastCameraYaw) > 1e-6) {
          container.dataset.cameraYaw = state.yaw.toFixed(6);
          lastCameraYaw = state.yaw;
        }
        if (!Number.isFinite(lastCameraPitch) || Math.abs(state.pitch - lastCameraPitch) > 1e-6) {
          container.dataset.cameraPitch = state.pitch.toFixed(6);
          lastCameraPitch = state.pitch;
        }
        if (container.dataset.cameraMode !== cameraModeRef.current) container.dataset.cameraMode = cameraModeRef.current;
      };
      const onPointerDown = (event: PointerEvent) => {
        flyThroughRef.current = false;
        setFlyThrough(false);
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        dragging = activePointers.size === 1;
        lastX = event.clientX;
        lastY = event.clientY;
        lastPinchDistance = pointerPairDistance();
        try { renderer.domElement.setPointerCapture(event.pointerId); } catch {}
      };
      const onPointerMove = (event: PointerEvent) => {
        if (!activePointers.has(event.pointerId)) return;
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (activePointers.size >= 2) {
          const nextDistance = pointerPairDistance();
          if (lastPinchDistance > 0 && nextDistance > 0) {
            cameraState.current.distance = Math.max(2, Math.min(2600, cameraState.current.distance * lastPinchDistance / nextDistance));
            updateZoomRatio();
          }
          lastPinchDistance = nextDistance;
          return;
        }
        if (!dragging) return;
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        cameraState.current.yaw -= dx * 0.0075;
        cameraState.current.pitch = Math.max(-1.22, Math.min(1.22, cameraState.current.pitch - dy * 0.0075));
      };
      const onPointerUp = (event: PointerEvent) => {
        activePointers.delete(event.pointerId);
        dragging = activePointers.size === 1;
        if (dragging) {
          const remaining = [...activePointers.values()][0];
          lastX = remaining.x;
          lastY = remaining.y;
        }
        lastPinchDistance = pointerPairDistance();
        try { renderer.domElement.releasePointerCapture(event.pointerId); } catch {}
      };
      const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        flyThroughRef.current = false;
        setFlyThrough(false);
        cameraState.current.distance = Math.max(2, Math.min(2600, cameraState.current.distance + event.deltaY * Math.max(0.012, cameraState.current.distance * 0.0012)));
        updateZoomRatio();
      };
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);
      renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

      let drawnModel: any[] | null = null;
      const updateOrbit = () => {
        const points = modelRef.current.map((point: any) => scenePosition(point.r, scale));
        // A line's vertex buffer cannot grow, so every new orbit gets its own geometry.
        orbitGeometry.dispose();
        orbitGeometry = new THREE.BufferGeometry().setFromPoints(points);
        orbitGlow.geometry = orbitGeometry;
        orbitLine.geometry = orbitGeometry;
        drawnModel = modelRef.current;
      };
      updateOrbit();

      // Cap expensive WebGL scene updates at 30 Hz. The UI remains interactive at
      // browser refresh rates while avoiding a continuous 60+ Hz GPU/CPU workload.
      let lastRenderAt = 0;
      let apartAmount = 0;
      let flyThroughStart: number | null = null;
      let shownMode: CameraMode = cameraModeRef.current;
      let moveStart: number | null = null;
      let viewBeforeSatellite: { yaw: number; pitch: number } | null = null;
      const shownCamera = new THREE.Vector3();
      const shownTarget = new THREE.Vector3();
      const moveFromCamera = new THREE.Vector3();
      const moveFromTarget = new THREE.Vector3();
      const animate = (now = performance.now()) => {
        if (!mounted) return;
        if (now - lastRenderAt < 1000 / 30) {
          frameRef.current = requestAnimationFrame(animate);
          return;
        }
        if (lastRenderAt !== 0 && frameBudget.record(now - lastRenderAt)) renderer.setPixelRatio(pixelRatioForViewport());
        const deltaSeconds = lastRenderAt === 0 ? 1 / 30 : Math.min((now - lastRenderAt) / 1000, 0.1);
        lastRenderAt = now;
        if (drawnModel !== modelRef.current) updateOrbit();
        const state = currentRef.current;
        const markerVector = scenePosition(state.r, scale);
        const radial = markerVector.clone().normalize();
        const velocity = scenePosition(state.v, scale);
        const tangent = velocity.lengthSq() > 1e-10 ? velocity.clone().sub(radial.clone().multiplyScalar(velocity.dot(radial))).normalize() : new THREE.Vector3(0, 1, 0);
        const side = new THREE.Vector3().crossVectors(tangent, radial).normalize();
        const basis = new THREE.Matrix4().makeBasis(side, tangent, radial);
        const designKey = JSON.stringify(designRef.current);
        if (appliedSatellitePreset !== selectedSatelliteRef.current || (appliedSatellitePreset === 'design' && builtFrom !== designKey)) {
          scene.remove(satellite.root);
          satellite.dispose();
          satellite = buildSpacecraft(selectedSatelliteRef.current);
          scene.add(satellite.root);
          appliedSatellitePreset = selectedSatelliteRef.current;
          builtFrom = designKey;
        }
        satellite.root.position.copy(markerVector);
        satellite.root.quaternion.setFromRotationMatrix(basis);
        const apartTarget = apartRef.current ? 1 : 0;
        apartAmount = reducedMotion.matches ? apartTarget : THREE.MathUtils.damp(apartAmount, apartTarget, 4, deltaSeconds);
        if (Math.abs(apartAmount - apartTarget) < 0.002) apartAmount = apartTarget;
        satellite.setApart(THREE.MathUtils.smoothstep(apartAmount, 0, 1));
        // Taken apart, the view is for reading the parts, so their shadows are softened.
        sun.shadow.intensity = 1 - 0.7 * apartAmount;

        const ground = radial.clone().multiplyScalar(earthRadius * 1.012);
        groundPoint.position.copy(ground);
        nadirPosition.setXYZ(0, ground.x, ground.y, ground.z);
        nadirPosition.setXYZ(1, markerVector.x, markerVector.y, markerVector.z);
        nadirPosition.needsUpdate = true;
        updateFootprint(footprintPosition, radial, earthRadius * 1.018, footprintAngleRef.current, footprintTangent, footprintBitangent, footprintUnitCircle);
        footprint.visible = showFootprintRef.current;
        velocityArrow.position.copy(markerVector);
        velocityArrow.setDirection(velocity.lengthSq() > 1e-10 ? velocity.normalize() : new THREE.Vector3(0, 1, 0));
        velocityArrow.setLength(Math.max(1.1, Math.min(2.5, 1.1 + Math.hypot(...state.v) * 0.16)), 0.2, 0.11);
        nadirArrow.position.copy(markerVector);
        nadirArrow.setDirection(radial.clone().multiplyScalar(-1));
        nadirArrow.setLength(1.55, 0.21, 0.11);
        axes.visible = showAxesRef.current;
        grid.visible = showGridRef.current;
        container.dataset.gridVisible = String(grid.visible);
        const simSeconds = secondsRef.current;
        const date = new Date(state.time || Date.now());
        // The Earth-fixed texture frame rotates into ECI by +GMST about the scene's Y axis.
        // Use the absolute simulation epoch, not elapsed seconds from an arbitrary zero.
        const earthRotation = greenwichMeanSiderealAngle(date);
        earth.rotation.y = earthRotation;
        clouds.rotation.y = cloudRelativeRotation(earthRotation);
        look.earthRotation.value = earthRotation;
        detail.cloudRotation.value = earth.rotation.y + clouds.rotation.y;
        if (!reducedMotion.matches) seaTime.value += deltaSeconds;

        const sunVector = solarEciDirection(date);
        // Keep solar illumination in the same scene frame as ECI-to-scene spacecraft coordinates.
        earthSunUniform.value.set(...eciToScene(sunVector.x, sunVector.y, sunVector.z)).normalize();
        // The light is parallel, so moving it only places its shadow map around the spacecraft.
        const shadowReach = Math.max(satellite.radius, satellite.bodyRadius) * 1.6;
        sun.target.position.copy(markerVector);
        sun.position.copy(markerVector).addScaledVector(earthSunUniform.value, shadowReach * 1.5);
        if (sun.shadow.camera.right !== shadowReach) {
          Object.assign(sun.shadow.camera, { left: -shadowReach, right: shadowReach, top: shadowReach, bottom: -shadowReach, near: shadowReach * 0.2, far: shadowReach * 3 });
          sun.shadow.camera.updateProjectionMatrix();
          sun.shadow.normalBias = shadowReach * 0.0015;
          sun.shadow.bias = -0.0004;
        }
        if (cameraModeRef.current !== 'PLANETS') surroundings.update(markerVector, now);
        satellite.update(earthSunUniform.value, sunlitFraction(markerVector, earthSunUniform.value, earthRadius), surroundings.texture);
        trail.update(modelRef.current, simSeconds, renderer.getPixelRatio());
        const mode = cameraModeRef.current;
        spaceEnvironment.update(simSeconds, mode === 'SYSTEM' ? SYSTEM_DISPLAY_DISTANCE_RATIO : 1);
        const moonPhase = (simSeconds / MOON_ORBIT_PERIOD_SECONDS) * Math.PI * 2;
        const isPlanetaryMode = mode === 'PLANETS';
        spaceEnvironment.group.visible = showSpaceEnvironmentRef.current && !isPlanetaryMode;
        spaceEnvironment.planetaryGroup.visible = showPlanetsRef.current && isPlanetaryMode;
        container.dataset.planetaryVisible = String(spaceEnvironment.planetaryGroup.visible);
        container.dataset.planetarySelectedBody = selectedBodyRef.current;
        earth.visible = !isPlanetaryMode;
        // Drawn once its surroundings are known, a few frames in. Drawing it earlier would prepare its shaders twice.
        satellite.root.visible = !isPlanetaryMode && surroundings.texture !== null;
        trail.points.visible = !isPlanetaryMode && showTrailRef.current;
        orbitGlow.visible = !isPlanetaryMode;
        orbitLine.visible = !isPlanetaryMode;
        footprint.visible = !isPlanetaryMode && showFootprintRef.current;
        groundPoint.visible = !isPlanetaryMode;
        // Arrows and guide lines would cross the close views of the spacecraft.
        const showVectorsNow = !isPlanetaryMode && showVectorsRef.current && !flyThroughRef.current && !apartRef.current;
        velocityArrow.visible = showVectorsNow;
        nadirArrow.visible = showVectorsNow;
        nadir.visible = !isPlanetaryMode && !flyThroughRef.current && !apartRef.current;
        axes.visible = !isPlanetaryMode && showAxesRef.current;
        grid.visible = !isPlanetaryMode && showGridRef.current;
        sun.visible = !isPlanetaryMode;
        syncCameraDiagnostics();
        scene.fog = mode === 'SYSTEM' || mode === 'PLANETS' ? null : sceneFog;
        const s = cameraState.current;
        if (mode === 'SATELLITE' && (shownMode !== 'SATELLITE' || aimSatelliteRef.current)) {
          // Start from the sunlit side of the solar arrays, above and to one side, with Earth behind.
          if (shownMode !== 'SATELLITE') viewBeforeSatellite = { yaw: s.yaw, pitch: s.pitch };
          aimSatelliteRef.current = false;
          const facing = earthSunUniform.value.clone().addScaledVector(side, -earthSunUniform.value.dot(side)).normalize();
          facing.multiplyScalar(0.8).addScaledVector(radial, 0.45).addScaledVector(side, 0.5).addScaledVector(tangent, 0.3).normalize();
          s.yaw = Math.atan2(facing.x, facing.z);
          s.pitch = THREE.MathUtils.clamp(Math.asin(facing.y), -1.22, 1.22);
        } else if (mode !== 'SATELLITE' && shownMode === 'SATELLITE') {
          if (viewBeforeSatellite && mode !== 'MOON' && mode !== 'PLANETS') Object.assign(s, viewBeforeSatellite);
          viewBeforeSatellite = null;
        }
        const origin = new THREE.Vector3();
        let target = origin;
        let distance = s.distance;
        if (mode === 'SATELLITE') {
          target = markerVector.clone();
          // Fit the spacecraft whatever its size; the wheel still zooms within the same range.
          distance = Math.min(s.distance, 6.5) / 5.8 * THREE.MathUtils.lerp(satellite.radius * 3.6, satellite.bodyRadius * 3.4, apartAmount);
        } else if (mode === 'MOON') {
          target = spaceEnvironment.moon.position.clone();
          distance = s.distance;
        } else if (mode === 'TRACK') {
          target = markerVector.clone().lerp(origin, 0.26);
          distance = Math.min(s.distance, 12.5);
        } else if (mode === 'SYSTEM') {
          target = origin;
          distance = s.distance;
        } else if (mode === 'PLANETS') {
          const selected = selectedBodyRef.current;
          const body = selected === 'Overview' ? null : spaceEnvironment.bodies.find(item => item.name === selected);
          target = body ? body.root.position.clone() : origin;
          distance = s.distance;
        } else {
          target = origin;
          distance = Math.max(s.distance, 12);
        }
        const horizontal = Math.cos(s.pitch) * distance;
        const cameraYaw = mode === 'MOON' ? moonCameraYaw(moonPhase, s.yaw) : s.yaw;
        if (mode === 'MOON') {
          const diagnosticTime = performance.now();
          if (diagnosticTime - lastMoonFacingDiagnosticAt >= 100) {
            const moonPosition = spaceEnvironment.moon.position;
            const earthX = -moonPosition.x;
            const earthZ = -moonPosition.z;
            const earthLength = Math.hypot(earthX, earthZ) || 1;
            const cameraX = Math.sin(cameraYaw);
            const cameraZ = Math.cos(cameraYaw);
            container.dataset.moonEarthFacingDot = ((cameraX * earthX + cameraZ * earthZ) / earthLength).toFixed(6);
            lastMoonFacingDiagnosticAt = diagnosticTime;
          }
        } else {
          delete container.dataset.moonEarthFacingDot;
        }
        const goal = new THREE.Vector3(target.x + Math.sin(cameraYaw) * horizontal, target.y + Math.sin(s.pitch) * distance, target.z + Math.cos(cameraYaw) * horizontal);
        const nowMs = performance.now();
        const startMove = () => { moveFromCamera.copy(shownCamera); moveFromTarget.copy(shownTarget); moveStart = nowMs; };
        if (mode !== shownMode) {
          // The schematic planets use another scale, so there is no meaningful path to or from them.
          if (mode === 'PLANETS' || shownMode === 'PLANETS' || reducedMotion.matches) moveStart = null; else startMove();
          shownMode = mode;
        }
        if (flyThroughRef.current && !isPlanetaryMode) {
          if (flyThroughStart === null) { flyThroughStart = nowMs; startMove(); }
          const elapsed = (nowMs - flyThroughStart) / 1000;
          const pose = flyThroughPose({ spacecraft: markerVector, velocity: tangent, sun: earthSunUniform.value, earthRadius, spacecraftRadius: satellite.radius, name: nameRef.current || 'the spacecraft' }, elapsed, reducedMotion.matches);
          goal.copy(pose.camera);
          target = pose.target;
          if (pose.caption !== caption.textContent) caption.textContent = pose.caption;
          if (elapsed >= FLY_THROUGH_SECONDS) { flyThroughRef.current = false; setFlyThrough(false); }
        } else if (flyThroughStart !== null) {
          flyThroughStart = null;
          caption.textContent = '';
          startMove();
        }
        if (moveStart !== null && !reducedMotion.matches) {
          const f = (nowMs - moveStart) / 1000 / CAMERA_MOVE_SECONDS;
          if (f >= 1) moveStart = null;
          else {
            const eased = THREE.MathUtils.smootherstep(f, 0, 1);
            goal.lerpVectors(moveFromCamera, goal, eased);
            target = moveFromTarget.clone().lerp(target, eased);
            if (mode !== 'MOON') keepAboveGround(goal, earthRadius);
          }
        }
        shownCamera.copy(goal);
        shownTarget.copy(target);
        camera.position.copy(goal);
        camera.lookAt(target);
        container.dataset.flyThrough = String(flyThroughRef.current);
        sky.update(camera, earthSunUniform.value, earthRadius, !isPlanetaryMode, renderer.getPixelRatio());
        // Close to the spacecraft the ground marker would look like a ball beside it.
        groundPoint.scale.setScalar(Math.min(1, camera.position.distanceTo(ground) * 0.08));
        partLabels.update(satellite.parts, camera, !isPlanetaryMode && mode === 'SATELLITE' && apartAmount > 0.6);
        const markerDistance = camera.position.distanceTo(markerVector);
        marker.visible = !isPlanetaryMode && satellite.radius / markerDistance < 0.06;
        renderer.shadowMap.needsUpdate = !isPlanetaryMode && satellite.radius / markerDistance > 0.03;
        marker.position.copy(markerVector);
        marker.quaternion.copy(camera.quaternion);
        marker.scale.setScalar(markerDistance);
        // Start the fog beyond Earth and the orbit, or zooming out fades both to black.
        sceneFog.near = Math.max(24, camera.position.length() + markerVector.length());
        sceneFog.far = sceneFog.near + 28;
        try {
          renderer.render(scene, camera);
          film?.draw(renderer, camera, markerVector, satellite.radius, flyThroughRef.current && !isPlanetaryMode && !reducedMotion.matches, deltaSeconds);
        } catch (error) {
          setErrorState(error instanceof Error ? error.message : 'The WebGL renderer stopped unexpectedly.');
          if (frameRef.current !== null) {
            cancelAnimationFrame(frameRef.current);
            frameRef.current = null;
          }
          return;
        }
        frameRef.current = requestAnimationFrame(animate);
      };
      resize();
      animate();
      cleanup = () => {
        observer.disconnect();
        window.removeEventListener('resize', scheduleResize);
        window.removeEventListener('orientationchange', scheduleResize);
        window.visualViewport?.removeEventListener('resize', scheduleResize);
        if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
        renderer.domElement.removeEventListener('wheel', onWheel);
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        orbitGeometry.dispose();
        (orbitGlow.material as THREE.Material).dispose();
        (orbitLine.material as THREE.Material).dispose();
        nadir.geometry.dispose();
        (nadir.material as THREE.Material).dispose();
        footprintGeometry.dispose();
        (footprint.material as THREE.Material).dispose();
        groundPoint.geometry.dispose();
        (groundPoint.material as THREE.Material).dispose();
        velocityArrow.line.geometry.dispose();
        (velocityArrow.line.material as THREE.Material).dispose();
        velocityArrow.cone.geometry.dispose();
        (velocityArrow.cone.material as THREE.Material).dispose();
        nadirArrow.line.geometry.dispose();
        (nadirArrow.line.material as THREE.Material).dispose();
        nadirArrow.cone.geometry.dispose();
        (nadirArrow.cone.material as THREE.Material).dispose();
        axes.geometry.dispose();
        (axes.material as THREE.Material).dispose();
        disposeObjectResources(earth);
        partLabels.dispose();
        satellite.dispose();
        trail.dispose();
        sky.dispose();
        surroundings.dispose();
        film?.dispose();
        marker.geometry.dispose();
        marker.material.dispose();
        seaTexture.dispose();
        detail.relief.value.dispose();
        detail.ridges.value.dispose();
        earthTexture.dispose();
        nightTexture.dispose();
        cloudTexture.dispose();
        spaceEnvironment.dispose();
        scene.clear();
        renderer.forceContextLoss();
        renderer.dispose();
        if (renderer.domElement.parentElement === container) container.replaceChildren();
      };
    } catch (error) {
      setErrorState(error instanceof Error ? error.message : '3D Earth could not be initialized.');
    }
    return () => {
      mounted = false;
      document.documentElement.classList.remove('earth3d-active');
      imageryAbortController.abort();
      cleanup();
    };
  }, []);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
    if (cameraMode === 'MOON') {
      cameraState.current.yaw = 0;
      cameraState.current.pitch = 0.16;
    } else if (previousCameraModeRef.current === 'MOON') {
      cameraState.current.yaw = 0.65;
      cameraState.current.pitch = 0.26;
    }
    if (cameraMode === 'PLANETS' && previousCameraModeRef.current !== 'PLANETS') {
      cameraState.current.yaw = 0.55;
      cameraState.current.pitch = 0.62;
    }
    previousCameraModeRef.current = cameraMode;
    if (cameraMode === 'EARTH') cameraState.current.distance = earthCameraDistance(containerRef.current?.clientWidth || 1, containerRef.current?.clientHeight || 1) * earthZoomRatioRef.current;
    if (cameraMode === 'TRACK') cameraState.current.distance = Math.min(cameraState.current.distance, 12);
    if (cameraMode === 'SATELLITE') cameraState.current.distance = Math.min(cameraState.current.distance, 6.5);
    if (cameraMode === 'MOON') cameraState.current.distance = Math.max(2, Math.min(2600, moonCameraDistance(containerRef.current?.clientWidth || 1, containerRef.current?.clientHeight || 1) * moonZoomRatioRef.current));
    if (cameraMode === 'SYSTEM') cameraState.current.distance = Math.max(2, Math.min(2600, systemCameraDistance(containerRef.current?.clientWidth || 1, containerRef.current?.clientHeight || 1) * systemZoomRatioRef.current));
    if (cameraMode === 'PLANETS') {
      planetZoomRatioRef.current = 1;
      cameraState.current.distance = Math.max(2, Math.min(2600, planetCameraDistance(containerRef.current?.clientWidth || 1, containerRef.current?.clientHeight || 1, selectedBody) * planetZoomRatioRef.current));
    }
  }, [cameraMode, selectedBody]);

  const toggleFullscreen = async () => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof workspace.requestFullscreen === 'function') {
        await workspace.requestFullscreen();
      } else {
        setErrorState('Full-screen mode is not supported by this browser.');
      }
    } catch (error) {
      setErrorState(error instanceof Error ? error.message : 'Full-screen mode could not be opened.');
    }
  };

  // Apply camera fitting in the same event turn as the mode change. The render loop
  // reads cameraModeRef independently of React's passive effects, so waiting for
  // useEffect can expose one frame at the previous mode's distance.
  const selectCameraMode = (mode: CameraMode) => {
    const width = Math.max(1, containerRef.current?.clientWidth || 1);
    const height = Math.max(1, containerRef.current?.clientHeight || 1);
    const previousMode = previousCameraModeRef.current;

    if (mode === 'MOON') {
      cameraState.current.yaw = 0;
      cameraState.current.pitch = 0.16;
    } else if (previousMode === 'MOON') {
      cameraState.current.yaw = 0.65;
      cameraState.current.pitch = 0.26;
    }
    if (mode === 'PLANETS' && previousMode !== 'PLANETS') {
      cameraState.current.yaw = 0.55;
      cameraState.current.pitch = 0.62;
    }

    if (mode === 'EARTH') cameraState.current.distance = earthCameraDistance(width, height) * earthZoomRatioRef.current;
    if (mode === 'TRACK') cameraState.current.distance = Math.min(cameraState.current.distance, 12);
    if (mode === 'SATELLITE') cameraState.current.distance = Math.min(cameraState.current.distance, 6.5);
    if (mode === 'MOON') cameraState.current.distance = moonCameraDistance(width, height) * moonZoomRatioRef.current;
    if (mode === 'SYSTEM') cameraState.current.distance = systemCameraDistance(width, height) * systemZoomRatioRef.current;
    if (mode === 'PLANETS') {
      planetZoomRatioRef.current = 1;
      cameraState.current.distance = planetCameraDistance(width, height, 'Overview');
    }

    flyThroughRef.current = false;
    setFlyThrough(false);
    if (mode !== 'SATELLITE') setApart(false);
    previousCameraModeRef.current = mode;
    cameraModeRef.current = mode;
    setCameraMode(mode);
  };

  const simulationUtc = new Date(current?.time || '2026-01-01T00:00:00.000Z');
  const dayNight = dayNightSnapshot(Number(current?.lla?.lat), Number(current?.lla?.lon), simulationUtc);
  const speed = Math.hypot(...(current?.v || [0, 0, 0]));
  const maxBusDimensionM = Math.max(0.01, busWidthM, busHeightM, busDepthM);
  const earthDiameterKm = 2 * 6378.137;
  const trueEarthToBusRatio = (earthDiameterKm * 1000) / maxBusDimensionM;
  const visualExaggeration = selectedSatellite === 'iss' ? ISS_EXAGGERATION : SPACECRAFT_EXAGGERATION;
  return (
    <div className="page">
      <div className="page-header earth3d-page-header"><div><h1>Simulation</h1><p>Your spacecraft on its orbit, over NASA pictures of Earth.</p><small className="earth3d-imagery-status" data-testid="earth-imagery-status" data-imagery-state={imageryState} role="status" aria-live="polite">{imageryStatus}</small><small>Scale disclosure: Earth diameter is approximately {Math.round(trueEarthToBusRatio).toLocaleString()} times the maximum bus dimension at true scale. Spacecraft geometry is enlarged by {visualExaggeration.toLocaleString()}× for visibility; dimensions are not shown to physical scale. The atmosphere is drawn 3× deeper and stars brighter than they are.</small></div></div>
      <article ref={workspaceRef} className="earth3d-workspace glass-panel" data-timeline-open={timelineOpen ? "true" : "false"}>
        <div className="earth3d-canvas" ref={containerRef} role="region" aria-label="Interactive 3D Earth with trackable spacecraft" />
        <div className="earth3d-topbar">
          <div className="earth3d-object">
            <span className="earth3d-live-dot" />
            <div><small>{objectStatus === 'TRACKED' ? 'Tracked object' : 'Simulated mission object'}</small><b>{name || 'MySat-1'}</b></div>
            <span className={`earth3d-badge earth3d-source-badge ${objectStatus.toLowerCase()}`}>{objectStatus === 'TRACKED' ? 'Tracked' : 'Simulated'}</span>
            <span className="earth3d-badge">{propagator === 'KEPLER' ? 'Kepler' : propagator}</span>
            <span className="earth3d-ist-clock">Local clock · {formatIstDateTime(wallTime)} IST</span>
          </div>
          <div className="earth-camera-controls" aria-label="Camera modes">
            {(['TRACK', 'EARTH', 'SATELLITE', 'MOON', 'SYSTEM'] as CameraMode[]).map(mode => <button key={mode} type="button" className={`earth-camera-button ${cameraMode === mode ? 'active' : ''}`} onClick={() => { if (mode === 'MOON' || mode === 'SYSTEM') setShowSpaceEnvironment(true); selectCameraMode(mode); }}>{mode[0] + mode.slice(1).toLowerCase()}</button>)}
            <button type="button" className="earth-camera-button" aria-label="Reset camera framing" onClick={() => { const width = containerRef.current?.clientWidth || 1; const height = containerRef.current?.clientHeight || 1; if (cameraMode === 'SYSTEM') systemZoomRatioRef.current = 1; if (cameraMode === 'MOON') moonZoomRatioRef.current = 1; if (cameraMode === 'EARTH') earthZoomRatioRef.current = 1; if (cameraMode === 'PLANETS') planetZoomRatioRef.current = 1; const distance = cameraMode === 'SATELLITE' ? 5.8 : cameraMode === 'EARTH' ? earthCameraDistance(width, height) : cameraMode === 'MOON' ? moonCameraDistance(width, height) : cameraMode === 'SYSTEM' ? systemCameraDistance(width, height) : cameraMode === 'PLANETS' ? planetCameraDistance(width, height, selectedBody) : 11; cameraState.current = { yaw: cameraMode === 'MOON' ? 0 : cameraMode === 'PLANETS' ? 0.55 : 0.65, pitch: cameraMode === 'MOON' ? 0.16 : cameraMode === 'PLANETS' ? 0.62 : 0.26, distance }; aimSatelliteRef.current = cameraMode === 'SATELLITE'; }}>Reset</button>
            <button type="button" className={`earth-camera-button earth-scene-button ${flyThrough ? 'active' : ''}`} aria-pressed={flyThrough} onClick={() => { if (!flyThrough) { setApart(false); if (cameraMode === 'PLANETS' || cameraMode === 'MOON') selectCameraMode('EARTH'); } setFlyThrough(value => !value); }}>Fly-through</button>
            <button type="button" className={`earth-camera-button earth-scene-button ${apart ? 'active' : ''}`} aria-pressed={apart} disabled={selectedSatellite === 'iss'} onClick={() => { if (!apart) selectCameraMode('SATELLITE'); setApart(value => !value); }}>Take apart</button>
            <button type='button' className='earth-camera-button earth-fullscreen-button' aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'} onClick={() => void toggleFullscreen()}>{isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}<span>{isFullscreen ? 'Exit full screen' : 'Full screen'}</span></button>
            <button type="button" className="earth-camera-button earth-mobile-data-toggle" aria-label={mobileHudOpen ? 'Hide mission data panels' : 'Show mission data panels'} aria-expanded={mobileHudOpen} aria-controls="earth3d-left-hud earth3d-right-hud" onClick={() => setMobileHudOpen(value => !value)}>Data</button>
          </div>
        </div>
        <div id="earth3d-left-hud" className="earth3d-left-hud" data-mobile-open={mobileHudOpen ? "true" : "false"} role="complementary" aria-label="Mission setup, state and orbital details">
          <div className="earth3d-hud-card earth3d-mission-setup-card" data-testid="earth3d-mission-setup">
            <div className="earth3d-card-heading"><small>Mission setup</small><span>{missionType}</span></div>
            <b className="earth3d-mission-setup-name">{name || 'MySat-1'}</b>
            <span className="earth3d-mission-setup-target">{missionTarget} · {payloadName}</span>
            <div className="earth3d-mission-setup-tabs" role="tablist" onKeyDown={tabKeys} aria-label="Mission setup mode">
              <button type="button" role="tab" id="earth3d-tab-presets" aria-controls={missionSetupTab === 'presets' ? 'earth3d-setup-presets' : undefined} tabIndex={missionSetupTab === 'presets' ? 0 : -1} aria-selected={missionSetupTab === 'presets'} className={missionSetupTab === 'presets' ? 'active' : ''} onClick={() => setMissionSetupTab('presets')}>Quick presets</button>
              <button type="button" role="tab" id="earth3d-tab-custom" aria-controls={missionSetupTab === 'custom' ? 'earth3d-setup-custom' : undefined} tabIndex={missionSetupTab === 'custom' ? 0 : -1} aria-selected={missionSetupTab === 'custom'} className={missionSetupTab === 'custom' ? 'active' : ''} onClick={() => setMissionSetupTab('custom')}>Custom orbit</button>
            </div>
            {missionSetupTab === 'presets' ? (
              <div className="earth3d-mission-preset-list" id="earth3d-setup-presets" role="tabpanel" aria-labelledby="earth3d-tab-presets">
                {MISSION_SETUP_PRESETS.map(preset => (
                  <button key={preset.name} type="button" aria-pressed={selectedPreset === preset.name} className={selectedPreset === preset.name ? 'active' : ''} onClick={() => onApplyPreset?.(preset.name, preset.altitudeKm, preset.inclinationDeg)}>
                    <span>{preset.label}</span><small>{preset.detail}</small>
                  </button>
                ))}
              </div>
            ) : (
              <div className="earth3d-custom-orbit" id="earth3d-setup-custom" role="tabpanel" aria-labelledby="earth3d-tab-custom">
                <label>Altitude · km<NumberInput aria-label="Mission setup altitude" min="120" max="35786" step="1" value={altitudeKm} onValue={text => { const value = Number(text); if (text !== "" && Number.isFinite(value) && value >= 120 && value <= 35786) onUpdateOrbit?.({ altitudeKm: value }); }} /></label>
                <label>Inclination · deg<NumberInput aria-label="Mission setup inclination" min="0" max="180" step="0.1" value={inclinationDeg} onValue={text => { const value = Number(text); if (text !== "" && Number.isFinite(value) && value >= 0 && value <= 180) onUpdateOrbit?.({ i: value }); }} /></label>
                <label>RAAN · deg<NumberInput aria-label="Mission setup RAAN" min="0" max="360" step="0.1" value={raanDeg} onValue={text => { const value = Number(text); if (text !== "" && Number.isFinite(value) && value >= 0 && value <= 360) onUpdateOrbit?.({ raan: value }); }} /></label>
                <small>Edits change the average orbit at the start. Earth’s bulge (J2) then turns it. Drag is left out.</small>
              </div>
            )}
            <div className="earth3d-mission-setup-actions">
              <button type="button" aria-label="Edit mission requirements" onClick={() => onOpenMissionSetup?.()}>Mission</button>
              <button type="button" aria-label="Open full orbit design" onClick={() => onOpenOrbitDesign?.()}>Orbit</button>
              <button type="button" className="primary-action" aria-label={running ? 'Simulation already running' : 'Start simulation'} onClick={() => setRunning(true)} disabled={running}>{running ? 'Running' : 'Start simulation'}</button>
            </div>
            <div className="earth3d-mission-setup-meta"><span>Payload {payloadMassKg.toFixed(1)} kg · {payloadPowerW.toFixed(1)} W</span><span>Dry mass {spacecraftDryMassKg.toFixed(1)} kg</span></div>
          </div>
          <div className="earth3d-hud-card"><small>Position / WGS84</small><b>{Number(current?.lla?.lat || 0).toFixed(3)}°</b><b>{Number(current?.lla?.lon || 0).toFixed(3)}°</b><span>Alt {Number(current?.lla?.alt || 0).toFixed(1)} km</span></div>
          <div className="earth3d-hud-card"><small>Flight state</small><span>t+ {Number(seconds || 0).toFixed(1)} s</span><span>V {speed.toFixed(3)} km/s</span><span>{dayNight.isDay ? 'Day side' : 'Night side'} · {dayNight.localSolar}</span></div>
          <div className="earth3d-hud-card"><small>Physical scale and reference values</small><span>Earth radius 6,378.137 km (WGS-84 equatorial)</span><span>Moon radius 1,737.4 km · 0.2727 R⊕</span><span>Earth–Moon centres 384,400 km · 60.3 R⊕ mean</span>{cameraMode === 'SYSTEM' && <span>System display: centre separation compressed to {(SYSTEM_DISPLAY_DISTANCE_RATIO * 100).toFixed(2)}% ({(1 / SYSTEM_DISPLAY_DISTANCE_RATIO).toFixed(1)}×) FOR VISIBILITY; BODY RADII RETAINED; NOT TO SCALE</span>}<span>Sun radius 695,700 km · 109.2 R⊕</span><span>Sun distance 149.6 million km · 1 AU mean</span><span>Spacecraft size is exaggerated for visibility</span><span>Mountain slopes are shaded {RELIEF_EXAGGERATION}× steeper</span><span>Orbit {inclinationDeg.toFixed(2)}° inc · e {eccentricity.toFixed(4)}</span></div>
          <div className="earth3d-hud-card"><small>Orbital elements</small><span>RAAN {raanDeg.toFixed(2)}°</span><span>Arg periapsis {argumentOfPerigeeDeg.toFixed(2)}°</span><span>True anomaly {trueAnomalyDeg.toFixed(2)}°</span><span>Period {periodMin.toFixed(2)} min</span><span>Range from Earth centre {(6378.137 + Number(current?.lla?.alt ?? altitudeKm)).toFixed(2)} km</span></div>
        </div>
        <div id="earth3d-right-hud" className="earth3d-right-hud" data-mobile-open={mobileHudOpen ? "true" : "false"} role="complementary" aria-label="Simulation controls and live telemetry">
          <SimulationControls
            running={running}
            setRunning={setRunning}
            playback={playback}
            setPlayback={setPlayback}
            simulationTimeRef={simulationTimeRef}
            secondsRef={secondsRef}
          />
          <div className="earth3d-hud-card earth3d-telemetry-card" aria-label="Live telemetry">
            <small>Live telemetry</small>
            <div className="earth3d-telemetry-row"><span>Time</span><b>{Number(seconds || 0).toFixed(1)} s</b></div>
            <div className="earth3d-telemetry-row"><span>Altitude</span><b>{Number(current?.lla?.alt ?? altitudeKm).toFixed(2)} km</b></div>
            <div className="earth3d-telemetry-row"><span>Latitude</span><b>{Number(current?.lla?.lat ?? 0).toFixed(3)}°</b></div>
            <div className="earth3d-telemetry-row"><span>Longitude</span><b>{Number(current?.lla?.lon ?? 0).toFixed(3)}°</b></div>
            <div className="earth3d-telemetry-row"><span>Speed</span><b>{speed.toFixed(4)} km/s</b></div>
            <div className="earth3d-telemetry-row"><span>ECI X / Y / Z</span><b>{(current?.r || [0, 0, 0]).map((value:number) => Number(value).toFixed(1)).join(' / ')} km</b></div>
            <div className="earth3d-telemetry-row"><span>VX / VY / VZ</span><b>{(current?.v || [0, 0, 0]).map((value:number) => Number(value).toFixed(4)).join(' / ')} km/s</b></div>
            <div className="earth3d-model-box"><small>Model fidelity</small><b>{propagator === 'SGP4' ? 'SGP4 / TLE' : 'Two-body with J2 drift'}</b><span>{propagator === 'SGP4' ? 'Element-set propagation; accuracy depends on TLE age and source.' : 'Analytical model with the steady turning from Earth’s bulge. No drag, sunlight pressure, Sun or Moon.'}</span></div>
          </div>
          {apart && <div className="earth3d-hud-card"><small>Spacecraft parts</small>{(selectedSatellite === 'design' ? spacecraftParts(design) : spacecraftParts(REFERENCE_SPACECRAFT[selectedSatellite])).map(part => <div key={part.name} className="earth3d-telemetry-row"><span>{part.name}</span><b>{part.value}</b></div>)}<span>Values come from your design. The arrangement of parts is illustrative.</span></div>}
          <div className="earth3d-hud-card"><small>Visual layers</small><label><input type="checkbox" checked={showFootprint} onChange={e => setShowFootprint(e.target.checked)} /> <span>Ground footprint</span></label><label><input type="checkbox" checked={showVectors} onChange={e => setShowVectors(e.target.checked)} /> <span>Velocity / nadir vectors</span></label><label><input type="checkbox" checked={showTrail} onChange={e => setShowTrail(e.target.checked)} /> <span>Flown path (last 10 min)</span></label><label><input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} /> <span>Reference grid</span></label><label><input type="checkbox" checked={showAxes} onChange={e => setShowAxes(e.target.checked)} /> <span>ECI axes</span></label></div>
          <div className="earth3d-hud-card"><small>Earth–Moon system</small>{cameraMode === 'SYSTEM' && <span className="earth3d-scale-warning">Schematic view · 44.4× distance compression</span>}<label><input type="checkbox" checked={showSpaceEnvironment} onChange={e => setShowSpaceEnvironment(e.target.checked)} /> <span>Show Moon and lunar orbit</span></label><div className="earth3d-planet-select"><span>Spacecraft model</span><select aria-label="Choose spacecraft model" value={selectedSatellite} onChange={e => { setSelectedSatellite(e.target.value); if (e.target.value === 'iss') setApart(false); }}><option value="design">Current mission design</option><option value="cubesat1u">CubeSat 1U · 10 cm</option><option value="cubesat3u">CubeSat 3U · 34 cm</option><option value="cubesat6u">CubeSat 6U</option><option value="microsat">Microsatellite · reference</option><option value="iss">ISS · reference silhouette</option></select></div><span>Model choice changes the 3D silhouette only; orbit and telemetry remain the selected mission state.</span></div>
          <div className="earth3d-hud-card earth3d-planetary-controls" data-testid="earth3d-planetary-controls">
            <small>Planetary overview</small>
            <label><input type="checkbox" checked={showPlanets} onChange={event => { const enabled = event.currentTarget.checked; setShowPlanets(enabled); if (enabled) { setSelectedBody('Overview'); setCameraMode('PLANETS'); } else if (cameraMode === 'PLANETS') setCameraMode('EARTH'); }} /> <span>Enable schematic solar system</span></label>
            <div className="earth3d-planet-select"><span>Camera target</span><select aria-label="Choose planetary camera target" value={selectedBody} onChange={event => { const body = event.currentTarget.value as PlanetaryTarget; setSelectedBody(body); if (body === 'Moon') { setShowSpaceEnvironment(true); setCameraMode('MOON'); } else { setShowPlanets(true); setCameraMode('PLANETS'); } }}>
              <option value="Overview">Solar system overview</option><option value="Sun">Sun</option><option value="Mercury">Mercury</option><option value="Venus">Venus</option><option value="Earth">Earth · schematic</option><option value="Moon">Moon · Earth-facing</option><option value="Mars">Mars</option><option value="Jupiter">Jupiter</option><option value="Saturn">Saturn · rings</option><option value="Uranus">Uranus</option><option value="Neptune">Neptune</option>
            </select></div>
            <span className="earth3d-planetary-disclosure">Sun + eight planets · Schematic orbits and exaggerated body sizes · Not to scale · Not ephemeris-grade · Not tracked spacecraft</span>
          </div>
          <div className="earth3d-hud-card"><small>Solar geometry</small><span>Subsolar {dayNight.subsolarLat.toFixed(1)}°, {dayNight.subsolarLon.toFixed(1)}°</span><span>{dayNight.timeZone}</span></div>
        </div>
        <div className="earth3d-bottom-bar">
          <span><i className="legend-spacecraft" /> Spacecraft</span><span><i className="legend-orbit" /> Orbit</span><span><i className="legend-footprint" /> Footprint · FOV geometry</span><span><i className="legend-vector" /> Vectors</span>
          <span className="earth3d-help">Drag to orbit · Wheel to zoom · System frames Earth + Moon · Track follows satellite</span><button type="button" className="earth3d-timeline-toggle" aria-label={timelineOpen ? "Hide mission timeline" : "Show mission timeline"} aria-expanded={timelineOpen} aria-controls="earth3d-timeline" onClick={() => setTimelineOpen(value => !value)}>{timelineOpen ? "Hide timeline" : "Timeline"}</button>{cameraMode === "SYSTEM" && <span className="earth3d-scale-note" data-testid="earth3d-scale-note">Schematic system · {(1 / SYSTEM_DISPLAY_DISTANCE_RATIO).toFixed(1)}× centre-distance compression · Physical radii retained · Not to scale</span>}{cameraMode === "PLANETS" && <span className="earth3d-scale-note" data-testid="earth3d-planetary-scale-note">Schematic solar system · Orbit radii + body sizes exaggerated · Not to scale · Not ephemeris-grade</span>}
        </div>
        <div id="earth3d-timeline" className="earth3d-timeline" role="region" aria-label="Mission timeline and scene gallery" data-testid="earth3d-timeline" hidden={!timelineOpen}>
          <div className="earth3d-timeline-heading"><span>Mission timeline / scene gallery</span><b>T+ {Number(seconds || 0).toFixed(1)} s</b></div>
          <SceneGallery
            cameraMode={cameraMode}
            setCameraMode={selectCameraMode}
            setShowSpaceEnvironment={setShowSpaceEnvironment}
            setShowPlanets={setShowPlanets}
            setSelectedBody={setSelectedBody}
          />
          <input className="earth3d-time-range" aria-label="Simulation timeline" type="range" min={0} max={Math.max(1, duration)} step={0.1} value={Math.max(0, Math.min(duration, seconds))} onChange={event => setSeconds(Number(event.currentTarget.value))} />
          <div className="earth3d-timeline-actions">
            <button type="button" aria-label="Rewind simulation by 10 seconds" onClick={() => setSeconds(Math.max(0, seconds - 10))}>−10 s</button>
            <button type="button" aria-label="Advance simulation by 10 seconds" onClick={() => setSeconds(Math.min(duration, seconds + 10))}>+10 s</button>
            <button type="button" aria-label="Reset simulation time" onClick={() => { setSeconds(0); setRunning(false); }}>Reset time</button>
            <span>Period {periodMin.toFixed(1)} min</span>
          </div>
        </div>
        {errorState && (
          <div className="earth-error" role="alert">
            <strong style={{ display: 'block', marginBottom: '8px', color: '#f87171', fontSize: '13px' }}>3D Viewport Offline</strong>
            <span style={{ display: 'block', color: '#cbd5e1', lineHeight: 1.5 }}>{errorState}</span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ marginTop: '12px', border: '1px solid #374151', borderRadius: '8px', padding: '7px 11px', background: '#1f2937', color: '#fff', cursor: 'pointer' }}
            >
              Retry GPU Init
            </button>
          </div>
        )}
      </article>
    </div>
  );
}