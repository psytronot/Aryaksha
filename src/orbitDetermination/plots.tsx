import { useEffect, useState } from 'react';
import type { Estimate } from './estimate';
import { MEASUREMENT_KINDS, type MeasurementKind } from './observations';

export const KIND_LABELS: Record<MeasurementKind, string> = { range: 'Range', azimuth: 'Azimuth', elevation: 'Elevation', rangeRate: 'Range rate' };
export const formatMetres = (m: number) => (m >= 10_000 ? (m / 1000).toLocaleString('en', { maximumFractionDigits: m >= 100_000 ? 0 : 1 }) + ' km' : m >= 100 ? Math.round(m).toLocaleString('en') + ' m' : m.toFixed(1) + ' m');
const utc = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

const LEFT = 74, RIGHT = 14;
const NARROW = '(max-width: 600px)';

/** Drawing width in SVG units. Phones get a narrower drawing so that the labels stay readable. */
function usePlotWidth() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW), update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow ? 340 : 720;
}

function timeScale(startMs: number, endMs: number, width: number) {
  const hours = Math.max((endMs - startMs) / 3_600_000, 1 / 60);
  const step = [1 / 60, 1 / 12, 1 / 6, 0.5, 1, 2, 3, 6, 12, 24].find(s => hours / s <= width / 85) ?? 24;
  const minutes = step < 0.5;
  const ticks = Array.from({ length: Math.floor(hours / step + 1e-6) + 1 }, (_, i) => i * step);
  return {
    x: (ms: number) => LEFT + (ms - startMs) / 3_600_000 / hours * (width - LEFT - RIGHT),
    ticks: ticks.map(h => ({ ms: startMs + h * 3_600_000, label: minutes ? String(Math.round(h * 60)) : String(h) })),
    caption: `${minutes ? 'Minutes' : 'Hours'} after the first observation`
  };
}

/** Nearest drawn point to the pointer, in SVG units. */
function nearest<T extends { x: number; y: number }>(event: React.PointerEvent<SVGSVGElement>, points: T[], width: number, height: number, xOnly = false): T | null {
  const box = event.currentTarget.getBoundingClientRect();
  const px = (event.clientX - box.left) / box.width * width, py = (event.clientY - box.top) / box.height * height;
  let best: T | null = null, bestDistance = xOnly ? Infinity : 24;
  for (const point of points) {
    const distance = xOnly ? Math.abs(point.x - px) : Math.hypot(point.x - px, point.y - py);
    if (distance < bestDistance) { best = point; bestDistance = distance; }
  }
  return best;
}

export function ResidualPlot({ estimate }: { estimate: Estimate }) {
  const width = usePlotWidth();
  const [active, setActive] = useState<number | null>(null);
  const residuals = estimate.batch.residuals, kinds = MEASUREMENT_KINDS.filter(kind => residuals.some(r => r.kind === kind));
  const row = 92, top = 8, height = top + kinds.length * row + 40;
  const { x, ticks, caption } = timeScale(residuals[0].timeMs, residuals[residuals.length - 1].timeMs, width);
  const limits = new Map(kinds.map(kind => [kind, Math.max(4, ...residuals.filter(r => r.kind === kind && r.used).map(r => Math.abs(r.value) * 1.1))]));
  const points = residuals.map((r, index) => {
    const limit = limits.get(r.kind)!, middle = top + kinds.indexOf(r.kind) * row + row / 2;
    return { ...r, index, x: x(r.timeMs), y: middle - Math.max(-1, Math.min(1, r.value / limit)) * (row / 2 - 9), outside: Math.abs(r.value) > limit };
  });
  const shown = active === null ? null : points[active];

  return <figure className="od-plot">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Difference between each measurement and the fitted orbit, in units of the expected noise" onPointerMove={event => setActive(nearest(event, points, width, height)?.index ?? null)} onPointerLeave={() => setActive(null)}>
      {ticks.map(tick => <g key={tick.ms}><line className="od-grid" x1={x(tick.ms)} x2={x(tick.ms)} y1={top} y2={height - 34} /><text x={x(tick.ms)} y={height - 20} textAnchor="middle">{tick.label}</text></g>)}
      <text x={(LEFT + width - RIGHT) / 2} y={height - 4} textAnchor="middle">{caption}</text>
      {kinds.map((kind, i) => {
        const y0 = top + i * row, middle = y0 + row / 2, limit = limits.get(kind)!, unit = (row / 2 - 9) / limit;
        return <g key={kind}>
          <rect className="od-band" x={LEFT} width={width - LEFT - RIGHT} y={middle - 3 * unit} height={6 * unit} />
          <line className="od-axis" x1={LEFT} x2={width - RIGHT} y1={middle} y2={middle} />
          <text className="od-row-name" x={0} y={middle - 2}>{KIND_LABELS[kind]}</text>
          <text x={0} y={middle + 13}>±{limit >= 100 ? Math.round(limit).toLocaleString('en') : limit.toFixed(limit < 10 ? 1 : 0)}σ</text>
        </g>;
      })}
      {points.map(p => p.used
        ? <circle key={p.index} className="od-point" cx={p.x} cy={p.y} r={p.index === active ? 5.5 : 3} />
        : <path key={p.index} className="od-rejected" d={`M${p.x - 4} ${p.y - 4}l8 8m0-8l-8 8`} strokeWidth={p.index === active ? 3 : 2} />)}
    </svg>
    <figcaption>
      <span><i className="od-key-point" /> Used</span><span><b className="od-key-cross" aria-hidden="true">×</b> Set aside</span><span><i className="od-key-band" /> Expected spread, ±3σ</span>
      <output>{shown ? <><strong>{shown.value.toFixed(1)}σ</strong> {KIND_LABELS[shown.kind]} from {shown.station}, {utc(shown.timeMs)}</> : 'Point at a measurement to read it.'}</output>
    </figcaption>
  </figure>;
}

