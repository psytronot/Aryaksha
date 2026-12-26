import { useEffect, useRef, useState } from 'react';
import { Globe2, Link2, Orbit, Play, Search, ShieldAlert, SlidersHorizontal, Target, TriangleAlert } from 'lucide-react';
import { targetCoordinates, type Mission, type OrbitDesign, type Payload } from '../engineering';
import { generateContinuousGroundTrack } from '../tracking';
import { Constellation, coverageStepS, coverageStudy, runInSlices, sensorError, type CoverageResult, type GroundPoint, type Sensor, GRID_LAT_STEP, GRID_LON_STEP } from './coverage';
import { ButtonProgress } from '../interfaceMotion';
import { sizeSearch, type SizingResult } from './sizing';
import { patternGeometry, walkerError, walkerSlots, type PatternGeometry, type WalkerDesign } from './walker';
import { Card, Choice, duration, km, mapX, mapY, NumberField, percent, SlotMap, Stat, TextField, WorldMap } from './parts';

const DEG = 180 / Math.PI, HOUR = 3600, DAY = 86400;

/** Longest-wait classes for the map: brighter is better served. */
const WAITS = [
  { limit: 0, label: 'Always in view', color: '#53a794' },
  { limit: HOUR, label: 'Up to 1 h', color: '#3d8679' },
  { limit: 6 * HOUR, label: '1 to 6 h', color: '#2f6865' },
  { limit: DAY, label: '6 to 24 h', color: '#254d57' },
  { limit: Infinity, label: 'Over 24 h', color: '#1c3549' }
];
const NEVER = '#0f1433';
const waitColor = (cell: { passes: number; longestGapS: number }) => cell.passes ? WAITS.find(wait => cell.longestGapS <= wait.limit)!.color : NEVER;

const EXAMPLES: { name: string; design: WalkerDesign; mode: Sensor['mode']; minElevationDeg: number }[] = [
  { name: 'Navigation, like GPS', design: { kind: 'delta', total: 24, planes: 6, phasing: 1, inclinationDeg: 55, altitudeKm: 20180 }, mode: 'antenna', minElevationDeg: 5 },
  { name: 'Phone service, like Iridium', design: { kind: 'star', total: 66, planes: 6, phasing: 2, inclinationDeg: 86.4, altitudeKm: 780 }, mode: 'antenna', minElevationDeg: 8 }
];

type Study = { design: WalkerDesign; sensor: Sensor; place: string; target: GroundPoint; days: number; goalHours: number };
type Shown = { study: Study; lost: Set<string>; coverage: CoverageResult; pattern: PatternGeometry };
type Props = { mission: Mission; payload: Payload; orbit: OrbitDesign; place: string; setPlace: (place: string) => void; minElevationDeg: number; setMinElevationDeg: (value: number) => void };

