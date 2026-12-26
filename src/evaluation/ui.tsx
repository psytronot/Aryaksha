import type { ReactNode } from 'react';
import type { Evidence } from './types';

export function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section data-context-label={title} className="card eval-card"><div className="card-head"><span>{icon}</span><b role="heading" aria-level={2}>{title}</b></div>{children}</section>;
}

export const EVIDENCE: Record<Evidence, { label: string; meaning: string }> = {
  PUBLISHED: { label: 'Published', meaning: 'An example or formula printed by someone else.' },
  EXACT: { label: 'Exact', meaning: 'A known exact result, worked out separately from the app’s code.' },
  'CROSS-CHECK': { label: 'Cross-check', meaning: 'A more detailed calculation, partly built on other parts of this app.' },
  CONSISTENCY: { label: 'Consistency only', meaning: 'The model agrees with its own equation. This cannot show the equation is right.' }
};

export function formatValue(value: number) {
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (size < 1e-4 || size >= 1e6) return value.toExponential(2).replace('-', '−').replace('e-', 'e−').replace('e+', 'e');
  return value.toLocaleString('en-US', { maximumFractionDigits: size >= 1000 ? 2 : size >= 1 ? 3 : 5 }).replace('-', '−');
}

export const formatPercent = (fraction: number) => {
  const percent = fraction * 100;
  if (percent === 0) return '0%';
  if (percent < 0.000099) return '< 0.0001%';
  if (percent < 0.1) return `${Number(percent.toPrecision(1))}%`;
  return `${Number(percent.toFixed(percent < 10 ? 1 : 0))}%`;
};

/** Joins a number to its unit. Degrees sit against the number, other units after a space. */
export const withUnit = (value: string, unit: string) => unit === '°' ? `${value}°` : `${value} ${unit}`;
