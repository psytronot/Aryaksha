import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dices, Info, ListChecks, Play, RefreshCw, SlidersHorizontal, Square, TriangleAlert } from 'lucide-react';
import { ButtonProgress } from './interfaceMotion';
import NumberInput from './NumberInput';
import type { StudyReply } from './uncertainty.worker';
import {
  CHECKS, chanceText, designError, designValue, inputRange, LONG_YEARS, spreadError, spreadUnit, startingSpreads, summarise, VARIED_INPUTS,
  type CheckSummary, type Design, type Outcome, type Quantity, type QuantitySummary, type Spreads, type Study, type StudyRequest
} from './uncertainty';
import './result-confidence.css';

/** What NASA's EO-1 showed about the calculations. A unit test keeps these in step with src/evaluation/realMission.ts. */
export const EO1_RECORD = { results: 14, within5: 10, within20: 2, missed: 2 };

// Kept while the app is open, so that a person can change the design and come back to the same settings.
let kept: { spreads: Spreads; runs: number } = { spreads: startingSpreads(), runs: 500 };

const GROUPS = [['payload', 'Payload'], ['spacecraft', 'Spacecraft'], ['orbit', 'Orbit reached'], ['air', 'Space weather']] as const;
const minus = (text: string) => text.replace('-', '−');
const short = (value: number) => minus(String(Number(value.toPrecision(4))));
const withUnit = (text: string, unit: string) => unit === 'fraction' ? text : unit === '%' ? `${text}%` : `${text} ${unit}`;
const countText = (count: number) => `${count} check${count === 1 ? '' : 's'}`;

function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="card" aria-label={title}><div className="card-head"><span>{icon}</span><b role="heading" aria-level={2}>{title}</b></div>{children}</section>;
}

function valueText(value: number, quantity: Quantity): string {
  if (Number.isNaN(value)) return 'N/A';
  if (value === Infinity) return quantity.id === 'years' ? `over ${LONG_YEARS} years` : 'over 2 days';
  const digits = Math.abs(value) >= 1000 ? 0 : quantity.digits, rounded = value.toFixed(digits);
  return `${Number(rounded) === 0 ? (0).toFixed(digits) : minus(rounded)} ${quantity.unit}`;
}

function rangeText({ low, high, quantity }: QuantitySummary): string {
  const from = valueText(low, quantity), to = valueText(high, quantity);
  if (from === to) return from;
  return `${low === Infinity || Number.isNaN(low) || high === Infinity ? from : from.slice(0, from.length - quantity.unit.length - 1)} to ${to}`;
}

/** The likely range against the limit. Every figure it shows is also written beside it. */
function RangeStrip({ low, high, design, limit, quantity }: QuantitySummary) {
  const known = [low, high, design, limit].filter(Number.isFinite);
  if (Number.isNaN(low) || !known.length) return null;
  const least = Math.min(...known), most = Math.max(...known), pad = (most - least || Math.abs(most) || 1) * 0.12;
  const start = least - pad, end = most + pad, at = (value: number) => Math.max(0, Math.min(100, (value - start) / (end - start) * 100));
  const edge = at(limit), left = at(low), right = at(high);
  return <div className="rc-strip" aria-hidden="true">
    <i className="rc-good" style={quantity.good === 'high' ? { left: `${edge}%`, right: 0 } : { left: 0, width: `${edge}%` }} />
    <i className="rc-range" style={{ left: `min(${left}%, 100% - 4px)`, width: `max(4px, ${right - left}%)` }} />
    <i className="rc-limit" style={{ left: `${edge}%` }} />
    <i className="rc-design" style={{ left: `${at(design)}%` }} />
  </div>;
}

function CheckRow({ check, runs }: { check: CheckSummary; runs: number }) {
  const share = check.passed / runs;
  return <li className="rc-check">
    <div className="rc-name"><small>{check.info.id}</small><h3>{check.info.name}</h3></div>
    <div className="rc-chance"><b className={share >= 0.95 ? 'pass-text' : share < 0.05 ? 'fail-text' : undefined}>{chanceText(check.passed, runs)}</b><small>chance of passing</small><small>Your design: {check.designPasses ? 'PASS' : 'FAIL'}</small></div>
    <div className="rc-quantities">{check.quantities.map(item => <div key={item.quantity.id}>
      <p><span>{item.quantity.name}</span><b>{rangeText(item)}</b></p>
      <RangeStrip {...item} />
      <p className="rc-reference"><span>Your design {valueText(item.design, item.quantity)}</span><span>Limit {item.quantity.good === 'low' ? 'at most' : 'at least'} {valueText(item.limit, item.quantity)}</span></p>
    </div>)}</div>
  </li>;
}

