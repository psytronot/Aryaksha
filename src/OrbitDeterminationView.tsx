import { readTextFile } from './files';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, RefreshCw, Satellite } from 'lucide-react';
import type { Vec3 } from './orbitalLabDynamics';
import { SIMULATION_EPOCH } from './orbit';
import { parseBurns, type Motion } from './orbitDetermination/burns';
import type { Estimate, SolvedValue } from './orbitDetermination/estimate';
import { MEASUREMENT_KINDS, observationsToCsv, parseObservationsCsv, parseStations } from './orbitDetermination/observations';
import { FilterPlot, formatMetres, KIND_LABELS, ResidualPlot } from './orbitDetermination/plots';
import type { SolveReply, SolveRequest, SolveResult } from './orbitDetermination/solve';
import { ButtonProgress } from './interfaceMotion';
import './orbit-determination.css';

const DEFAULT_STATIONS = 'Bengaluru, 13.034, 77.512, 840\nSvalbard, 78.230, 15.390, 450\nSantiago, -33.150, -70.670, 730';
const STATE_NAMES = ['X', 'Y', 'Z', 'X velocity', 'Y velocity', 'Z velocity'];

const vector = (text: string, name: string): Vec3 => {
  const values = text.split(',').map(part => (part.trim() === '' ? NaN : Number(part)));
  if (values.length !== 3 || !values.every(Number.isFinite)) throw new Error(`${name} must be three numbers separated by commas.`);
  return values as Vec3;
};
const number = (text: string, name: string, low: number, high: number, whole = false) => {
  const value = text.trim() === '' ? NaN : Number(text);
  if (!Number.isFinite(value) || value < low || value > high || (whole && !Number.isInteger(value))) throw new Error(`${name} must be a ${whole ? 'whole ' : ''}number from ${low.toLocaleString('en')} to ${high.toLocaleString('en')}.`);
  return value;
};
const utc = (timeMs: number) => new Date(timeMs).toISOString().replace('T', ' ').replace(/(\.000)?Z$/, ' UTC');
const BURN_EXAMPLE = '2026-01-01T06:00:00Z, 0, 1.5, 0';
const save = (content: string, type: string, name: string) => {
  const url = URL.createObjectURL(new Blob([content], { type })), anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
};

type Props = { initialAltitudeKm?: number; initialInclinationDeg?: number; initialEccentricity?: number };