export default function DesignPanel({ mission, payload, orbit, place, setPlace, minElevationDeg, setMinElevationDeg }: Props) {
  const [design, setDesign] = useState<WalkerDesign>({ kind: 'delta', total: 4, planes: 2, phasing: 1, inclinationDeg: orbit.i, altitudeKm: orbit.altitudeKm });
  const [mode, setMode] = useState<Sensor['mode']>(mission.type === 'Earth Observation' ? 'camera' : 'antenna');
  const [fovDeg, setFovDeg] = useState(payload.fovDeg);
  const [goalHours, setGoalHours] = useState(mission.revisitDays * 24);
  const [days, setDays] = useState(7);
  const [shown, setShown] = useState<Shown | null>(null);
  const [sizing, setSizing] = useState<{ study: Study; result: SizingResult } | null>(null);
  const [busy, setBusy] = useState<{ task: string; fraction: number } | null>(null);
  const [clock, setClock] = useState(0);

  const sensor: Sensor = { mode, minElevationDeg, fovDeg };
  const target = targetCoordinates(place);
  const placeIssue = target ? null : 'The place is not recognised. Enter latitude, longitude, such as 22.5, 78.96.';
  const goalIssue = goalHours >= 0 && Number.isFinite(goalHours) ? null : 'The longest wait allowed must be 0 hours or more.';
  const settingsIssue = placeIssue ?? sensorError(sensor) ?? goalIssue;
  const issue = walkerError(design) ?? settingsIssue;
  // The size search picks satellites and planes itself, so only the orbit has to be valid.
  const searchIssue = walkerError({ ...design, total: 1, planes: 1, phasing: 0 }) ?? settingsIssue;
  const study: Study | null = target ? { design, sensor, place, target, days, goalHours } : null;

  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);

  async function check(next: Study, lost: Set<string>) {
    const id = ++run.current;
    setBusy({ task: 'Checking coverage', fraction: 0 });
    const coverage = await runInSlices(coverageStudy(next.design, next.sensor, next.target, next.days * DAY, lost), fraction => setBusy({ task: 'Checking coverage', fraction }), () => id !== run.current);
    if (!coverage || id !== run.current) return;
    setShown({ study: next, lost, coverage, pattern: patternGeometry(next.design) });
    setBusy(null);
  }
  async function search(next: Study) {
    const id = ++run.current;
    setBusy({ task: 'Trying sizes', fraction: 0 });
    const result = await runInSlices(sizeSearch(next.design, next.sensor, next.target, next.days * DAY, next.goalHours * HOUR), fraction => setBusy({ task: 'Trying sizes', fraction }), () => id !== run.current);
    if (!result || id !== run.current) return;
    setSizing({ study: next, result });
    if (!result.best) { setBusy(null); return; }
    setDesign(result.best.design);
    await check({ ...next, design: result.best.design }, new Set());
  }
  // Open with a worked answer for the current mission.
  useEffect(() => { if (study && !issue) void check(study, new Set()); }, []);

  const patch = (change: Partial<WalkerDesign>) => setDesign(current => ({ ...current, ...change }));
  const stale = shown !== null && (study === null || JSON.stringify(study) !== JSON.stringify(shown.study));
  const toggle = (satellite: string) => {
    if (!shown) return;
    const lost = new Set(shown.lost);
    if (!lost.delete(satellite)) lost.add(satellite);
    void check(shown.study, lost);
  };

  return <>
    <div className="fleet-inputs">
      <Card title="Constellation" icon={<Orbit size={17} />}>
        <div className="field-grid">
          <NumberField label="SATELLITES" value={design.total} onChange={total => patch({ total })} />
          <NumberField label="ORBITAL PLANES" value={design.planes} onChange={planes => patch({ planes })} />
          <NumberField label="PHASING" value={design.phasing} onChange={phasing => patch({ phasing })} />
          <Choice label="PATTERN" value={design.kind} options={[{ value: 'delta', label: 'Walker delta (planes over 360°)' }, { value: 'star', label: 'Walker star (planes over 180°)' }]} onChange={kind => patch({ kind })} />
          <NumberField label="ALTITUDE" unit="km" value={design.altitudeKm} onChange={altitudeKm => patch({ altitudeKm })} />
          <NumberField label="INCLINATION" unit="deg" value={design.inclinationDeg} onChange={inclinationDeg => patch({ inclinationDeg })} />
        </div>
        <div className="fleet-examples"><span>Load an example</span>{EXAMPLES.map(example => <button key={example.name} type="button" className="fleet-button" onClick={() => {
          setDesign(example.design); setMode(example.mode); setMinElevationDeg(example.minElevationDeg); setGoalHours(0); setDays(1);
          if (target) void check({ design: example.design, sensor: { ...sensor, mode: example.mode, minElevationDeg: example.minElevationDeg }, place, target, days: 1, goalHours: 0 }, new Set());
        }}>{example.name}</button>)}</div>
      </Card>
      <Card title="What it must do" icon={<Target size={17} />}>
        <div className="field-grid">
          <TextField label="PLACE TO SERVE" value={place} onChange={setPlace} />
          <NumberField label="LONGEST WAIT ALLOWED" unit="hours" value={goalHours} onChange={setGoalHours} />
          <Choice label="HOW IT SEES" value={mode} options={[{ value: 'camera', label: 'Camera pointing straight down' }, { value: 'antenna', label: 'Antenna, any direction' }]} onChange={setMode} />
          <NumberField label="LOWEST ELEVATION" unit="deg" value={minElevationDeg} onChange={setMinElevationDeg} />
          {mode === 'camera' && <NumberField label="CAMERA VIEW" unit="deg" value={fovDeg} onChange={setFovDeg} />}
          <Choice label="TIME STUDIED" value={days} options={[1, 3, 7].map(value => ({ value, label: value === 1 ? '1 day' : `${value} days` }))} onChange={setDays} />
        </div>
        <p className="fleet-hint">Set the longest wait to 0 for service with no breaks. {target && `A place counts as one point: ${place} is ${target.lat}, ${target.lon}.`}</p>
      </Card>
    </div>

    {issue && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{issue}</span></div>}
    <div className="fleet-actions">
      <button type="button" className="fleet-main" disabled={!!issue || !!busy} onClick={() => study && void check(study, new Set())}>{busy && busy.task !== 'Trying sizes' && <ButtonProgress fraction={busy.fraction} />}<Play size={15} /> Check coverage</button>
      <button type="button" className="fleet-button" disabled={!!searchIssue || !!busy} onClick={() => study && void search(study)}>{busy?.task === 'Trying sizes' && <ButtonProgress fraction={busy.fraction} />}<Search size={15} /> Find the smallest constellation</button>
      <span role="status">{busy ? `${busy.task}… ${Math.round(busy.fraction * 100)}%` : stale ? 'The settings have changed. Check coverage again to update the results.' : ''}</span>
    </div>

    {shown && <div className={stale ? 'fleet-results is-stale' : 'fleet-results'}>
      <Verdict shown={shown} />
      <CoverageMap shown={shown} clock={clock} setClock={setClock} />
      <div className="fleet-pair">
        <Card title="Switch satellites off" icon={<SlidersHorizontal size={17} />}>
          <p className="fleet-hint">Select a satellite to see what happens without it. {shown.lost.size > 0 && <button type="button" className="fleet-button" onClick={() => void check(shown.study, new Set())}>Restore all {shown.lost.size}</button>}</p>
          <SlotMap label="Satellites by plane and place along the orbit" onToggle={toggle} points={walkerSlots(shown.study.design).map(slot => ({ id: slot.id, raanDeg: slot.raanRad * DEG, argLatDeg: slot.argLatRad * DEG, state: shown.lost.has(slot.id) ? 'off' : 'normal', note: shown.lost.has(slot.id) ? 'off' : undefined }))} />
          <p className="fleet-key"><i /> working <i className="off" /> switched off</p>
        </Card>
        <Resilience shown={shown} onToggle={toggle} />
      </div>
      <PatternCard shown={shown} />
    </div>}
    {sizing && <SizeTrade {...sizing} />}
    <div className="callout"><Globe2 size={16} /><span><b>How this is worked out.</b> Orbits are circular, with the steady drift that Earth’s oblate shape causes. Drag, station-keeping, weather and daylight are not included. Passes are sampled every {coverageStepS(shown?.study.design.altitudeKm ?? 550, shown?.study.sensor ?? sensor)} seconds, so shorter breaks can be missed. For learning and early design only.</span></div>
  </>;
}

