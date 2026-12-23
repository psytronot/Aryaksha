import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Search } from 'lucide-react';
import { benchmarks, runBenchmark } from '../evaluation/benchmarks';
import type { BenchmarkResult } from '../evaluation/types';
import { EVIDENCE } from '../evaluation/ui';
import { modelCards, type Design, type ModelCard, type WorkspaceId } from './modelCards';
import '../evaluation/evaluation.css';

type Go = (view: WorkspaceId | 'evaluation' | 'instructions') => void;

const searchText = (card: ModelCard) => [
  card.name, card.question, card.equation, card.symbols, ...card.assumptions, card.useFor, card.doNotUseFor,
  ...card.usedIn.map(item => item.label), ...card.sources
].join(' ').toLowerCase();

function Checks({ card, go }: { card: ModelCard; go: Go }) {
  const [results, setResults] = useState<BenchmarkResult[] | null>(null);
  useEffect(() => {
    // Let the card open first: the access check takes a noticeable moment on a phone.
    const id = window.setTimeout(() => setResults(benchmarks.filter(item => item.model === card.id).map(runBenchmark)), 50);
    return () => window.clearTimeout(id);
  }, [card.id]);
  if (card.id === 'telemetry') return <p>Tested on made-up telemetry with known faults. <button type="button" className="eval-link" onClick={() => go('evaluation')}>See what it catches</button></p>;
  if (!results) return <p>Checking…</p>;
  return <>
    <ul>{results.map(item => <li key={item.id}><strong className={item.verdict === 'AGREES' ? 'pass-text' : 'eval-outside'}>{item.verdict === 'AGREES' ? 'Agrees' : item.verdict === 'OUTSIDE' ? 'Outside' : 'Did not run'}</strong> {item.quantity} <small>({EVIDENCE[item.evidence].label.toLowerCase()})</small></li>)}</ul>
    <button type="button" className="eval-link" onClick={() => go('evaluation')}>See the figures in Model Evaluation</button>
  </>;
}

function CardBody({ card, design, go }: { card: ModelCard; design: Design; go: Go }) {
  return <div className="know-body">
    <div className="know-equation"><code>{card.equation}</code><p>{card.symbols}</p></div>
    <section><h3>With your mission</h3><dl className="know-worked">{card.worked(design).map(step => <div key={step.label}><dt>{step.label}</dt><dd>{step.working}</dd><dd><b>{step.result}</b></dd></div>)}</dl></section>
    <div className="know-columns">
      <section><h3>What it assumes</h3><ul>{card.assumptions.map(item => <li key={item}>{item}</li>)}</ul></section>
      <section><h3>Good for</h3><p>{card.useFor}</p><h3>Not good for</h3><p>{card.doNotUseFor}</p></section>
      <section><h3>Checked against</h3><Checks card={card} go={go} /></section>
      <section><h3>Where it comes from</h3><ul>{card.sources.map(item => <li key={item}>{item}</li>)}</ul></section>
    </div>
    <div className="know-links">{card.usedIn.map(item => <button type="button" key={item.view} onClick={() => go(item.view)}>Open {item.label} <ArrowRight size={14} /></button>)}</div>
  </div>;
}

export default function EngineeringKnowledgeView({ go, ...design }: Design & { go: Go }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(modelCards[0].id);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = modelCards.filter(card => words.every(word => searchText(card).includes(word)));

  return <div className="page">
    <div data-context-label="Engineering Knowledge" className="page-header"><div><small>ENGINEERING KNOWLEDGE</small><h1>Know the model before you use its answer.</h1><p>One entry for each model in Aryaksha: its equation, what it leaves out, where it stops working, and an example with your own mission. The <button type="button" className="eval-link" onClick={() => go('instructions')}>glossary</button> explains single terms.</p></div></div>
    <div className="glossary-search know-search"><Search size={15} /><input aria-label="Search models" placeholder="Search a model, symbol or topic…" value={query} onChange={event => setQuery(event.target.value)} /></div>
    <p className="sr-only" role="status">{shown.length} of {modelCards.length} models shown</p>
    {shown.length === 0 && <p className="eval-text">No model matches “{query}”. Try a shorter word, or search the glossary.</p>}
    {shown.map(card => {
      const expanded = open === card.id;
      return <section key={card.id} className="card know-card" aria-label={card.name}>
        <h2><button type="button" aria-expanded={expanded} aria-controls={`know-${card.id}`} onClick={() => setOpen(expanded ? null : card.id)}>
          <BookOpen size={17} /><span><b>{card.name}</b><small>{card.question}</small></span><i aria-hidden="true">{expanded ? '−' : '+'}</i>
        </button></h2>
        <div id={`know-${card.id}`} hidden={!expanded}>{expanded && <CardBody card={card} design={design} go={go} />}</div>
      </section>;
    })}
  </div>;
}
