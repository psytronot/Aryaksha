import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Search, SlidersHorizontal, Table2, TriangleAlert, X } from 'lucide-react';
import { systemVerification, targetCoordinates } from '../engineering';
import { Card } from '../fleet/parts';
import { ButtonProgress } from '../interfaceMotion';
import type { MissionDesign } from '../missionFile';
import {
  BATTERY_WH_PER_KG, DEFAULT_OPTIONS, DISH_M, LONG_CHECK_DAYS, PANEL_W_PER_KG, RADIO_MASS_KG,
  type Candidate, type DesignPick, type Metrics, type PickReason, type SearchOptions, type SearchResult
} from './search';
import type { SearchReply, SearchRequest } from './worker';
import '../fleet/fleet.css';
import './design-search.css';

type Shown = { base: MissionDesign; options: SearchOptions; result: SearchResult };
/** Kept while the app is open, so the results are still there after a look at another workspace. */
let latest: Shown | null = null;

const REASONS: Record<PickReason, string> = {
  closest: 'Closest to yours', lightest: 'Lightest', sharpest: 'Sharpest picture', shortest: 'Shortest wait', most: 'Most data'
};
const count = (value: number) => value.toLocaleString('en-US');
const number = (value: number, digits = 1) => value.toLocaleString('en-US', { maximumFractionDigits: digits });
const days = (value: number) => Number.isFinite(value) ? `${number(value)} day${number(value) === '1' ? '' : 's'}` : 'no pass';
const years = (value: number) => value > 100 ? 'over 100 years' : `${number(value)} years`;

type Row = { key: keyof Metrics; label: string; show: (value: number) => string; higherIsBetter: boolean };
const rows = (daylight: boolean): Row[] => [
  { key: 'waitDays', label: daylight ? 'Longest wait for a daylight pass' : 'Longest wait for a pass', show: days, higherIsBetter: false },
  { key: 'detailM', label: 'Smallest detail', show: value => `${number(value)} m`, higherIsBetter: false },
  { key: 'viewKm', label: 'Width of view', show: value => `${number(value, 0)} km`, higherIsBetter: true },
  { key: 'dataGbPerDay', label: 'Data collected a day', show: value => `${number(value)} GB`, higherIsBetter: true },
  { key: 'sentGbPerDay', label: 'Data sent to the ground a day', show: value => `${number(value)} GB`, higherIsBetter: true },
  { key: 'massKg', label: 'Launch mass', show: value => `${number(value)} kg`, higherIsBetter: false },
  { key: 'sparePowerW', label: 'Spare power', show: value => `${number(value)} W`, higherIsBetter: true },
  { key: 'batteryLeftPct', label: 'Usable battery left after eclipse', show: value => `${number(value, 0)}%`, higherIsBetter: true },
  { key: 'propellantYears', label: 'Propellant lasts', show: years, higherIsBetter: true }
];

/** What the design does better and worse than the current one, in the units people read. Differences that would print the same are left out. */
export function tradeoffs(base: Candidate, candidate: Candidate, daylight: boolean): { gains: string[]; costs: string[] } {
  const gains: string[] = [], costs: string[] = [];
  for (const { key, label, show, higherIsBetter } of rows(daylight)) {
    const from = base.metrics[key], to = candidate.metrics[key];
    if (show(from) === show(to) || Math.abs(to - from) < 0.02 * Math.abs(from)) continue;
    (to > from === higherIsBetter ? gains : costs).push(`${label}: ${show(to)}, now ${show(from)}`);
  }
  if (candidate.dish && candidate.design.spacecraft.frequencyMHz !== base.design.spacecraft.frequencyMHz) costs.push(`Needs a ${DISH_M} m dish on the ground and a licence for its radio band`);
  if (candidate.repeatsDaily) costs.push('Needs thrusters to hold its altitude closely, so the track repeats each day');
  if (base.sunSynchronous && !candidate.sunSynchronous) costs.push('Passes come at a different time of day through the year');
  return { gains, costs };
}