function Verdict({ shown: { study, coverage, lost } }: { shown: Shown }) {
  const { target } = coverage, goal = study.goalHours * HOUR, never = target.passes === 0;
  const meets = target.longestGapS <= goal;
  const confirmed = coverage.durationS >= goal;
  const state = never && !confirmed ? 'open' : !meets ? 'fail' : confirmed ? 'pass' : 'open';
  const wait = never ? `No satellite sees ${study.place} in ${study.days === 1 ? '1 day' : `${study.days} days`}.` : target.longestGapS === 0 ? `${study.place} always has a satellite in view.` : `The longest wait at ${study.place} is ${duration(target.longestGapS)}.`;
  const goalText = goal === 0 ? 'no breaks' : `at most ${duration(goal)}`;
  return <section className={`card fleet-verdict ${state}`} data-testid="fleet-verdict">
    <div><strong>{state === 'pass' ? 'Meets the goal' : state === 'fail' ? 'Misses the goal' : 'Not confirmed'}</strong><p>{wait} The goal is {goalText}.{state === 'open' && ' Study a longer time to confirm it.'}{lost.size > 0 && ` This is with ${lost.size} satellite${lost.size === 1 ? '' : 's'} switched off.`}</p></div>
    <div className="fleet-figures">
      <Stat label="Time in view" value={percent(target.coveredFraction)} />
      <Stat label="Passes a day" value={target.longestGapS === 0 ? 'continuous' : (target.passes / coverage.durationS * DAY).toFixed(1)} />
      <Stat label="In view at once" value={`${target.minInView} at least, ${target.meanInView < .1 ? 'under 0.1' : target.meanInView.toFixed(1)} on average`} />
      <Stat label="World in view, on average" value={percent(coverage.globalFraction)} />
    </div>
  </section>;
}

