import { lazy, Suspense, type ReactNode } from 'react';
import NumberInput from '../NumberInput';

const LandLayer = lazy(() => import('../LandLayer'));

const controlId = (label: string) => `fleet-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export function Card({ title, icon, children, className = '' }: { title: string; icon: ReactNode; children: ReactNode; className?: string }) {
  return <section data-context-label={title} className={`card ${className}`}><div className="card-head"><span>{icon}</span><b role="heading" aria-level={2}>{title}</b></div>{children}</section>;
}
function Label({ id, label, unit }: { id: string; label: string; unit?: string }) {
  return <span><label htmlFor={id}><span className="field-label">{label}</span></label><em>{unit}</em></span>;
}
export function NumberField({ label, unit, value, onChange }: { label: string; unit?: string; value: number; onChange: (value: number) => void }) {
  const id = controlId(label);
  return <div data-context-label={label} className="field"><Label id={id} label={label} unit={unit} /><NumberInput id={id} aria-label={label} value={value} onValue={text => onChange(Number(text))} /></div>;
}
export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = controlId(label);
  return <div data-context-label={label} className="field"><Label id={id} label={label} /><input id={id} aria-label={label} value={value} onChange={event => onChange(event.target.value)} /></div>;
}
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const id = controlId(label);
  return <div data-context-label={label} className="field"><Label id={id} label={label} /><select id={id} aria-label={label} value={value} onChange={event => onChange(options.find(option => String(option.value) === event.target.value)!.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>;
}
export function Stat({ label, value }: { label: string; value: string }) {
  return <div data-context-label={label} className="stat-row"><span className="result-label">{label}</span><b>{value}</b></div>;
}

export function duration(seconds: number): string {
  if (seconds <= 0) return 'none';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const hours = Math.floor(minutes / 60) % 24, rest = minutes % 60;
  return [`${Math.floor(minutes / 1440)} days`, hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
}
export const percent = (fraction: number) => fraction > 0 && fraction < .001 ? 'under 0.1%' : fraction < 1 && fraction > .999 ? 'over 99.9%' : fraction === 1 ? '100%' : `${(fraction * 100).toFixed(1)}%`;
export const km = (value: number) => `${Math.round(value).toLocaleString('en-IN')} km`;

export const mapX = (lon: number) => (lon + 180) / 360 * 1000;
export const mapY = (lat: number) => (90 - lat) / 180 * 500;

export function WorldMap({ label, children, under }: { label: string; children: ReactNode; under?: ReactNode }) {
  return <div className="ground-track-wrap"><svg className="ground-track-svg" viewBox="0 0 1000 500" role="img" aria-label={label}>
    <rect width="1000" height="500" fill="#0b0f26" />
    {under}
    <Suspense fallback={null}><LandLayer width={1000} height={500} className="fleet-land" /></Suspense>
    {children}
  </svg></div>;
}

export type SlotPoint = { id: string; raanDeg: number; argLatDeg: number; note?: string; state: 'normal' | 'flagged' | 'off' };

/** Each satellite by plane (across) and place along the orbit (up): the usual way to see a constellation's order. */
export function SlotMap({ points, onToggle, label }: { points: SlotPoint[]; onToggle?: (id: string) => void; label: string }) {
  const x = (deg: number) => 90 + deg / 360 * 592, y = (deg: number) => 312 - deg / 360 * 290;
  const dense = points.length > 400;
  return <svg className="fleet-slots" viewBox="0 0 700 360" role={onToggle ? 'group' : 'img'} aria-label={label}>
    {[0, 90, 180, 270, 360].map(deg => <g key={deg}>
      <line x1={x(deg)} x2={x(deg)} y1={y(360)} y2={y(0)} /><line x1={x(0)} x2={x(360)} y1={y(deg)} y2={y(deg)} />
      <text x={x(deg)} y="332" textAnchor="middle">{deg}°</text><text x="82" y={y(deg) + 5} textAnchor="end">{deg}°</text>
    </g>)}
    <text x="386" y="354" textAnchor="middle">Orbital plane (RAAN)</text>
    <text x="14" y="167" textAnchor="middle" transform="rotate(-90 14 167)">Place along the orbit</text>
    {dense
      ? (['normal', 'flagged'] as const).map(state => <path key={state} className={`fleet-dots ${state}`} d={points.filter(p => p.state === state).map(p => `M${x(p.raanDeg).toFixed(1)} ${y(p.argLatDeg).toFixed(1)}h0`).join('')} />)
      : points.map(point => {
        const mark = <><circle className="hit" cx={x(point.raanDeg)} cy={y(point.argLatDeg)} r="13" /><circle className={`dot ${point.state}`} cx={x(point.raanDeg)} cy={y(point.argLatDeg)} r={point.state === 'flagged' ? 7 : 5} /><title>{point.id}{point.note ? ` · ${point.note}` : ''}</title></>;
        if (!onToggle) return <g key={point.id}>{mark}</g>;
        return <g key={point.id} role="button" tabIndex={0} aria-pressed={point.state === 'off'} aria-label={`Switch off ${point.id}`} onClick={() => onToggle(point.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onToggle(point.id); } }}>{mark}</g>;
      })}
  </svg>;
}