function changes(base: MissionDesign, candidate: Candidate): { label: string; from: string; to: string }[] {
  const { orbit, payload, spacecraft } = candidate.design, list: { label: string; from: string; to: string }[] = [];
  const add = (label: string, from: number, to: number, unit: string, digits = 1) => { if (from !== to) list.push({ label, from: `${number(from, digits)}${unit}`, to: `${number(to, digits)}${unit}` }); };
  add('Altitude', base.orbit.altitudeKm, orbit.altitudeKm, ' km', 2);
  add('Inclination', base.orbit.i, orbit.i, '°', 3);
  if (base.orbit.raan !== orbit.raan || base.orbit.nu !== orbit.nu) list.push({ label: 'Orbit timing', from: `RAAN ${number(base.orbit.raan, 2)}°`, to: `RAAN ${number(orbit.raan, 2)}°` });
  add('Focal length', base.payload.focalLengthMm, payload.focalLengthMm, ' mm', 0);
  add('Field of view', base.payload.fovDeg, payload.fovDeg, '°', 2);
  add('Time spent imaging', base.payload.dutyCyclePct, payload.dutyCyclePct, '%', 2);
  add('Battery', base.spacecraft.batteryWh, spacecraft.batteryWh, ' Wh', 0);
  add('Solar panels', base.spacecraft.panelAreaM2, spacecraft.panelAreaM2, ' m²', 2);
  add('Drag area', base.spacecraft.dragAreaM2, spacecraft.dragAreaM2, ' m²', 3);
  if (candidate.radio) list.push({ label: 'Radio', from: `${number(base.spacecraft.downlinkMbps)} Mbps`, to: `${candidate.radio}, ${number(spacecraft.downlinkMbps)} Mbps` });
  add('Recorder', base.spacecraft.dataStorageGb, spacecraft.dataStorageGb, ' GB', 0);
  return list;
}

const SWITCHES: { key: keyof SearchOptions; label: string; note: string }[] = [
  { key: 'orbit', label: 'Orbit', note: 'Altitude, tilt and timing' },
  { key: 'camera', label: 'Camera', note: 'Focal length and detector width' },
  { key: 'imagingTime', label: 'Time spent imaging', note: 'The same or less than now' },
  { key: 'power', label: 'Battery and solar panels', note: 'Half to twice today’s size' },
  { key: 'radio', label: 'Radio and recorder', note: 'S-band or X-band, with room for a day of data' }
];

