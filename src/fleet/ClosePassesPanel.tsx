import { useEffect, useRef, useState } from 'react';
import { CircleStop, Radar, Table2, TriangleAlert, Upload } from 'lucide-react';
import { loadCatalogue, parseCatalogue } from '../catalogue';
import type { OrbitDesign } from '../engineering';
import { readTextFile } from '../files';
import { ButtonProgress } from '../interfaceMotion';
import type { OrbitElements } from '../orbitElements';
import { bySatellite, MAX_AGE_DAYS, reachableFrom, type ClosePass, type SearchRequest, type SearchResult } from './closePasses';
import type { SearchReply } from './closePassesWorker';
import { Card, Choice, km, Stat } from './parts';

const FIRST_ROWS = 10, MOST_ROWS = 200;
const LIVE = 'CelesTrak’s active satellites';
type Shown = { result: SearchResult; source: string; listed: number; reachable: number };

const count = (value: number) => value.toLocaleString('en-IN');
const plural = (value: number, word: string) => `${count(value)} ${word}${value === 1 ? '' : 's'}`;
/** The data is good to about a kilometre at best, so no decimals are shown. */
const distance = (value: number) => value < 1 ? 'under 1 km' : km(value);
const speed = (value: number) => value < .1 ? 'under 0.1 km/s' : `${value.toFixed(1)} km/s`;
const utc = (ms: number) => { const d = new Date(ms); return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${d.toISOString().slice(11, 16)}`; };

export default function ClosePassesPanel({ orbit }: { orbit: OrbitDesign }) {
  const [days, setDays] = useState(1);
  const [limitKm, setLimitKm] = useState(25);
  const [file, setFile] = useState<{ name: string; rows: OrbitElements[] } | null>(null);
  const [busy, setBusy] = useState<{ task: string; fraction?: number } | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState<Shown | null>(null);
  const run = useRef(0), worker = useRef<Worker | null>(null);

  const stop = () => { run.current++; worker.current?.terminate(); worker.current = null; setBusy(null); };
  useEffect(() => () => { run.current++; worker.current?.terminate(); }, []);

  async function open(chosen: File | undefined) {
    if (!chosen) return;
    stop();
    const id = run.current;
    setError('');
    try {
      const rows = parseCatalogue(await readTextFile(chosen));
      if (id !== run.current) return;
      if (!rows.length) throw new Error('No satellite orbits were found. The file must be a CelesTrak CSV.');
      setFile({ name: chosen.name, rows });
    } catch (reason) { if (id === run.current) setError(reason instanceof Error ? reason.message : 'The file could not be read.'); }
  }

  async function find() {
    stop();
    const id = run.current;
    setError(''); setShown(null);
    try {
      if (!file) setBusy({ task: 'Loading the satellite list' });
      const rows = file ? file.rows : (await loadCatalogue('active')).rows;
      if (id !== run.current) return;
      const reachable = reachableFrom(orbit, rows, limitKm);
      const request: SearchRequest = { orbit, rows: reachable, startMs: Date.now(), days, limitKm };
      setBusy({ task: `Comparing with ${plural(reachable.length, 'satellite')}`, fraction: 0 });
      const result = await search(request, fraction => { if (id === run.current) setBusy(now => now && { ...now, fraction }); });
      if (id !== run.current) return;
      if (reachable.length && !result.compared) throw new Error(result.skippedOld ? `Every orbit in this list is more than ${MAX_AGE_DAYS} days old, too old to say where the satellites are. Use a newer list.` : 'None of the orbits in this list could be used.');
      setShown({ result, source: file ? file.name : LIVE, listed: rows.length, reachable: reachable.length });
    } catch (reason) {
      if (id !== run.current) return;
      setError(reason instanceof TypeError ? 'CelesTrak could not be reached. Check your connection, or open a CSV file you saved earlier.' : reason instanceof Error ? reason.message : 'The search could not be finished.');
    }
    if (id === run.current) setBusy(null);
  }

  function search(request: SearchRequest, onProgress: (fraction: number) => void) {
    return new Promise<SearchResult>((resolve, reject) => {
      const next = new Worker(new URL('./closePassesWorker.ts', import.meta.url), { type: 'module' });
      worker.current = next;
      const end = () => { next.terminate(); if (worker.current === next) worker.current = null; };
      next.onmessage = (event: MessageEvent<SearchReply>) => {
        const reply = event.data;
        if ('progress' in reply) return onProgress(reply.progress);
        end();
        if ('result' in reply) resolve(reply.result); else reject(new Error(reply.message));
      };
      next.onerror = () => { end(); reject(new Error('The search could not start. Reload the page and try again.')); };
      next.postMessage(request);
    });
  }

  const stale = shown !== null && (shown.result.days !== days || shown.result.limitKm !== limitKm || shown.source !== (file ? file.name : LIVE));
  return <>
    <Card title="Your orbit against real satellites" icon={<Radar size={17} />}>
      <p className="fleet-lead">Your design orbits at {km(orbit.altitudeKm)}, tilted {orbit.i.toFixed(1)}°. This places it there now and finds the real satellites that come nearest.</p>
      <div className="field-grid">
        <Choice label="Time ahead" value={days} options={[1, 3, 7].map(value => ({ value, label: value === 1 ? '1 day' : `${value} days` }))} onChange={setDays} />
        <Choice label="Show passes within" value={limitKm} options={[10, 25, 50, 100].map(value => ({ value, label: `${value} km` }))} onChange={setLimitKm} />
      </div>
      <div className="fleet-actions">
        <button type="button" className="fleet-main" disabled={!!busy} onClick={() => void find()}>{busy && <ButtonProgress fraction={busy.fraction} />}<Radar size={15} /> Find close passes</button>
        {busy && <button type="button" className="fleet-button" onClick={stop}><CircleStop size={15} /> Stop</button>}
        <label className="fleet-button fleet-file"><Upload size={15} /> Use a saved list<input type="file" accept=".csv,text/csv" aria-label="Use a saved list" onClick={event => { event.currentTarget.value = ''; }} onChange={event => void open(event.target.files?.[0])} /></label>
        <span role="status">{busy ? `${busy.task}…${busy.fraction === undefined ? '' : ` ${Math.round(busy.fraction * 100)}%`}` : stale ? 'The settings have changed. Find close passes again to update the results.' : ''}</span>
      </div>
      <p className="fleet-hint">{file ? <>Using {file.name}, with {plural(file.rows.length, 'satellite')}. <button type="button" className="fleet-link" onClick={() => { stop(); setFile(null); }}>Use CelesTrak’s current list</button></> : 'Orbits come from CelesTrak’s public list of active satellites, about 2.5 MB. A file you open stays in your browser.'}</p>
    </Card>
    <div className="fleet-notice"><TriangleAlert size={16} aria-hidden="true" /><p><b>For study, not for collision warnings.</b> Public orbits are off by about 1 km when new, and by about 1.5 km more for each day of age. They miss planned manoeuvres. The list leaves out debris and most dead satellites, so an empty result does not mean the way is clear.</p></div>
    {error && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{error}</span></div>}
    {shown && <Results shown={shown} stale={stale} />}
  </>;
}

function Results({ shown: { result, source, listed, reachable }, stale }: { shown: Shown; stale: boolean }) {
  const [all, setAll] = useState(false);
  const { passes, limitKm, days, startMs } = result, satellites = bySatellite(passes), nearest = passes[0];
  const period = days === 1 ? 'the next day' : `the next ${days} days`;
  const rows = satellites.slice(0, all ? MOST_ROWS : FIRST_ROWS), more = Math.min(satellites.length, MOST_ROWS) - FIRST_ROWS;
  return <div className={`fleet-results${stale ? ' is-stale' : ''}`}>
    <section className="card fleet-verdict" data-testid="close-passes">
      <div><strong>{nearest ? `Nearest: ${distance(nearest.km)}` : `Nothing within ${limitKm} km`}</strong>
        <p>{nearest ? `${nearest.name} passes on ${utc(nearest.timeMs)} UTC. In ${period}, ${plural(satellites.length, 'satellite')} ${satellites.length === 1 ? 'comes' : 'come'} within ${limitKm} km, ${plural(passes.length, 'time')} in all.` : `No satellite in the list comes that close in ${period}. Try a wider distance or more days.`}</p></div>
      <div className="fleet-figures">
        <Stat label="Satellites in the list" value={count(listed)} />
        <Stat label="Reach your height" value={count(reachable)} />
        {result.skippedOld > 0 && <Stat label={`Left out, data over ${MAX_AGE_DAYS} days old`} value={count(result.skippedOld)} />}
      </div>
    </section>
    {nearest && <Card title="When and how close" icon={<Radar size={17} />}><PassChart result={result} nearest={nearest} /></Card>}
    {nearest && <Card title="Nearest satellites" icon={<Table2 size={17} />}>
      <div className="fleet-table is-wide" role="region" aria-label="Nearest satellites" tabIndex={0}><table>
        <thead><tr><th scope="col">Satellite</th><th scope="col">Closest</th><th scope="col">When (UTC)</th><th scope="col">Speed past</th><th scope="col">Passes</th><th scope="col">Data age then</th></tr></thead>
        <tbody>{rows.map(({ closest, count: times }) => <tr key={closest.id}><td>{closest.name}</td><td>{distance(closest.km)}</td><td>{utc(closest.timeMs)}</td><td>{speed(closest.relativeKmS)}</td><td>{count(times)}</td><td>{closest.dataAgeDays.toFixed(1)} days</td></tr>)}</tbody>
      </table></div>
      {more > 0 && <div className="fleet-actions fleet-after"><button type="button" className="fleet-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Show the nearest ${FIRST_ROWS}` : `Show ${count(more)} more`}</button>{all && satellites.length > MOST_ROWS && <span>The nearest {MOST_ROWS} of {count(satellites.length)} are listed.</span>}</div>}
      <p className="fleet-hint">Counted from {utc(startMs)} UTC with {source}. Your satellite does not exist yet, so its place along the orbit is assumed. A launch at another time meets different satellites, while the number that reach your height stays much the same.</p>
    </Card>}
  </div>;
}