export default function OrbitDeterminationView({ initialAltitudeKm = 550, initialInclinationDeg = 97.6, initialEccentricity = 0.001 }: Props) {
  const [source, setSource] = useState<'simulated' | 'file'>('simulated');
  const [form, setForm] = useState({
    altitude: String(initialAltitudeKm), inclination: String(initialInclinationDeg), eccentricity: String(initialEccentricity), raan: '40',
    hours: '12', interval: '60', minElevation: '10', bad: '3', seed: '1', biasRange: '0', biasAngle: '0', stations: DEFAULT_STATIONS,
    range: '20', angle: '0.02', rangeRate: '50', reject: '5', process: '0.1',
    cd: '2.2', satelliteCd: '2.2', area: '2', mass: '500', position: '', velocity: '', satelliteBurns: '', burns: ''
  });
  const [satellite, setSatellite] = useState({ j2: true, drag: false });
  const [model, setModel] = useState({ j2: true, drag: false });
  const [solveFor, setSolveFor] = useState({ stationBias: false, drag: false, push: false, burns: true });
  const [findBurn, setFindBurn] = useState(false);
  const [signalEffects, setSignalEffects] = useState(true);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  const field = (key: keyof typeof form, label: string, hint?: string) => <label className="od-field">{label}
    <input value={form[key]} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />{hint && <small>{hint}</small>}
  </label>;
  const forceChoice = (legend: string, value: typeof model, set: typeof setModel) => <fieldset className="od-checks"><legend>{legend}</legend>
    <label><input type="checkbox" className="switch" checked={value.j2} onChange={event => set({ ...value, j2: event.target.checked })} />Earth’s oblateness (J2)</label>
    <label><input type="checkbox" className="switch" checked={value.drag} onChange={event => set({ ...value, drag: event.target.checked })} />Air drag</label>
  </fieldset>;
  const burnField = (key: 'satelliteBurns' | 'burns', label: string, hint: string) => <div className="od-fields"><label className="od-field">{label}
    <textarea rows={2} spellCheck={false} placeholder={BURN_EXAMPLE} value={form[key]} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} /><small>{hint}</small>
  </label></div>;
  const usesDrag = model.drag || (source === 'simulated' && satellite.drag);

  const buildRequest = (): SolveRequest => {
    const drag = usesDrag ? { areaM2: number(form.area, 'Area', 0, 10000), massKg: number(form.mass, 'Mass', 0.01, 1e6) } : undefined;
    const forces = (choice: typeof model, cd: number, burns: string): Motion => ({ j2: choice.j2, burns: parseBurns(burns), ...(choice.drag && drag && { drag: { ...drag, cd } }) });
    const common = {
      stations: parseStations(form.stations), forces: forces(model, model.drag ? number(form.cd, 'Drag coefficient in the estimator', 0, 10) : 0, form.burns), signalEffects,
      solveFor: { ...solveFor, drag: solveFor.drag && model.drag }, findBurn,
      noise: { rangeM: number(form.range, 'Range noise', 0.01, 1e5), angleDeg: number(form.angle, 'Angle noise', 0.00001, 10), rangeRateMS: number(form.rangeRate, 'Range-rate noise', 0.01, 1e5) / 1000 },
      rejectSigma: number(form.reject, 'Set-aside limit', 3, 100), processNoiseUmS2: number(form.process, 'Unmodelled acceleration', 0, 1000)
    };
    if (source === 'file') {
      if (!file) throw new Error('Choose a tracking file first.');
      const entered = form.position.trim() || form.velocity.trim();
      return { ...common, source, observations: parseObservationsCsv(file.text), startState: entered ? { positionKm: vector(form.position, 'Starting position'), velocityKmS: vector(form.velocity, 'Starting velocity') } : undefined };
    }
    const altitudeKm = number(form.altitude, 'Altitude', 200, 100000), eccentricity = number(form.eccentricity, 'Eccentricity', 0, 0.9);
    if ((6378.137 + altitudeKm) * (1 - eccentricity) < 6378.137 + 150) throw new Error('The lowest point of this orbit is under 150 km. Raise the altitude or lower the eccentricity.');
    return {
      ...common, source, satelliteForces: forces(satellite, satellite.drag ? number(form.satelliteCd, 'Satellite’s drag coefficient', 0, 10) : 0, form.satelliteBurns),
      scenario: {
        altitudeKm, eccentricity, inclinationDeg: number(form.inclination, 'Inclination', 0, 180), raanDeg: number(form.raan, 'Ascending node', 0, 360),
        epochMs: Date.parse(SIMULATION_EPOCH), arcHours: number(form.hours, 'Tracking time', 0.1, 72), intervalS: number(form.interval, 'Time between observations', 5, 3600),
        minElevationDeg: number(form.minElevation, 'Lowest elevation', 0, 80), badMeasurements: number(form.bad, 'Bad ranges', 0, 50, true),
        biasRangeM: number(form.biasRange, 'Station range bias', 0, 50000), biasAngleDeg: number(form.biasAngle, 'Station angle bias', 0, 2), seed: number(form.seed, 'Noise sample', 0, 1e6, true)
      }
    };
  };

  const run = () => {
    setError(''); setResult(null);
    let request: SolveRequest;
    try { request = buildRequest(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Check the inputs and try again.');
      return;
    }
    worker.current?.terminate();
    const next = new Worker(new URL('./orbitDetermination/worker.ts', import.meta.url), { type: 'module' });
    worker.current = next;
    const finish = (reply: SolveReply) => {
      next.terminate();
      if (worker.current !== next) return;
      worker.current = null;
      setBusy(false);
      if (reply.ok) setResult(reply.result); else setError(reply.message);
    };
    next.onmessage = (event: MessageEvent<SolveReply>) => finish(event.data);
    next.onerror = () => finish({ ok: false, message: 'The calculation could not start. Reload the page and try again.' });
    setBusy(true);
    next.postMessage(request);
  };
  const cancel = () => { worker.current?.terminate(); worker.current = null; setBusy(false); };

  const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    setError(''); setResult(null);
    try { setFile({ name: chosen.name, text: await readTextFile(chosen) }); } catch (cause) { setFile(null); setError((cause as Error).message); }
  };

  return <div className="page od">
    <div className="page-header"><div><small>ARYAKSHA · FLIGHT DYNAMICS</small><h1>Orbit Determination</h1><p>Work out a satellite’s orbit from ground-station tracking, and find out how well you know it.</p></div></div>

    <section className="od-panel" aria-labelledby="od-tracking">
      <h2 id="od-tracking">Tracking data</h2>
      <fieldset className="od-choice"><legend>Use</legend>
        <label><input type="radio" name="od-source" checked={source === 'simulated'} onChange={() => setSource('simulated')} />Simulated tracking</label>
        <label><input type="radio" name="od-source" checked={source === 'file'} onChange={() => setSource('file')} />My tracking file</label>
      </fieldset>
      {source === 'simulated' ? <>
        <p>The lab tracks an orbit it already knows and adds noise, so you can compare the estimate with the truth.</p>
        <div className="od-fields">
          {field('altitude', 'Altitude (km)', 'Semi-major axis minus Earth’s radius')}{field('inclination', 'Inclination (°)')}{field('eccentricity', 'Eccentricity')}{field('raan', 'Ascending node (°)')}
          {field('hours', 'Tracking time (hours)', 'Up to 72')}{field('interval', 'Time between observations (s)')}{field('minElevation', 'Lowest elevation (°)')}
          {field('bad', 'Bad ranges to add', 'Each is wrong by 50 to 200 times the noise')}{field('biasRange', 'Station range bias, up to (m)', 'Each station gets its own constant error')}{field('biasAngle', 'Station angle bias, up to (°)')}
          {field('seed', 'Noise sample', 'Change it for a new set of random errors')}
        </div>
        {forceChoice('The satellite feels', satellite, setSatellite)}
        {burnField('satelliteBurns', 'Manoeuvres the satellite makes, optional', `One per line: UTC time, then speed change in m/s away from Earth, along the motion and across the orbit. Tracking starts at ${SIMULATION_EPOCH.replace('.000', '')}`)}
      </> : <>
        <p>Use a CSV with the columns timestamp (UTC) and station, plus any of range_km, azimuth_deg, elevation_deg and range_rate_km_s. The file stays in your browser.</p>
        <div className="od-fields">
          <label className="od-field">Tracking file (CSV)<input type="file" accept=".csv,text/csv" onClick={event => { event.currentTarget.value = ''; }} onChange={chooseFile} />{file && <small>{file.name}</small>}</label>
          {field('position', 'Starting position (km), optional', 'x, y, z at the first observation')}{field('velocity', 'Starting velocity (km/s), optional', 'Needed when no pass has range, azimuth and elevation together')}
        </div>
      </>}
      <div className="od-fields"><label className="od-field">Ground stations<textarea spellCheck={false} value={form.stations} onChange={event => setForm(current => ({ ...current, stations: event.target.value }))} /><small>One per line: name, latitude, longitude, height in metres</small></label></div>
    </section>

    <section className="od-panel" aria-labelledby="od-estimator">
      <h2 id="od-estimator">Estimator</h2>
      <div className="od-fields">
        {field('range', 'Range noise (m, 1σ)')}{field('angle', 'Angle noise (°, 1σ)')}{field('rangeRate', 'Range-rate noise (mm/s, 1σ)')}
        {field('reject', 'Set aside beyond (σ)', 'Measurements further from the orbit than this')}{field('process', 'Unmodelled acceleration (µm/s²)', 'Lets the filter allow for forces it does not know')}
      </div>
      {forceChoice('The estimator models', model, setModel)}
      {burnField('burns', 'Manoeuvres the estimator knows about, optional', 'Same format. The time alone is enough when the size is estimated')}
      <fieldset className="od-checks"><legend>Also estimate</legend>
        <label><input type="checkbox" className="switch" checked={solveFor.stationBias} onChange={event => setSolveFor({ ...solveFor, stationBias: event.target.checked })} />Station biases</label>
        <label><input type="checkbox" className="switch" disabled={!model.drag} checked={solveFor.drag && model.drag} onChange={event => setSolveFor({ ...solveFor, drag: event.target.checked })} />Drag coefficient{!model.drag && ' (needs air drag above)'}</label>
        <label><input type="checkbox" className="switch" checked={solveFor.push} onChange={event => setSolveFor({ ...solveFor, push: event.target.checked })} />Steady push, such as a leak</label>
        <label><input type="checkbox" className="switch" disabled={!form.burns.trim()} checked={solveFor.burns && !!form.burns.trim()} onChange={event => setSolveFor({ ...solveFor, burns: event.target.checked })} />Manoeuvre size{!form.burns.trim() && ' (needs a manoeuvre above)'}</label>
        <label><input type="checkbox" className="switch" checked={findBurn} onChange={event => setFindBurn(event.target.checked)} />An unplanned manoeuvre, if there is one</label>
      </fieldset>
      <fieldset className="od-checks"><legend>Signals</legend>
        <label><input type="checkbox" className="switch" checked={signalEffects} onChange={event => setSignalEffects(event.target.checked)} />Include travel time and the effect of the air</label>
      </fieldset>
      {usesDrag && <div className="od-fields">{source === 'simulated' && satellite.drag && field('satelliteCd', 'Satellite’s drag coefficient', 'The true value')}{model.drag && field('cd', 'Drag coefficient in the estimator', solveFor.drag ? 'Starting value for the estimate' : undefined)}{field('area', 'Area facing the flow (m²)')}{field('mass', 'Mass (kg)')}</div>}
      <div className="od-actions" style={{ marginTop: 18 }}>
        <button type="button" className="od-primary" onClick={run} disabled={busy}>{busy && <ButtonProgress />}{busy ? <RefreshCw size={16} className="busy-spin" /> : <Satellite size={16} />}{busy ? 'Estimating…' : 'Estimate orbit'}</button>
        {busy && <button type="button" className="od-secondary" onClick={cancel}>Cancel</button>}
      </div>
    </section>

    {busy && <div role="status" className="od-panel"><p>Fitting the orbit. Long arcs can take several seconds, and more when extra values are estimated.{findBurn && ' Looking for an unplanned manoeuvre can take a few minutes on two days of tracking.'}</p></div>}
    {error && <div role="alert" className="od-panel od-status is-error"><AlertTriangle size={20} /><span>{error}</span></div>}
    {result && <Results {...result} />}

    <div className="od-panel od-status"><AlertTriangle size={18} color="#fbbf24" /><div><b>What this model leaves out</b><p>Positions use Earth’s rotation only (the TEME frame), taking UTC as UT1 and leaving out polar motion. The ionosphere is left out, and the air is standard sea-level air. Forces are limited to central gravity, J2, drag in average air, a steady push and manoeuvres. A manoeuvre is treated as an instant change of speed, so enter the middle of a long burn. The search looks for one unplanned manoeuvre at a time. The pull of the Sun and Moon, sunlight pressure and finer detail in Earth’s gravity are left out, which can shift a low orbit by a kilometre. Educational use only; not for operational flight decisions.</p></div></div>
  </div>;
}