export default function DesignSearchView({ design, onUse }: { design: MissionDesign; onUse: (design: MissionDesign, name: string) => void }) {
  const [options, setOptions] = useState<SearchOptions>(latest?.options ?? DEFAULT_OPTIONS);
  const [shown, setShown] = useState<Shown | null>(latest);
  const [busy, setBusy] = useState<{ fraction: number; tried: number } | null>(null);
  const [error, setError] = useState('');
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  const { mission } = design;
  const validInputs = systemVerificationInput(design);
  const issue = !targetCoordinates(mission.target) ? 'The target is not recognised, so the search cannot tell when a satellite passes it. Enter it on the Mission page as latitude, longitude.'
    : !validInputs ? 'Some of this mission’s inputs cannot be used. Verification shows which check fails.'
    : !SWITCHES.some(({ key }) => options[key]) ? 'Choose at least one part of the design that may change.' : null;

  const stop = () => { worker.current?.terminate(); worker.current = null; setBusy(null); };
  const run = () => {
    stop(); setError(''); setBusy({ fraction: 0, tried: 0 });
    const next = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.current = next;
    next.onmessage = ({ data }: MessageEvent<SearchReply>) => {
      if (worker.current !== next) return;
      if (data.kind === 'progress') { setBusy({ fraction: data.fraction, tried: data.tried }); return; }
      stop();
      if (data.kind === 'failed') setError(data.message); else { latest = { base: design, options, result: data.result }; setShown(latest); }
    };
    next.onerror = () => { if (worker.current === next) { stop(); setError('The search could not start. Reload the page and try again.'); } };
    next.postMessage({ base: design, options } satisfies SearchRequest);
  };

  const inUse = (candidate: Candidate) => JSON.stringify(candidate.design) === JSON.stringify(design);
  const stale = shown !== null && !shown.result.picks.some(pick => inUse(pick.candidate)) && (JSON.stringify(shown.base) !== JSON.stringify(design) || JSON.stringify(shown.options) !== JSON.stringify(options));

  return <div className="page fleet-page search-page">
    <div className="page-header"><div><small>MANY DESIGNS, ONE MISSION</small><h1>Design Search</h1><p>Try thousands of orbits, cameras, batteries and radios for {mission.name || 'this mission'}. See which designs pass the most checks and what each one gives up.</p></div></div>
    <Card title="What may change" icon={<SlidersHorizontal size={17} />}>
      <div className="search-switches">{SWITCHES.map(({ key, label, note }) => <label key={key}><input type="checkbox" className="switch" checked={options[key]} disabled={!!busy} onChange={event => setOptions({ ...options, [key]: event.target.checked })} /><span><b>{label}</b><small>{note}</small></span></label>)}
        <label><input type="checkbox" className="switch" checked={options.sunSynchronousOnly} disabled={!!busy || !options.orbit} onChange={event => setOptions({ ...options, sunSynchronousOnly: event.target.checked })} /><span><b>Sun-synchronous orbits only</b><small>Each pass comes at the same time of day</small></span></label>
      </div>
      <p className="fleet-hint">Your requirements stay as they are: {mission.target} every {number(mission.revisitDays)} days, {number(design.payload.resolutionM)} m detail, up to {number(mission.maxMassKg)} kg, for {number(mission.lifetimeYears)} years.</p>
    </Card>
    {(issue || error) && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{issue ?? error}</span></div>}
    <div className="fleet-actions">
      <button type="button" className="fleet-main" disabled={!!issue || !!busy} onClick={run}>{busy && <ButtonProgress fraction={busy.fraction} />}<Search size={15} /> Search designs</button>
      {busy && <button type="button" className="fleet-button" onClick={stop}><X size={15} /> Stop</button>}
      <span role="status">{busy ? `${count(busy.tried)} designs tried… ${Math.round(busy.fraction * 100)}%` : stale ? 'The mission or settings have changed. Search again to update the results.' : ''}</span>
    </div>
    {shown && <Results shown={shown} stale={stale} inUse={inUse} onUse={onUse} />}
    <div className="callout"><Search size={16} /><span><b>How this is worked out.</b> Every design goes through the same ten checks as Verification. The search then looks {LONG_CHECK_DAYS} days ahead for passes, and budgets propellant as in Operations & Resources. Bigger parts add mass: 1 kg for each {BATTERY_WH_PER_KG} Wh of battery or {PANEL_W_PER_KG} W of solar panel, {RADIO_MASS_KG} kg for a new radio, and a camera’s mass grows with its size. Those figures are round estimates. Fit inside the body, cost, launch and radio licences are not checked. For learning and early design only.</span></div>
  </div>;
}

const systemVerificationInput = ({ mission, payload, spacecraft, orbit }: MissionDesign) => systemVerification(mission, payload, spacecraft, orbit, undefined, NO_PASSES).checks[0].pass;
/** Only the input check is read here, so there is no need to look for passes. */
const NO_PASSES: Parameters<typeof systemVerification>[5] = {
  contacts: [], geometry: { target: null, footprintDeg: 0, footprintRadiusKm: 0, horizonDeg: 0, accessCount: 0, accessFraction: 0, accessSeconds: 0, revisitDays: Infinity, revisitStatus: 'NO_ACCESS', passesWithinRequirement: false, valid: false }
};

