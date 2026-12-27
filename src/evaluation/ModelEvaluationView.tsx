import { useEffect, useMemo, useState } from 'react';
import { Activity, Download, Orbit, Ruler, Satellite, Stethoscope, TriangleAlert } from 'lucide-react';
import type { Mission, OrbitDesign, Payload, Spacecraft } from '../engineering';
import { modelCards } from '../knowledge/modelCards';
import { benchmarks, runBenchmarks } from './benchmarks';
import { DEFAULT_THRESHOLD, evaluateDetector, FAULTS, type DetectorEvaluation, type Fault } from './detectorEvaluation';
import type { MissionDesign } from '../missionFile';
import { missionChecks } from './missionChecks';
import type { RealPowerLogResults } from './realPowerLog';
import realPowerLog from './realPowerLogResults.json';
import type { Count, RealTelemetryResults } from './realTelemetry';
import RealMissionSection from './RealMissionSection';
import MinxssSection from './MinxssSection';
import TrmmSection from './TrmmSection';
import realTelemetry from './realTelemetryResults.json';
import type { BenchmarkResult, Evidence } from './types';
import { Card, EVIDENCE, formatPercent, formatValue, withUnit } from './ui';
import './evaluation.css';

const FAULT_LABELS: Record<Fault, string> = { spike: 'Spikes', step: 'Sudden shift', drift: 'Slow drift', stuck: 'Frozen sensor' };
const REAL: RealTelemetryResults = realTelemetry;
const REAL_USED = REAL.scores.find(score => score.threshold === DEFAULT_THRESHOLD)!;
// JSON imports widen '+' and [number, number], so the type is stated here.
const POWER = realPowerLog as RealPowerLogResults;
const POWER_HEALTHY = POWER.added[0].recordings;
const alertsReal = ({ found, falseAlarms }: Count) => found + falseAlarms ? formatPercent(found / (found + falseAlarms)) : 'No alerts';
const VERDICTS = { AGREES: 'AGREES', OUTSIDE: 'OUTSIDE', ERROR: 'DID NOT RUN' } as const;
const modelName = (id: string) => modelCards.find(card => card.id === id)?.name ?? id;

function difference(result: BenchmarkResult) {
  if (result.verdict === 'ERROR') return result.message;
  const limit = result.tolerance.value;
  return result.tolerance.kind === 'relative' && result.relativeError !== null
    ? `${formatPercent(result.relativeError)} off, limit ${formatPercent(limit)}`
    : `${withUnit(formatValue(result.error), result.unit)} off, limit ${withUnit(formatValue(limit), result.unit)}`;
}