function Results({ estimate, observations, simulated }: SolveResult) {
  const { batch, filter, consistency, chiSquareLimits: [low, high] } = estimate;
  const total = Math.hypot(...estimate.sigmasM), good = batch.converged && consistency === 'consistent';
  const state = [...batch.state.positionKm, ...batch.state.velocityKmS];
  const headline = !batch.converged ? 'The fit did not settle' : consistency === 'larger' ? 'The orbit does not explain the data' : consistency === 'smaller' ? 'The fit is closer than the noise you entered' : `Position known to ${formatMetres(total)}`;
  const explanation = !batch.converged ? 'Treat these numbers with caution. More tracking or a better starting state may help.'
    : consistency === 'larger' ? `Measurements miss the orbit by about ${Math.sqrt(batch.reducedChiSquare).toLocaleString('en', { maximumFractionDigits: 1 })} times the expected noise. A force, manoeuvre or station bias may be missing from the estimator, or the noise may be set too low.${estimate.burnSearch ? '' : ' To look for a manoeuvre nobody entered, turn on “An unplanned manoeuvre” above and estimate again.'} The uncertainties below are too small to trust.`
    : consistency === 'smaller' ? 'Your noise settings are probably too high, so the uncertainties below are larger than they need to be.'
    : 'This is the 1σ uncertainty at the first observation. The leftover errors match the noise you entered.';

  return <>
    <div role="status" className={good ? 'od-panel od-status' : 'od-panel od-status is-warning'}>{good ? <CheckCircle2 size={22} color="#34d399" /> : <AlertTriangle size={22} color="#fbbf24" />}<div><strong>{headline}</strong><p>{explanation}</p></div></div>
    {estimate.burnSearch && <FoundManoeuvre search={estimate.burnSearch} simulated={simulated} />}
    <div className="od-tiles">
      {[
        ['Position uncertainty (1σ)', formatMetres(total)],
        ...(estimate.truthErrorM ? [['Actual position error', formatMetres(Math.hypot(...estimate.truthErrorM))]] : []),
        ['Reduced chi-square', batch.reducedChiSquare.toLocaleString('en', { maximumFractionDigits: 2 }) + ` (expect ${low.toFixed(2)} to ${high.toFixed(2)})`],
        ['Observations', String(observations.length)],
        ['Values set aside', `${batch.rejectedCount} of ${batch.residuals.length}`],
        ['First orbit from', estimate.startStation ? `${estimate.startMethod}, ${estimate.startStation}` : 'Your starting state']
      ].map(([name, value]) => <div key={name} className="od-panel"><span>{name}</span><strong>{value}</strong></div>)}
    </div>

    <section className="od-panel"><h2>How well the orbit fits</h2>
      <p>Each mark is one measurement minus the fitted orbit, divided by its expected noise. A good fit scatters evenly around zero. A curve or drift means the model is missing something.</p>
      <ResidualPlot estimate={estimate} />
      <div className="od-scroll" tabIndex={0} role="region" aria-label="Fit by measurement type"><table><thead><tr><th>Measurement</th><th>Used</th><th>Set aside</th><th>Typical miss (σ)</th></tr></thead><tbody>
        {MEASUREMENT_KINDS.map(kind => {
          const all = batch.residuals.filter(r => r.kind === kind), used = all.filter(r => r.used);
          return all.length > 0 && <tr key={kind}><th scope="row">{KIND_LABELS[kind]}</th><td>{used.length}</td><td>{all.length - used.length}</td><td>{used.length ? Math.sqrt(used.reduce((sum, r) => sum + r.value ** 2, 0) / used.length).toFixed(2) : 'None used'}</td></tr>;
        })}
      </tbody></table></div>
    </section>

    <div className="od-tables">
      <section className="od-panel"><h2>Estimated state</h2><p>{new Date(estimate.epochMs).toISOString().replace('T', ' ').replace('Z', ' UTC')}, TEME frame</p>
        <div className="od-scroll" tabIndex={0} role="region" aria-label="Estimated state"><table><thead><tr><th>Component</th><th>Estimate</th><th>1σ</th></tr></thead><tbody>
          {state.map((value, i) => <tr key={STATE_NAMES[i]}><th scope="row">{STATE_NAMES[i]}</th><td>{i < 3 ? value.toFixed(4) + ' km' : value.toFixed(7) + ' km/s'}</td><td>{i < 3 ? (Math.sqrt(batch.covariance[i][i]) * 1000).toFixed(2) + ' m' : (Math.sqrt(batch.covariance[i][i]) * 1e6).toFixed(2) + ' mm/s'}</td></tr>)}
        </tbody></table></div>
      </section>
      <section className="od-panel"><h2>Orbit shape</h2><p>Osculating values at the first observation.</p>
        <div className="od-scroll" tabIndex={0} role="region" aria-label="Orbit shape"><table><thead><tr><th>Element</th><th>Value</th></tr></thead><tbody>
          {[['Semi-major axis', estimate.elements.semiMajorAxisKm.toFixed(3) + ' km'], ['Eccentricity', estimate.elements.eccentricity.toFixed(6)], ['Inclination', estimate.elements.inclinationDeg.toFixed(4) + '°'],
            ['Ascending node', estimate.elements.raanDeg.toFixed(4) + '°'], ['Lowest altitude', estimate.elements.periapsisAltitudeKm.toFixed(2) + ' km'], ['Highest altitude', estimate.elements.apoapsisAltitudeKm.toFixed(2) + ' km'], ['Period', estimate.elements.periodMin.toFixed(3) + ' min']]
            .map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{value}</td></tr>)}
        </tbody></table></div>
      </section>
    </div>

    {estimate.solved.length > 0 && <Solved values={estimate.solved} />}
    {estimate.unseenBurnsMs.length > 0 && <div className="od-panel od-status is-warning"><AlertTriangle size={20} color="#fbbf24" /><p>No size was estimated for {estimate.unseenBurnsMs.length === 1 ? 'the manoeuvre' : 'the manoeuvres'} at {estimate.unseenBurnsMs.map(utc).join(' and ')}, because there is no tracking on both sides. {estimate.unseenBurnsMs.length === 1 ? 'The size' : 'The sizes'} you entered {estimate.unseenBurnsMs.length === 1 ? 'was' : 'were'} used.</p></div>}

    <section className="od-panel"><h2>Looking ahead</h2>
      <p>How the uncertainty grows after tracking stops. It grows fastest along the track, because a small speed error becomes a timing error. Forces missing from the estimator add error that is not counted here, and so do changes in the air’s density.</p>
      <div className="od-scroll" tabIndex={0} role="region" aria-label="Predicted uncertainty"><table><thead><tr><th>After the last observation</th><th>Radial (1σ)</th><th>Along track (1σ)</th><th>Cross track (1σ)</th>{simulated && <th>Actual error</th>}</tr></thead><tbody>
        {estimate.predictions.map(p => <tr key={p.hoursAfterLast}><th scope="row">{p.hoursAfterLast === 0 ? 'At the last observation' : p.hoursAfterLast + ' hours'}</th>{p.sigmasM.map((s, i) => <td key={i}>{formatMetres(s)}</td>)}{p.errorM && <td>{formatMetres(Math.hypot(...p.errorM))}</td>}</tr>)}
      </tbody></table></div>
    </section>

    <section className="od-panel"><h2>Updating as data arrives</h2>
      <p>An extended Kalman filter starts from the opening passes, then updates the orbit after each new observation. It accepted {filter.acceptedCount} values, turned away {filter.rejectedCount}, and finished {formatMetres(estimate.filterMinusBatchM)} from the full fit.{(estimate.solved.length > 0 || estimate.burnSearch?.burn) && estimate.burnSearch?.status !== 'weak' && ' It uses the values estimated above, so its uncertainty does not include theirs.'}</p>
      {filter.lost && <div className="od-panel od-status is-warning"><AlertTriangle size={20} color="#fbbf24" /><p>The filter lost the orbit and turned away most later data, so its uncertainty below is wrong. This happens when tracking is sparse or the estimator is missing a force. Use the full fit above.</p></div>}
      <FilterPlot estimate={estimate} />
    </section>

    <div className="od-actions">
      <button type="button" className="od-secondary" onClick={() => save(JSON.stringify({ frame: 'TEME', units: { position: 'km', velocity: 'km/s', covariance: 'km and km/s' }, estimate }, null, 2), 'application/json', 'aryaksha-orbit-estimate.json')}><Download size={15} />Download estimate (JSON)</button>
      <button type="button" className="od-secondary" onClick={() => save(observationsToCsv(observations), 'text/csv', 'aryaksha-tracking.csv')}><Download size={15} />Download observations (CSV)</button>
    </div>
  </>;
}

