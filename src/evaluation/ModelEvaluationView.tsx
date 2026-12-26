import { useEffect, useMemo, useState } from 'react';
import { Activity, Download, Orbit, Ruler, TriangleAlert } from 'lucide-react';
import type { Mission, OrbitDesign, Payload, Spacecraft } from '../engineering';
import { modelCards } from '../knowledge/modelCards';
import { benchmarks, runBenchmarks } from './benchmarks';
import { DEFAULT_THRESHOLD, evaluateDetector, FAULTS, type DetectorEvaluation, type Fault } from './detectorEvaluation';
import { missionChecks } from './missionChecks';
import type { BenchmarkResult, Evidence } from './types';
import { Card, EVIDENCE, formatPercent, formatValue, withUnit } from './ui';
import './evaluation.css';

const FAULT_LABELS: Record<Fault, string> = { spike: 'Spikes', step: 'Sudden shift', drift: 'Slow drift', stuck: 'Frozen sensor' };
const VERDICTS = { AGREES: 'AGREES', OUTSIDE: 'OUTSIDE', ERROR: 'DID NOT RUN' } as const;
const modelName = (id: string) => modelCards.find(card => card.id === id)?.name ?? id;

function difference(result: BenchmarkResult) {
  if (result.verdict === 'ERROR') return result.message;
  const limit = result.tolerance.value;
  return result.tolerance.kind === 'relative' && result.relativeError !== null
    ? `${formatPercent(result.relativeError)} off, limit ${formatPercent(limit)}`
    : `${withUnit(formatValue(result.error), result.unit)} off, limit ${withUnit(formatValue(limit), result.unit)}`;
}

export default function ModelEvaluationView({ mission, payload, spacecraft, orbit }: { mission: Mission; payload: Payload; spacecraft: Spacecraft; orbit: OrbitDesign }) {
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
    const url = URL.createObjectURL(new Blob([JSON.stringify({ benchmarks: results, detector }, null, 2)], { type: 'application/json' }));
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
        <p className="eval-text">A lower threshold finds drift sooner but raises more false alarms. The drift that is missed is its first few minutes, while it is still smaller than the noise. Real telemetry will give different figures.</p>
      </>}
    </Card>
  </div>;
}