function CoverageMap({ shown, clock, setClock }: { shown: Shown; clock: number; setClock: (value: number) => void }) {
  const { study, coverage, lost, pattern } = shown;
  const fleet = new Constellation(study.design, lost), minutes = Math.min(clock, 1440);
  const lead = fleet.ids[0], path = lead ? Array.from({ length: 91 }, (_, k) => {
    const t = (minutes + k / 90 * pattern.periodMinutes) * 60, p = fleet.subpoints(t)[0];
    return { ...p, alt: 0, epoch: t };
  }) : [];
  return <Card title="Longest wait around the world" icon={<Globe2 size={17} />}>
    <WorldMap label={`World map of the longest wait for a satellite, with ${fleet.count} satellites`} under={<g>{coverage.grid.map(cell => <rect key={`${cell.lat},${cell.lon}`} x={mapX(cell.lon - GRID_LON_STEP / 2)} y={mapY(cell.lat + GRID_LAT_STEP / 2)} width={GRID_LON_STEP / 360 * 1000} height={GRID_LAT_STEP / 180 * 500} fill={waitColor(cell)} shapeRendering="crispEdges"><title>{`${Math.abs(cell.lat)}° ${cell.lat < 0 ? 'S' : 'N'}, ${Math.abs(cell.lon)}° ${cell.lon < 0 ? 'W' : 'E'}: ${!cell.passes ? 'never in view' : cell.longestGapS ? `longest wait ${duration(cell.longestGapS)}` : 'always in view'}`}</title></rect>)}</g>}>
      {generateContinuousGroundTrack(path).map((part, k) => <path key={k} className="fleet-track" d={part.map((p, j) => `${j ? 'L' : 'M'}${mapX(p.lon).toFixed(1)} ${mapY(p.lat).toFixed(1)}`).join('')} />)}
      {fleet.subpoints(minutes * 60).map(point => <circle key={point.id} className="fleet-satellite" cx={mapX(point.lon)} cy={mapY(point.lat)} r={fleet.count > 80 ? 4 : 6}><title>{point.id}</title></circle>)}
      <g className="fleet-place" transform={`translate(${mapX(study.target.lon)} ${mapY(study.target.lat)})`}><path d="M-11 0H11M0-11V11" /><circle r="6" /><title>{study.place}</title></g>
    </WorldMap>
    <label className="fleet-clock"><span>Time after start: {Math.floor(minutes / 60)} h {String(minutes % 60).padStart(2, '0')} min</span><input type="range" min="0" max="1440" step="2" value={minutes} aria-label="Time after start" onChange={event => setClock(Number(event.target.value))} /></label>
    <ul className="fleet-legend">{WAITS.map(wait => <li key={wait.label}><i style={{ background: wait.color }} />{wait.label}</li>)}<li><i style={{ background: NEVER }} />Never in view</li><li><i className="satellite" />Satellite</li>{lead && <li><i className="track" />Next orbit of {lead}</li>}<li><b aria-hidden="true">+</b>{study.place}</li></ul>
  </Card>;
}

