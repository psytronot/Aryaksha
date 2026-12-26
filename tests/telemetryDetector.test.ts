import { describe, expect, it } from 'vitest';
import { analyzeTelemetryCsv } from '../src/orbitalLabTelemetry';
import { screenChannel } from '../src/telemetryDetector';
import { DEFAULT_THRESHOLD, evaluateDetector } from '../src/evaluation/detectorEvaluation';

function random(seed: number) {
  const uniform = () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}
const minutes = (count: number) => Array.from({ length: count }, (_, k) => k * 60);
const screen = (values: number[]) => screenChannel(minutes(values.length), values, DEFAULT_THRESHOLD);
const channel = (seed: number, value: (k: number, noise: () => number) => number) => { const noise = random(seed); return Array.from({ length: 600 }, (_, k) => value(k, noise)); };

describe('telemetry detector', () => {
  it('finds nearly every kind of fault with few false alarms', async () => {
    const used = (await evaluateDetector()).scores.find(score => score.threshold === DEFAULT_THRESHOLD)!;
    expect(used.recallByFault.spike).toBe(1);
    expect(used.recallByFault.step).toBe(1);
    expect(used.recallByFault.stuck).toBe(1);
    expect(used.recallByFault.drift).toBeGreaterThan(0.8);
    expect(used.falseAlarmsPer1000).toBeLessThan(2);
  });

  it.each<[string, (k: number, noise: () => number) => number]>([
    ['noise', (_, noise) => 20 + noise()],
    ['an orbital cycle', (k, noise) => 5 * Math.sin(k / 15) + 0.3 * noise()],
    ['a coarse sensor', (_, noise) => Math.round(20 + 0.4 * noise())],
    ['an on/off flag', k => k % 95 < 60 ? 1 : 0],
    ['solar current that is zero in every eclipse', (k, noise) => k % 95 < 60 ? 4 + 0.05 * noise() : 0],
    ['a light sensor that peaks at a different height each turn', (k, noise) => { const wave = Math.sin(k / 10); return wave > 0 ? (0.8 + 0.2 * Math.sin(k / 170)) * wave + 0.003 * noise() : 0; }],
    ['a constant', () => 28],
    ['a counter', k => k]
  ])('raises no alarm on healthy %s', (_, value) => {
    for (let seed = 1; seed <= 3; seed++) expect(screen(channel(seed, value)).findings).toEqual([]);
  });

  it('finds the length of the cycle it removes', () => {
    expect(screen(channel(1, (k, noise) => 5 * Math.sin(2 * Math.PI * k / 95) + 0.3 * noise())).cycleSeconds! / 60).toBeCloseTo(95, 0);
  });

  it('names a frozen value and says when it froze, whatever order the rows are in', async () => {
    const values = channel(4, (_, noise) => 20 + noise()).map((value, k, all) => k >= 200 && k < 230 ? all[200] : value);
    const rows = values.map((value, k) => `${new Date(k * 60000).toISOString()},${value}`);
    const { events } = await analyzeTelemetryCsv(['timestamp,temp', ...rows].join('\n'));
    expect(events).toMatchObject([{ kind: 'FROZEN', readings: 30, start: new Date(200 * 60000).toISOString(), end: new Date(229 * 60000).toISOString() }]);
    expect((await analyzeTelemetryCsv(['timestamp,temp', ...[...rows].reverse()].join('\n'))).events).toEqual(events);
  });

  it('finds breaks in a smooth curve although every value is within the usual range', () => {
    const broken = [200, 201, 202, 203, 310, 311, 312, 313, 420, 421, 422, 423];
    const curve = (k: number, noise: () => number) => 3e-5 * Math.sin(k * k / 6000) + 2e-7 * noise();
    expect(screen(channel(7, (k, noise) => broken.includes(k) ? 0 : curve(k, noise))).findings.map(item => [item.index, item.kind])).toEqual(broken.map(k => [k, 'JUMP']));
    expect(screen(channel(7, curve)).findings).toEqual([]);
  });

  it('does not call it a jump when units switch on and off at their own pace', () => {
    const values = channel(8, (k, noise) => 0.5 + (k % 47 < 20 ? 0.8 : 0) + (k % 130 < 70 ? 0.3 : 0) + 0.01 * noise());
    expect(screen(values).findings.filter(item => item.kind === 'JUMP')).toEqual([]);
  });

  it('does not call a held value frozen when the channel often holds it', () => {
    const values = channel(5, (k, noise) => k % 95 < 60 ? 4 + 0.05 * noise() : 0);
    expect(screen(values).findings.filter(item => item.kind === 'FROZEN')).toEqual([]);
  });

  it('finds a shift smaller than any single reading could show', () => {
    const found = screen(channel(6, (k, noise) => 20 + noise() + (k >= 480 ? 3.5 : 0))).findings.filter(item => item.kind === 'SHIFT').map(item => item.index);
    expect(found.length).toBeGreaterThan(100);
    expect(Math.min(...found)).toBeGreaterThan(465);
  });
});
