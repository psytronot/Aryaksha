import type { ReactNode } from 'react';
import type { Comparison, Verdict } from './comparison';
import { formatPercent, withUnit } from './ui';

const VERDICT_CLASS = { MATCHES: 'pass-text', CLOSE: '', MISSES: 'eval-outside' } as const;
const digits = (row: Comparison) => row.digits ?? (row.quantity.startsWith('Fuel for') || row.id === 'RM-TILT' || row.id === 'RM-PLANE' ? 3 : Math.abs(row.published) >= 600 ? 0 : row.id === 'RM-ORBITS' ? 2 : 1);
const show = (value: number, row: Comparison) => withUnit(value.toLocaleString('en-US', { minimumFractionDigits: digits(row), maximumFractionDigits: digits(row) }).replace('-', '−'), row.unit).replace(' °', '°').trim();
const offBy = (row: Comparison) => `${formatPercent(Math.abs(row.difference))} ${row.difference < 0 ? 'lower' : 'higher'}`;

export const countOf = (rows: Comparison[], verdict: Verdict) => rows.filter(row => row.verdict === verdict).length;

/** Published figure against the app's, grouped by subject. `after` adds something under a group's rows. */
export default function ComparisonRows({ satellite, rows, sources, after = {} }: { satellite: string; rows: Comparison[]; sources: Record<string, { label: string; url: string }>; after?: Record<string, ReactNode> }) {
  return [...new Set(rows.map(row => row.group))].map(group => <section key={group} className="eval-group" aria-label={`${satellite}: ${group}`}>
    <h2>{group}</h2>
    <div className="verification-table">{rows.filter(row => row.group === group).map(row => <div className="eval-row" key={row.id} data-testid={row.id}>
      <div><b>{row.quantity}</b><p>{row.meaning}</p>
        <p>Source: {row.sources.map((id, i) => <span key={id}>{i > 0 && ', '}<a href={sources[id].url} target="_blank" rel="noreferrer">{sources[id].label}</a></span>)}</p></div>
      <dl>
        <dt>{satellite}</dt><dd>{show(row.published, row)}</dd>
        <dt>Aryaksha</dt><dd>{show(row.app, row)}</dd>
        <dt>Difference</dt><dd>{offBy(row)}</dd>
      </dl>
      <strong className={VERDICT_CLASS[row.verdict]}>{row.verdict}</strong>
    </div>)}</div>
    {after[group]}
  </section>);
}
