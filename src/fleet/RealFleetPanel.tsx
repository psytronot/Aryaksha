import { readTextFile } from '../files';
import { useEffect, useRef, useState } from 'react';
import { Download, Eye, Layers3, Satellite, TriangleAlert, Upload } from 'lucide-react';
import { targetCoordinates } from '../engineering';
import type { OrbitElements } from '../orbitElements';
import { runInSlices, sensorError } from './coverage';
import { analyzeFleet, fleetInView, MAX_IN_VIEW, parseFleetCsv, type Finding, type FleetAnalysis, type InView, type Shell } from './realFleet';
import { Card, Choice, km, NumberField, percent, SlotMap, Stat, TextField } from './parts';

const FLEETS = [
  { value: 'gps-ops', label: 'GPS' }, { value: 'galileo', label: 'Galileo' }, { value: 'glo-ops', label: 'GLONASS' }, { value: 'beidou', label: 'BeiDou' },
  { value: 'iridium-NEXT', label: 'Iridium NEXT' }, { value: 'globalstar', label: 'Globalstar' }, { value: 'oneweb', label: 'OneWeb' },
  { value: 'starlink', label: 'Starlink' }, { value: 'planet', label: 'Planet' }
];
// CelesTrak updates every two hours and asks for each set to be downloaded once per update.
const FRESH_MS = 2 * 60 * 60 * 1000;
const cache = new Map<string, { rows: OrbitElements[]; at: number }>();

type Loaded = { name: string; rows: OrbitElements[]; analysis: FleetAnalysis };
type Props = { place: string; setPlace: (place: string) => void; minElevationDeg: number; setMinElevationDeg: (value: number) => void };