export default function ModelEvaluationView({ mission, payload, spacecraft, orbit, onOpen }: { mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign; onOpen: (design: MissionDesign) => void }) {
  const [results, setResults] = useState<BenchmarkResult[] | null>(null);
  const [done, setDone] = useState(0);
  const [detector, setDetector] = useState<DetectorEvaluation | null>(null);
  const [detectorError, setDetectorError] = useState('');

  useEffect(() => {
    let current = true;
    const run = async () => {
      const finished = await runBenchmarks(count => { if (current) setDone(count); });
      if (current) setResults(finished);
      try {
        const evaluation = await evaluateDetector();
        if (current) setDetector(evaluation);
      } catch (cause) {
        if (current) setDetectorError(cause instanceof Error ? cause.message : 'The detector test did not run.');
      }
    };
    void run();
    return () => { current = false; };
  }, []);

  const checks = useMemo(() => {
    try { return missionChecks(mission, payload, spacecraft, orbit); } catch { return null; }
  }, [mission, payload, spacecraft, orbit]);

  const count = (verdict: BenchmarkResult['verdict']) => results ? results.filter(item => item.verdict === verdict).length : '–';
  const concerns = results?.filter(item => item.verdict !== 'AGREES') ?? [];
  const used = detector?.scores.find(score => score.threshold === DEFAULT_THRESHOLD);

  const exportResults = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ benchmarks: results, detector, realTelemetry: REAL, realPowerLog: POWER }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aryaksha-model-evaluation.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return <div className="page">
    <div data-context-label="Model Evaluation" className="page-header">
      <div><small>MODEL EVALUATION</small><h1>How far can you trust the numbers?</h1><p>Each model in Aryaksha is run against an answer that is already known. Verification checks your design. This page checks the models behind it.</p></div>
      <button type="button" className="primary eval-export" disabled={!results || (!detector && !detectorError)} onClick={exportResults}><Download size={15} /> Export results</button>
    </div>

    <div className="verification-summary eval-summary" aria-live="polite">
      <div><small>AGREE</small><b>{count('AGREES')}</b></div>
      <div><small>OUTSIDE</small><b>{count('OUTSIDE')}</b></div>
      <div><small>DID NOT RUN</small><b>{count('ERROR')}</b></div>
      <div className="verification-note"><TriangleAlert size={17} /><span>{results ? 'These are spot checks. Agreement here does not cover every input, and none of it is flight certification.' : `Running check ${Math.min(done + 1, benchmarks.length)} of ${benchmarks.length}…`}</span></div>
    </div>

    {concerns.length > 0 && <Card title="Where to be careful" icon={<TriangleAlert size={17} />}>
      <div className="eval-concerns">{concerns.map(item => <div key={item.id}>
        <b>{item.quantity}</b><strong className="eval-outside">{difference(item)}</strong><p>{item.ifOutside}</p>
      </div>)}</div>
    </Card>}

    <Card title="Your mission: quick model against detailed model" icon={<Orbit size={17} />}>
      {checks ? <div className="eval-mission">{checks.map(check => <div key={check.id}>
        <b>{check.title}</b>
        <dl><dt>Quick model</dt><dd>{check.simple}</dd><dt>Detailed model</dt><dd>{check.detailed}</dd></dl>
        <p>{check.meaning}</p>
      </div>)}</div> : <p className="eval-text">The comparison could not be calculated for this design. Check the inputs in Verification.</p>}
    </Card>

    <RealMissionSection onOpen={onOpen} />

    <TrmmSection onOpen={onOpen} />

    <MinxssSection onOpen={onOpen} />

    <Card title="All checks" icon={<Ruler size={17} />}>
      <dl className="eval-legend">{(Object.keys(EVIDENCE) as Evidence[]).map(key => <div key={key}><dt>{EVIDENCE[key].label}</dt><dd>{EVIDENCE[key].meaning}</dd></div>)}</dl>
      {modelCards.map(card => {
        const rows = results?.filter(item => item.model === card.id) ?? [];
        if (!rows.length) return null;
        return <section key={card.id} className="eval-group" aria-label={card.name}>
          <h2>{card.name}</h2>
          <div className="verification-table">{rows.map(item => <div className="eval-row" key={item.id} data-testid={item.id}>
            <div><b>{item.quantity}</b><p>{item.setup}</p><p><em>{EVIDENCE[item.evidence].label}</em> {item.source}</p></div>
            <dl>
              <dt>Reference</dt><dd>{withUnit(item.reference.map(formatValue).join(', '), item.unit)}</dd>
              <dt>Aryaksha</dt><dd>{withUnit(item.modelValue.map(formatValue).join(', '), item.unit)}</dd>
              <dt>Difference</dt><dd>{difference(item)}</dd>
            </dl>
            <strong className={item.verdict === 'AGREES' ? 'pass-text' : 'eval-outside'}>{VERDICTS[item.verdict]}</strong>
          </div>)}</div>
        </section>;
      })}
    </Card>

    <Card title={`${modelName('telemetry')}: what does it catch?`} icon={<Activity size={17} />}>
      {detectorError && <p role="alert" className="eval-text">{detectorError}</p>}
      {!detector && !detectorError && <p className="eval-text">Testing the detector…</p>}
      {detector && used && <>
        <p className="eval-text">The detector was given {detector.runs} made-up temperature channels with known faults, {detector.samples.toLocaleString('en-US')} readings in total. At the threshold it normally uses, {DEFAULT_THRESHOLD}, it flagged {formatPercent(used.recallByFault.spike)} of spikes, {formatPercent(used.recallByFault.step)} of sudden shifts, {formatPercent(used.recallByFault.drift)} of slow drift and {formatPercent(used.recallByFault.stuck)} of frozen-sensor readings.</p>
        <div className="eval-scroll" tabIndex={0} role="region" aria-label="Detector results by threshold"><table className="eval-table">
          <thead><tr><th scope="col">Threshold</th>{FAULTS.map(fault => <th scope="col" key={fault}>{FAULT_LABELS[fault]} found</th>)}<th scope="col">Alerts that were real</th><th scope="col">False alarms per 1,000</th></tr></thead>
          <tbody>{detector.scores.map(score => <tr key={score.threshold} className={score.threshold === DEFAULT_THRESHOLD ? 'is-default' : undefined}>
            <th scope="row">{score.threshold}{score.threshold === DEFAULT_THRESHOLD && ' (in use)'}</th>
            {FAULTS.map(fault => <td key={fault}>{formatPercent(score.recallByFault[fault])}</td>)}
            <td>{score.precision === null ? 'No alerts' : formatPercent(score.precision)}</td><td>{score.falseAlarmsPer1000.toFixed(1)}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="eval-text">A lower threshold finds drift sooner but raises more false alarms. The drift that is missed is its first few minutes, while it is still smaller than the noise. Real telemetry is harder, as the next section shows.</p>
      </>}
    </Card>

    <Card title={`${modelName('telemetry')}: how does it do on a real satellite?`} icon={<Satellite size={17} />}>
      <p className="eval-text">ESA engineers marked {REAL.stretches.toLocaleString('en-US')} stretches of telemetry from the OPS-SAT satellite as healthy or faulty. The detector’s settings were chosen on part of them. These results are for the {REAL_USED.faulty + REAL_USED.healthy} stretches kept aside. At its usual threshold, {DEFAULT_THRESHOLD}, it raised an alert in {REAL_USED.found} of the {REAL_USED.faulty} faulty stretches, and wrongly in {REAL_USED.falseAlarms} of the {REAL_USED.healthy} healthy ones.</p>
      <div className="eval-scroll" tabIndex={0} role="region" aria-label="Detector results on real telemetry by threshold"><table className="eval-table">
        <thead><tr><th scope="col">Threshold</th><th scope="col">Faulty stretches found</th><th scope="col">Healthy stretches with a false alarm</th><th scope="col">Stretches with an alert that were faulty</th></tr></thead>
        <tbody>{REAL.scores.map(score => <tr key={score.threshold} className={score.threshold === DEFAULT_THRESHOLD ? 'is-default' : undefined}>
          <th scope="row">{score.threshold}{score.threshold === DEFAULT_THRESHOLD && ' (in use)'}</th>
          <td>{formatPercent(score.found / score.faulty)}</td><td>{formatPercent(score.falseAlarms / score.healthy)}</td><td>{alertsReal(score)}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="eval-text">It does well on the magnetic field sensors, with {REAL.byGroup.magnetometers.found} of {REAL.byGroup.magnetometers.faulty} faulty stretches found and {REAL.byGroup.magnetometers.falseAlarms} false alarms in {REAL.byGroup.magnetometers.healthy}. It is weak on the light sensors: {REAL.byGroup.photodiodes.found} of {REAL.byGroup.photodiodes.faulty} found, and {REAL.byGroup.photodiodes.falseAlarms} false alarms in {REAL.byGroup.photodiodes.healthy}. Check any alert on a sensor like that by eye.</p>
      <p className="eval-text">This test also led to a fix. Before it, the detector found only 10 of the {REAL_USED.faulty}, because it missed sudden breaks that stay inside a sensor’s normal range. This is one small satellite and two kinds of sensor, so another spacecraft will give different figures.</p>
      <p className="eval-text">Data: Ruszczak and others, <a href="https://zenodo.org/records/15108715" target="_blank" rel="noreferrer">OPSSAT-AD</a>, version 2, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. The test runs whenever the app’s code is checked, not in your browser.</p>
    </Card>

    <Card title="Fault Diagnosis: how does it do on real satellites?" icon={<Stethoscope size={17} />}>
      <p className="eval-text">Fault Diagnosis was run on {POWER.recordings} recordings of the power system of {POWER.satellites} small BIRDS satellites. They have solar panel and battery readings, but no load current, charge level or sunlight reading. So only {POWER.relationsTested} of its checks could run: whether the battery current follows the panel current. That check can notice {POWER.faultsVisible} of the {POWER.faults} faults in the library. The rest are untested on real data.</p>
      <p className="eval-text">Each recording was compared with the one before it. Of the {POWER.test.recordings} recordings kept aside, {POWER_HEALTHY} raised no alert, {POWER.test.alerts.length} raised one, and {POWER.test.notTested} could not be tested because the recording before had no eclipse or was not steady. In all {POWER.test.alerts.length} alerts the satellite’s power use in eclipse had changed by 0.06 to 0.1 A, and one of them also had a minute of readings at zero. The data does not say whether the changes were planned, so check any such alert against the command log. In the {POWER.tuning.recordings} recordings used to design the check there were {POWER.tuning.alerts.length} alerts, one of them without a visible cause.</p>
      <p className="eval-text">The data does not say when any part failed, so faults were added by calculation to the {POWER_HEALTHY} recordings without an alert. For scale, the battery normally gives about 0.25 A in eclipse.</p>
      <div className="eval-scroll" tabIndex={0} role="region" aria-label="Faults added to real recordings"><table className="eval-table" style={{ minWidth: 0 }}>
        <thead><tr><th scope="col">Added fault</th><th scope="col">Found</th></tr></thead>
        <tbody>{POWER.added.map(fault => <tr key={fault.name + fault.size}><th scope="row" style={{ whiteSpace: 'normal' }}>{fault.name}{fault.size && `, ${fault.size}`}</th><td style={{ whiteSpace: 'nowrap' }}>{fault.named} of {fault.recordings}</td></tr>)}</tbody>
      </table></div>
      <p className="eval-text">Small faults are missed, and a found fault is narrowed to a short list, not to one cause. Two of the satellites also have a dead solar panel. Fault Diagnosis cannot see it, because the panel gave almost no current from the first recording on and there is no sunlight reading to compare it with.</p>
      <p className="eval-text">This test led to two changes: a check that works without a load reading, and a rule that the healthy period must include both sunlight and eclipse. The second was added after the first score, when 8 of the {POWER.test.recordings} recordings raised an alert.</p>
      <p className="eval-text">Data: Jara, Lepcha and others, <a href="https://doi.org/10.1016/j.dib.2022.108697" target="_blank" rel="noreferrer">On-orbit electrical power system dataset of 1U CubeSat constellation</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. The test runs whenever the app’s code is checked, not in your browser.</p>
    </Card>
  </div>;
}
