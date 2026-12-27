import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Satellite } from 'lucide-react';
import type { MissionDesign } from '../missionFile';
import { ASSUMED, CLOSE_LIMIT, compareRealMission, EO1, heightHistory, MATCH_LIMIT, NOT_COMPARED, SOURCES, type Comparison, type HeightHistory, type HeightPoint } from './realMission';
import { Card, formatPercent, withUnit } from './ui';

const VERDICT_CLASS = { MATCHES: 'pass-text', CLOSE: '', MISSES: 'eval-outside' } as const;
const digits = (row: Comparison) => row.quantity.startsWith('Fuel for') || row.id === 'RM-TILT' || row.id === 'RM-PLANE' ? 3 : Math.abs(row.published) >= 600 ? 0 : row.id === 'RM-ORBITS' ? 2 : 1;
const show = (value: number, row: Comparison) => withUnit(value.toLocaleString('en-US', { minimumFractionDigits: digits(row), maximumFractionDigits: digits(row) }).replace('-', '−'), row.unit).replace(' °', '°').trim();
const day = (time: number) => new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Straight line between the points either side of a time. */
function at(points: HeightPoint[], time: number) {
  const next = points.findIndex(point => point.time >= time);
  if (next <= 0) return points[next < 0 ? points.length - 1 : 0].heightKm;
  const a = points[next - 1], b = points[next];
  return a.heightKm + (b.heightKm - a.heightKm) * (time - a.time) / (b.time - a.time);
}

/** Tracked dates further apart than this are joined by a dashed line, because the real path between them is not known here. */
const GAP = 3 * 365.25 * 86400000;

function HeightChart({ history }: { history: HeightHistory }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const { tracked, app } = history;
  const left = 34, right = 8, top = 12, bottom = 212, high = 690, low = 640;
  const start = tracked[0].time, end = tracked[tracked.length - 1].time;
  const x = (time: number) => left + (time - start) / (end - start) * (width - left - right);
  const y = (km: number) => top + (high - km) / (high - low) * (bottom - top);
  const path = (points: HeightPoint[]) => points.map((point, i) => `${i ? 'L' : 'M'}${x(point.time).toFixed(1)},${y(point.heightKm).toFixed(1)}`).join('');
  const years = [2012, 2014, 2016, 2018, 2020, 2022, 2024, 2026].filter((_, i) => width > 520 || i % 2 === 0);
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const pointer = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setPicked(tracked.reduce((best, point, i) => Math.abs(x(point.time) - pointer) < Math.abs(x(tracked[best].time) - pointer) ? i : best, 0));
  };
  const point = picked === null ? null : tracked[picked];

  return <div ref={box} className="real-chart">
    <p className="real-legend"><span className="is-tracked">Tracked</span><span className="is-app">Aryaksha</span></p>
    <p className="real-readout">{point
      ? <><b>{day(point.time)}</b><span>Tracked {point.heightKm.toFixed(1)} km</span><span>Aryaksha {at(app, point.time).toFixed(1)} km</span></>
      : 'Average height above the equator in km. We have no tracked dates between 2020 and 2026, so that stretch is dashed. Point at the chart to read a date.'}</p>
    <svg width={width} height={bottom + 24} role="img" aria-label={`EO-1’s height after its fuel ran out. Tracking shows it falling from ${tracked[0].heightKm.toFixed(0)} to ${tracked[tracked.length - 1].heightKm.toFixed(0)} km by December 2026. Aryaksha says ${app[app.length - 1].heightKm.toFixed(0)} km. The table below has every date.`}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => setPicked(null)}>
      {[690, 680, 670, 660, 650, 640].map(km => <g key={km}><line x1={left} x2={width - right} y1={y(km)} y2={y(km)} /><text x={left - 6} y={y(km) + 4} textAnchor="end">{km}</text></g>)}
      {years.map(year => <text key={year} x={x(Date.UTC(year, 0, 1))} y={bottom + 18} textAnchor="middle">{year}</text>)}
      {point && <line className="is-cursor" x1={x(point.time)} x2={x(point.time)} y1={top} y2={bottom} />}
      <path className="is-app" d={path(app)} />{tracked.slice(1).map((item, i) => <path key={item.time} className={item.time - tracked[i].time > GAP ? 'is-tracked is-gap' : 'is-tracked'} d={path([tracked[i], item])} />)}
      {tracked.map((item, i) => <circle key={item.time} cx={x(item.time)} cy={y(item.heightKm)} r={i === picked ? 6 : 4} />)}
    </svg>
    <details><summary>Show the heights as a table</summary>
      <div className="eval-scroll" tabIndex={0} role="region" aria-label="EO-1 height by date"><table className="eval-table real-heights">
        <thead><tr><th scope="col">Date</th><th scope="col">Tracked</th><th scope="col">Aryaksha</th></tr></thead>
        <tbody>{tracked.map(item => <tr key={item.time}><th scope="row">{day(item.time)}</th><td>{item.heightKm.toFixed(1)} km</td><td>{at(app, item.time).toFixed(1)} km</td></tr>)}</tbody>
      </table></div>
    </details>
  </div>;
}