function Results({ study, name, stale }: { study: Study; name: string; stale: boolean }) {
  const { runs, checks } = study, sure = checks.filter(check => check.passed / runs >= 0.95).length, unlikely = checks.filter(check => check.passed / runs < 0.05).length;
  return <div className={stale ? 'rc-results is-stale' : 'rc-results'} data-testid="confidence-results">
    <div className="state-card rc-summary">
      <div><small>ALL {CHECKS.length} CHECKS PASS TOGETHER</small><b>{chanceText(study.allPassed, runs)}</b></div>
      <div><small>PASS AT LEAST 95% OF THE TIME</small><b>{countText(sure)}</b></div>
      <div><small>COULD GO EITHER WAY</small><b>{countText(checks.length - sure - unlikely)}</b></div>
      <div><small>PASS LESS THAN 5% OF THE TIME</small><b>{countText(unlikely)}</b></div>
    </div>
    <Card title="Likely range of each result" icon={<ListChecks size={17} />}>
      <p className="rc-text">From {runs.toLocaleString('en-US')} versions of {name}. In 19 of every 20, the result was inside the range shown.</p>
      <p className="rc-key"><span><i className="rc-range" />Likely range</span><span><i className="rc-design" />Your design</span><span><i className="rc-limit" />Limit</span><span><i className="rc-good" />Passes here</span></p>
      <ul className="rc-checks">{checks.map(check => <CheckRow key={check.info.id} check={check} runs={runs} />)}</ul>
      {study.impossible > 0 && <p className="rc-text">{study.impossible} of the runs had inputs that cannot fly, such as an orbit that hits Earth.</p>}
    </Card>
  </div>;
}

type Props = Design & { onOpenEvaluation: () => void };

