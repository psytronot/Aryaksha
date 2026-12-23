import { useEffect, useRef, useState } from "react";

type Point = { time: number; score: number };
type Props = { name: string; points: Point[]; threshold: number; baselineEnd: number; onset: number | null };

const HEIGHT = 240, LEFT = 44, RIGHT = 12, TOP = 22, BOTTOM = 26;
const clock = (time: number) => new Date(time).toISOString().slice(5, 16).replace("T", " ");

/** Keeps the lowest and highest point of each slice, so short spikes survive in long logs. */
function thin(points: Point[], slices: number): Point[] {
  if (points.length <= slices * 2) return points;
  const size = points.length / slices, out: Point[] = [];
  for (let i = 0; i < slices; i++) {
    const part = points.slice(Math.floor(i * size), Math.floor((i + 1) * size));
    const low = part.reduce((a, b) => b.score < a.score ? b : a), high = part.reduce((a, b) => b.score > a.score ? b : a);
    out.push(...(low === high ? [low] : low.time < high.time ? [low, high] : [high, low]));
  }
  return out;
}

export default function FaultScoreChart({ name, points, threshold, baselineEnd, onset }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<Point | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setHover(null), [points]);
  if (!points.length) return null;

  const shown = thin(points, 400), start = points[0].time, end = Math.max(points[points.length - 1].time, start + 1);
  let low = -1.6 * threshold, high = 1.6 * threshold;
  for (const p of shown) { low = Math.min(low, p.score * 1.05); high = Math.max(high, p.score * 1.05); }
  const x = (time: number) => LEFT + (time - start) / (end - start) * (width - LEFT - RIGHT);
  const y = (score: number) => TOP + (high - score) / (high - low) * (HEIGHT - TOP - BOTTOM);
  const path = shown.map((p, i) => (i ? "L" : "M") + x(p.time).toFixed(1) + " " + y(p.score).toFixed(1)).join("");
  const rough = (high - low) / 4, power = 10 ** Math.floor(Math.log10(rough)), step = power * (rough / power < 1.5 ? 1 : rough / power < 3.5 ? 2 : rough / power < 7.5 ? 5 : 10);
  const ticks: number[] = [];
  for (let value = Math.ceil(low / step) * step; value <= high; value += step) ticks.push(value);
  const move = (event: React.PointerEvent<SVGSVGElement>) => {
    const time = start + (event.clientX - event.currentTarget.getBoundingClientRect().left - LEFT) / (width - LEFT - RIGHT) * (end - start);
    setHover(shown.reduce((a, b) => Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a));
  };
  const text = { fill: "#b5b1c6", fontSize: 12 };
  return <div ref={box} style={{ position: "relative", minWidth: 0 }}>
    <svg width={width} height={HEIGHT} role="img" aria-label={`Difference from normal over time for ${name}, with limits at plus and minus ${threshold}`} style={{ display: "block", touchAction: "pan-y" }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
      <rect x={LEFT} y={TOP} width={Math.max(0, x(baselineEnd) - LEFT)} height={HEIGHT - TOP - BOTTOM} fill="rgba(127,214,190,.07)" />
      <text x={LEFT + 6} y={TOP - 7} style={text}>Healthy period</text>
      {ticks.map(value => <g key={value}><line x1={LEFT} x2={width - RIGHT} y1={y(value)} y2={y(value)} stroke="rgba(196,190,214,.12)" /><text x={LEFT - 7} y={y(value) + 4} textAnchor="end" style={text}>{Number(value.toPrecision(3))}</text></g>)}
      {[threshold, -threshold].map(value => <line key={value} x1={LEFT} x2={width - RIGHT} y1={y(value)} y2={y(value)} stroke="#ffbf5a" strokeDasharray="5 4" />)}
      {onset !== null && <><line x1={x(onset)} x2={x(onset)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="#f5eedf" strokeOpacity={.55} /><text x={x(onset) + (x(onset) > width - 90 ? -6 : 6)} textAnchor={x(onset) > width - 90 ? "end" : "start"} y={TOP - 7} style={text}>Fault seen</text></>}
      <path d={path} fill="none" stroke="#7fd6be" strokeWidth={2} strokeLinejoin="round" />
      <text x={LEFT} y={HEIGHT - 7} style={text}>{clock(start)}</text>
      <text x={width - RIGHT} y={HEIGHT - 7} textAnchor="end" style={text}>{clock(end)} UTC</text>
      {hover && <><line x1={x(hover.time)} x2={x(hover.time)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="#b5b1c6" strokeOpacity={.5} /><circle cx={x(hover.time)} cy={y(hover.score)} r={4.5} fill="#7fd6be" stroke="#151a3a" strokeWidth={2} /></>}
    </svg>
    {hover && <div style={{ position: "absolute", top: TOP + 6, pointerEvents: "none", background: "#151a3c", border: "1px solid rgba(127,214,190,.28)", borderRadius: 8, padding: "7px 10px", fontSize: 13, whiteSpace: "nowrap", ...(x(hover.time) > width / 2 ? { right: width - x(hover.time) + 10 } : { left: x(hover.time) + 10 }) }}><b>{hover.score.toFixed(1)}× normal scatter</b><br /><span style={{ color: "#b5b1c6" }}>{clock(hover.time)} UTC</span></div>}
  </div>;
}