export default function RealMissionSection({ onOpen }: { onOpen: (design: MissionDesign) => void }) {
  const { history, result } = useMemo(() => { const history = heightHistory(); return { history, result: compareRealMission(history) }; }, []);
  const { rows, pointing } = result;
  const count = (verdict: Comparison['verdict']) => rows.filter(row => row.verdict === verdict).length;

  return <Card title="A real mission: NASA’s EO-1" icon={<Satellite size={17} />}>
    <p className="eval-text">EO-1 photographed Earth from 2000 to 2017. We rebuilt it here from its published figures and compared the results. Of {rows.length} results, {count('MATCHES')} match within {formatPercent(MATCH_LIMIT)}, {count('CLOSE')} are within {formatPercent(CLOSE_LIMIT)} and {count('MISSES')} miss. Orbit, air drag, camera, total ΔV and ground contact come out well. Burn time and the output of new solar panels do not, so leave extra margin there.</p>
    <div className="know-links real-open"><button type="button" onClick={() => onOpen(EO1)}>Open EO-1 in the app</button></div>

    {[...new Set(rows.map(row => row.group))].map(group => <section key={group} className="eval-group" aria-label={`EO-1: ${group}`}>
      <h2>{group}</h2>
      <div className="verification-table">{rows.filter(row => row.group === group).map(row => <div className="eval-row" key={row.id} data-testid={row.id}>
        <div><b>{row.quantity}</b><p>{row.meaning}</p>
          <p>Source: {row.sources.map((id, i) => <span key={id}>{i > 0 && ', '}<a href={SOURCES[id].url} target="_blank" rel="noreferrer">{SOURCES[id].label}</a></span>)}</p></div>
        <dl>
          <dt>EO-1</dt><dd>{show(row.published, row)}</dd>
          <dt>Aryaksha</dt><dd>{show(row.app, row)}</dd>
          <dt>Difference</dt><dd>{formatPercent(Math.abs(row.difference))} {row.difference < 0 ? 'lower' : 'higher'}</dd>
        </dl>
        <strong className={VERDICT_CLASS[row.verdict]}>{row.verdict}</strong>
      </div>)}</div>
      {group === 'Orbit' && <><h3 className="real-heading">Falling after the fuel ran out</h3><HeightChart history={history} /></>}
    </section>)}

    <section className="eval-group" aria-label="EO-1: pointing">
      <h2>Pointing</h2>
      <p className="eval-text">EO-1 was built to point within 0.02°, or {pointing.actualM.toFixed(0)} m on the ground. The app allows a tenth of the field of view, {pointing.allowedDeg.toFixed(1)}° here, so EO-1 passes. Until December 2026 the app allowed only half a pixel, and would have failed a satellite that took useful images for 16 years. For sharp images the camera also has to drift slower than about {pointing.steadinessDegPerS.toFixed(2)}° per second. We found no published figure to compare that with. Published figures: <a href={SOURCES.eoportal.url} target="_blank" rel="noreferrer">{SOURCES.eoportal.label}</a>.</p>
    </section>

    <section className="eval-group" aria-label="EO-1: not compared">
      <h2>What we could not compare</h2>
      <dl className="real-gaps">{NOT_COMPARED.map(([name, reason]) => <div key={name}><dt>{name}</dt><dd>{reason}</dd></div>)}</dl>
      <p className="eval-text">Some inputs had to be assumed because we found no published figure: {ASSUMED}. One mission is one test. A very different satellite could agree better or worse.</p>
    </section>
  </Card>;
}