const NO_BURN = {
  none: ['No unplanned manoeuvre found', 'One orbit explains the tracking about as well as any orbit with a sudden change of speed.'],
  push: ['A steady push fits better than a manoeuvre', 'Something acts on the satellite all the time, such as drag or a leak. Turn on air drag or “Steady push” in the estimator and estimate again.'],
  untested: ['Too little tracking to look for a manoeuvre', 'The search needs at least three passes, so that it can compare the orbit before and after.']
};
const clock = (timeMs: number) => new Date(Math.round(timeMs / 60_000) * 60_000).toISOString().slice(0, 16).replace('T', ' ');

function FoundManoeuvre({ search, simulated }: { search: NonNullable<Estimate['burnSearch']>; simulated: boolean }) {
  const { status, burn, between, alternatives, truth } = search;
  if (!burn || !between) {
    const [title, text] = status === 'none' || status === 'push' || status === 'untested' ? NO_BURN[status] : ['No manoeuvre explains the tracking', 'Neither one orbit nor an orbit with one manoeuvre fits. There may be several manoeuvres, or a wrong station location or time.'];
    return <div className={status === 'none' ? 'od-panel od-status' : 'od-panel od-status is-warning'}>{status === 'none' ? <CheckCircle2 size={22} color="#34d399" /> : <AlertTriangle size={22} color="#fbbf24" />}<div><strong>{title}</strong><p>{text}{simulated && truth && ` The simulated satellite did make one at ${clock(truth.timeMs)} UTC.`}</p></div></div>;
  }
  const speed = (v: number) => `${v.toFixed(3)} m/s`;
  return <section className="od-panel" aria-labelledby="od-found"><h2 id="od-found">{status === 'found' ? 'Unplanned manoeuvre found' : 'Possible unplanned manoeuvre'}</h2>
    <p>{status === 'found' ? 'The orbit changes suddenly here, and one manoeuvre explains it. The results below include it.'
      : status === 'weak' ? 'One manoeuvre improves the fit, but it is so small that forces left out of this model could look the same. The results below do not include it.'
      : 'One manoeuvre improves the fit a lot, but the tracking still does not match fully. The results below include it. Treat it with caution.'} No station saw the satellite between {clock(between[0])} and {clock(between[1])} UTC.</p>
    <div className="od-scroll" tabIndex={0} role="region" aria-label="Unplanned manoeuvre"><table><thead><tr><th>Value</th><th>Estimate</th><th>Likely range</th>{simulated && <th>True value</th>}</tr></thead><tbody>
      <tr><th scope="row">Time (UTC)</th><td>{clock(burn.timeMs)}</td><td>{clock(burn.rangeMs[0])} to {clock(burn.rangeMs[1]).slice(clock(burn.rangeMs[0]).slice(0, 10) === clock(burn.rangeMs[1]).slice(0, 10) ? 11 : 0)}</td>{simulated && <td>{truth ? clock(truth.timeMs) : 'No manoeuvre'}</td>}</tr>
      {burn.deltaVMS.map((value, i) => <tr key={BURN_AXES[i]}><th scope="row">Speed {BURN_AXES[i]}</th><td>{speed(value)}</td><td>± {speed(3 * burn.sigmasMS[i])}</td>{simulated && <td>{speed(truth?.deltaVMS[i] ?? 0)}</td>}</tr>)}
    </tbody></table></div>
    {alternatives.length > 0 && <p>The tracking also allows {alternatives.map(other => `${clock(other.timeMs)} UTC (${Math.hypot(...other.deltaVMS).toFixed(2)} m/s)`).join(', ')}. More passes soon after a manoeuvre narrow this down.</p>}
  </section>;
}

