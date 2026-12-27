import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowRight, Battery, BookOpen, Calculator, Check, CircleHelp, Cpu, Dices, Download, FolderOpen,
  Gauge, Globe2, Info, Layers3, Library, Link2, Menu, Orbit, Play, Printer, Radio, RefreshCw, Rocket, Ruler,
  Satellite, Search, Settings2, SlidersHorizontal, Target, Thermometer, TriangleAlert, Wrench, X, Zap
} from 'lucide-react';
const Earth3DScene = lazy(() => import('./Earth3DScene'));
import NumberInput from './NumberInput';
import AryakshaMark, { AryakshaWordmark } from './AryakshaMark';
import HeroInstrument from './HeroInstrument';
import { magnetic, PageSkeleton, SaveMark, useGlide, useVelocityTilt } from './interfaceMotion';
import PageFinder from './PageFinder';
const ScientificCalculator = lazy(() => import('./ScientificCalculator'));
const SatelliteTrackingView = lazy(() => import('./SatelliteTrackingView'));
const MissionAnalysisView = lazy(() => import('./MissionAnalysisView'));
const OrbitalDynamicsView = lazy(() => import('./OrbitalDynamicsView'));
const MissionOperationsView = lazy(() => import('./MissionOperationsView'));
const OrbitDeterminationView = lazy(() => import('./OrbitDeterminationView'));
const LandLayer = lazy(() => import('./LandLayer'));
const TelemetryIntelligenceView = lazy(() => import('./TelemetryIntelligenceView'));
const FaultDiagnosisView = lazy(() => import('./FaultDiagnosisView'));
const FleetConstellationView = lazy(() => import('./fleet/FleetConstellationView'));
const DesignSearchView = lazy(() => import('./designSearch/DesignSearchView'));
const ModelEvaluationView = lazy(() => import('./evaluation/ModelEvaluationView'));
const ResultConfidenceView = lazy(() => import('./ResultConfidenceView'));
const SavedMissionsView = lazy(() => import('./SavedMissionsView'));
const LegalView = lazy(() => import('./LegalView'));
const EngineeringKnowledgeView = lazy(() => import('./knowledge/EngineeringKnowledgeView'));
import { opsDate, sampleOrbit, stateOverEarth } from './access';
import { EARTH_RADIUS, orbitalSummary } from './orbit';
import { getGlossaryEntries, getGlossaryEntry, GlossaryEntry } from './glossary';
import { generateContinuousGroundTrack, SubPoint } from './tracking';
import { computeDayNightBoundary, solarSubpoint } from './daynight';
import {
  Mission, Payload, Spacecraft, OrbitDesign, orbitFromAltitude, missionGeometry,
  propulsionAnalysis, maneuverDeltaV, adcsAnalysis, powerAnalysis, thermalAnalysis,
  communicationsAnalysis, systemVerification, formatNumber, linkInputError, orbitInputError, surfaceInputError, USUAL_SOLAR_LOSS_PCT, targetCoordinates, type RevisitStatus
} from './engineering';
import {
  INPUT_FIELDS, isMissionHash, MISSION_TYPES, missionLink, missionName, readMissionHash, saveMission, type MissionDesign
} from './missionFile';
import { fileName } from './files';
import { isLegalPage, LEGAL_PAGES, legalPageIn, type LegalPage } from './legalPages';

const missionDefaults: Mission = {
  name: 'AgriWatch-01', type: 'Earth Observation', target: 'India',
  revisitDays: 2, lifetimeYears: 2, minElevationDeg: 10, maxMassKg: 50, launchSite: 'Sriharikota, India'
};
const payloadDefaults: Payload = {
  name: 'Multispectral Imaging Camera', massKg: 4.2, powerW: 18, dataRateMbps: 25,
  fovDeg: 12, resolutionM: 5, dutyCyclePct: 20, focalLengthMm: 550, detectorPitchUm: 5
};
const spacecraftDefaults: Spacecraft = {
  busWidthM: 0.1, busHeightM: 0.2, busDepthM: 0.1,
  dryMassKg: 8, panelAreaM2: 0.6, solarEfficiency: 0.25, batteryWh: 80, basePowerW: 12,
  txPowerW: 5, frequencyMHz: 437, bandwidthMHz: 2, txGainDb: 5, rxGainDb: 5, codingGainDb: 0, pointingLossDb: 0,
  downlinkMbps: 1, dataStorageGb: 8, thrustN: 0.5, ispS: 220, propellantKg: 2,
  inertiaX: 0.08, inertiaY: 0.09, inertiaZ: 0.1, pointingAccuracyDeg: 0.2,
  settlingTimeS: 5, thermalAreaM2: 1.2, absorptivity: 0.7, emissivity: 0.85, batteryEfficiencyPct: 90, batteryDoDPct: 80, solarDegradationPct: 15, solarLossPct: USUAL_SOLAR_LOSS_PCT, dragAreaM2: 0, thermalHotFactor: 1.25, thermalColdFactor: 0.9
};

type View = 'mission' | 'payload' | 'spacecraft' | 'orbit' | 'simulation' | 'tracking' | 'missionAnalysis' | 'analysis' | 'verification' | 'confidence' | 'saved' | 'report' | 'instructions' | 'tools' | 'orbitalDynamics' | 'orbitDetermination' | 'telemetry' | 'evaluation' | 'knowledge' | 'operations' | 'fleet' | 'faultDiagnosis' | 'designSearch' | LegalPage;
const nav: { id: View; label: string; icon: React.ReactNode; group: string }[] = [
  { id: 'mission', label: 'Mission', icon: <Target size={16} />, group: 'DESIGN' },
  { id: 'payload', label: 'Payload', icon: <Globe2 size={16} />, group: 'DESIGN' },
  { id: 'spacecraft', label: 'Spacecraft', icon: <Satellite size={16} />, group: 'DESIGN' },
  { id: 'orbit', label: 'Orbit & Maneuver', icon: <Orbit size={16} />, group: 'DESIGN' },
  { id: 'designSearch', label: 'Design Search', icon: <SlidersHorizontal size={16} />, group: 'DESIGN' },
  { id: 'simulation', label: 'Simulation', icon: <Gauge size={16} />, group: 'RUN' },
  { id: 'tracking', label: 'Satellite Tracking', icon: <Radio size={16} />, group: 'RUN' },
  { id: 'missionAnalysis', label: 'Mission Analysis', icon: <Orbit size={16} />, group: 'RUN' },
  { id: 'operations', label: 'Operations & Resources', icon: <Battery size={16} />, group: 'RUN' },
  { id: 'telemetry', label: 'Telemetry Intelligence', icon: <Activity size={16} />, group: 'RUN' },
  { id: 'faultDiagnosis', label: 'Fault Diagnosis', icon: <Wrench size={16} />, group: 'RUN' },
  { id: 'orbitalDynamics', label: 'Advanced Orbital Dynamics', icon: <Orbit size={16} />, group: 'RUN' },
  { id: 'fleet', label: 'Fleet & Constellation', icon: <Satellite size={16} />, group: 'RUN' },
  { id: 'orbitDetermination', label: 'Orbit Determination', icon: <Radio size={16} />, group: 'RUN' },
  { id: 'analysis', label: 'Engineering Analysis', icon: <Layers3 size={16} />, group: 'RUN' },
  { id: 'verification', label: 'Verification', icon: <Check size={16} />, group: 'RUN' },
  { id: 'confidence', label: 'Result Confidence', icon: <Dices size={16} />, group: 'RUN' },
  { id: 'evaluation', label: 'Model Evaluation', icon: <Ruler size={16} />, group: 'RUN' },
  { id: 'saved', label: 'Saved Missions', icon: <FolderOpen size={16} />, group: 'OUTPUT' },
  { id: 'report', label: 'Design Report', icon: <Download size={16} />, group: 'OUTPUT' },
  { id: 'instructions', label: 'Instructions & Glossary', icon: <BookOpen size={16} />, group: 'LEARN' },
  { id: 'knowledge', label: 'Engineering Knowledge', icon: <Library size={16} />, group: 'LEARN' },
  { id: 'tools', label: 'Calculator & Reference', icon: <Calculator size={16} />, group: 'TOOLS' }
];

const defaultDesign: MissionDesign = {
  mission: missionDefaults, payload: payloadDefaults, spacecraft: spacecraftDefaults,
  orbit: orbitFromAltitude(550, 97.6), maneuver: { altitudeKm: 700, inclinationDeg: 97.6 }
};
type OpenedDesign = { design: MissionDesign; savedId: string | null; /** Built into the app, so not from a link. */ builtIn?: boolean };
/** Two designs with the same values have the same key. */
const designKey = (design: MissionDesign) => JSON.stringify(design);

const REVISIT_NOTES: Record<RevisitStatus, string> = {
  MEASURED: 'Longest gap between passes over the target, sampled over 48 hours.',
  HORIZON_BOUND: 'Only one pass over the target in 48 hours, so the revisit time is not confirmed.',
  NO_ACCESS: 'No pass over the target in 48 hours.',
  UNKNOWN_TARGET: 'The target is not recognised, so revisit cannot be calculated. Enter it as latitude, longitude.'
};

const HOME_TITLE = document.title;

