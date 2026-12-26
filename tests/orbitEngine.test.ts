import { describe, expect, it, vi } from 'vitest';
import { runOrbitAnalysis, wakeOrbitEngine } from '../src/orbitEngine';

const input = { altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, elapsedSeconds: 0 };
const HEALTH = 'https://engine.test/api/v1/health';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const starting = () => json(502, { error: 'Orekit service returned HTTP 429 after 3 attempt(s).', engineStarting: true });

function harness(analysis: () => Response, wake: () => Promise<Response> = async () => new Response()) {
  let clock = 0;
  const calls = { analysis: 0, wake: 0 };
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    if (url === '/api/mission-analysis/engine') return json(200, { healthUrl: HEALTH });
    if (url === HEALTH) { calls.wake += 1; return wake(); }
    calls.analysis += 1;
    return analysis();
  });
  return { calls, deps: { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async (ms: number) => { clock += ms; }, now: () => clock }, fetchImpl, elapsed: () => clock };
}

describe('orbit engine wake-up', () => {
  it('asks the engine for its health from the browser without reading the answer', async () => {
    const h = harness(() => json(200, {}));
    await wakeOrbitEngine(h.deps.fetchImpl);
    expect(h.fetchImpl).toHaveBeenLastCalledWith(HEALTH, expect.objectContaining({ mode: 'no-cors', credentials: 'omit' }));
  });

  it('does not fail when the engine address is missing or the wake call is blocked', async () => {
    await expect(wakeOrbitEngine((async () => json(200, { healthUrl: null })) as typeof fetch)).resolves.toBeUndefined();
    const h = harness(() => json(200, {}), async () => { throw new TypeError('blocked'); });
    await expect(wakeOrbitEngine(h.deps.fetchImpl)).resolves.toBeUndefined();
  });

  it('keeps waking and retrying until a sleeping engine answers', async () => {
    let n = 0;
    const h = harness(() => (++n < 4 ? starting() : json(200, { valid: true })));
    const onStarting = vi.fn();
    await expect(runOrbitAnalysis(input, { ...h.deps, onStarting })).resolves.toEqual({ valid: true });
    expect(h.calls).toEqual({ analysis: 4, wake: 3 });
    expect(onStarting).toHaveBeenCalled();
  });

  it('retries even while the wake call itself is still open', async () => {
    let n = 0;
    const h = harness(() => (++n < 2 ? starting() : json(200, { valid: true })), () => new Promise(() => {}));
    await expect(runOrbitAnalysis(input, h.deps)).resolves.toEqual({ valid: true });
  });

  it('stops after the time limit and says so', async () => {
    const h = harness(starting);
    await expect(runOrbitAnalysis(input, h.deps)).rejects.toThrow('did not start within 2 minutes');
    expect(h.elapsed()).toBeLessThanOrEqual(120_000);
  });

  it('reports other errors at once', async () => {
    const h = harness(() => json(400, { error: 'Altitude is out of range.' }));
    await expect(runOrbitAnalysis(input, h.deps)).rejects.toThrow('Altitude is out of range.');
    expect(h.calls).toEqual({ analysis: 1, wake: 0 });
  });
});