export default function RealFleetPanel({ place, setPlace, minElevationDeg, setMinElevationDeg }: Props) {
  const [group, setGroup] = useState(FLEETS[0].value);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [shellIndex, setShellIndex] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  const show = (name: string, rows: OrbitElements[]) => {
    if (!rows.length) throw new Error('No satellite orbits were found. The file must be a CelesTrak CSV.');
    setLoaded({ name, rows, analysis: analyzeFleet(rows) });
    setShellIndex(0);
  };
  async function load() {
    const id = ++request.current, name = FLEETS.find(fleet => fleet.value === group)!.label;
    setError(''); setStatus(`Loading ${name}…`);
    try {
      let entry = cache.get(group);
      if (!entry || Date.now() - entry.at >= FRESH_MS) {
        const response = await fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=csv`);
        if (!response.ok) throw new Error(`CelesTrak returned HTTP ${response.status}. Wait at least 15 minutes before trying again.`);
        const rows = parseFleetCsv(await response.text());
        if (!rows.length) throw new Error('CelesTrak returned no satellite orbits.');
        entry = { rows, at: Date.now() };
        cache.set(group, entry);
      }
      if (id !== request.current) return;
      show(name, entry.rows);
    } catch (reason) {
      if (id !== request.current) return;
      // Never leave one fleet's results under another fleet's name.
      setLoaded(null);
      setError(reason instanceof TypeError ? 'CelesTrak could not be reached. Check your connection, or open a CSV file you saved earlier.' : reason instanceof Error ? reason.message : 'The fleet could not be loaded.');
    } finally { if (id === request.current) setStatus(''); }
  }
  async function open(file: File | undefined) {
    if (!file) return;
    const id = ++request.current;
    setError(''); setStatus('');
    try { const text = await readTextFile(file); if (id === request.current) show(file.name, parseFleetCsv(text)); }
    catch (reason) { if (id === request.current) { setLoaded(null); setError(reason instanceof Error ? reason.message : 'The file could not be read.'); } }
  }

  const shell = loaded?.analysis.shells[shellIndex], findings = loaded?.analysis.findings ?? [];
  return <>
    <Card title="Fleet to read" icon={<Satellite size={17} />}>
      <div className="fleet-source">
        <Choice label="FLEET" value={group} options={FLEETS} onChange={setGroup} />
        <button type="button" className="fleet-main" disabled={!!status} onClick={() => void load()}><Download size={15} /> Load fleet</button>
        <label className="fleet-button fleet-file"><Upload size={15} /> Open a CSV file<input type="file" accept=".csv,text/csv" aria-label="Open a CSV file" onClick={event => { event.currentTarget.value = ''; }} onChange={event => void open(event.target.files?.[0])} /></label>
        <span role="status">{status}</span>
      </div>
      <p className="fleet-hint">Orbits come from CelesTrak’s public catalogue. A file you open stays in your browser.</p>
    </Card>
    {error && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{error}</span></div>}
    {loaded && <div className="fleet-results">
      <section className="card fleet-verdict" data-testid="fleet-summary"><div><strong>{loaded.name}</strong><p>{describe(loaded.analysis)}</p></div>
        <div className="fleet-figures">
          <Stat label="Satellites" value={loaded.analysis.count.toLocaleString('en-IN')} />
          <Stat label="Groups by height and tilt" value={String(loaded.analysis.shells.length)} />
          <Stat label="Outside any group" value={String(loaded.analysis.unassigned.length)} />
          <Stat label="Oldest entry" value={`${loaded.analysis.oldestDays.toFixed(1)} days behind the newest`} />
        </div>
      </section>
      <Card title="Needs a look" icon={<TriangleAlert size={17} />}>
        {findings.length ? <><Findings items={findings.slice(0, 5)} analysis={loaded.analysis} />{findings.length > 5 && <details className="fleet-more"><summary>Show {findings.length - 5} more</summary><Findings items={findings.slice(5)} analysis={loaded.analysis} /></details>}</> : <p className="fleet-lead">Heights, spacing and data age all look regular.</p>}
        <p className="fleet-hint">This reads orbits only. It cannot tell whether a satellite is working, a spare or retired.</p>
      </Card>
      {shell && <ShellCard loaded={loaded} shell={shell} index={shellIndex} setIndex={setShellIndex} />}
      <InViewCard key={`${loaded.name}${loaded.analysis.commonTime.getTime()}`} loaded={loaded} place={place} setPlace={setPlace} minElevationDeg={minElevationDeg} setMinElevationDeg={setMinElevationDeg} />
    </div>}
  </>;
}

function Findings({ items, analysis }: { items: Finding[]; analysis: FleetAnalysis }) {
  return <ul className="fleet-findings">{items.map(finding => <li key={`${finding.kind}${finding.shell}`}><b>{finding.title}</b><span>{finding.shell >= 0 && analysis.shells.length > 1 ? `Group at ${km(analysis.shells[finding.shell].altitudeKm)}. ` : ''}{finding.detail}</span></li>)}</ul>;
}

function describe({ shells }: FleetAnalysis) {
  const [main] = shells;
  if (!main) return 'The satellites are too spread out to form a group.';
  return `The largest group has ${main.members.length.toLocaleString('en-IN')} satellites near ${km(main.altitudeKm)}, tilted ${main.inclinationDeg.toFixed(1)}°. ${main.planes ? `They fly in ${main.planes.length} planes, about ${main.planeSpacingDeg!.toFixed(0)}° apart.` : 'No clear set of planes shows in their orbits.'}`;
}

function ShellCard({ loaded, shell, index, setIndex }: { loaded: Loaded; shell: Shell; index: number; setIndex: (index: number) => void }) {
  const flagged = (offset: number) => Math.abs(offset) > 5;
  return <Card title="Planes and spacing" icon={<Layers3 size={17} />}>
    {loaded.analysis.shells.length > 1 && <Choice label="GROUP" value={index} options={loaded.analysis.shells.map((item, value) => ({ value, label: `${item.members.length} satellites · ${km(item.altitudeKm)} · ${item.inclinationDeg.toFixed(1)}°` }))} onChange={setIndex} />}
    <div className="fleet-pair">
      <div><SlotMap label={`${shell.members.length} satellites by plane and place along the orbit`} points={shell.members.map(m => ({ id: m.name, raanDeg: m.raanDeg, argLatDeg: m.argLatDeg, state: flagged(m.heightOffsetKm) ? 'flagged' : 'normal', note: `${km(m.altitudeKm)}${m.plane === null ? '' : `, plane ${m.plane + 1}`}` }))} />
        <p className="fleet-key"><i /> at its usual height <i className="flagged" /> more than 5 km off</p></div>
      {shell.planes ? <div className="fleet-table is-tall"><table><thead><tr><th>Plane</th><th>RAAN</th><th>Satellites</th><th>Widest gap</th><th>If even</th></tr></thead><tbody>{shell.planes.map(plane => <tr key={plane.index}><td>{plane.index + 1}</td><td>{plane.raanDeg.toFixed(1)}°</td><td>{plane.count}</td><td>{plane.largestGapDeg.toFixed(0)}°</td><td>{plane.evenGapDeg.toFixed(0)}°</td></tr>)}</tbody></table></div>
        : <p className="fleet-lead">The orbits in this group are spread around Earth without clear spaces between planes, so no planes are listed.</p>}
    </div>
    <p className="fleet-hint">All positions are moved to the same moment, {loaded.analysis.commonTime.toISOString().slice(0, 16).replace('T', ' ')} UTC.</p>
  </Card>;
}

function InViewCard({ loaded, place, setPlace, minElevationDeg, setMinElevationDeg }: Props & { loaded: Loaded }) {
  const [result, setResult] = useState<{ view: InView; place: string; elevation: number } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  const target = targetCoordinates(place), wholeDay = loaded.rows.length <= MAX_IN_VIEW;
  const issue = target ? sensorError({ mode: 'antenna', minElevationDeg, fovDeg: 0 }) : 'The place is not recognised. Enter latitude, longitude, such as 22.5, 78.96.';

  async function count() {
    if (!target) return;
    const id = ++run.current;
    setProgress(0);
    const view = await runInSlices(fleetInView(loaded.rows, target, minElevationDeg, Date.now(), wholeDay ? 24 : 1 / 30), setProgress, () => id !== run.current);
    if (view && id === run.current) { setResult({ view, place, elevation: minElevationDeg }); setProgress(null); }
  }
  const view = result?.view, top = view ? Math.max(1, view.max) : 1;
  return <Card title="Overhead from one place" icon={<Eye size={17} />}>
    <div className="field-grid"><TextField label="PLACE TO SERVE" value={place} onChange={setPlace} /><NumberField label="LOWEST ELEVATION" unit="deg" value={minElevationDeg} onChange={setMinElevationDeg} /></div>
    {issue && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{issue}</span></div>}
    <div className="fleet-actions"><button type="button" className="fleet-button" disabled={!!issue || progress !== null} onClick={() => void count()}><Eye size={15} /> {wholeDay ? 'Count for the next 24 hours' : 'Count right now'}</button><span role="status">{progress === null ? '' : `Counting… ${Math.round(progress * 100)}%`}</span></div>
    {!wholeDay && <p className="fleet-hint">Fleets above {MAX_IN_VIEW} satellites are counted for this moment only.</p>}
    {view && result && (view.counts.length === 1
      ? <p className="fleet-lead" data-testid="fleet-overhead">{view.counts[0]} satellites are above {result.elevation}° at {result.place} now.</p>
      : <><p className="fleet-lead" data-testid="fleet-overhead">Over the next 24 hours, {result.place} has {view.min} to {view.max} satellites above {result.elevation}°, {view.mean.toFixed(1)} on average.{view.min > 0 ? '' : ` At least one is in view ${percent(view.coveredFraction)} of the time.`}</p>
        <svg className="fleet-counts" viewBox="0 0 700 170" role="img" aria-label="Satellites in view over the next 24 hours">
          {[...new Set([0, Math.round(top / 2), top])].map(n => <g key={n}><line x1="40" x2="690" y1={135 - n / top * 120} y2={135 - n / top * 120} /><text x="32" y={140 - n / top * 120} textAnchor="end">{n}</text></g>)}
          {[0, 6, 12, 18, 24].map(hour => <text key={hour} x={40 + hour / 24 * 650} y="160" textAnchor={hour === 24 ? 'end' : hour ? 'middle' : 'start'}>{hour ? `+${hour} h` : 'now'}</text>)}
          <path d={view.counts.map((n, k) => `${k ? 'H' : 'M'}${(40 + k / view.counts.length * 650).toFixed(1)}${k ? 'V' : ' '}${(135 - n / top * 120).toFixed(1)}`).join('') + 'H690'} />
          {view.counts.map((n, k) => <rect key={k} x={40 + k / view.counts.length * 650} y="10" width={650 / view.counts.length} height="125"><title>{`${n} in view at ${new Date(view.startMs + k * view.stepS * 1000).toISOString().slice(11, 16)} UTC`}</title></rect>)}
        </svg></>)}
  </Card>;
}
