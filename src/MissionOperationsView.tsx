import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { CalendarClock, Download, Flame, Fuel, ListChecks, Radio, ShieldAlert, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import NumberInput from './NumberInput';
import { communicationsAnalysis, type Mission, type OrbitDesign, type Payload, type Spacecraft } from './engineering';
import { opsDate, type TimeWindow } from './access';
import { EARTH_RADIUS } from './orbit';
import {
  CONTINGENCIES, DRAG_CEILING_KM, DRAG_COEFFICIENT, MIN_ACTIVITY_S, MIN_SUN_ELEVATION_DEG, SKIP_REASONS, STATION_PRESETS,
  assessPlan, computeAccess, lifetimeBudget, lifetimeInputError, opsInputError, planCsv, planOperations, resourceAt, suggestRaan, thrusterTimeS, LIFETIME_DEFAULTS,
  type CaptureMode, type LifetimeSettings, type OperationsPlan, type OpsSettings, type Priority
} from './missionOperations';
import { disposalForecast, DRAG_UNCERTAINTY, LONGEST_YEARS, MEASURED_TO, PAST_CYCLES, PREDICTED_TO, RULE_CEILING_KM, RULE_YEARS, type Decay, type ReentryWindow } from './reentry';
import { chosenActivity, describeDensity, useSpaceWeather, type DensityChoice } from './spaceWeather';
import './mission-operations.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (value: number) => String(value).padStart(2, '0');
const clock = (t: number) => { const d = opsDate(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
const span = (seconds: number) => seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${(seconds / 60).toFixed(1)} min` : `${(seconds / 3600).toFixed(1)} h`;
const gb = (value: number) => `${value.toFixed(value < 10 ? 2 : 1)} GB`;
const passText = (pass: boolean | null) => pass === null ? 'N/A' : pass ? 'PASS' : 'FAIL';
const passClass = (pass: boolean | null) => pass === null ? undefined : pass ? 'pass-text' : 'fail-text';

function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="card" aria-label={title}><div className="card-head"><span>{icon}</span><b role="heading" aria-level={2}>{title}</b></div>{children}</section>;
}
function Labelled({ label, unit, children }: { label: string; unit?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field" data-context-label={label}><span><label htmlFor={id}><span className="field-label">{label}</span></label><em>{unit}</em></span>{children(id)}</div>;
}
function NumberField({ label, unit, value, onChange }: { label: string; unit: string; value: number; onChange: (value: number) => void }) {
  return <Labelled label={label} unit={unit}>{id => <NumberInput id={id} value={value} onValue={text => onChange(text.trim() === '' ? NaN : Number(text))} />}</Labelled>;
}
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return <Labelled label={label}>{id => <select id={id} value={value} onChange={event => onChange(event.target.value as T)}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>}</Labelled>;
}

const monthYear = (date: Date) => `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
/** How long an orbit lasts, in the unit that suits it. */
const lasting = ({ reentry, years }: Decay) => !reentry ? `over ${LONGEST_YEARS} years` : years * 365.25 < 1 ? 'under a day' : years < 0.25 ? `${Math.round(years * 365.25)} days` : years < 2 ? `${Math.round(years * 12)} months` : `${years < 20 ? years.toFixed(1) : years.toFixed(0)} years`;
const fallDate = ({ reentry }: Decay) => reentry ? monthYear(reentry) : 'later';
const fallRange = ({ early, likely, late }: ReentryWindow) => !early.reentry ? `Over ${LONGEST_YEARS} years` : likely.years < 0.25 ? `${fallDate(likely)}, after ${lasting(likely)}` : `${likely.reentry ? `Around ${likely.reentry.getUTCFullYear()}` : `After ${LONGEST_YEARS} years`} (${early.reentry.getUTCFullYear()} to ${late.reentry?.getUTCFullYear() ?? 'later'})`;

/** An hour of the day as 00:00, wrapped past midnight. */
const hour = (h: number) => { const m = Math.round(h * 60) % 1440; return `${two(Math.floor(m / 60))}:${two(m % 60)}`; };

function Timeline({ plan }: { plan: OperationsPlan }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const left = 38, right = 6, plot = width - left - right, day = 86400;
  const x = (t: number) => left + t / plan.durationS * plot;
  const chart = 92, batteryTop = 142, recorderTop = batteryTop + chart + 42, bottom = recorderTop + chart;
  const line = (top: number, share: (p: OperationsPlan['points'][number]) => number) =>
    plan.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${(top + chart * (1 - share(p))).toFixed(1)}`).join('');
  const battery = line(batteryTop, p => p.batteryWh / plan.batteryCapacityWh);
  const recorder = line(recorderTop, p => p.storageGb / plan.storageCapacityGb);
  const area = (path: string, top: number) => `${path}L${x(plan.durationS)},${top + chart}L${left},${top + chart}Z`;
  const tickStep = plan.durationS <= day ? day / 4 : day * (plan.durationS > 4 * day && width < 560 ? 2 : 1);
  const ticks = Array.from({ length: Math.floor(plan.durationS / tickStep) + 1 }, (_, i) => i * tickStep).filter(t => t < plan.durationS);
  // A 90-second pass is under a pixel wide on a week-long plan, so every activity gets a visible minimum.
  const bars = (windows: TimeWindow[], y: number, className: string) => windows.map((w, i) => {
    const barWidth = Math.max(3, (w.end - w.start) / plan.durationS * plot);
    return <rect key={i} className={className} x={Math.min(x(w.start), width - right - barWidth)} y={y} width={barWidth} height={12} rx={1.5} />;
  });
  const floorY = batteryTop + chart * (1 - plan.batteryFloorPct / 100);

  const move = (event: PointerEvent<SVGSVGElement>) => {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setCursor(Math.max(0, Math.min(1, (position - left) / plot)) * plan.durationS);
  };
  const at = cursor === null ? null : resourceAt(plan.points, cursor);
  const near = plan.durationS / plot * 2;
  const active = (windows: TimeWindow[]) => cursor !== null && windows.find(w => cursor >= w.start - near && cursor <= w.end + near);
  const station = active(plan.contacts.filter(c => c.usableS > 0)) as OperationsPlan['contacts'][number] | undefined;
  const image = active(plan.images) as OperationsPlan['images'][number] | undefined;

  return <div ref={box} className="ops-timeline">
    <p className="ops-readout">{at
      ? <><b>{clock(at.t)} UTC</b><span>Battery {(at.batteryWh / plan.batteryCapacityWh * 100).toFixed(0)}%</span><span>Recorder {gb(at.storageGb)}</span>
        <span>{active(plan.eclipses) ? 'In eclipse' : 'In sunlight'}</span>{station && <span>{station.station} contact</span>}{image && <span>{image.reason ? `Image skipped: ${SKIP_REASONS[image.reason].toLowerCase()}` : 'Taking an image'}</span>}</>
      : <span>Point at the chart to read any moment. Times are UTC, starting 1 January 2026.</span>}</p>
    <svg width={width} height={bottom + 24} role="img" aria-label={`Plan timeline: ${plan.contacts.filter(c => c.usableS > 0).length} ground contacts, ${plan.images.filter(i => i.status === 'planned').length} images, lowest battery ${plan.lowestBatteryPct.toFixed(0)}%, peak recorder ${gb(plan.peakStorageGb)}. The schedule table lists every activity.`}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => setCursor(null)}>
      {ticks.map(t => <g key={t}><line className="ops-grid" x1={x(t)} x2={x(t)} y1={18} y2={bottom} /><text className="ops-axis" x={x(t) + (t === 0 ? 0 : 3)} y={bottom + 16}>{plan.durationS <= day ? `${two(t / 3600)}:00` : `${opsDate(t).getUTCDate()} Jan`}</text></g>)}
      <text className="ops-lane" x={left} y={12}>Eclipse</text>
      <rect className="ops-track" x={left} y={18} width={plot} height={12} />{bars(plan.eclipses, 18, 'ops-eclipse')}
      <text className="ops-lane" x={left} y={48}>Ground contacts</text>
      <rect className="ops-track" x={left} y={54} width={plot} height={12} />{bars(plan.contacts.filter(c => c.usableS > 0), 54, 'ops-contact')}
      <text className="ops-lane" x={left} y={84}>Images <tspan className="ops-axis">(outline: skipped)</tspan></text>
      <rect className="ops-track" x={left} y={90} width={plot} height={12} />{bars(plan.images.filter(i => i.status === 'skipped'), 90, 'ops-skipped')}{bars(plan.images.filter(i => i.status === 'planned'), 90, 'ops-image')}
      {[['Battery charge', batteryTop, battery, 'ops-battery'], ['Recorder fill', recorderTop, recorder, 'ops-recorder']].map(([name, topValue, path, className]) => {
        const top = topValue as number;
        return <g key={name}><text className="ops-lane" x={left} y={top - 10}>{name}</text>
          {[0, 50, 100].map(pct => <g key={pct}><line className="ops-grid" x1={left} x2={width - right} y1={top + chart * (1 - pct / 100)} y2={top + chart * (1 - pct / 100)} /><text className="ops-axis" textAnchor="end" x={left - 5} y={top + chart * (1 - pct / 100) + 4}>{pct}%</text></g>)}
          <path className={`${className} is-area`} d={area(path as string, top)} /><path className={className as string} d={path as string} /></g>;
      })}
      {plan.batteryFloorPct > 0 && <><line className="ops-floor" x1={left} x2={width - right} y1={floorY} y2={floorY} /><text className="ops-axis" textAnchor="end" x={width - right - 2} y={floorY - 5}>Reserve {plan.batteryFloorPct.toFixed(0)}%</text></>}
      {cursor !== null && <line className="ops-cursor" x1={x(cursor)} x2={x(cursor)} y1={18} y2={bottom} />}
    </svg>
  </div>;
}

function Schedule({ plan }: { plan: OperationsPlan }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => [
    ...plan.contacts.map(c => ({ start: c.start, end: c.end, name: `${c.station} contact`, planned: c.usableS > 0, detail: c.usableS > 0 ? `Sends data for ${span(c.usableS)}, peak elevation ${c.maxElevationDeg.toFixed(0)}°` : 'No time left to send data' })),
    ...plan.images.map(i => ({ start: i.start, end: i.end, name: 'Image', planned: i.status === 'planned', detail: i.reason ? SKIP_REASONS[i.reason] : `${gb(i.producedGb)}${i.lostGb > 1e-6 ? `, ${gb(i.lostGb)} lost` : ''}, ${i.deliveredAt === null ? 'still on board at the end' : `on the ground ${clock(i.deliveredAt)}`}` }))
  ].sort((a, b) => a.start - b.start), [plan]);
  if (!rows.length) return <p className="ops-empty">Nothing to schedule. Choose a ground station, or an orbit that passes the target.</p>;
  return <>
    <div className="ops-table-wrap" tabIndex={0} role="region" aria-label="Activity schedule"><table className="ops-table">
      <thead><tr><th>Start (UTC)</th><th>Activity</th><th>Length</th><th>Result</th><th>Status</th></tr></thead>
      <tbody>{(all ? rows : rows.slice(0, 12)).map((row, i) => <tr key={i}><td>{clock(row.start)}</td><td>{row.name}</td><td>{span(row.end - row.start)}</td><td>{row.detail}</td><td className={row.planned ? 'pass-text' : undefined}>{row.planned ? 'Planned' : 'Skipped'}</td></tr>)}</tbody>
    </table></div>
    {rows.length > 12 && <button type="button" className="preset ops-more" onClick={() => setAll(value => !value)}><span>{all ? 'Show the first 12' : `Show all ${rows.length} activities`}</span></button>}
  </>;
}

type Props = {
  mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign;
  onUseRaan: (raan: number) => void; onEditMission: () => void;
};

export default function MissionOperationsView({ mission, payload, spacecraft, orbit, onUseRaan, onEditMission }: Props) {
  const comms = communicationsAnalysis(mission, payload, spacecraft, orbit);
  const [stationIds, setStationIds] = useState<string[]>(() => [STATION_PRESETS.find(s => s.name === comms.groundStation)?.id ?? 'bengaluru']);
  const [custom, setCustom] = useState({ on: false, lat: 0, lon: 0 });
  const [options, setOptions] = useState<Omit<OpsSettings, 'stations'>>({
    days: 3, captureMode: 'target', maxOffNadirDeg: 30, daylightOnly: mission.type === 'Earth Observation', priority: 'image', contactSetupS: 60, maxContactGapH: 12
  });
  const [lifetime, setLifetime] = useState<LifetimeSettings>(LIFETIME_DEFAULTS);
  const [density, setDensity] = useState<DensityChoice>('cautious');
  const weather = useSpaceWeather();
  const activity = chosenActivity(weather, density, 'mission');
  const perigeeKm = orbit.a * (1 - orbit.e) - EARTH_RADIUS;
  const change = (patch: Partial<typeof options>) => setOptions(current => ({ ...current, ...patch }));

  const settings = useMemo<OpsSettings>(() => ({
    ...options,
    stations: [...STATION_PRESETS.filter(s => stationIds.includes(s.id)), ...(custom.on ? [{ id: 'custom', name: 'Your station', lat: custom.lat, lon: custom.lon }] : [])]
  }), [options, stationIds, custom]);
  const issue = opsInputError(mission, payload, spacecraft, orbit, settings);
  const lifetimeIssue = lifetimeInputError(lifetime);

  // Finding the passes is the slow part, so only what moves them triggers it.
  const access = useMemo(() => issue ? null : computeAccess(mission, orbit, settings),
    [issue, orbit, mission.target, mission.minElevationDeg, settings.days, settings.stations, settings.maxOffNadirDeg]);
  const cases = useMemo(() => access && !issue ? CONTINGENCIES.map(item => ({ ...item, plan: planOperations(access, mission, payload, spacecraft, orbit, settings, item.planCase) })) : null,
    [access, issue, mission, payload, spacecraft, orbit, settings]);
  const budget = useMemo(() => {
    const result = lifetimeIssue ? null : lifetimeBudget(mission, payload, spacecraft, orbit, lifetime, activity);
    return result && Number.isFinite(result.marginMs) ? result : null;
  }, [lifetimeIssue, mission, payload, spacecraft, orbit, lifetime, activity]);

  const forecast = useMemo(() => budget ? disposalForecast(mission, payload, spacecraft, orbit, lifetime.disposalPerigeeKm) : null,
    [!budget, mission.lifetimeYears, payload.massKg, spacecraft, orbit, lifetime.disposalPerigeeKm]);

  const burnS = lifetimeIssue ? 0 : thrusterTimeS(spacecraft, spacecraft.propellantKg, lifetime);

  const plan = cases?.[0].plan;
  const checks = plan ? assessPlan(plan, mission, settings, budget) : [];
  const planned = plan?.images.filter(i => i.status === 'planned') ?? [];
  const dark = plan?.images.filter(i => i.reason === 'dark').length ?? 0;
  const usablePasses = access?.opportunities.filter(p => p.end - p.start >= MIN_ACTIVITY_S && (!settings.daylightOnly || p.sunElevationDeg >= MIN_SUN_ELEVATION_DEG)).length ?? 0;

  // A suggestion belongs to the inputs it was made for.
  const [suggestion, setSuggestion] = useState<{ key: string; value: ReturnType<typeof suggestRaan> } | null>(null);
  const suggestionKey = JSON.stringify([orbit, mission.target, mission.minElevationDeg, settings.days, settings.maxOffNadirDeg, settings.daylightOnly]);
  const suggested = suggestion?.key === suggestionKey ? suggestion : null;

  const download = () => {
    if (!plan) return;
    const url = URL.createObjectURL(new Blob([planCsv(plan)], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url; link.download = `${mission.name || 'mission'}-operations-plan.csv`; link.click();
    URL.revokeObjectURL(url);
  };

  return <div className="page ops-page">
    <div className="page-header" data-context-label="Operations & Resources"><div><small>MISSION OPERATIONS</small><h1>Plan the days in orbit.</h1><p>See when {mission.name || 'your spacecraft'} can take images and reach the ground, and whether battery, recorder and propellant last.</p></div>
      <button type="button" className="primary" onClick={download} disabled={!plan}><Download size={15} /> Export plan (CSV)</button></div>

    <div className="hero-grid">
      <Card title="Plan settings" icon={<SlidersHorizontal size={17} />}>
        <div className="field-grid">
          <Choice label="PLAN LENGTH" value={String(options.days)} options={[['1', '1 day'], ['3', '3 days'], ['7', '7 days']]} onChange={v => change({ days: Number(v) })} />
          <Choice<CaptureMode> label="CAMERA RUNS" value={options.captureMode} options={[['target', 'When it passes the target'], ['duty', `At the design duty cycle (${payload.dutyCyclePct}%)`]]} onChange={captureMode => change({ captureMode })} />
          <Choice<Priority> label="WHEN THEY OVERLAP" value={options.priority} options={[['image', 'Image first'], ['downlink', 'Send data first'], ['both', 'Do both at once']]} onChange={priority => change({ priority })} />
          {options.captureMode === 'target' && <>
            <Choice label="LIGHT ON TARGET" value={options.daylightOnly ? 'day' : 'any'} options={[['day', 'Daylight only'], ['any', 'Day or night']]} onChange={v => change({ daylightOnly: v === 'day' })} />
            <NumberField label="MAXIMUM TILT" unit="deg" value={options.maxOffNadirDeg} onChange={maxOffNadirDeg => change({ maxOffNadirDeg })} />
          </>}
          <NumberField label="CONTACT SET-UP TIME" unit="s" value={options.contactSetupS} onChange={contactSetupS => change({ contactSetupS })} />
          <NumberField label="LONGEST CONTACT GAP ALLOWED" unit="h" value={options.maxContactGapH} onChange={maxContactGapH => change({ maxContactGapH })} />
        </div>
      </Card>
      <Card title="Ground stations" icon={<Radio size={17} />}>
        <div className="ops-stations">
          {STATION_PRESETS.map(s => <label key={s.id}><input type="checkbox" checked={stationIds.includes(s.id)} onChange={e => setStationIds(ids => e.target.checked ? [...ids, s.id] : ids.filter(id => id !== s.id))} /><span>{s.name}</span></label>)}
          <label><input type="checkbox" checked={custom.on} onChange={e => setCustom(c => ({ ...c, on: e.target.checked }))} /><span>Your station</span></label>
        </div>
        {custom.on && <div className="field-grid">
          <NumberField label="STATION LATITUDE" unit="deg" value={custom.lat} onChange={lat => setCustom(c => ({ ...c, lat }))} />
          <NumberField label="STATION LONGITUDE" unit="deg" value={custom.lon} onChange={lon => setCustom(c => ({ ...c, lon }))} />
        </div>}
        <p className="ops-note">Site locations are approximate, and listing one does not mean it can be booked. Contacts start at {Math.max(5, mission.minElevationDeg)}° elevation.</p>
      </Card>
    </div>

    {issue && <div className="orbit-input-alert ops-alert" role="alert"><TriangleAlert size={16} /><span><b>The plan cannot be made.</b> {issue}</span></div>}
    {access && options.captureMode === 'target' && !access.targetKnown && <div className="orbit-input-alert ops-alert" role="alert"><TriangleAlert size={16} /><span>Aryaksha does not know where “{mission.target}” is, so no images are planned.</span><button type="button" onClick={onEditMission}>Set the target</button></div>}
    {access?.targetKnown && options.captureMode === 'target' && usablePasses === 0 && <div className="orbit-input-alert ops-alert" role="status"><TriangleAlert size={16} />
      <span><b>No image is possible in this plan.</b> {dark ? `The spacecraft passes ${mission.target} ${dark} time${dark === 1 ? '' : 's'}, always when it is too dark.` : `The orbit never passes close enough to ${mission.target}.`} {suggested && (suggested.value
        ? `Turning the orbit plane to RAAN ${suggested.value.raan}° gives ${suggested.value.passes} usable pass${suggested.value.passes === 1 ? '' : 'es'}.`
        : 'No other RAAN fixes this. Try a longer plan, more tilt or a different inclination.')}</span>
      {!suggested && <button type="button" onClick={() => setSuggestion({ key: suggestionKey, value: suggestRaan(mission, orbit, settings) })}>Find a better orbit plane</button>}
      {suggested?.value && <button type="button" onClick={() => onUseRaan(suggested.value!.raan)}>Use RAAN {suggested.value.raan}°</button>}</div>}
    {plan && comms.marginDb < 0 && <div className="orbit-input-alert ops-alert" role="status"><TriangleAlert size={16} /><span>The radio link does not close: its margin is {comms.marginDb.toFixed(1)} dB. The downlink figures here assume it reaches {spacecraft.downlinkMbps} Mbps anyway.</span></div>}

    {plan && access && cases && <>
      <div className="state-card ops-summary">
        {[
          ['CONTACTS', `${plan.contacts.filter(c => c.usableS > 0).length} · ${span(plan.contactSeconds)} sending`],
          ['IMAGES TAKEN', `${planned.length} of ${plan.images.length} pass${plan.images.length === 1 ? '' : 'es'}`],
          ['DATA ON THE GROUND', `${gb(plan.deliveredGb)} of ${gb(plan.demandGb)}`],
          ['LOWEST BATTERY', `${plan.lowestBatteryPct.toFixed(0)}%`],
          ['FULLEST RECORDER', `${gb(plan.peakStorageGb)} of ${gb(plan.storageCapacityGb)}`],
          ['SLOWEST DELIVERY', plan.undeliveredImages ? `${plan.undeliveredImages} image${plan.undeliveredImages === 1 ? '' : 's'} still on board` : plan.worstDeliveryDelayS === null ? 'No images' : span(plan.worstDeliveryDelayS)]
        ].map(([name, value]) => <div key={name}><small>{options.captureMode === 'duty' && name === 'IMAGES TAKEN' ? 'CAMERA RUNS' : name}</small><b>{options.captureMode === 'duty' && name === 'IMAGES TAKEN' ? `${planned.length} of ${plan.images.length}` : value}</b></div>)}
      </div>

      <Card title="Timeline" icon={<CalendarClock size={17} />}><Timeline plan={plan} /></Card>

      <Card title="Does the plan hold up?" icon={<ListChecks size={17} />}>
        <div className="verification-table ops-checks">{checks.map(check => <div className="verification-row" key={check.id}><div><small>{check.id}</small><b>{check.name}</b></div><span>{check.value}</span><span>{check.limit}</span><strong className={passClass(check.pass)}>{passText(check.pass)}</strong></div>)}</div>
        <p className="ops-note">These checks follow the plan event by event. The Verification page uses daily averages and a camera that points straight down, so the two can differ.</p>
      </Card>

      <Card title="If something goes wrong" icon={<ShieldAlert size={17} />}>
        <div className="ops-table-wrap" tabIndex={0} role="region" aria-label="Contingency cases"><table className="ops-table">
          <thead><tr><th>Case</th><th>Lowest battery</th><th>Images taken</th><th>Data on the ground</th><th>Data with no room</th><th>Longest gap</th></tr></thead>
          <tbody>{cases.map(({ id, name, plan: p }) => <tr key={id}><td>{name}</td>
            <td className={p.lowestBatteryPct < p.batteryFloorPct - 1e-6 || p.unmetWh > 0 ? 'fail-text' : undefined}>{p.lowestBatteryPct.toFixed(0)}%{p.unmetWh > 0 ? ', runs out' : ''}</td>
            <td>{p.images.filter(i => i.status === 'planned').length}</td><td>{gb(p.deliveredGb)}</td>
            <td className={p.lostGb + p.refusedGb > 1e-9 ? 'fail-text' : undefined}>{gb(p.lostGb + p.refusedGb)}</td>
            <td className={p.longestContactGapS > options.maxContactGapH * 3600 ? 'fail-text' : undefined}>{span(p.longestContactGapS)}</td></tr>)}</tbody>
        </table></div>
      </Card>
    </>}

    <Card title="Propellant for the whole mission" icon={<Fuel size={17} />}>
      <div className="ops-propellant">
        <div className="field-grid">
          <NumberField label="REACHING THE FIRST ORBIT" unit="m/s" value={lifetime.arrivalMs} onChange={arrivalMs => setLifetime(l => ({ ...l, arrivalMs }))} />
          <NumberField label="AVOIDANCE ALLOWANCE" unit="m/s per year" value={lifetime.avoidanceMsPerYear} onChange={avoidanceMsPerYear => setLifetime(l => ({ ...l, avoidanceMsPerYear }))} />
          {(!budget || budget.disposalKind === 'lower') && <NumberField label="DISPOSAL PERIGEE" unit="km" value={lifetime.disposalPerigeeKm} onChange={disposalPerigeeKm => setLifetime(l => ({ ...l, disposalPerigeeKm }))} />}
          <NumberField label="RESERVE" unit="%" value={lifetime.reservePct} onChange={reservePct => setLifetime(l => ({ ...l, reservePct }))} />
          {budget?.sunSynchronous && <Choice label="TIME OF DAY OVERHEAD" value={lifetime.holdLocalTime ? 'hold' : 'drift'} options={[['hold', 'Keep it the same'], ['drift', 'Let it drift']]} onChange={v => setLifetime(l => ({ ...l, holdLocalTime: v === 'hold' }))} />}
          {!(spacecraft.dragAreaM2 > 0) && <Choice label="SOLAR PANELS IN THE WIND" value={lifetime.panelsTurn ? 'turn' : 'flat'} options={[['turn', 'Turning with the Sun'], ['flat', 'Always flat to it (worst case)']]} onChange={v => setLifetime(l => ({ ...l, panelsTurn: v === 'turn' }))} />}
          <NumberField label="TANK PRESSURE, FULL ÷ EMPTY" unit="×" value={lifetime.pressureRatio} onChange={pressureRatio => setLifetime(l => ({ ...l, pressureRatio }))} />
          <NumberField label="THRUSTER ON-TIME IN A BURN" unit="%" value={lifetime.thrusterOnPct} onChange={thrusterOnPct => setLifetime(l => ({ ...l, thrusterOnPct }))} />
          <Choice label="AIR DENSITY" value={density} options={[['cautious', 'Medium, or live if higher'], ['live', 'Live space weather'], ['medium', 'Medium solar activity']]} onChange={setDensity} />
        </div>
        {budget ? <div>
          {[
            ['Reaching the first orbit', budget.arrivalMs],
            [`Holding altitude against drag, ${mission.lifetimeYears} years`, budget.dragMs], ['Avoiding collisions', budget.avoidanceMs],
            ...(budget.sunSynchronous ? [['Keeping the same time of day overhead', budget.planeMs]] : []),
            [budget.disposalKind === 'lower' ? 'Lowering the orbit at end of life' : 'Raising to a storage orbit 300 km higher', budget.disposalMs], ['Reserve', budget.reserveMs]
          ].map(([name, value]) => <div className="stat-row" key={name}><span>{name}</span><b>{(value as number).toFixed(1)} m/s</b></div>)}
          <div className="stat-row"><span>Needed / available</span><b className={budget.marginMs >= 0 ? 'pass-text' : 'fail-text'}>{budget.requiredMs.toFixed(0)} / {budget.availableMs.toFixed(0)} m/s</b></div>
          <div className="stat-row"><span>Propellant lasts</span><b>{budget.supportedYears === Infinity ? 'No yearly use' : budget.supportedYears > 100 ? 'Over 100 years' : `${budget.supportedYears.toFixed(1)} years`}</b></div>
          <div className="stat-row"><span>Burning time to use it all</span><b>{burnS > 0 ? span(burnS) : 'No thrust set'}</b></div>
        </div> : <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{lifetimeIssue ?? 'Check the masses, propellant and Isp on the Spacecraft page.'}</span></div>}
      </div>
      {budget && perigeeKm <= DRAG_CEILING_KM && <p className="ops-note">Drag area: {budget.dragAreaM2.toFixed(2)} m², {spacecraft.dragAreaM2 > 0 ? 'as you entered it on the Spacecraft page.' : 'worked out from the body’s outer size and the panels. For NASA’s TRMM satellite that was more than twice too large, so enter the real area on the Spacecraft page if you know it.'}</p>}
      <p className="ops-note" role="status">{perigeeKm > DRAG_CEILING_KM ? 'Air drag is not counted above 1,000 km, so space weather makes no difference to this budget.' : describeDensity(weather, density, 'mission', perigeeKm)}</p>
      {budget?.sunSynchronous && <p className="ops-note">This orbit is Sun-synchronous: it crosses the equator near {hour(budget.sunSynchronous.ascendingHour)} local time going north and {hour(budget.sunSynchronous.ascendingHour + 12)} going south. The Sun’s gravity tilts it by about {Math.abs(budget.sunSynchronous.inclinationDegPerYear).toFixed(3)}° a year, and undoing that costs about {budget.sunSynchronous.upkeepMsPerYear.toFixed(1)} m/s a year. Without it, the light on the target slowly changes.</p>}
    </Card>

    <Card title="Coming back to Earth" icon={<Flame size={17} />}>
      {forecast ? <>
        {[
          ['Mission ends', monthYear(forecast.end)],
          [forecast.lowered ? 'If the last burn fails, it falls' : 'It falls', fallRange(forecast.left)],
          ...(forecast.lowered ? [[`After lowering the perigee to ${lifetime.disposalPerigeeKm} km, it falls`, fallRange(forecast.lowered)]] : [])
        ].map(([name, value]) => <div className="stat-row" key={name}><span>{name}</span><b>{value}</b></div>)}
        <div className="stat-row"><span>Down within {RULE_YEARS} years of the mission ending</span><b className={forecast.rule === 'FAIL' ? 'fail-text' : forecast.rule === 'PASS' ? 'pass-text' : undefined}>{forecast.rule === 'CLOSE' ? 'TOO CLOSE TO CALL' : forecast.rule}</b></div>
        <div className="stat-row"><span>Smallest last burn that is enough</span><b>{!forecast.enough ? 'Lowering the perigee is not enough' : forecast.enough.deltaVms < 0.05 ? 'None needed' : `${forecast.enough.deltaVms.toFixed(1)} m/s, to ${Math.floor(forecast.enough.perigeeKm)} km`}</b></div>
        {forecast.lowered && budget!.marginMs < 0 && <p className="ops-note">The propellant budget above falls short, so the last burn may not be possible.</p>}
        <p className="ops-note">The {RULE_YEARS}-year limit is the US rule for low orbits (47 CFR 25.283). Other countries set their own. The range covers {DRAG_UNCERTAINTY} times more or less drag than expected and, for dates after {PREDICTED_TO.slice(0, 4)}, a more or less active Sun. The limit counts as met only if the latest date is in time.</p>
        <p className="ops-note">Tested on two satellites that really fell: ERS-2 came down 6 months earlier than this method says, and RHESSI 1 month earlier. The Sun’s activity is measured to {monthYear(new Date(MEASURED_TO))}, predicted to {monthYear(new Date(PREDICTED_TO))} and then follows the last {PAST_CYCLES} complete solar cycles as they were measured. Nobody knows which one the future will look like, so distant dates are rough. {spacecraft.dragAreaM2 > 0 ? `The satellite keeps the drag area you entered, ${forecast.areaM2.toFixed(2)} m²,` : `The satellite is assumed to tumble, showing ${forecast.areaM2.toFixed(2)} m² to the wind on average,`} at {forecast.massKg.toFixed(1)} kg.{spacecraft.dragAreaM2 > 0 && ' If it tumbles once it is switched off, it usually shows more and falls sooner.'}</p>
      </> : <p className="ops-note">{budget ? `This forecast covers orbits that stay below ${RULE_CEILING_KM.toLocaleString('en-US')} km. Higher up, air drag hardly acts and the Sun and Moon change the orbit instead.` : 'Fix the propellant settings above to see when the satellite comes down.'}</p>}
    </Card>

    {plan && <Card title="Schedule" icon={<CalendarClock size={17} />}><Schedule plan={plan} /></Card>}

    <div className="report-disclaimer"><b>WHAT THIS MODEL ASSUMES</b><p>The orbit starts on 1 January 2026 and turns steadily with Earth’s bulge (J2). Without drag, pass times stay within about a second of the standard tracking model for 7 days. Drag is left out of pass times: at 550 km it can move them by about a minute in 7 days if the altitude is not held. The Simulation map leaves out the turning, so its track slowly moves away from these times. Earth’s shadow is a cylinder. The battery starts full and the recorder empty; solar panels produce their average sunlit power. Daylight means the Sun is at least {MIN_SUN_ELEVATION_DEG}° above the target. Links run at the design rate for the whole contact. Drag uses a globally averaged atmosphere held at one level of solar activity, Cd {DRAG_COEFFICIENT} and {spacecraft.dragAreaM2 > 0 ? 'the drag area you entered' : `the largest side of the body plus ${lifetime.panelsTurn ? 'the average area of panels that turn with the Sun' : 'the full panel area'}`}{budget ? ` (${budget.dragAreaM2.toFixed(2)} m²)` : ''}; real density varies several-fold over the solar cycle. For learning and early design, not for operating a spacecraft.</p></div>
  </div>;
}