export function FilterPlot({ estimate }: { estimate: Estimate }) {
  const width = usePlotWidth();
  const [active, setActive] = useState<number | null>(null);
  const { points } = estimate.filter, errors = estimate.filterErrorsM;
  const height = 260, top = 12, bottom = height - 42;
  const { x, ticks, caption } = timeScale(estimate.epochMs, points[points.length - 1].timeMs, width);
  const values = [...points.map(p => p.sigmaM), ...(errors ?? [])].filter(v => v > 0);
  const low = Math.floor(Math.log10(Math.max(0.1, Math.min(...values)))), high = Math.max(low + 1, Math.ceil(Math.log10(Math.max(...values))));
  const y = (metres: number) => bottom - (Math.log10(Math.max(10 ** low, metres)) - low) / (high - low) * (bottom - top);
  const drawn = points.map((p, index) => ({ index, x: x(p.timeMs), y: y(p.sigmaM), error: errors && y(errors[index]) }));
  const path = (key: 'y' | 'error') => drawn.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p[key]!.toFixed(1)}`).join('');
  const shown = active === null ? null : drawn[active];

  return <figure className="od-plot">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={'Filter position uncertainty over time' + (errors ? ' compared with its actual error' : '')} onPointerMove={event => setActive(nearest(event, drawn, width, height, true)?.index ?? null)} onPointerLeave={() => setActive(null)}>
      {ticks.map(tick => <text key={tick.ms} x={x(tick.ms)} y={bottom + 18} textAnchor="middle">{tick.label}</text>)}
      {Array.from({ length: high - low + 1 }, (_, i) => 10 ** (low + i)).map(value => <g key={value}><line className="od-grid" x1={LEFT} x2={width - RIGHT} y1={y(value)} y2={y(value)} /><text x={LEFT - 10} y={y(value) + 4} textAnchor="end">{value >= 1000 ? value / 1000 + ' km' : value + ' m'}</text></g>)}
      <text x={(LEFT + width - RIGHT) / 2} y={height - 4} textAnchor="middle">{caption}</text>
      {shown && <line className="od-axis" x1={shown.x} x2={shown.x} y1={top} y2={bottom} />}
      {errors && <path className="od-line od-error" d={path('error')} />}
      <path className="od-line od-sigma" d={path('y')} />
      {drawn.map(p => <g key={p.index}>{errors && <circle className="od-error-dot" cx={p.x} cy={p.error} r={p.index === active ? 5 : 2.5} />}<circle className="od-point" cx={p.x} cy={p.y} r={p.index === active ? 5 : 2.5} /></g>)}
    </svg>
    <figcaption>
      <span><i className="od-key-point" /> Uncertainty (1σ)</span>{errors && <span><i className="od-key-error" /> Actual error</span>}
      <output>{active !== null && points[active] ? <><strong>{formatMetres(points[active].sigmaM)}</strong> uncertainty{errors && <>, <strong>{formatMetres(errors[active])}</strong> error</>}, {utc(points[active].timeMs)}</> : 'Point at the chart to read values.'}</output>
    </figcaption>
  </figure>;
}