function Resilience({ shown: { study, coverage }, onToggle }: { shown: Shown; onToggle: (id: string) => void }) {
  const { losses, longestGapS } = coverage.target, worst = losses[0];
  const goal = study.goalHours * HOUR, breaking = losses.filter(loss => loss.longestGapS > goal).length;
  const summary = !worst ? 'Every satellite is switched off.'
    : worst.longestGapS <= longestGapS ? 'Losing any one satellite does not lengthen the longest wait.'
    : `Losing ${worst.satellite} hurts most: ${longestGapS ? `the longest wait goes from ${duration(longestGapS)} to` : 'service would have breaks of up to'} ${duration(worst.longestGapS)}.`;
  return <Card title="If one more satellite fails" icon={<ShieldAlert size={17} />}>
    <p className="fleet-lead">{summary}</p>
    {worst && longestGapS <= goal && <p className="fleet-hint">{breaking ? breaking === losses.length ? 'The goal would be missed whichever one fails.' : `The goal would be missed if one of ${breaking} particular satellites failed, out of ${losses.length}.` : 'The goal is still met whichever one fails.'}</p>}
    {worst && <div className="fleet-table"><table><thead><tr><th>Satellite</th><th>Longest wait without it</th><th>Time in view</th></tr></thead><tbody>{losses.slice(0, 6).map(loss => <tr key={loss.satellite}><td><button type="button" className="fleet-button" onClick={() => onToggle(loss.satellite)}>Switch off {loss.satellite}</button></td><td>{duration(loss.longestGapS)}</td><td>{percent(loss.coveredFraction)}</td></tr>)}</tbody></table></div>}
  </Card>;
}

function PatternCard({ shown: { study: { design }, pattern } }: { shown: Shown }) {
  const link = (value: PatternGeometry['inPlaneLink'], none: string) => value ? `${km(value.km)}, ${value.clear ? 'always clear' : 'blocked by Earth at times'}` : none;
  return <Card title="Spacing and links" icon={<Link2 size={17} />}>
    {pattern.closest && pattern.closest.km < 50 && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span><b>These satellites could collide.</b> {pattern.closest.a} and {pattern.closest.b} come within {pattern.closest.km.toFixed(1)} km of each other. Change the phasing to separate them.</span></div>}
    <div className="fleet-figures">
      <Stat label="Pattern" value={`${design.inclinationDeg}°: ${design.total}/${design.planes}/${design.phasing}`} />
      <Stat label="One orbit" value={`${pattern.periodMinutes.toFixed(1)} min`} />
      <Stat label="Closest two satellites get" value={pattern.closest ? `${km(pattern.closest.km)} (${pattern.closest.a}, ${pattern.closest.b})` : 'one satellite only'} />
      <Stat label="Plane drift" value={`${pattern.nodeDriftDegPerDay.toFixed(2)}° a day`} />
      <Stat label="Link to the next in the plane" value={link(pattern.inPlaneLink, 'one per plane')} />
      <Stat label="Link to the next plane, at most" value={link(pattern.crossPlaneLink, 'one plane only')} />
      <Stat label="One joined network" value={pattern.connected ? 'yes, all the time' : 'no'} />
    </div>
  </Card>;
}

function SizeTrade({ study, result }: { study: Study; result: SizingResult }) {
  const window = study.days * DAY, goal = study.goalHours * HOUR;
  const rows = result.options.slice(-12);
  return <Card title="Smallest constellation" icon={<Search size={17} />}>
    <p className="fleet-lead">{result.best ? `${result.best.design.total} satellite${result.best.design.total === 1 ? '' : 's'} in ${result.best.design.planes} plane${result.best.design.planes === 1 ? '' : 's'} is the smallest size tried that meets the goal at ${study.design.altitudeKm} km and ${study.design.inclinationDeg}°.` : `No size up to 60 satellites meets the goal at ${study.design.altitudeKm} km and ${study.design.inclinationDeg}°. Try another altitude or inclination.`}</p>
    <div className="fleet-table"><table><thead><tr><th>Satellites</th><th>Pattern</th><th>Longest wait at {study.place}</th><th>Goal</th></tr></thead><tbody>{rows.map(option => <tr key={option.design.total}>
      <td>{option.design.total}</td><td>{option.design.total}/{option.design.planes}/{option.design.phasing}</td>
      <td><span className="fleet-bar"><i style={{ width: `${Math.min(1, option.coverage.longestGapS / Math.max(goal, ...rows.map(row => row.coverage.longestGapS))) * 100}%` }} /></span>{option.coverage.passes ? duration(option.coverage.longestGapS) : `no pass in ${duration(window)}`}</td>
      <td>{option.meets ? 'Met' : 'Missed'}</td></tr>)}</tbody></table></div>
    <p className="fleet-hint">Common sizes only, with even planes and a few phasings each. Another arrangement could do slightly better.</p>
  </Card>;
}