function PassChart({ result: { passes, limitKm, days, startMs }, nearest }: { result: SearchResult; nearest: ClosePass }) {
  const x = (ms: number) => 112 + (ms - startMs) / (days * 86400_000) * 572, y = (value: number) => 178 - value / limitKm * 160;
  const ticks = days === 1 ? [0, 6, 12, 18, 24].map(hour => ({ at: hour / 24, label: hour ? `+${hour} h` : 'now' })) : Array.from({ length: days + 1 }, (_, day) => ({ at: day / days, label: day ? `+${day} d` : 'now' }));
  return <><svg className="fleet-counts fleet-passes" viewBox="0 0 700 215" role="img" aria-label={`${count(passes.length)} ${passes.length === 1 ? 'pass' : 'passes'} within ${limitKm} km, by time and distance. The nearest is ${nearest.name}, ${distance(nearest.km)}.`}>
    {[0, limitKm / 2, limitKm].map(value => <g key={value}><line x1="112" x2="684" y1={y(value)} y2={y(value)} /><text x="102" y={y(value) + 5} textAnchor="end">{value} km</text></g>)}
    {ticks.map(tick => <text key={tick.at} x={112 + tick.at * 572} y="206" textAnchor={tick.at === 1 ? 'end' : tick.at ? 'middle' : 'start'}>{tick.label}</text>)}
    <path className="fleet-dots" d={passes.map(pass => `M${x(pass.timeMs).toFixed(1)} ${y(pass.km).toFixed(1)}h0`).join('')} />
    <circle className="nearest" cx={x(nearest.timeMs)} cy={y(nearest.km)} r="7" />
  </svg>
  <p className="fleet-key"><i /> one pass <i className="flagged" /> the nearest, {nearest.name}</p></>;
}