function App() {
  // A share link opens its mission straight away; otherwise the sample mission is shown.
  const [link] = useState(() => readMissionHash(window.location.hash));
  const linked = link && 'design' in link ? link.design : null;
  const start = linked ?? defaultDesign;
  const [mission, setMission] = useState(start.mission);
  const [payload, setPayload] = useState(start.payload);
  const [spacecraft, setSpacecraft] = useState(start.spacecraft);
  const [orbitInput, setOrbitInput] = useState<OrbitDesign>(start.orbit);
  // Everything downstream reads the last orbit that can be propagated. Half-typed or impossible
  // values stay on the form, fail Verification and never reach the simulation.
  const orbitIssue = orbitInputError(orbitInput);
  const usableOrbit = useRef(orbitInput);
  if (!orbitIssue) usableOrbit.current = orbitInput;
  const orbit = usableOrbit.current;
  const [view, setView] = useState<View>(legalPageIn(window.location.hash) ?? (linked ? 'report' : 'mission'));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [coachEnabled, setCoachEnabled] = useState(() => localStorage.getItem('orbital-lab-coach-enabled') !== 'false');
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [playback, setPlayback] = useState(20);
  const [notice, setNotice] = useState('');
  const [selectedPreset, setSelectedPreset] = useState(linked ? 'Custom Orbit' : 'Sun-Synchronous Reference');
  const [maneuverAltitude, setManeuverAltitude] = useState(start.maneuver.altitudeKm);
  const [maneuverInclination, setManeuverInclination] = useState(start.maneuver.inclinationDeg);

  const design = useMemo<MissionDesign>(() => ({
    mission, payload, spacecraft, orbit: orbitInput, maneuver: { altitudeKm: maneuverAltitude, inclinationDeg: maneuverInclination }
  }), [mission, payload, spacecraft, orbitInput, maneuverAltitude, maneuverInclination]);
  const currentKey = useMemo(() => designKey(design), [design]);
  // The design as it was last opened or saved. Anything different is work that opening another mission would lose.
  const [keptKey, setKeptKey] = useState(currentKey);
  const unsaved = currentKey !== keptKey;
  const [savedId, setSavedId] = useState<string | null>(null);
  const [linkKey, setLinkKey] = useState(linked ? currentKey : null);
  const [linkNotice, setLinkNotice] = useState(Boolean(linked));
  const [waiting, setWaiting] = useState<OpenedDesign | null>(null);
  // The design that one from Design Search took the place of, until either is changed or put back.
  const [replaced, setReplaced] = useState<{ previous: MissionDesign; key: string; name: string } | null>(null);
  const [problem, setProblem] = useState(link && 'error' in link ? link.error : '');

  const summary = useMemo(() => orbitalSummary(orbit), [orbit]);
  const duration = Math.max(3600, summary.period * 2);
  const model = useMemo(() => sampleOrbit(orbit, duration, 20), [orbit, duration]);
  const currentState = useMemo(() => {
    const t = Math.min(seconds, duration);
    return { ...stateOverEarth(orbit, t), time: opsDate(t).toISOString() };
  }, [orbit, seconds, duration]);
  const geometry = useMemo(() => missionGeometry(mission, payload, orbit), [mission, payload, orbit]);
  const verification = useMemo(() => systemVerification(mission, payload, spacecraft, orbit, orbitIssue), [mission, payload, spacecraft, orbit, orbitIssue]);
  const propulsion = useMemo(() => propulsionAnalysis(spacecraft, payload.massKg), [spacecraft, payload.massKg]);
  const power = useMemo(() => powerAnalysis(mission, payload, spacecraft, orbit), [mission, payload, spacecraft, orbit]);
  const thermal = useMemo(() => thermalAnalysis(payload, spacecraft), [payload, spacecraft]);
  const comms = useMemo(() => communicationsAnalysis(mission, payload, spacecraft, orbit), [mission, payload, spacecraft, orbit]);
  const adcs = useMemo(() => adcsAnalysis(spacecraft, payload, orbit), [spacecraft, payload, orbit]);
  const maneuver = useMemo(() => maneuverDeltaV(orbit, maneuverAltitude, maneuverInclination), [orbit, maneuverAltitude, maneuverInclination]);

  useEffect(() => {
    localStorage.setItem('orbital-lab-coach-enabled', String(coachEnabled));
  }, [coachEnabled]);

  // Any route to another workspace dismisses the navigation drawer.
  useEffect(() => { setMobileNavOpen(false); }, [view]);

  const legalPage = isLegalPage(view) ? view : null;
  const pageLabel = legalPage ? LEGAL_PAGES[legalPage] : nav.find(item => item.id === view)?.label;
  useEffect(() => {
    document.title = view === 'mission' ? HOME_TITLE : `${pageLabel} | Aryaksha`;
  }, [view, pageLabel]);

  const mainRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const navMarker = useGlide(sidebarRef, '.nav-item.active', view);
  const tilt = useVelocityTilt();
  const closeMenu = () => { setMobileNavOpen(false); menuButtonRef.current?.focus({ preventScroll: true }); };
  // The menu sits after the page header in reading order, so opening it moves focus there.
  useEffect(() => {
    if (!mobileNavOpen) return;
    const panel = menuRef.current, button = menuButtonRef.current?.getBoundingClientRect();
    if (panel && button) panel.style.setProperty('--menu-x', `${button.left + button.width / 2 - panel.offsetLeft}px`);
    panel?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
  }, [mobileNavOpen]);

  // Every workspace opens at its own heading, not at the last page's scroll position.
  // The mission form sits below the welcome section, so only the brand button lands above it.
  const openedView = useRef<View>(view);
  const goingHome = useRef(false);
  useLayoutEffect(() => {
    if (openedView.current === view) return;
    openedView.current = view;
    const shell = document.querySelector('.shell');
    const header = document.querySelector('.topbar');
    const top = view === 'mission' && !goingHome.current && shell
      ? shell.getBoundingClientRect().top + window.scrollY - (header?.getBoundingClientRect().height ?? 0)
      : 0;
    // Keyboard and screen-reader users continue from the new page, not from the control that opened it.
    if (!goingHome.current) mainRef.current?.focus({ preventScroll: true });
    goingHome.current = false;
    window.scrollTo({ top, behavior: 'instant' });
  }, [view]);

  // A shorter orbit shortens the timeline, so keep the clock on it.
  useEffect(() => { setSeconds(value => Math.min(value, duration)); }, [duration]);

  // Pressing play at the end of the timeline starts it again.
  const clock = useRef({ seconds, duration });
  clock.current = { seconds, duration };
  const setPlaying = useCallback((next: boolean) => {
    // The timeline slider moves in steps, so its last stop can sit just short of the end.
    if (next && clock.current.seconds >= clock.current.duration - 1) setSeconds(0);
    setRunning(next);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSeconds(value => {
        const next = value + playback * 0.25;
        if (next >= duration) {
          setRunning(false);
          return duration;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [running, playback, duration]);

  const noticeTimer = useRef(0);
  const flash = (message: string) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2800);
  };

  const showDesign = (next: MissionDesign) => {
    setMission(next.mission); setPayload(next.payload); setSpacecraft(next.spacecraft); setOrbitInput(next.orbit);
    setManeuverAltitude(next.maneuver.altitudeKm); setManeuverInclination(next.maneuver.inclinationDeg);
    setSelectedPreset('Custom Orbit'); setSeconds(0); setRunning(false);
  };
  // It stays unsaved work on the same mission, and the old values can be put back in one press.
  const applyFound = (found: MissionDesign, name: string) => {
    const next = { ...found, mission, maneuver: design.maneuver };
    showDesign(next); setReplaced({ previous: design, key: designKey(next), name }); window.scrollTo(0, 0);
  };
  const openDesign = ({ design: next, savedId: id, builtIn }: OpenedDesign) => {
    showDesign(next); setReplaced(null);
    setKeptKey(designKey(next)); setSavedId(id);
    setLinkKey(id || builtIn ? null : designKey(next)); setLinkNotice(!id && !builtIn);
    setWaiting(null); setProblem(''); setView('report');
  };
  const requestOpen = (next: OpenedDesign) => {
    if (unsaved && designKey(next.design) !== currentKey) { setWaiting(next); window.scrollTo(0, 0); } else openDesign(next);
  };

  // A link pasted into a tab that already shows the app changes the address without reloading the page.
  const onLink = useRef(() => {});
  const beforeLegalPage = useRef<View>('mission');
  onLink.current = () => {
    const opened = legalPageIn(window.location.hash);
    if (opened) { if (!legalPage) beforeLegalPage.current = view; setView(opened); return; }
    const pasted = readMissionHash(window.location.hash);
    // The browser's Back button leaves a legal page for the workspace it was opened from.
    if (!pasted) { if (legalPage) setView(beforeLegalPage.current); return; }
    if ('error' in pasted) { clearMissionHash(); setProblem(pasted.error); window.scrollTo(0, 0); } else requestOpen({ design: pasted.design, savedId: null });
  };
  useEffect(() => {
    const listener = () => onLink.current();
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);
  useEffect(() => { if (!legalPage && legalPageIn(window.location.hash)) clearHash(); }, [legalPage]);
  // The address keeps the link only while it still describes what is on screen, so it is never copied out of date.
  useEffect(() => { if (!waiting && linkKey !== currentKey) clearMissionHash(); }, [waiting, linkKey, currentKey]);

  const save = (asCopy = false) => {
    try {
      const id = saveMission(localStorage, design, asCopy ? null : savedId);
      setSavedId(id); setKeptKey(currentKey); setLinkKey(null); setLinkNotice(false); setProblem('');
      flash(`${missionName(design)} saved in this browser.`);
    } catch (error) { setProblem(`The mission was not saved. ${(error as Error).message}`); }
  };

  const copyLink = async (shared: MissionDesign) => {
    let url: string;
    try { url = missionLink(shared, window.location.href); } catch (error) { setProblem(`There is no link to copy. ${(error as Error).message}`); return; }
    try { await navigator.clipboard.writeText(url); setProblem(''); flash('Link copied. Anyone who has it can read this mission.'); }
    catch { setProblem('Your browser did not allow copying. Open the mission, then select its link in Saved Missions and copy it by hand.'); setView('saved'); }
  };

  const updateOrbit = (patch: Partial<OrbitDesign>) => { setSelectedPreset('Custom Orbit'); setOrbitInput(current => ({ ...current, ...patch, a: EARTH_RADIUS + (patch.altitudeKm ?? current.altitudeKm) })); };

  const applyPreset = (name: string, altitude: number, inclination: number) => {
    setSelectedPreset(name);
    setOrbitInput(orbitFromAltitude(altitude, inclination));
    flash(`Applied ${name} concept.`);
  };

  const reportLink = useMemo(() => { try { return missionLink(design, window.location.href); } catch { return null; } }, [design]);

  const printReport = () => {
    // Browsers offer the page title as the name of the PDF.
    const title = document.title;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    document.title = `${fileName(mission.name)}-design-report`;
    window.print();
  };

  const exportReport = () => {
    const lines = [
      'ARYAKSHA - STUDENT SPACECRAFT ENGINEERING REPORT',
      `Created: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      '',
      `Mission: ${mission.name}`, `Objective: ${mission.type}`, `Target: ${mission.target}`,
      `Revisit requirement: <= ${mission.revisitDays} days`, `Lifetime: ${mission.lifetimeYears} years`,
      `Launch site: ${mission.launchSite}`, `Maximum mass: ${mission.maxMassKg} kg`, '',
      'PAYLOAD',
      `Name: ${payload.name}`, `Mass: ${payload.massKg} kg`, `Power: ${payload.powerW} W`,
      `Data rate: ${payload.dataRateMbps} Mbps`, `FOV: ${payload.fovDeg} deg`, `Resolution: ${payload.resolutionM} m`,
      `Duty cycle: ${payload.dutyCyclePct}%`, '',
      'ORBIT',
      ...(orbitIssue ? [`NOTE: the orbit entered is not usable (${orbitIssue}) These figures use the last usable orbit.`] : []),
      `Altitude: ${orbit.altitudeKm} km`, `Eccentricity: ${orbit.e}`, `Inclination: ${orbit.i} deg`,
      `RAAN: ${orbit.raan} deg`, `Argument of perigee: ${orbit.argp} deg`, `True anomaly: ${orbit.nu} deg`,
      `Period: ${formatNumber(summary.period / 60, 3)} min`, `Speed at epoch: ${formatNumber(summary.speed, 4)} km/s`, '',
      'PROPULSION',
      `Available delta-V: ${formatNumber(propulsion.deltaVms, 2)} m/s`, `Burn time at full thrust: ${formatNumber(propulsion.burnTimeS, 1)} s`, '',
      'MISSION GEOMETRY',
      `Computed footprint radius: ${formatNumber(geometry.footprintRadiusKm, 1)} km`,
      `Estimated 48 h revisit: ${Number.isFinite(geometry.revisitDays) ? `${formatNumber(geometry.revisitDays, 2)} days` : REVISIT_NOTES[geometry.revisitStatus]}`, '',
      'POWER',
      `Generation: ${formatNumber(power.generationW, 1)} W`, `Average load: ${formatNumber(power.averageLoadW, 1)} W`,
      `Eclipse: ${formatNumber(power.eclipseMin, 1)} min`, `Power margin: ${formatNumber(power.marginW, 1)} W`, '',
      'THERMAL',
      `Estimated temperature: ${formatNumber(thermal.temperatureC, 1)} C`, `Margin: ${formatNumber(thermal.marginC, 1)} C`, '',
      'COMMUNICATIONS',
      `Link margin: ${formatNumber(comms.marginDb, 1)} dB, with ${formatNumber(spacecraft.codingGainDb, 1)} dB coding gain and ${formatNumber(spacecraft.pointingLossDb, 1)} dB pointing loss`, `Daily downlink capacity: ${formatNumber(comms.capacityGb, 3)} GB`,
      `Estimated daily data: ${formatNumber(comms.generatedGbPerDay, 2)} GB`, '',
      'ADCS',
      `Required torque: ${formatNumber(adcs.requiredTorqueNm, 5)} Nm`, `Required pointing: ${formatNumber(adcs.requiredPointingDeg, 4)} deg`, `Pointing margin: ${formatNumber(adcs.pointingMarginDeg, 4)} deg`, `Steadiness needed while imaging: ${formatNumber(adcs.steadinessDegPerS, 3)} deg/s`, '',
      'VERIFICATION',
      ...verification.checks.map(check => `${check.pass ? 'PASS' : 'FAIL'} | ${check.id} | ${check.name} | ${formatNumber(check.value, 3)} ${check.unit} | limit ${formatNumber(check.limit, 3)} ${check.unit}`),
      '',
      'ALL INPUTS',
      ...inputRows(design).map(([label, value]) => `${label}: ${value}`), '',
      'MODEL FIDELITY',
      'Orbit: two-body motion that turns steadily with Earth’s bulge (J2). No drag or other forces.',
      'SSO reference: the plane turns with J2, so it stays Sun-synchronous only if its altitude and inclination match.',
      'Molniya reference: perigee stays in place only at the critical inclination, 63.4 deg.',
      'Coordinates: ECI to Earth-fixed WGS84 conversion.',
      'Power, thermal, communications and ADCS are preliminary educational engineering models.',
      'Results are for learning and preliminary design, not flight certification.',
      ...(reportLink ? ['', 'OPEN THIS MISSION IN ARYAKSHA', reportLink] : [])
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileName(mission.name)}-engineering-report.txt`;
    link.click();
    URL.revokeObjectURL(url);
    flash('Engineering report exported.');
  };

  return (
    <div className={['app-shell', view === 'simulation' && 'simulation-active', coachEnabled && 'coach-enabled'].filter(Boolean).join(' ')}>
      <a className="skip-link" href="#workspace" onClick={event => { event.preventDefault(); mainRef.current?.focus(); }}>Skip to the workspace</a>
      <header className="topbar">
        <button className="brand" onClick={() => { goingHome.current = view !== 'mission'; window.scrollTo(0, 0); setView('mission'); setMobileNavOpen(false); }}>
          <span className="brand-mark"><AryakshaMark size={40} /></span>
          <span><strong><AryakshaWordmark height={17} /><span className="sr-only">Aryaksha</span></strong><small>Space Exploration Lab</small></span>
        </button>
        {view === 'simulation' && (
          <nav className="simulation-primary-nav" aria-label="Simulation workspace navigation" data-testid="simulation-primary-nav">
            <button type="button" onClick={() => setView('mission')}><Target size={15} /><span>Mission</span></button>
            <button type="button" onClick={() => setView('spacecraft')}><Satellite size={15} /><span>Spacecraft</span></button>
            <button type="button" onClick={() => setView('orbit')}><Orbit size={15} /><span>Orbits</span></button>
            <button type="button" aria-current="page" onClick={() => setView('simulation')}><Globe2 size={15} /><span>Earth 3D</span></button>
            <button type="button" onClick={() => document.getElementById('earth3d-ground-track-panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}><Globe2 size={15} /><span>Ground Track</span></button>
            <button type="button" onClick={() => setView('instructions')}><BookOpen size={15} /><span>Docs</span></button>
          </nav>
        )}
        <div className="engine-status"><span /> PHYSICS ENGINE <b>READY</b></div>
        <div className="topbar-actions"><PageFinder pages={nav} onOpen={setView} /><button ref={menuButtonRef} className="mobile-menu-button" type="button" aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileNavOpen} aria-controls="mobile-navigation" onClick={() => setMobileNavOpen(v => !v)}>{mobileNavOpen ? <X size={18} /> : <Menu size={18} />}<span>ALL WORKSPACES</span><span className="menu-word">{mobileNavOpen ? 'Close' : 'Menu'}</span></button><button className={coachEnabled ? "coach-setting active" : "coach-setting"} type="button" aria-label={`Context Coach ${coachEnabled ? "on" : "off"}`} aria-pressed={coachEnabled} onClick={() => setCoachEnabled(v => !v)}><CircleHelp size={15} /><span>COACH {coachEnabled ? "ON" : "OFF"}</span></button><button className="top-help" onClick={() => { setView('instructions'); setMobileNavOpen(false); }}><BookOpen size={16} /> <span>HELP · DEFINITIONS</span></button></div>
      </header>

      {view === 'mission' && <>
      <section className="welcome-hero" aria-label="Welcome">
        <HeroInstrument />
        <div className="welcome-copy">
        <h1>Explore Space.<br />Learn by Doing.<br />Build What’s Next.</h1>
        <p className="welcome-description">A free, hands-on space lab for students to explore satellite tracking, understand orbits, run spacecraft simulations and learn real space engineering.</p>
        <div className="welcome-actions"><button type="button" className="welcome-primary" {...magnetic} onClick={() => { setView('tracking'); }}><Rocket size={17} /> Start Exploring <ArrowRight size={17} /></button><button type="button" className="welcome-secondary" onClick={() => document.getElementById('about-aryaksha')?.scrollIntoView({ behavior: 'smooth' })}><BookOpen size={17} /> About the Lab</button></div></div>
        <div className="welcome-feature-grid">
          <button className="welcome-feature" {...tilt} onClick={() => { setView('tracking'); }}><img src="/brand/icon-track.webp" width={96} height={96} alt="" /><span><b>Track Satellites</b><small>Explore satellites and orbital paths around Earth.</small></span></button>
          <button className="welcome-feature" {...tilt} onClick={() => { setView('orbit'); }}><img src="/brand/icon-orbit.webp" width={96} height={96} alt="" /><span><b>Learn Orbital Science</b><small>Understand trajectories and orbital mechanics.</small></span></button>
          <button className="welcome-feature" {...tilt} onClick={() => { setView('simulation'); }}><img src="/brand/icon-simulate.webp" width={96} height={96} alt="" /><span><b>Run Simulations</b><small>Experiment with mission and spacecraft concepts.</small></span></button>
          <button className="welcome-feature" {...tilt} onClick={() => { setView('mission'); document.querySelector('.shell')?.scrollIntoView({ behavior: 'smooth' }); }}><img src="/brand/icon-build.webp" width={96} height={96} alt="" /><span><b>Build Projects</b><small>Turn curiosity into practical engineering work.</small></span></button>
        </div>
      </section>
      <section className="about-lab" id="about-aryaksha" aria-label="About the lab"><img className="about-satellite" src="/brand/satellite.webp" width={1200} height={900} loading="lazy" alt="Gold-foil satellite with four solar panels and a dish antenna" /><div className="about-copy"><h2>A Space Lab for the Next Generation</h2><p>Aryaksha brings space exploration and engineering tools into one accessible place. Explore satellite movement, investigate orbital mechanics, experiment with preliminary spacecraft mission design and understand the engineering trade-offs behind a mission.</p><p>Whether you are taking your first steps into space science or building practical aerospace skills, Aryaksha is designed to help you learn by doing.</p><div className="about-emblem"><AryakshaMark size={72} /><p>Our emblem is अ, the first letter of <i>aksha</i>, Sanskrit for axis. It leans 23.44°, the same tilt as Earth’s axis.</p></div><div className="about-values"><span><Rocket size={19}/> Student focused</span><span><Globe2 size={19}/> Explore space data</span><span><Wrench size={19}/> Hands-on tools</span></div><small className="about-disclaimer">Some tools use public orbital data; simulations are educational models, not flight-certified systems.</small></div></section>
      </>}
      <div className="shell">
        {mobileNavOpen && <div className="mobile-nav-backdrop" onClick={() => setMobileNavOpen(false)} />}
        <aside ref={sidebarRef} className={mobileNavOpen ? 'sidebar mobile-open' : 'sidebar'}>
          <span ref={navMarker} className="glide-marker" aria-hidden="true" />
          <div className="side-title">SPACECRAFT DESIGN</div>
          {['DESIGN','RUN','OUTPUT','LEARN','TOOLS'].map(group => (
            <div key={group} className="nav-group">
              <small>{group}</small>
              {nav.filter(item => item.group === group).map(item => (
                <button key={item.id} data-context-label={item.label} aria-current={view === item.id ? 'page' : undefined} className={view === item.id ? 'nav-item active' : 'nav-item'} onClick={() => { setView(item.id); setMobileNavOpen(false); }}>
                  {item.icon}<span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
          <div className="side-health">
            <small>SYSTEM HEALTH</small>
            <div><span className="dot green" /> Physics engine</div>
            <div><span className="dot green" /> Mission model</div>
            <div><span className={verification.failCount ? 'dot amber' : 'dot green'} /> Verification {verification.failCount ? 'needs work' : 'clear'}</div>
          </div>
        </aside>

        <main className="main" id="workspace" ref={mainRef} tabIndex={-1} aria-label={pageLabel}>
          <nav id="mobile-navigation" ref={menuRef} onKeyDown={event => { if (event.key === 'Escape') closeMenu(); }} onBlur={event => { const next = event.relatedTarget; if (next && next !== menuButtonRef.current && !event.currentTarget.contains(next)) setMobileNavOpen(false); }} aria-label="Mobile navigation" aria-hidden={!mobileNavOpen} className={mobileNavOpen ? 'mobile-nav-panel is-open' : 'mobile-nav-panel'}>{nav.map(item => <button key={item.id} aria-current={view === item.id ? 'page' : undefined} className={view === item.id ? 'nav-item active' : 'nav-item'} onClick={() => { closeMenu(); setView(item.id); }}>{item.icon}<span>{item.label}</span></button>)}</nav>
          <div className="mission-strip">
            <div><small>ACTIVE MISSION</small><b>{mission.name}</b><span>{mission.type} · {mission.target}</span></div>
            <div className="mission-strip-actions">
              <button data-context-label="Saved Missions" onClick={() => save()}><SaveMark size={14} saved={savedId !== null && !unsaved} /> SAVE</button>
              <button data-context-label="Saved Missions" onClick={() => copyLink(design)}><Link2 size={14} /> COPY LINK</button>
              <button data-context-label="Reset Simulation" onClick={() => { setSeconds(0); setRunning(false); }}><RefreshCw size={14} /> RESET SIM</button>
              <button data-context-label="Run Mission" className="run-button" onClick={() => { setPlaying(true); setView('simulation'); }}><Play size={14} /> RUN MISSION</button>
            </div>
          </div>

          {orbitIssue && view !== 'orbit' && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span><b>The orbit you entered cannot be used.</b> {orbitIssue} This page uses your last usable orbit: {formatNumber(orbit.altitudeKm, 0)} km at {formatNumber(orbit.i, 1)}°.</span><button type="button" onClick={() => setView('orbit')}>Fix the orbit</button></div>}
          {problem && <div className="orbit-input-alert no-print" role="alert"><TriangleAlert size={16} /><span>{problem}</span><button type="button" onClick={() => setProblem('')}>Dismiss</button></div>}
          {waiting && <div className="orbit-input-alert no-print" role="alert"><TriangleAlert size={16} /><span><b>Open {missionName(waiting.design)}?</b> Your changes to {missionName(design)} are not saved and will be lost.</span><button type="button" onClick={() => setWaiting(null)}>Keep my mission</button><button type="button" onClick={() => openDesign(waiting)}>Open it</button></div>}
          {replaced?.key === currentKey && !waiting && <div className="orbit-input-alert no-print" role="status"><SlidersHorizontal size={16} /><span><b>Your mission now uses the design “{replaced.name}”.</b> Verification and every other page follow it. Save the mission to keep it.</span><button type="button" onClick={() => { showDesign(replaced.previous); setReplaced(null); }}>Put mine back</button><button type="button" onClick={() => setView('verification')}>Open Verification</button></div>}
          {linkNotice && !waiting && <div className="orbit-input-alert no-print" role="status"><Link2 size={16} /><span><b>This mission came from a shared link.</b> Someone else chose its inputs. Save it to keep a copy in this browser.</span><button type="button" onClick={() => save()}>Save a copy</button><button type="button" onClick={() => setLinkNotice(false)}>Dismiss</button></div>}
          <Suspense fallback={<PageSkeleton />}>
          {view === 'mission' && <MissionView mission={mission} setMission={setMission} go={setView} />}
          {view === 'payload' && <PayloadView payload={payload} setPayload={setPayload} footprintRadiusKm={geometry.footprintRadiusKm} go={setView} />}
          {view === 'spacecraft' && <SpacecraftView spacecraft={spacecraft} setSpacecraft={setSpacecraft} payload={payload} mission={mission} verification={verification} />}
          {view === 'orbit' && <OrbitView orbit={orbitInput} issue={orbitIssue} updateOrbit={updateOrbit} maneuverAltitude={maneuverAltitude} setManeuverAltitude={setManeuverAltitude} maneuverInclination={maneuverInclination} setManeuverInclination={setManeuverInclination} maneuver={maneuver} applyPreset={applyPreset} selectedPreset={selectedPreset} />}
          {view === 'simulation' && <SimulationView model={model} current={currentState} seconds={seconds} duration={duration} running={running} setRunning={setPlaying} playback={playback} setPlayback={setPlayback} setSeconds={setSeconds} mission={mission} payload={payload} spacecraft={spacecraft} orbit={orbit} footprintAngle={geometry.footprintDeg} applyPreset={applyPreset} selectedPreset={selectedPreset} updateOrbit={updateOrbit} go={setView} />}
          {view === 'tracking' && <SatelliteTrackingView />}
          {view === 'missionAnalysis' && <MissionAnalysisView initialAltitudeKm={orbit.altitudeKm} initialInclinationDeg={orbit.i} initialEccentricity={orbit.e} />}
          {view === 'operations' && <MissionOperationsView mission={mission} payload={payload} spacecraft={spacecraft} orbit={orbit} onUseRaan={raan => { updateOrbit({ raan }); flash(`RAAN set to ${raan}°.`); }} onEditMission={() => setView('mission')} />}
          {view === 'telemetry' && <TelemetryIntelligenceView />}
          {view === 'faultDiagnosis' && <FaultDiagnosisView />}
          {view === 'orbitalDynamics' && <OrbitalDynamicsView />}
          {view === 'fleet' && <FleetConstellationView mission={mission} payload={payload} orbit={orbit} />}
          {view === 'orbitDetermination' && <OrbitDeterminationView initialAltitudeKm={orbit.altitudeKm} initialInclinationDeg={orbit.i} initialEccentricity={orbit.e} />}
          {view === 'analysis' && <AnalysisView mission={mission} orbit={orbit} geometry={geometry} power={power} thermal={thermal} comms={comms} adcs={adcs} pointingAccuracyDeg={spacecraft.pointingAccuracyDeg} propulsion={propulsion} />}
          {view === 'verification' && <VerificationView verification={verification} />}
          {view === 'confidence' && <ResultConfidenceView mission={mission} payload={payload} spacecraft={spacecraft} orbit={orbit} onOpenEvaluation={() => setView('evaluation')} />}
          {view === 'designSearch' && <DesignSearchView design={design} onUse={applyFound} />}
          {view === 'evaluation' && <ModelEvaluationView mission={mission} payload={payload} spacecraft={spacecraft} orbit={orbit} onOpen={opened => requestOpen({ design: opened, savedId: null, builtIn: true })} />}
          {view === 'knowledge' && <EngineeringKnowledgeView mission={mission} payload={payload} spacecraft={spacecraft} orbit={orbit} go={setView} />}
          {view === 'report' && <ReportView mission={mission} payload={payload} spacecraft={spacecraft} orbit={orbit} summary={summary} geometry={geometry} verification={verification} inputs={inputRows(design)} link={reportLink} onExport={exportReport} onPrint={printReport} />}
          {view === 'saved' && <SavedMissionsView design={design} savedId={savedId} unsaved={unsaved} onSave={save} onOpen={saved => requestOpen({ design: saved.design, savedId: saved.id })} onCopyLink={copyLink} onDeleted={id => { if (id === savedId) setSavedId(null); }} />}
          {legalPage && <LegalView page={legalPage} />}
          {view === 'instructions' && <InstructionsView />}
          {view === 'tools' && <ToolsView />}
          </Suspense>
          {coachEnabled && !legalPage && <ContextCoach view={view} />}
        </main>
      </div>
      <footer className="site-footer">
        <span>© 2026 Sai Akhil Malladi</span>
        <nav aria-label="Legal">{(Object.keys(LEGAL_PAGES) as LegalPage[]).map(id => <a key={id} href={`#${id}`} aria-current={view === id ? 'page' : undefined}>{LEGAL_PAGES[id]}</a>)}</nav>
      </footer>
      <div aria-live="polite">{notice && <div className="toast"><Check size={15} /> {notice}</div>}</div>
    </div>
  );
}

function clearHash() { window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search); }
function clearMissionHash() { if (isMissionHash(window.location.hash)) clearHash(); }

/** Every input with its unit, for the report. */
function inputRows(design: MissionDesign): [string, string][] {
  return (['mission', 'payload', 'spacecraft', 'orbit'] as const).flatMap(part => INPUT_FIELDS[part].map((field): [string, string] => {
    const value = String((design[part] as Record<string, string | number>)[field.key]);
    return [field.label, 'unit' in field && field.unit ? `${value} ${field.unit}` : value];
  }));
}

function PageHeader({ eyebrow, title, text, action }: { eyebrow: string; title: string; text: string; action?: React.ReactNode }) {
  return <div data-context-label={title} className="page-header"><div><small>{eyebrow}</small><h1>{title}</h1><p>{text}</p></div>{action}</div>;
}

function MissionView({ mission, setMission, go }: { mission: Mission; setMission: React.Dispatch<React.SetStateAction<Mission>>; go: (v: View) => void }) {
  return <div className="page">
    <PageHeader eyebrow="01 · MISSION DEFINITION" title="Start with the engineering problem." text="Tell Aryaksha what the satellite must accomplish. These requirements then shape the orbit and the spacecraft." />
    <div className="hero-grid">
      <Card title="Mission requirements" icon={<Target size={17} />}>
        <div className="field-grid">
          <Field label="MISSION NAME" value={mission.name} onChange={v => setMission(x => ({ ...x, name: v }))} />
          <SelectField label="MISSION TYPE" value={mission.type} options={MISSION_TYPES} onChange={v => setMission(x => ({ ...x, type: v }))} />
          <Field label="TARGET / REGION" value={mission.target} onChange={v => setMission(x => ({ ...x, target: v }))} />
          <Field label="REVISIT REQUIREMENT" value={mission.revisitDays} unit="days" type="number" onChange={v => setMission(x => ({ ...x, revisitDays: Number(v) }))} />
          <Field label="MISSION LIFETIME" value={mission.lifetimeYears} unit="years" type="number" onChange={v => setMission(x => ({ ...x, lifetimeYears: Number(v) }))} />
          <Field label="MIN ELEVATION" value={mission.minElevationDeg} unit="deg" type="number" onChange={v => setMission(x => ({ ...x, minElevationDeg: Number(v) }))} />
          <Field label="MAX MASS" value={mission.maxMassKg} unit="kg" type="number" onChange={v => setMission(x => ({ ...x, maxMassKg: Number(v) }))} />
          <Field label="LAUNCH SITE" value={mission.launchSite} onChange={v => setMission(x => ({ ...x, launchSite: v }))} />
        </div>
        {!targetCoordinates(mission.target) && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>Aryaksha does not know where “{mission.target}” is, so it cannot calculate revisit. Enter latitude, longitude, for example <b>-14.2, -51.9</b> for Brazil. Named targets: India, Bengaluru, Chennai, Mumbai, Delhi.</span></div>}
        <div className="callout"><Target size={15} /><span><b>Engineering rule:</b> mission requirements drive orbit selection. The software will show the assumptions behind every recommendation.</span></div>
      </Card>
      <Card title="Mission chain" icon={<Activity size={17} />}>
        <Flow items={['Mission objective','Payload constraints','Orbit & trajectory','Spacecraft budgets','Simulation','Verification']} />
        <div className="metric-big"><b>{mission.revisitDays}</b><span>day revisit target</span></div>
        <button className="primary wide" onClick={() => go('payload')}>Define payload <ArrowRight size={15} /></button>
      </Card>
    </div>
  </div>;
}

function PayloadView({ payload, setPayload, footprintRadiusKm, go }: { payload: Payload; footprintRadiusKm: number; setPayload: React.Dispatch<React.SetStateAction<Payload>>; go: (v: View) => void }) {
  const avgData = payload.dataRateMbps * payload.dutyCyclePct / 100;
  return <div className="page">
    <PageHeader eyebrow="02 · PAYLOAD" title="Turn the payload into spacecraft constraints." text="Mass, power, field of view, resolution and data generation propagate into the rest of the spacecraft design." />
    <div className="hero-grid">
      <Card title="Payload definition" icon={<Globe2 size={17} />}>
        <div className="field-grid">
          <Field label="PAYLOAD NAME" value={payload.name} onChange={v => setPayload(x => ({ ...x, name: v }))} />
          <Field label="MASS" value={payload.massKg} unit="kg" type="number" onChange={v => setPayload(x => ({ ...x, massKg: Number(v) }))} />
          <Field label="POWER" value={payload.powerW} unit="W" type="number" onChange={v => setPayload(x => ({ ...x, powerW: Number(v) }))} />
          <Field label="DATA RATE" value={payload.dataRateMbps} unit="Mbps" type="number" onChange={v => setPayload(x => ({ ...x, dataRateMbps: Number(v) }))} />
          <Field label="FIELD OF VIEW" value={payload.fovDeg} unit="deg" type="number" onChange={v => setPayload(x => ({ ...x, fovDeg: Number(v) }))} />
          <Field label="GROUND RESOLUTION" value={payload.resolutionM} unit="m" type="number" onChange={v => setPayload(x => ({ ...x, resolutionM: Number(v) }))} />
          <Field label="DUTY CYCLE" value={payload.dutyCyclePct} unit="%" type="number" onChange={v => setPayload(x => ({ ...x, dutyCyclePct: Number(v) }))} /><Field label="FOCAL LENGTH" value={payload.focalLengthMm} unit="mm" type="number" onChange={v => setPayload(x => ({ ...x, focalLengthMm: Number(v) }))} /><Field label="DETECTOR PITCH" value={payload.detectorPitchUm} unit="µm" type="number" onChange={v => setPayload(x => ({ ...x, detectorPitchUm: Number(v) }))} />
        </div>
        <div className="callout"><Zap size={15} /><span>Changing the payload changes system mass, power, data and imaging geometry immediately.</span></div>
      </Card>
      <Card title="Derived payload constraints" icon={<Layers3 size={17} />}>
        <Stat label="Average data generation" value={`${formatNumber(avgData,2)} Mbps`} />
        <Stat label="Data generated / day" value={`${formatNumber(avgData*86400/8/1e3,2)} GB`} />
        <Stat label="Computed footprint" value={`${formatNumber(footprintRadiusKm,1)} km radius`} />
        <Stat label="Pointing relevance" value={`${payload.resolutionM} m resolution`} />
        <button className="primary wide" onClick={() => go('spacecraft')}>Configure spacecraft <ArrowRight size={15} /></button>
      </Card>
    </div>
  </div>;
}

function SpacecraftView({ spacecraft, setSpacecraft, payload, mission, verification }: { spacecraft: Spacecraft; setSpacecraft: React.Dispatch<React.SetStateAction<Spacecraft>>; payload: Payload; mission: Mission; verification: ReturnType<typeof systemVerification> }) {
  const update = (patch: Partial<Spacecraft>) => setSpacecraft(x => ({ ...x, ...patch }));
  const linkIssue = linkInputError(spacecraft), surfaceIssue = surfaceInputError(spacecraft);
  return <div className="page">
    <PageHeader eyebrow="03 · SPACECRAFT" title="Build the vehicle around the mission." text="These are preliminary subsystem parameters. Aryaksha uses them to expose coupled mass, power, propulsion, ADCS, thermal and communications consequences." />
    <div className="spacecraft-grid">
      <Card title="Mass, power & data" icon={<Battery size={17} />}>
        <div className="field-grid">
          <Field label="BUS WIDTH" value={spacecraft.busWidthM} unit="m" type="number" onChange={v => update({ busWidthM: Math.max(0.01, Number(v)) })} />
          <Field label="BUS HEIGHT" value={spacecraft.busHeightM} unit="m" type="number" onChange={v => update({ busHeightM: Math.max(0.01, Number(v)) })} />
          <Field label="BUS DEPTH" value={spacecraft.busDepthM} unit="m" type="number" onChange={v => update({ busDepthM: Math.max(0.01, Number(v)) })} />
          <Field label="DRY MASS" value={spacecraft.dryMassKg} unit="kg" type="number" onChange={v => update({ dryMassKg: Number(v) })} />
          <Field label="SOLAR PANEL AREA" value={spacecraft.panelAreaM2} unit="m²" type="number" onChange={v => update({ panelAreaM2: Number(v) })} />
          <Field label="SOLAR EFFICIENCY" value={spacecraft.solarEfficiency} unit="fraction" type="number" onChange={v => update({ solarEfficiency: Number(v) })} />
          <Field label="BATTERY" value={spacecraft.batteryWh} unit="Wh" type="number" onChange={v => update({ batteryWh: Number(v) })} />
          <Field label="BASE POWER" value={spacecraft.basePowerW} unit="W" type="number" onChange={v => update({ basePowerW: Number(v) })} />
          <Field label="DATA STORAGE" value={spacecraft.dataStorageGb} unit="GB" type="number" onChange={v => update({ dataStorageGb: Number(v) })} />
          <Field label="SOLAR LOSSES" value={spacecraft.solarLossPct} unit="%" type="number" onChange={v => update({ solarLossPct: Number(v) })} />
          <Field label="KNOWN DRAG AREA" value={spacecraft.dragAreaM2} unit="m²" type="number" onChange={v => update({ dragAreaM2: Number(v) })} />
        </div>
        {surfaceIssue && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{surfaceIssue}</span></div>}
        <div className="callout"><Battery size={15} /><span>Solar losses cover heat, angle and wiring. Aryaksha starts at {USUAL_SOLAR_LOSS_PCT}%. Two real NASA satellites come out near 14% and 44%, so change it once your panels are measured. Leave the drag area at 0 unless you know the average area your satellite shows to the wind. At 0, Aryaksha works it out from the body and panels.</span></div>
      </Card>
      <Card title="Communications" icon={<Radio size={17} />}>
        <div className="field-grid">
          <Field label="TX POWER" value={spacecraft.txPowerW} unit="W" type="number" onChange={v => update({ txPowerW: Number(v) })} />
          <Field label="FREQUENCY" value={spacecraft.frequencyMHz} unit="MHz" type="number" onChange={v => update({ frequencyMHz: Number(v) })} />
          <Field label="BANDWIDTH" value={spacecraft.bandwidthMHz} unit="MHz" type="number" onChange={v => update({ bandwidthMHz: Number(v) })} />
          <Field label="DOWNLINK RATE" value={spacecraft.downlinkMbps} unit="Mbps" type="number" onChange={v => update({ downlinkMbps: Number(v) })} />
          <Field label="TX GAIN" value={spacecraft.txGainDb} unit="dBi" type="number" onChange={v => update({ txGainDb: Number(v) })} />
          <Field label="RX GAIN" value={spacecraft.rxGainDb} unit="dBi" type="number" onChange={v => update({ rxGainDb: Number(v) })} />
          <Field label="CODING GAIN" value={spacecraft.codingGainDb} unit="dB" type="number" onChange={v => update({ codingGainDb: Number(v) })} />
          <Field label="POINTING LOSS" value={spacecraft.pointingLossDb} unit="dB" type="number" onChange={v => update({ pointingLossDb: Number(v) })} />
        </div>
        {linkIssue && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{linkIssue}</span></div>}
        <div className="callout"><Radio size={15} /><span>Coding gain is how much weaker the signal may be when the data carries error-correcting code: about 5.5 dB for the basic space code, 7.5 dB with Reed-Solomon added and 9 dB for turbo codes (CCSDS 130.1-G). Enter your data rate without the code’s extra bits. Pointing loss covers both antennas, and 0 means perfect aim.</span></div>
      </Card>
      <Card title="Propulsion & ADCS" icon={<Rocket size={17} />}>
        <div className="field-grid">
          <Field label="THRUST" value={spacecraft.thrustN} unit="N" type="number" onChange={v => update({ thrustN: Number(v) })} />
          <Field label="ISP" value={spacecraft.ispS} unit="s" type="number" onChange={v => update({ ispS: Number(v) })} />
          <Field label="PROPELLANT" value={spacecraft.propellantKg} unit="kg" type="number" onChange={v => update({ propellantKg: Number(v) })} />
          <Field label="POINTING ACCURACY" value={spacecraft.pointingAccuracyDeg} unit="deg" type="number" onChange={v => update({ pointingAccuracyDeg: Number(v) })} />
          <Field label="SETTLING TIME" value={spacecraft.settlingTimeS} unit="s" type="number" onChange={v => update({ settlingTimeS: Number(v) })} />
        </div>
        <div className="field-grid">
          <Field label="INERTIA X" value={spacecraft.inertiaX} unit="kg·m²" type="number" onChange={v => update({ inertiaX: Number(v) })} />
          <Field label="INERTIA Y" value={spacecraft.inertiaY} unit="kg·m²" type="number" onChange={v => update({ inertiaY: Number(v) })} />
          <Field label="INERTIA Z" value={spacecraft.inertiaZ} unit="kg·m²" type="number" onChange={v => update({ inertiaZ: Number(v) })} />
        </div>
      </Card>
      <Card title="Thermal" icon={<Thermometer size={17} />}>
        <div className="field-grid">
          <Field label="THERMAL AREA" value={spacecraft.thermalAreaM2} unit="m²" type="number" onChange={v => update({ thermalAreaM2: Number(v) })} />
          <Field label="ABSORPTIVITY" value={spacecraft.absorptivity} unit="fraction" type="number" onChange={v => update({ absorptivity: Number(v) })} />
          <Field label="EMISSIVITY" value={spacecraft.emissivity} unit="fraction" type="number" onChange={v => update({ emissivity: Number(v) })} /><Field label="BATTERY EFFICIENCY" value={spacecraft.batteryEfficiencyPct} unit="%" type="number" onChange={v => update({ batteryEfficiencyPct: Number(v) })} /><Field label="BATTERY DoD" value={spacecraft.batteryDoDPct} unit="%" type="number" onChange={v => update({ batteryDoDPct: Number(v) })} /><Field label="SOLAR EOL DEGRADATION" value={spacecraft.solarDegradationPct} unit="%" type="number" onChange={v => update({ solarDegradationPct: Number(v) })} /><Field label="THERMAL HOT FACTOR" value={spacecraft.thermalHotFactor} unit="×" type="number" onChange={v => update({ thermalHotFactor: Number(v) })} /><Field label="THERMAL COLD FACTOR" value={spacecraft.thermalColdFactor} unit="×" type="number" onChange={v => update({ thermalColdFactor: Number(v) })} />
        </div>
        <div className="callout"><Thermometer size={15} /><span>Thermal model is deliberately preliminary. It is a lumped-node estimate, not a spacecraft thermal qualification analysis.</span></div>
      </Card>
    </div>
    <div className="bottom-bar"><b>Current wet mass: {formatNumber(verification.massKg,2)} kg</b><span>Limit {mission.maxMassKg} kg · {verification.massKg <= mission.maxMassKg ? 'PASS' : 'FAIL'}</span><span>Payload {payload.massKg} kg included.</span></div>
  </div>;
}

function OrbitView({ orbit, issue, updateOrbit, maneuverAltitude, setManeuverAltitude, maneuverInclination, setManeuverInclination, maneuver, applyPreset, selectedPreset }: { orbit: OrbitDesign; issue: string | null; updateOrbit: (p: Partial<OrbitDesign>) => void; maneuverAltitude: number; setManeuverAltitude: (n: number) => void; maneuverInclination: number; setManeuverInclination: (n: number) => void; maneuver: ReturnType<typeof maneuverDeltaV>; applyPreset: (name: string, altitude: number, inclination: number) => void; selectedPreset: string }) {
  const summary = orbitalSummary(orbit);
  const presets = [['LEO Technology Demo',400,51.6],['ISS-class',420,51.6],['Sun-Synchronous Reference',550,97.6],['SAR / SSO Reference',650,98],['Weather / Polar',820,98.7],['GNSS MEO',20200,55],['GEO Communications',35786,0]] as const;
  return <div className="page">
    <PageHeader eyebrow="04 · ORBIT & MANEUVER" title="Make the orbital mechanics visible." text="Edit the classical elements, inspect the state consequences and design a maneuver from one orbit to another." />
    <div className="orbit-layout">
      <Card title="Classical orbital elements" icon={<Orbit size={17} />}>
        <div className="field-grid">
          <Field label="ALTITUDE" value={orbit.altitudeKm} unit="km" type="number" onChange={v => updateOrbit({ altitudeKm: Number(v) })} />
          <Field label="ECCENTRICITY" value={orbit.e} type="number" onChange={v => updateOrbit({ e: Number(v) })} />
          <Field label="INCLINATION" value={orbit.i} unit="deg" type="number" onChange={v => updateOrbit({ i: Number(v) })} />
          <Field label="RAAN" value={orbit.raan} unit="deg" type="number" onChange={v => updateOrbit({ raan: Number(v) })} />
          <Field label="ARGUMENT OF PERIGEE" value={orbit.argp} unit="deg" type="number" onChange={v => updateOrbit({ argp: Number(v) })} />
          <Field label="TRUE ANOMALY" value={orbit.nu} unit="deg" type="number" onChange={v => updateOrbit({ nu: Number(v) })} />
        </div>
        {issue && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{issue}</span></div>}
        <div className="state-card">
          <div><small>PERIGEE</small><b>{formatNumber(summary.rp - EARTH_RADIUS,1)} km</b></div>
          <div><small>APOGEE</small><b>{formatNumber(summary.ra - EARTH_RADIUS,1)} km</b></div>
          <div><small>PERIOD</small><b>{formatNumber(summary.period/60,3)} min</b></div>
          <div><small>VELOCITY</small><b>{formatNumber(summary.speed,4)} km/s</b></div>
          <div><small>ENERGY</small><b>{formatNumber(summary.energy,3)} km²/s²</b></div>
          <div><small>ANGULAR MOMENTUM</small><b>{formatNumber(summary.h,1)} km²/s</b></div>
        </div>
      </Card>
      <Card title="Orbit presets" icon={<Settings2 size={17} />}>
        <div className="preset-list">{presets.map(([name,h,i]) => <button key={name} className={selectedPreset === name ? 'preset selected' : 'preset'} onClick={() => applyPreset(name,h,i)}><span>{name}</span><small>{h} km · {i}°</small></button>)}</div>
      </Card>
    </div>
    <Card title="Reference orbit fidelity" icon={<TriangleAlert size={17} />}>
      <div className="fidelity-table">
        <div><b>SSO reference</b><span>Earth’s bulge (J2) turns the orbit plane, and the Simulation includes that. The orbit stays Sun-synchronous only while the turning matches the Sun, about 0.986° a day. Drag, which would slowly change it, is left out.</span><em>J2 drift</em></div>
        <div><b>Molniya reference</b><span>A 12-hour orbit, given for its name and not as a preset. J2 also moves the lowest point around the orbit, which stops only at an inclination of 63.4° or 116.6°.</span><em>Reference only</em></div>
      </div>
    </Card>
    <Card title="Maneuver designer" icon={<Rocket size={17} />}>
      <div className="maneuver-grid">
        <div><Field label="TARGET ALTITUDE" value={maneuverAltitude} unit="km" type="number" onChange={v => setManeuverAltitude(Number(v))} /><Field label="TARGET INCLINATION" value={maneuverInclination} unit="deg" type="number" onChange={v => setManeuverInclination(Number(v))} /></div>
        <div className="maneuver-result"><small>ESTIMATED MANEUVER ΔV</small><b>{formatNumber(maneuver.totalDvMs,1)} m/s</b><span>Altitude transfer: {formatNumber(maneuver.radialDvMs,1)} m/s</span><span>Plane change: {formatNumber(maneuver.planeChangeDvMs,1)} m/s</span><span>Compare this requirement with available propulsion ΔV.</span></div>
      </div>
      <div className="callout"><Wrench size={15} /><span><b>Vector rule:</b> a burn changes velocity first. The new orbital elements are the consequence of that vector change. This is why the simulation and maneuver tools share one state model.</span></div>
    </Card>
  </div>;
}

function SimulationView({ model, current, seconds, duration, running, setRunning, playback, setPlayback, setSeconds, mission, payload, spacecraft, orbit, footprintAngle, applyPreset, selectedPreset, updateOrbit, go }: { model: any[]; current: any; seconds: number; duration: number; running: boolean; setRunning: (v:boolean)=>void; playback:number; setPlayback:(v:number)=>void; setSeconds:(v:number)=>void; mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign; footprintAngle:number; applyPreset:(name:string, altitude:number, inclination:number)=>void; selectedPreset:string; updateOrbit:(p:Partial<OrbitDesign>)=>void; go:(v:View)=>void }) {
  const orbitMetrics = orbitalSummary(orbit);
  return <div className="page simulation-page">
    <PageHeader eyebrow="05 · SIMULATION" title="Fly your spacecraft in simulation." text="The animation, telemetry and engineering results read from the same propagated state. The orbit turns steadily with Earth’s bulge (J2), as the pass times do. Drag, sunlight pressure, the Sun and Moon, and manoeuvres are left out." />
    <div className="simulation-grid">
      <div className="scene-wrap"><Earth3DScene model={model} current={current} seconds={seconds} name={mission.name} propagator="KEPLER" objectStatus="SIMULATED" missionType={mission.type} missionTarget={mission.target} payloadName={payload.name} payloadMassKg={payload.massKg} payloadPowerW={payload.powerW} spacecraftDryMassKg={spacecraft.dryMassKg} batteryWh={spacecraft.batteryWh} txPowerW={spacecraft.txPowerW} propellantKg={spacecraft.propellantKg} selectedPreset={selectedPreset} onApplyPreset={applyPreset} onUpdateOrbit={updateOrbit} onOpenMissionSetup={() => go('mission')} onOpenOrbitDesign={() => go('orbit')} footprintAngleDeg={footprintAngle} busWidthM={spacecraft.busWidthM} busHeightM={spacecraft.busHeightM} busDepthM={spacecraft.busDepthM} altitudeKm={orbit.altitudeKm} eccentricity={orbit.e} inclinationDeg={orbit.i} raanDeg={orbit.raan} argumentOfPerigeeDeg={orbit.argp} trueAnomalyDeg={orbit.nu} periodMin={orbitMetrics.period / 60} panelAreaM2={spacecraft.panelAreaM2} running={running} setRunning={setRunning} playback={playback} setPlayback={setPlayback} duration={duration} setSeconds={setSeconds} />
      </div>
    </div>
    <div className="earth3d-bottom-panels" data-testid="earth3d-bottom-panels">
      <div id="earth3d-ground-track-panel" className="earth3d-bottom-panel earth3d-ground-track-panel"><GroundTrackMap model={model} current={current} /></div>
      <Card title="Orbit Parameters" icon={<Orbit size={17} />}>
        <div className="earth3d-bottom-metrics">
          <div><small>APOGEE</small><b>{formatNumber(orbitMetrics.ra - EARTH_RADIUS, 1)} km</b></div>
          <div><small>PERIGEE</small><b>{formatNumber(orbitMetrics.rp - EARTH_RADIUS, 1)} km</b></div>
          <div><small>INCLINATION</small><b>{formatNumber(orbit.i, 2)}°</b></div>
          <div><small>ECCENTRICITY</small><b>{formatNumber(orbit.e, 4)}</b></div>
          <div><small>PERIOD</small><b>{formatNumber(orbitMetrics.period / 60, 2)} min</b></div>
          <div><small>SEMI-MAJOR AXIS</small><b>{formatNumber(orbit.a, 1)} km</b></div>
        </div>
        <p className="earth3d-card-note">Average orbital elements at the scenario epoch. Earth’s bulge (J2) then turns the orbit.</p>
      </Card>
      <Card title="Mission Info" icon={<Info size={17} />}>
        <div className="earth3d-mission-info">
          <div className="earth3d-mission-identity"><b>{mission.name}</b><span>{mission.type} · {mission.target}</span></div>
          <div className="earth3d-mission-info-grid">
            <div><small>PAYLOAD</small><b>{payload.name}</b><span>{formatNumber(payload.massKg, 2)} kg · {formatNumber(payload.powerW, 1)} W</span></div>
            <div><small>SPACECRAFT DRY MASS</small><b>{formatNumber(spacecraft.dryMassKg, 2)} kg</b><span>Bus {spacecraft.busWidthM.toFixed(2)} × {spacecraft.busHeightM.toFixed(2)} × {spacecraft.busDepthM.toFixed(2)} m</span></div>
            <div><small>FOOTPRINT / FOV</small><b>{formatNumber(footprintAngle, 3)}°</b><span>Payload FOV {formatNumber(payload.fovDeg, 1)}°</span></div>
            <div><small>STATE PROVENANCE</small><b>SIMULATED · KEPLER + J2</b><span>Two-body orbit turned steadily by Earth’s bulge; Moon and visual bodies are not TLE-tracked objects.</span></div>
          </div>
          <div className="earth3d-mission-info-footer"><span>SCENARIO EPOCH</span><b>{String(current?.time ?? '2026-01-01T00:00:00.000Z').slice(0, 19)} UTC</b><span>ECI → ECEF → WGS84</span></div>
        </div>
      </Card>
    </div>
  </div>;
}

function GroundTrackMap({ model, current }: { model: any[]; current: any }) {
  const [solarEpoch, setSolarEpoch] = useState('simulation');
  const points = useMemo<SubPoint[]>(() => model.map(sample => ({
    lat: Number(sample.lla.lat),
    lon: Number(sample.lla.lon),
    alt: Number(sample.lla.alt),
    epoch: Number(sample.t),
  })), [model]);
  const segments = useMemo(() => generateContinuousGroundTrack(points), [points]);
  const simulationDate = new Date(current?.time || '2026-01-01T00:00:00.000Z');
  const calibrationEpochs: Record<string, string> = {
    vernal: '2026-03-20T14:46:00.000Z',
    summer: '2026-06-21T08:25:00.000Z',
    autumnal: '2026-09-23T00:05:00.000Z',
    winter: '2026-12-21T20:50:00.000Z',
  };
  const solarDate = solarEpoch === 'simulation' ? simulationDate : new Date(calibrationEpochs[solarEpoch]);
  const solar = useMemo(() => solarSubpoint(solarDate), [solarDate.getTime()]);
  const dayNight = useMemo(() => computeDayNightBoundary(solar.lat, solar.lon), [solar.lat, solar.lon]);
  const projectX = (lon: number) => ((lon + 180) / 360) * 1000;
  const projectY = (lat: number) => ((90 - lat) / 180) * 500;
  const currentLat = Number(current?.lla?.lat);
  const currentLon = Number(current?.lla?.lon);
  const hasCurrentPoint = Number.isFinite(currentLat) && Number.isFinite(currentLon);

  return (
    <Card title="2D Ground Track" icon={<Globe2 size={17} />}>
      <div className="ground-track-controls">
        <label htmlFor="solar-epoch">Solar overlay epoch</label>
        <select id="solar-epoch" value={solarEpoch} onChange={event => setSolarEpoch(event.target.value)}>
          <option value="simulation">Simulation epoch</option>
          <option value="vernal">Vernal equinox · 20 Mar 2026</option>
          <option value="summer">Summer solstice · 21 Jun 2026</option>
          <option value="autumnal">Autumnal equinox · 23 Sep 2026</option>
          <option value="winter">Winter solstice · 21 Dec 2026</option>
        </select>
        <span>Sub-solar: {solar.lat.toFixed(2)}° lat · {solar.lon.toFixed(2)}° lon</span>
      </div>
      <div className="ground-track-wrap">
        <svg className="ground-track-svg" viewBox="0 0 1000 500" role="img" aria-label="Equirectangular ground track with day and night shading and antimeridian-split trajectory segments">
          <rect width="1000" height="500" fill="#071019" />
          <Suspense fallback={null}><LandLayer width={1000} height={500} className="ground-track-land" /></Suspense>
          <path d={dayNight.nightShadePath} fill="rgba(15, 23, 42, 0.68)" stroke="none" />
          <g stroke="#a8c0d1" strokeOpacity="0.16" strokeWidth="1">
            {Array.from({ length: 7 }, (_, i) => {
              const x = i * (1000 / 6);
              return <line key={`lon-${i}`} x1={x} y1="0" x2={x} y2="500" />;
            })}
            {Array.from({ length: 7 }, (_, i) => {
              const y = i * (500 / 6);
              return <line key={`lat-${i}`} x1="0" y1={y} x2="1000" y2={y} />;
            })}
          </g>
          <g fill="#b5b1c6" fontSize="17">
            {Array.from({ length: 7 }, (_, i) => {
              const lon = -180 + i * 60;
              const x = i * (1000 / 6);
              const anchor = i === 0 ? 'start' : i === 6 ? 'end' : 'middle';
              return <text key={`lon-label-${i}`} x={x} y="22" textAnchor={anchor}>{lon > 0 ? `+${lon}°` : `${lon}°`}</text>;
            })}
            {[-60, -30, 0, 30, 60].map(lat => <text key={lat} x="8" y={projectY(lat) - 6}>{lat > 0 ? `+${lat}°` : `${lat}°`}</text>)}
          </g>
          <g>
            {dayNight.terminatorSegments.map((segment, index) => {
              const d = segment.map((point, pointIndex) =>
                `${pointIndex === 0 ? 'M' : 'L'} ${projectX(point.lon).toFixed(3)} ${projectY(point.lat).toFixed(3)}`
              ).join(' ');
              return <path key={`terminator-${index}`} d={d} fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4 3" opacity="0.9" vectorEffect="non-scaling-stroke" />;
            })}
            <circle cx={projectX(dayNight.subSolarPoint.lon)} cy={projectY(dayNight.subSolarPoint.lat)} r="5" fill="#fbbf24" stroke="#ffffff" strokeWidth="1.5" />
          </g>
          <g>
            {segments.map((segment, index) => {
              const d = segment.map((point, pointIndex) =>
                `${pointIndex === 0 ? 'M' : 'L'} ${projectX(point.lon).toFixed(3)} ${projectY(point.lat).toFixed(3)}`
              ).join(' ');
              return <path key={index} d={d} fill="none" stroke="#51ddff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
            })}
          </g>
          {hasCurrentPoint && <g>
            <circle cx={projectX(currentLon)} cy={projectY(currentLat)} r="8" fill="#ffbf5a" fillOpacity="0.2" />
            <circle cx={projectX(currentLon)} cy={projectY(currentLat)} r="4" fill="#ffbf5a" stroke="#fff0c9" strokeWidth="1" />
          </g>}
        </svg>
      </div>
      <div className="ground-track-footer">
        <span><i /> SAMPLED TRACK WITH J2 DRIFT</span>
        <span>{points.length} samples · {segments.length} disconnected segment{segments.length === 1 ? '' : 's'}</span>
        <span><b style={{ color: '#f59e0b' }}>Dashed line: solar terminator</b> · Yellow marker: sub-solar point / spacecraft state</span>
        <span>Solar geometry: low-precision analytical model; not operational ephemeris</span>
      </div>
    </Card>
  );
}

function AnalysisView({ mission, orbit, geometry, power, thermal, comms, adcs, pointingAccuracyDeg, propulsion }: { mission: Mission; orbit: OrbitDesign; geometry: ReturnType<typeof missionGeometry>; power: ReturnType<typeof powerAnalysis>; thermal: ReturnType<typeof thermalAnalysis>; comms: ReturnType<typeof communicationsAnalysis>; adcs: ReturnType<typeof adcsAnalysis>; pointingAccuracyDeg: number; propulsion: ReturnType<typeof propulsionAnalysis> }) {
  const modules = [
    { title: 'Mission geometry', icon: <Target size={17} />, status: geometry.passesWithinRequirement, metrics: [['Footprint radius', `${formatNumber(geometry.footprintRadiusKm,1)} km`],['48 h revisit', Number.isFinite(geometry.revisitDays) ? `${formatNumber(geometry.revisitDays,2)} d` : 'N/A'],['Passes in 48 h', String(geometry.accessCount)]], note: REVISIT_NOTES[geometry.revisitStatus] },
    { title: 'ADCS', icon: <Activity size={17} />, status: adcs.pointingPass, metrics: [['Required torque', `${formatNumber(adcs.requiredTorqueNm,5)} Nm`],['Actuator margin', `${formatNumber(adcs.actuatorMarginNm,5)} Nm`],['Pointing error / limit', `${formatNumber(pointingAccuracyDeg,3)}° / ${formatNumber(adcs.requiredPointingDeg,3)}°`],['Pointing error on the ground', `${formatNumber(adcs.pointingGroundErrorM / 1000,2)} km`],['Steadiness needed', `${formatNumber(adcs.steadinessDegPerS,2)}°/s`]], note: 'The aim may be off by a tenth of the field of view. For sharp images the camera must also drift slower than the steadiness shown, which is not checked.' },
    { title: 'Propulsion', icon: <Rocket size={17} />, status: propulsion.deltaVms > 0, metrics: [['Available ΔV', `${formatNumber(propulsion.deltaVms,1)} m/s`],['Burn time at full thrust', `${formatNumber(propulsion.burnTimeS,1)} s`],['Wet mass', `${formatNumber(propulsion.wetMassKg,2)} kg`]], note: 'Tsiolkovsky rocket equation with constant Isp.' },
    { title: 'Power', icon: <Zap size={17} />, status: power.pass, metrics: [['Generation', `${formatNumber(power.generationW,1)} W`],['Average load', `${formatNumber(power.averageLoadW,1)} W`],['Battery reserve', `${formatNumber(power.batteryEndWh,1)} Wh`]], note: 'Preliminary energy model with battery efficiency, DoD and EOL solar degradation.' },
    { title: 'Thermal', icon: <Thermometer size={17} />, status: thermal.pass, metrics: [['Nominal temp', `${formatNumber(thermal.temperatureC,1)} °C`],['Hot / cold', `${formatNumber(thermal.hotTemperatureC,1)} / ${formatNumber(thermal.coldTemperatureC,1)} °C`],['Hot margin', `${formatNumber(thermal.hotMarginC,1)} °C`]], note: 'Lumped-node radiative equilibrium with explicit hot/cold cases.' },
    { title: 'Communications', icon: <Radio size={17} />, status: comms.pass, metrics: [['Link margin', `${formatNumber(comms.marginDb,1)} dB`],['Daily capacity', `${formatNumber(comms.capacityGb,2)} GB`],['Data margin', `${formatNumber(comms.dataMarginGbPerDay,2)} GB/day`]], note: `Preliminary link budget at the lowest usable elevation, with ${formatNumber(comms.contactMinutesPerDay,1)} min of contact a day with ${comms.groundStation}.` },
  ];
  return <div className="page">
    <PageHeader eyebrow="06 · ENGINEERING ANALYSIS" title="See where the spacecraft succeeds or fails." text="Every module consumes the mission, payload, spacecraft and orbit model. The models are labelled so students know what the numbers mean." />
    <div className="analysis-banner"><div><b>CONNECTED ENGINEERING MODEL</b><span>Changing one design variable recalculates the dependent modules.</span></div><div><strong style={geometry.passesWithinRequirement ? undefined : { color: 'var(--red)' }}>{geometry.passesWithinRequirement ? 'MISSION GEOMETRY PASS' : 'MISSION GEOMETRY FAIL'}</strong><small>Target: {mission.target} · {orbit.altitudeKm} km</small></div></div>
    <div className="analysis-grid">{modules.map(module => <div className="analysis-card" key={module.title}><div className="analysis-card-head"><span>{module.icon}</span><b role="heading" aria-level={2}>{module.title}</b><em className={module.status ? 'status pass' : 'status fail'}>{module.status ? 'PASS' : 'FAIL'}</em></div>{module.metrics.map(([k,v]) => <div data-context-label={k} className="analysis-metric" key={k}><span className="result-label">{k}<HelpTip label={k} /></span><b>{v}</b></div>)}<p>{module.note}</p></div>)}</div>
    <div className="coupling-card"><div className="panel-title"><RefreshCw size={16} /> DESIGN CHANGE → CONSEQUENCES</div><div className="coupling-flow" tabIndex={0} role="region" aria-label="How altitude affects the design"><span>Altitude {orbit.altitudeKm} km</span><ArrowRight size={15}/><span>Period {formatNumber(2*Math.PI*Math.sqrt(orbit.a**3/398600.4418)/60,2)} min</span><ArrowRight size={15}/><span>Footprint {formatNumber(geometry.footprintRadiusKm,1)} km</span><ArrowRight size={15}/><span>Revisit {formatNumber(geometry.revisitDays,2)} d</span></div></div>
  </div>;
}

function VerificationView({ verification }: { verification: ReturnType<typeof systemVerification> }) {
  return <div className="page">
    <PageHeader eyebrow="07 · VERIFICATION" title="Prove the design meets the requirements." text="A result is useful only when the requirement, calculated value, limit and model are visible together." />
    <div className="verification-summary"><div><small>PASS</small><b>{verification.passCount}</b></div><div><small>FAIL</small><b>{verification.failCount}</b></div><div><small>TOTAL</small><b>{verification.checks.length}</b></div><div className="verification-note"><TriangleAlert size={17}/><span>Each failure is a design problem to investigate.</span></div></div>
    <VerificationTable checks={verification.checks} />
  </div>;
}

function VerificationTable({ checks }: { checks: ReturnType<typeof systemVerification>['checks'] }) {
  return <div className="verification-table">{checks.map(check => <div className="verification-row" key={check.id}><div><small>{check.id}</small><b className="result-label">{check.name}<HelpTip label={check.name} /></b></div><span>{formatNumber(check.value,3)} {check.unit}</span><span>Limit {formatNumber(check.limit,3)} {check.unit}</span><strong className={check.pass ? 'pass-text' : 'fail-text'}>{check.pass ? 'PASS' : 'FAIL'}</strong></div>)}</div>;
}

function ReportView({ mission, payload, spacecraft, orbit, summary, geometry, verification, inputs, link, onExport, onPrint }: { mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign; summary: ReturnType<typeof orbitalSummary>; geometry: ReturnType<typeof missionGeometry>; verification: ReturnType<typeof systemVerification>; inputs: [string, string][]; link: string | null; onExport: () => void; onPrint: () => void }) {
  return <div className="page">
    <PageHeader eyebrow="08 · DESIGN REPORT" title="A traceable preliminary spacecraft design." text="The report preserves inputs, assumptions, model fidelity, derived results and verification outcomes." action={<div className="report-actions"><button className="primary" onClick={onPrint}><Printer size={15}/> Print or save as PDF</button><button onClick={onExport}><Download size={15}/> Export report</button></div>} />
    <div className="report-hero"><div><small>MISSION</small><h2>{mission.name}</h2><p>{mission.type} · {mission.target}</p></div><div><small>VERIFICATION</small><b>{verification.passCount}/{verification.checks.length}</b><span>requirements passing</span></div></div>
    <div className="report-grid">
      <Card title="Mission & payload" icon={<Target size={16}/>}><ReportRow k="Revisit requirement" v={`≤ ${mission.revisitDays} days`}/><ReportRow k="Lifetime" v={`${mission.lifetimeYears} years`}/><ReportRow k="Payload" v={payload.name}/><ReportRow k="Payload mass" v={`${payload.massKg} kg`}/><ReportRow k="Resolution requirement" v={`${payload.resolutionM} m`}/><ReportRow k="Estimated nadir GSD" v={`${formatNumber(verification.performance.gsdM,2)} m`}/></Card>
      <Card title="Orbit" icon={<Orbit size={16}/>}><ReportRow k="Altitude" v={`${orbit.altitudeKm} km`}/><ReportRow k="Inclination" v={`${orbit.i}°`}/><ReportRow k="Period" v={`${formatNumber(summary.period/60,3)} min`}/><ReportRow k="Perigee" v={`${formatNumber(summary.rp-EARTH_RADIUS,1)} km`}/><ReportRow k="Apogee" v={`${formatNumber(summary.ra-EARTH_RADIUS,1)} km`}/></Card>
      <Card title="Mission geometry" icon={<Target size={16}/>}><ReportRow k="Footprint radius" v={`${formatNumber(geometry.footprintRadiusKm,1)} km`}/><ReportRow k="48 h revisit estimate" v={`${formatNumber(geometry.revisitDays,2)} days`}/><ReportRow k="FOV" v={`${payload.fovDeg}°`}/></Card>
      <Card title="Spacecraft" icon={<Satellite size={16}/>}><ReportRow k="Wet mass" v={`${formatNumber(verification.massKg,2)} kg`}/><ReportRow k="Usable battery" v={`${formatNumber(verification.power.usableBatteryWh,1)} Wh`}/><ReportRow k="Propellant" v={`${spacecraft.propellantKg} kg`}/><ReportRow k="Downlink" v={`${spacecraft.downlinkMbps} Mbps`}/><ReportRow k="Data margin" v={`${formatNumber(verification.comms.dataMarginGbPerDay,2)} GB/day`}/></Card>
    </div>
    <div className="report-section"><Card title="Requirement checks" icon={<Check size={16}/>}><VerificationTable checks={verification.checks} /></Card></div>
    <div className="report-section"><Card title="All inputs" icon={<Settings2 size={16}/>}><div className="report-inputs">{inputs.map(([k, v]) => <ReportRow key={k} k={k} v={v} />)}</div></Card></div>
    {link && <p className="print-only"><a href={link}>Open this mission in Aryaksha</a>. Printed {new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}.</p>}
    <div className="prototype-banner"><b>FUNCTIONAL PROTOTYPE</b><span>Educational preliminary mission-design software. Not flight-certified engineering software.</span></div><div className="report-disclaimer"><b>MODEL FIDELITY & ASSUMPTIONS</b><p>Keplerian propagation omits J2, drag, SRP and third-body gravity. Geometry is sampled over 48 h. Power, thermal, communications, ADCS and optical GSD are preliminary engineering models. Verification is requirement screening under declared assumptions, not flight certification.</p></div>
  </div>;
}

function InstructionsView(){
  const [query,setQuery]=useState('');
  const glossary=getGlossaryEntries();
  const filtered=glossary.filter(e=>[e.term,e.acronym||'',e.definition,e.calculation||'',e.why||''].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  return <div className="page">
    <PageHeader eyebrow="09 · LEARNING SYSTEM" title="How Aryaksha works." text="The operating manual and engineering dictionary. Read this before changing parameters."/>
    <div className="instruction-grid">
      <Card title="What this software is" icon={<BookOpen size={17}/>}>
        <div className="prototype-banner"><b>FUNCTIONAL PROTOTYPE</b><span>Results support learning, concept studies and trade analysis. They are not flight-certified.</span></div>
        <div className="instruction-copy"><p><b>Aryaksha is a functional prototype for preliminary spacecraft mission design.</b> It connects mission requirements, payload characteristics, spacecraft budgets, orbital mechanics, simulation, subsystem analysis and verification through one shared spacecraft model.</p><p>When you change an input, dependent engineering quantities are recalculated. The purpose is to teach why a design works, where it fails and which trade-offs caused the result.</p></div>
      </Card>
      <Card title="The one mathematical source of truth" icon={<Cpu size={17}/>}><Flow items={['Mission requirements','Payload + spacecraft inputs','Orbit state','Physics calculations','Simulation state','Subsystem analyses','Verification + report']}/><div className="callout"><Info size={15}/><span><b>Traceability rule:</b> animation, telemetry and engineering views consume the same underlying model state.</span></div></Card>
    </div>
    <Card title="Student workflow - use the laboratory in this order" icon={<ArrowRight size={17}/>}><div className="instruction-steps">{[
      ['01','Mission','Define objective, target, revisit, lifetime, elevation and mass constraints.'],
      ['02','Payload','Enter mass, power, data rate, FOV, ground resolution and duty cycle.'],
      ['03','Spacecraft','Configure preliminary mass, power, battery, communications, propulsion, ADCS and thermal parameters.'],
      ['04','Orbit & Maneuver','Edit classical orbital elements and compare target-orbit ΔV with available propulsion.'],
      ['05','Simulation','Run the propagated state and inspect altitude, position, velocity and WGS84 coordinates.'],
      ['06','Engineering Analysis','Inspect mission geometry, ADCS, propulsion, power, thermal and communications consequences.'],
      ['07','Verification','Read each requirement beside its calculated value and limit. Investigate every FAIL.'],
      ['08','Design Report','Print, save as PDF or export the inputs, key results, verification status and model-fidelity assumptions. Use Saved Missions to keep the design or share it by link.']
    ].map(([n,t,b])=><div className="instruction-step" key={n}><b>{n}</b><div><strong>{t}</strong><span>{b}</span></div></div>)}</div></Card>
    <div className="instruction-grid">
      <Card title="Where the calculations happen" icon={<Layers3 size={17}/>}><div className="architecture-list">
        <div><b>Orbit engine</b><span>Propagates the orbit with the steady turning from Earth’s bulge (J2) and derives period, velocity, energy and angular momentum.</span></div>
        <div><b>Coordinate chain</b><span>Transforms ECI to Earth-fixed coordinates and then to WGS84 latitude, longitude and altitude.</span></div>
        <div><b>Mission geometry</b><span>Uses propagated ground position, target coordinates and payload FOV for footprint and sampled access/revisit.</span></div>
        <div><b>Subsystem models</b><span>Use shared mission, payload, spacecraft and orbit inputs for preliminary ADCS, propulsion, power, thermal and communications results.</span></div>
        <div><b>Verification layer</b><span>Compares modeled values with explicit requirements and reports PASS/FAIL without hiding failures.</span></div>
      </div></Card>
      <Card title="Model fidelity: what the numbers claim" icon={<TriangleAlert size={17}/>}><div className="fidelity-table">
        <div><b>Orbit</b><span>Two-body orbit turned steadily by Earth’s bulge (J2), the same in Simulation and pass times. No drag, sunlight pressure, Sun or Moon.</span><em>Baseline</em></div>
        <div><b>Geometry</b><span>Passes and contacts from the target and FOV footprint, on the same orbit as the Simulation.</span><em>Preliminary</em></div>
        <div><b>Propulsion</b><span>Ideal Tsiolkovsky ΔV with constant Isp/thrust assumptions.</span><em>Preliminary</em></div>
        <div><b>ADCS</b><span>Simplified inertia, pointing and settling-time torque estimate.</span><em>Preliminary</em></div>
        <div><b>Power</b><span>First-order solar generation and eclipse energy balance.</span><em>Preliminary</em></div>
        <div><b>Thermal</b><span>Lumped-node radiative equilibrium estimate.</span><em>Preliminary</em></div>
        <div><b>Communications</b><span>Free-space link budget with scalar gains and assumed range.</span><em>Preliminary</em></div>
      </div></Card>
    </div>
    <Card title={`Engineering dictionary · ${filtered.length} terms`} icon={<Search size={17}/>}><div className="glossary-search"><Search size={15}/><input aria-label="Search engineering definitions" placeholder="Search acronym, keyword or calculation…" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="glossary-grid">{filtered.map(e=><GlossaryRow key={e.term} entry={e}/>)}</div></Card>
  </div>;
}
function GlossaryRow({entry}:{entry:GlossaryEntry}){return <div className="glossary-row"><div className="glossary-term"><b>{entry.term}</b>{entry.acronym&&<small>{entry.acronym}</small>}</div><p>{entry.definition}</p>{entry.calculation&&<div><small>CALCULATION</small><span>{entry.calculation}</span></div>}{entry.why&&<div><small>WHY IT MATTERS</small><span>{entry.why}</span></div>}<div className="glossary-meta"><span>{entry.units||'N/A'}</span><span>{entry.fidelity||'Engineering definition'}</span></div></div>}
function HelpTip({ label }: { label: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const touched = useRef(false);
  const id = useId();
  // iPhone Safari does not focus a tapped button, so opening cannot rely on focus or hover alone.
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  const entry = getGlossaryEntry(label);
  if (!entry) return null;
  return <span ref={root} className={open ? 'help-tip is-open' : 'help-tip'} onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true); }} onPointerLeave={event => { if (event.pointerType === 'mouse') setOpen(false); }}>
    <button type="button" aria-label={`Explain ${entry.term}`} aria-expanded={open} aria-describedby={id}
      onPointerDown={event => { touched.current = event.pointerType !== 'mouse'; }}
      onClick={() => setOpen(current => touched.current ? !current : true)}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setOpen(true); }} onBlur={() => setOpen(false)}><CircleHelp size={14} /></button>
    <span className="help-popover" id={id}><strong>{entry.term}{entry.acronym ? ` · ${entry.acronym}` : ''}</strong><span>{entry.definition}</span>{entry.calculation && <small>{entry.calculation}</small>}</span>
  </span>;
}

function ContextCoach({ view }: { view: View }) {
  const [expanded, setExpanded] = useState(false);
  const [manual, setManual] = useState<GlossaryEntry | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [pointed, setPointed] = useState<HTMLElement | null>(null);
  const active = manual || contextEntry(label, view);

  useEffect(() => {
    setManual(null);
    setLabel(null);
    setPointed(null);
  }, [view]);

  // The last item pointed at stays selected, so the reader can move to the
  // coach without losing the definition. The coach itself never moves.
  useEffect(() => {
    const pointAt = (node: EventTarget | null) => {
      if (!(node instanceof Element) || node.closest('.context-coach')) return;
      const source = node.closest<HTMLElement>('[data-context-label]');
      setPointed(source);
      if (!source?.dataset.contextLabel) return;
      setManual(null);
      setLabel(source.dataset.contextLabel);
    };
    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') pointAt(event.target);
    };
    const onFocus = (event: FocusEvent) => pointAt(event.target);

    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('focusin', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!expanded || !pointed) return;
    pointed.classList.add('coach-pointed');
    return () => pointed.classList.remove('coach-pointed');
  }, [expanded, pointed]);

  return (
    <aside className={expanded ? 'context-coach is-open' : 'context-coach'} aria-label="On-board tutor">
      <button
        className="coach-head"
        type="button"
        aria-expanded={expanded}
        aria-controls="context-coach-body"
        aria-label={expanded ? 'Close Context Coach' : 'Open Context Coach'}
        onClick={() => setExpanded(value => !value)}
      >
        <span className="coach-heading">
          <span className="coach-kicker">Context Coach</span>
          <strong>{active.term}</strong>
        </span>
        <span className="coach-toggle" aria-hidden="true">{expanded ? '−' : '+'}</span>
      </button>
      {expanded && <div className="coach-body" id="context-coach-body">
        <div className="coach-location">
          <span className="coach-dot" />
          <span>{nav.find(item => item.id === view)?.label || 'Aryaksha'}</span>
          {label && !manual && <small>POINTING AT: {label}</small>}
        </div>
        <div className="coach-title">
          <b>{active.term}</b>
          {active.acronym && <span>{active.acronym}</span>}
        </div>
        <p>{active.definition}</p>
        {active.calculation && <div className="coach-section"><small>HOW IT WORKS</small><span>{active.calculation}</span></div>}
        {active.why && <div className="coach-section"><small>WHY IT MATTERS</small><span>{active.why}</span></div>}
        <div className="coach-meta">
          <span>{active.units || 'N/A'}</span>
          <span>{active.fidelity || 'Engineering guidance'}</span>
        </div>
        <div className="coach-actions">
          <button type="button" onClick={() => setManual(contextEntry('Model Fidelity', view))}>Model assumptions</button>
          <button type="button" onClick={() => setManual(contextEntry('State Vector', view))}>Source of truth</button>
        </div>
      </div>}
    </aside>
  );
}

const coachLabelAliases: Record<string, string> = {
  'Mission requirements': 'Mission definition',
  'Mission name': 'Mission definition',
  'Mission type': 'Mission definition',
  'Target / Region': 'Target region',
  'Mission lifetime': 'Mission lifetime',
  'Min elevation': 'Minimum Elevation',
  'Max mass': 'Mass constraint',
  'Launch site': 'Launch site',
  'Payload definition': 'Payload definition',
  'Payload name': 'Payload definition',
  'Mass': 'Payload mass',
  'Power': 'Payload power',
  'Data rate': 'OBDH',
  'Field of View': 'FOV',
  'Ground Resolution': 'Ground Resolution',
  'Duty Cycle': 'Payload duty cycle',
  'Focal Length': 'Focal length',
  'Detector Pitch': 'Detector pitch',
  'Average data generation': 'OBDH',
  'Data generated / day': 'OBDH',
  'Computed footprint': 'Footprint',
  'Pointing relevance': 'Pointing Accuracy',
  'Spacecraft configuration': 'Spacecraft configuration',
  'Dry Mass': 'Dry Mass',
  'Solar Panel Area': 'Power Budget',
  'Solar Efficiency': 'Power Budget',
  'Battery': 'Battery State',
  'Base Power': 'EPS',
  'Data Storage': 'OBDH',
  'TX Power': 'Communications Link Budget',
  'Frequency': 'Communications Link Budget',
  'Bandwidth': 'Bandwidth',
  'Downlink Rate': 'Communications Link Budget',
  'TX Gain': 'Gain',
  'RX Gain': 'Gain',
  'Propulsion configuration': 'Propulsion',
  'Thrust': 'Thrust',
  'ISP': 'Isp',
  'Propellant': 'Propellant',
  'Pointing Accuracy': 'Pointing Accuracy',
  'Settling Time': 'Settling Time',
  'Inertia X': 'Moment of Inertia',
  'Inertia Y': 'Moment of Inertia',
  'Inertia Z': 'Moment of Inertia',
  'Thermal configuration': 'Thermal configuration',
  'Thermal Area': 'Thermal Balance',
  'Absorptivity': 'Absorptivity',
  'Emissivity': 'Emissivity',
  'Battery Efficiency': 'Battery State',
  'Battery DoD': 'Battery State',
  'Solar EOL Degradation': 'Power Budget',
  'Thermal Hot Factor': 'Thermal Balance',
  'Thermal Cold Factor': 'Thermal Balance',
  'Orbit definition': 'Orbit & maneuver design',
  'Altitude': 'Altitude',
  'Eccentricity': 'Eccentricity',
  'Inclination': 'Inclination',
  'RAAN': 'RAAN',
  'Argument of Perigee': 'Argument of Perigee',
  'True Anomaly': 'True Anomaly',
  'Target Altitude': 'Altitude',
  'Target Inclination': 'Inclination',
  'Estimated Maneuver ΔV': 'ΔV',
  'Plane Change': 'Plane Change',
  'Available ΔV': 'ΔV',
  'Burn time at full thrust': 'Burn time',
  'Time': 'Epoch',
  'Latitude': 'WGS84',
  'Longitude': 'WGS84',
  'Speed': 'Orbital Velocity',
  'ECI X': 'ECI',
  'ECI Y': 'ECI',
  'ECI Z': 'ECI',
  'VX / VY / VZ': 'State Vector',
  'Required torque': 'ADCS',
  'Actuator margin': 'ADCS',
  'Pointing margin': 'Pointing Accuracy',
  'Generation': 'Power Budget',
  'Average load': 'EPS',
  'Battery reserve': 'Battery State',
  'Eclipse': 'Eclipse',
  'Nominal temp': 'Thermal Balance',
  'Hot / cold': 'Thermal Balance',
  'Hot margin': 'Thermal Balance',
  'Link margin': 'Link Margin',
  'Daily capacity': 'Communications Link Budget',
  'Data margin': 'OBDH',
  'Model Fidelity': 'Model Fidelity',
  'State Vector': 'State Vector'
};

function contextEntry(label: string | null, view: View): GlossaryEntry {
  if (label) {
    const direct = getGlossaryEntry(label);
    if (direct) return direct;
    const mapped = coachLabelAliases[label];
    if (mapped) {
      const mappedEntry = getGlossaryEntry(mapped);
      if (mappedEntry) return mappedEntry;
    }
  }

  // Menu items name another workspace, so explain that one, not the open one.
  const page = nav.find(item => item.label === label) || nav.find(item => item.id === view);
  const pageMap: Record<string, GlossaryEntry> = {
    Mission: { term: 'Mission definition', definition: 'Defines what the spacecraft must accomplish. These requirements drive payload, orbit and spacecraft trades.', calculation: 'Mission requirements are inputs to the coupled geometry, resource and verification models.', why: 'Requirements establish what the spacecraft must achieve before an orbit or subsystem is selected.', fidelity: 'System-level requirements model.' },
    Payload: { term: 'Payload definition', definition: 'Defines the instrument that produces the mission data, including mass, power, data generation and optical parameters.', calculation: 'Payload parameters feed GSD, footprint, data generation, power demand and ADCS pointing checks.', why: 'The payload is the source of mission value and drives several spacecraft resources.', fidelity: 'Preliminary payload model.' },
    Spacecraft: { term: 'Spacecraft configuration', definition: 'Defines the vehicle mass, power, propulsion, attitude, thermal and communications assumptions used by the analysis.', calculation: 'Subsystem parameters are consumed by the shared engineering model and verification checks.', why: 'Spacecraft resources determine whether the mission can actually support its payload and orbit.', fidelity: 'Preliminary subsystem model.' },
    'Orbit & Maneuver': { term: 'Orbit & maneuver design', definition: 'Defines the orbital state and estimates the idealized velocity change required for a target orbit.', calculation: 'Orbital elements define the propagated state; maneuver estimates use two-body transfer and plane-change equations.', why: 'Orbit affects period, coverage, access, lighting and downstream subsystem constraints.', fidelity: 'Two-body propagation with J2 drift + analytical maneuver estimate.' },
    'Design Search': { term: 'Design search', definition: 'Tries many combinations of orbit, camera, battery, solar panels and radio, and keeps the ones that pass the most checks.', calculation: 'Each combination runs through the same checks as Verification. Ties go to designs whose passes hold for 60 days and whose propellant lasts.', why: 'Improving one part of a spacecraft usually costs another. Comparing many designs shows those trades early.', fidelity: 'A set list of options per input, with round estimates for added mass; the best possible design may lie between them.' },
    Simulation: { term: 'Simulation workspace', definition: 'Propagates the spacecraft state through time and exposes that same state to the globe and telemetry.', calculation: 'The propagator produces position and velocity, then converts the state to Earth-fixed geographic coordinates.', why: 'The visualization and telemetry should always represent the same mathematical state.', fidelity: 'Two-body model with the steady turning from Earth’s bulge (J2); drag and other forces are not included.' },
    'Satellite Tracking': { term: 'Satellite tracking', definition: 'Tracks catalogue objects and predicts when they are visible from a ground station.', calculation: 'Two-line element sets are propagated with SGP4, then converted to azimuth, elevation and range.', why: 'Pass times and look angles determine when a station can observe or contact a satellite.', fidelity: 'Accuracy depends on the age and quality of the element set.' },
    'Mission Analysis': { term: 'Orbital mission analysis', definition: 'Computes orbital metrics and a timestamped state vector through the hosted Orekit service.', calculation: 'Orekit numerically propagates the orbit under Newtonian central gravity.', why: 'An independent engine gives a check on the in-browser orbit model.', fidelity: 'Two-body only; no J2, drag, solar radiation pressure or third-body forces.' },
    'Operations & Resources': { term: 'Mission operations and resources', definition: 'Schedules images and ground contacts, and follows battery, recorder and propellant through the plan.', calculation: 'Passes, contacts and eclipses are found on the propagated orbit. Battery and recorder are then integrated between events.', why: 'A design can pass on daily averages and still run out of battery, storage or contact time on a given day.', fidelity: 'Orbit with the steady turning from Earth’s bulge, cylindrical shadow and constant loads; not flight planning software.' },
    'Telemetry Intelligence': { term: 'Telemetry intelligence', definition: 'Checks a telemetry CSV for timing problems, missing data and unusual values.', calculation: 'Timestamps, cadence and missing fractions are validated, then each channel is screened for anomalies.', why: 'Data quality must be understood before telemetry is used to judge spacecraft health.', fidelity: 'Local screening; not calibrated fault diagnosis.' },
    'Fault Diagnosis': { term: 'Fault detection and isolation', acronym: 'FDI', definition: 'Finds which part of a spacecraft has failed by checking relations between its telemetry channels.', calculation: 'Each relation is learned from a healthy period. Faults are matched to the set of relations that break afterwards.', why: 'One fault can disturb many readings. Isolation separates the cause from its side effects, and a failed part from a failed sensor.', fidelity: 'Educational fault library; not validated on flight data.' },
    'Advanced Orbital Dynamics': { term: 'Advanced orbital dynamics', definition: 'Propagates a state with selectable perturbation forces and compares it with a two-body reference.', calculation: 'A client-side RK4 step-doubling integrator applies the selected force models.', why: 'The difference shows how much each perturbation changes the orbit.', fidelity: 'Educational model; Sun and Moon vectors are illustrative fixed inputs.' },
    'Fleet & Constellation': { term: 'Fleet and constellation', definition: 'Several satellites arranged to serve places that one satellite cannot serve often enough.', calculation: 'A Walker pattern written T/P/F shares T satellites between P planes; F sets how far each plane is shifted from the last. Coverage counts the satellites in view of each place over time.', why: 'The number and arrangement of satellites set the longest wait for service, and how much one failure hurts.', units: 'satellites, hours', fidelity: 'Circular orbits with secular J2 drift; real fleets and close passes from public orbital elements, for study only.' },
    'Orbit Determination': { term: 'Orbit determination', definition: 'Estimates a satellite’s position and velocity, with their uncertainty, from range, angle and range-rate tracking.', calculation: 'Three position fixes give a first orbit. Weighted least squares then fits every observation, and an extended Kalman filter repeats the work one observation at a time.', why: 'Every prediction, manoeuvre and pass plan depends on knowing where the satellite is and how sure you are.', fidelity: 'Central gravity, J2 and simple drag; no light-time, refraction or station-bias corrections.' },
    'Engineering Analysis': { term: 'Engineering analysis', definition: 'Evaluates mission geometry and coupled subsystem budgets from the current design inputs.', calculation: 'ADCS, power, thermal, communications, propulsion and payload checks consume shared model inputs.', why: 'A coupled model shows how one design choice affects the other subsystems.', fidelity: 'Mixed analytical and preliminary subsystem models.' },
    Verification: { term: 'Verification', acronym: 'V&V', definition: 'Compares calculated quantities against explicit requirements or engineering limits.', calculation: 'Each check applies a declared pass/fail inequality to a calculated value.', why: 'Verification makes the design decision traceable and exposes failures that need investigation.', fidelity: 'Preliminary requirement screening.' },
    'Result Confidence': { term: 'Result confidence', definition: 'The range a result is likely to fall in, and the chance of passing a check, when the inputs are not known exactly.', calculation: 'The mission is calculated many times. Each time, every input is drawn at random from its own spread. This is called a Monte Carlo study.', why: 'A design that only just passes can fail once its real mass, power or orbit is known.', fidelity: 'Covers uncertainty in the inputs only, not errors in the models.' },
    'Saved Missions': { term: 'Saved missions', definition: 'Keeps designs in this browser and turns a design into a link that anyone can open.', calculation: 'The link carries every input. Results are calculated again when it is opened, so they always match the current models.', why: 'A design that can be reopened and passed on can be reviewed, compared and improved.', fidelity: 'Stored on this device only; there is no account or online copy.' },
    'Design Report': { term: 'Design report', definition: 'Packages the current requirements, inputs, derived results, assumptions and verification status.', calculation: 'Report values are read from the same shared model used by simulation and analysis.', why: 'Traceability makes a design study reproducible and reviewable.', fidelity: 'Study/report output; not flight certification.' },
    'Instructions & Glossary': { term: 'On-board tutor & glossary', definition: 'Explains engineering terms, calculations, workflow and model limitations used throughout Aryaksha.', calculation: 'The Coach resolves the UI item under the cursor or keyboard focus to a canonical engineering definition.', why: 'The lab teaches the reasoning behind each result.', fidelity: 'Educational guidance layer.' },
    'Calculator & Reference': { term: 'Engineering calculator & reference', definition: 'Provides local calculations and reference material for independently checking engineering quantities.', calculation: 'Calculator outputs are independent checks; the simulation state remains the source of truth for propagated spacecraft state.', why: 'Independent reproduction is a core engineering practice.', fidelity: 'Educational reference tool.' }
  };
  return (page && (pageMap[page.label] || getGlossaryEntry(page.label))) || {
    term: label || 'Aryaksha',
    definition: 'This item is part of the current mission-design workflow. Move over a labeled engineering field or result to see its canonical definition and calculation basis.',
    calculation: 'The Coach uses the same engineering glossary and shared model used by the application.',
    why: 'Context is provided so the displayed result can be interpreted before making a design decision.',
    fidelity: 'Educational guidance layer.'
  };
}
function ToolsView() {
  return <div className="page"><PageHeader eyebrow="10 · TOOLS" title="Engineering tools without leaving the lab." text="Use the calculator to reproduce a number from the simulation. This is intentionally local and API-free." /><div className="tools-grid"><ScientificCalculator /><Card title="Reference model chain" icon={<Cpu size={17}/>}><Flow items={['Requirements','Inputs','Physics model','State vector','Derived quantities','Verification']} /><div className="reference-list"><p><b>Keplerian:</b> transparent two-body propagation.</p><p><b>SGP4:</b> available in the preserved tracking engine for TLE-based satellite analysis.</p><p><b>Coordinates:</b> ECI → ECEF → WGS84 latitude/longitude/altitude.</p><p><b>Traceability:</b> animation and result sheets should read from the same propagated state.</p></div></Card></div></div>;
}

function Card({ title, icon, children }: { title:string; icon:React.ReactNode; children:React.ReactNode }) { return <section data-context-label={title} className="card"><div className="card-head"><span>{icon}</span><b role="heading" aria-level={2}>{title}</b></div>{children}</section>; }
function fieldControlId(label:string) { return `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`; }
function Field({ label, value, unit, type='text', onChange }: { label:string; value:string|number; unit?:string; type?:string; onChange:(v:string)=>void }) {
  const id = fieldControlId(label);
  return <div data-context-label={label} className="field"><span><label htmlFor={id}><span className="field-label">{label}</span></label><em>{unit || ''}</em><HelpTip label={label} /></span>{type === 'number' ? <NumberInput id={id} aria-label={label} value={Number(value)} onValue={onChange} /> : <input id={id} aria-label={label} type={type} value={value} onChange={e=>onChange(e.target.value)} />}</div>;
}
function SelectField({ label, value, options, onChange }: { label:string; value:string; options:string[]; onChange:(v:string)=>void }) {
  const id = fieldControlId(label);
  return <div data-context-label={label} className="field"><span><label htmlFor={id}><span className="field-label">{label}</span></label><HelpTip label={label} /></span><select id={id} aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(x=><option key={x}>{x}</option>)}</select></div>;
}
function Stat({ label, value }: { label:string; value:string }) { return <div data-context-label={label} className="stat-row"><span className="result-label">{label}<HelpTip label={label} /></span><b>{value}</b></div>; }
function Flow({ items }: { items:string[] }) { return <div data-context-label={items.join(' → ')} className="flow">{items.map((item,i)=><div key={item}><span>{String(i+1).padStart(2,'0')}</span><b>{item}</b>{i<items.length-1&&<ArrowRight size={13}/>}</div>)}</div>; }
function ReportRow({ k, v }: { k:string; v:string }) { return <div data-context-label={k} className="report-row"><span className="result-label">{k}<HelpTip label={k} /></span><b>{v}</b></div>; }

export default App;