export default function ResultConfidenceView({ mission, payload, spacecraft, orbit, onOpenEvaluation }: Props) {
  const design = useMemo<Design>(() => ({ mission, payload, spacecraft, orbit }), [mission, payload, spacecraft, orbit]);
  const [spreads, setSpreads] = useState(kept.spreads);
  const [runs, setRuns] = useState(kept.runs);
  useEffect(() => { kept = { spreads, runs }; }, [spreads, runs]);
  const [progress, setProgress] = useState<number | null>(null);
  const [failure, setFailure] = useState('');
  const [shown, setShown] = useState<{ key: string; study: Study; name: string } | null>(null);
  const workers = useRef<Worker[]>([]);
  const results = useRef<HTMLDivElement>(null);
  const runsId = useId();

  const key = useMemo(() => JSON.stringify([design, spreads, runs]), [design, spreads, runs]);
  const designIssue = useMemo(() => designError(design), [design]);
  const issue = designIssue ?? spreadError(spreads);
  const busy = progress !== null, stale = shown !== null && shown.key !== key;
  const name = mission.name.trim() || 'your mission';

  const stop = () => { workers.current.forEach(worker => worker.terminate()); workers.current = []; setProgress(null); };
  // Leaving the page ends the work, and so does a design that changes underneath it.
  useEffect(() => stop, [design]);

  const run = () => {
    stop(); setFailure(''); setProgress(0);
    // One processor stays free for the page.
    const share = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    const done = new Array<number>(share).fill(0), parts = new Array<Outcome[] | null>(share).fill(null);
    const fail = (message: string) => { stop(); setFailure(message); };
    try {
      workers.current = parts.map((_, k) => {
        const worker = new Worker(new URL('./uncertainty.worker.ts', import.meta.url), { type: 'module' });
        const first = Math.floor(runs * k / share), count = Math.floor(runs * (k + 1) / share) - first;
        worker.onerror = () => fail('The runs could not start. Reload the page and try again.');
        worker.onmessage = (event: MessageEvent<StudyReply>) => {
          const reply = event.data;
          if ('error' in reply) { fail(reply.error); return; }
          if ('outcomes' in reply) { parts[k] = reply.outcomes; done[k] = count; } else done[k] = reply.done;
          setProgress(done.reduce((sum, value) => sum + value, 0) / runs);
          if (parts.every(Boolean)) { stop(); setShown({ key, name, study: summarise(design, parts.flatMap(part => part!)) }); }
        };
        worker.postMessage({ design, spreads, first, count } satisfies StudyRequest);
        return worker;
      });
    } catch { fail('This browser could not start the runs.'); }
  };

  const runButton = (text: string, onClick: () => void) => <button type="button" className="primary" onClick={onClick} disabled={!!issue || busy}>{busy && <ButtonProgress fraction={progress} />}{busy ? <RefreshCw size={15} className="busy-spin" /> : <Play size={15} />} {text}</button>;

  return <div className="page rc-page">
    <div className="page-header" data-context-label="Result Confidence"><div><small>RESULT CONFIDENCE</small><h1>See how sure each result is.</h1><p>Aryaksha calculates {name} many times, changing the inputs a little each time. You see the range each result is likely to fall in, and the chance of passing each check.</p></div></div>

    <div className="rc-actions">
      {runButton(`Run ${runs.toLocaleString('en-US')} versions`, run)}
      {busy && <button type="button" className="rc-button" onClick={stop}><Square size={13} /> Stop</button>}
      <span className="rc-runs"><label htmlFor={runsId}>Versions</label><select id={runsId} value={runs} disabled={busy} onChange={event => setRuns(Number(event.target.value))}><option value={200}>200 (quick)</option><option value={500}>500</option><option value={2000}>2,000 (steadier)</option></select></span>
      <span role="status">{busy ? `Calculating… ${Math.round(progress * 100)}%` : stale ? 'The inputs have changed. Run again to update the results.' : ''}</span>
    </div>
    {(issue || failure) && <div className="orbit-input-alert" role="alert"><TriangleAlert size={16} /><span>{issue ?? failure}</span></div>}

    <div className="rc-limits"><Info size={17} aria-hidden="true" /><p><b>These ranges cover uncertainty in your inputs. They do not cover errors in the calculations.</b> When we rebuilt NASA’s EO-1 satellite here, {EO1_RECORD.within5} of {EO1_RECORD.results} results came within 5% of the real figures, {EO1_RECORD.within20} within 20%, and {EO1_RECORD.missed} missed. A result can have a narrow range and still be wrong.</p><button type="button" className="rc-button" onClick={onOpenEvaluation}>See the known errors</button></div>

    <div ref={results} className="rc-anchor">{shown ? <Results study={shown.study} name={shown.name} stale={stale} />
      : <p className="rc-empty"><Dices size={18} aria-hidden="true" /> No results yet. Check the spreads below, then run the versions.</p>}</div>

    <Card title="How far could each input be off?" icon={<SlidersHorizontal size={17} />}>
      <p className="rc-text">We take the true value to be within the spread 19 times out of 20, and most often near your design value. The starting spreads are our own assumptions for an early design, so replace them with yours. Use 0 to hold an input fixed. Requirements stay fixed.</p>
      {GROUPS.map(([part, title]) => <fieldset className="rc-group" key={part}><legend>{title}</legend><div className="rc-fields">
        {VARIED_INPUTS.filter(input => input.part === part).map(input => {
          const value = designValue(design, input), spread = spreads[input.id], valid = Number.isFinite(spread) && spread >= 0;
          const [low, high] = valid ? inputRange(value, input, spread) : [value, value];
          return <div className="field" key={input.id}><span><label htmlFor={`rc-${input.id}`}><span className="field-label">{input.label}</span></label><em>{spreadUnit(input)}</em></span>
            <NumberInput id={`rc-${input.id}`} aria-describedby={`rc-${input.id}-range`} min={input.kind === 'factor' ? 1 : 0} step="any" value={spread} onValue={text => setSpreads(current => ({ ...current, [input.id]: text.trim() === '' ? NaN : Number(text) }))} />
            <small id={`rc-${input.id}-range`}>{input.part === 'air' ? `${short(low)} to ${short(high)} times medium solar activity` : low === high ? `Fixed at ${withUnit(short(value), input.unit)}` : withUnit(`${short(low)} to ${short(high)}`, input.unit)}</small></div>;
        })}
      </div></fieldset>)}
      <div className="rc-actions">
        {runButton('Run with these spreads', () => { run(); results.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); })}
        <button type="button" className="rc-button" disabled={busy} onClick={() => setSpreads(startingSpreads())}>Use the starting spreads</button>
      </div>
    </Card>

    <Card title="How to read this" icon={<Info size={17} />}>
      <ul className="rc-notes">
        <li>The chance is the share of versions that passed. More versions make it steadier: with 500, a chance near 50% can be off by about 4 points, with 2,000 by about 2.</li>
        <li>Each input varies on its own. If two of yours tend to be wrong together, such as mass and power, the real range is wider or narrower than shown.</li>
        <li>Revisit is searched over two days, as on the Verification page. With fewer than two passes in that time it shows “over 2 days” and does not pass.</li>
        <li>True anomaly is where the spacecraft starts along its orbit. That is not known before launch, so it starts out varying over the whole orbit.</li>
        <li>Propellant uses the starting settings of Operations &amp; Resources and air for medium solar activity. Settings you changed on that page are not used here.</li>
        <li>The same inputs always give the same answer, so a change in the results comes from a change you made.</li>
      </ul>
    </Card>
  </div>;
}