const AXES = ['X', 'Y', 'Z'], BURN_AXES = ['away from Earth', 'along the motion', 'across the orbit'];
/** Shows a solved value in the unit people use for it. */
function describe(item: SolvedValue): { name: string; scale: number; unit: string; digits: number } {
  if (item.type === 'drag') return { name: 'Drag coefficient', scale: 1, unit: '', digits: 3 };
  if (item.type === 'push') return { name: `Steady push, ${AXES[item.axis]}`, scale: 1e6, unit: ' µm/s²', digits: 3 };
  if (item.type === 'burn') return { name: `Manoeuvre at ${utc(item.timeMs)}, ${BURN_AXES[item.axis]}`, scale: 1, unit: ' m/s', digits: 4 };
  const name = `${item.station}, ${KIND_LABELS[item.kind].toLowerCase()}`;
  if (item.kind === 'range') return { name, scale: 1000, unit: ' m', digits: 1 };
  if (item.kind === 'rangeRate') return { name, scale: 1e6, unit: ' mm/s', digits: 2 };
  return { name, scale: 1, unit: '°', digits: 4 };
}

function Solved({ values }: { values: SolvedValue[] }) {
  const compare = values[0].truth !== undefined, vague = values.some(item => !item.determined);
  return <section className="od-panel"><h2>Also estimated</h2>
    <p>{values.some(item => item.type === 'bias') && 'A station bias is a constant error in what one station reports. '}{values.some(item => item.type === 'burn') && 'A manoeuvre is given as the speed it added in each direction. '}{values.some(item => item.type === 'push') && 'The steady push keeps one direction in space. '}{vague && '“Not determined” means this tracking cannot show the value. Longer tracking or a lower orbit may help.'}</p>
    <div className="od-scroll" tabIndex={0} role="region" aria-label="Also estimated"><table><thead><tr><th>Value</th><th>Estimate</th><th>1σ</th>{compare && <th>True value</th>}</tr></thead><tbody>
      {values.map(item => {
        const { name, scale, unit, digits } = describe(item), show = (value: number) => (value * scale).toFixed(digits) + unit;
        return <tr key={name}><th scope="row">{name}</th><td>{item.determined ? show(item.value) : 'Not determined'}</td><td>{item.determined ? show(item.sigma) : '–'}</td>{compare && <td>{show(item.truth!)}</td>}</tr>;
      })}
    </tbody></table></div>
  </section>;
}