function Results({ shown: { base, result }, stale, inUse, onUse }: { shown: Shown; stale: boolean; inUse: (candidate: Candidate) => boolean; onUse: (design: MissionDesign, name: string) => void }) {
  const { picks, passing, tried } = result, total = result.base.checks.length, best = picks[0]?.candidate;
  const better = best !== undefined && best.passCount > result.base.passCount;
  return <div className={stale ? 'fleet-results is-stale' : 'fleet-results'}>
    <section className={`card search-verdict ${passing ? 'pass' : 'open'}`} data-testid="search-verdict">
      <strong>{passing ? `${count(passing)} of ${count(tried)} designs pass all ${total} checks` : best ? `The best designs pass ${best.passCount} of ${total} checks` : 'There was nothing to try'}</strong>
      <p>Your design passes {result.base.passCount}. {better ? `The search tried ${count(result.orbits)} orbits, and these came out best.` : best ? 'None of the designs tried passes more, so these are alternatives.' : 'Allow more parts of the design to change.'}</p>
    </section>
    {picks.length > 0 && <div className="search-picks">{picks.map(pick => <PickCard key={pick.reasons[0]} pick={pick} base={base} result={result} used={inUse(pick.candidate)} onUse={onUse} />)}</div>}
    {picks.length > 0 && <Card title="Side by side" icon={<Table2 size={17} />}>
      <div className="fleet-table" role="region" aria-label="Designs side by side" tabIndex={0}><table><thead><tr><th scope="col">Result</th><th scope="col">Yours</th>{picks.map(pick => <th scope="col" key={pick.reasons[0]}>{REASONS[pick.reasons[0]]}</th>)}</tr></thead><tbody>
        <tr><th scope="row">Checks passed</th><td>{result.base.passCount} of {total}</td>{picks.map(pick => <td key={pick.reasons[0]}>{pick.candidate.passCount} of {total}</td>)}</tr>
        {rows(result.daylight).map(({ key, label, show }) => <tr key={key}><th scope="row">{label}</th><td>{show(result.base.metrics[key])}</td>{picks.map(pick => <td key={pick.reasons[0]}>{show(pick.candidate.metrics[key])}</td>)}</tr>)}
      </tbody></table></div>
      {result.failures.length > 0 && <details className="fleet-more"><summary>What ruled the other designs out</summary><div className="fleet-table" role="region" aria-label="Checks that designs failed" tabIndex={0}><table><thead><tr><th scope="col">Check</th><th scope="col">Designs that fail it</th></tr></thead><tbody>{result.failures.map(({ name, count: failed }) => <tr key={name}><td>{name}</td><td>{failed / tried < 0.01 ? 'under 1%' : `${Math.round(failed / tried * 100)}%`}</td></tr>)}</tbody></table></div><p className="fleet-hint">A design can fail more than one check.</p></details>}
    </Card>}
  </div>;
}

function PickCard({ pick: { reasons, candidate }, base, result, used, onUse }: { pick: DesignPick; base: MissionDesign; result: SearchResult; used: boolean; onUse: (design: MissionDesign, name: string) => void }) {
  const title = REASONS[reasons[0]], { gains, costs } = tradeoffs(result.base, candidate, result.daylight);
  const warnings = [
    ...candidate.checks.filter(check => !check.pass).map(check => `Fails ${check.name}`),
    ...(candidate.holds ? [] : [`Misses the revisit requirement when checked over ${LONG_CHECK_DAYS} days`]),
    ...(candidate.fuelLasts ? [] : ['Propellant runs out before the mission ends'])
  ];
  return <Card title={title} icon={<Check size={17} />} className="search-pick">
    <p className="fleet-lead"><b>Passes {candidate.passCount} of {candidate.checks.length} checks.</b>{reasons.length > 1 && ` Also: ${reasons.slice(1).map(reason => REASONS[reason].toLowerCase()).join(', ')}.`}</p>
    {warnings.length > 0 && <ul className="search-warnings">{warnings.map(text => <li key={text}><TriangleAlert size={14} aria-hidden="true" />{text}</li>)}</ul>}
    <h3>What changes</h3>
    <dl>{changes(base, candidate).map(({ label, from, to }) => <div key={label}><dt>{label}</dt><dd><span>{from}</span><ArrowRight size={13} aria-label="to" role="img" /><b>{to}</b></dd></div>)}</dl>
    {gains.length > 0 && <><h3>What gets better</h3><ul>{gains.map(text => <li key={text}>{text}</li>)}</ul></>}
    <h3>What it gives up</h3>
    <ul className="search-costs">{costs.length ? costs.map(text => <li key={text}>{text}</li>) : <li>Nothing the search measures</li>}</ul>
    <button type="button" className="fleet-button" disabled={used} onClick={() => onUse(candidate.design, title)}>{used ? 'In use now' : 'Use this design'}</button>
  </Card>;
}
