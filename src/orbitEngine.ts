import { backendFetch, whenAwake } from './backend';

export type OrbitInput = { altitudeKm: number; inclinationDeg: number; eccentricity: number; elapsedSeconds: number };

const START_LIMIT_MS = 120_000;
const RETRY_GAP_MS = 4_000;

/**
 * The free hosting plan puts the orbit engine to sleep, and it refuses the website server's calls
 * without waking. A request from the visitor's browser does wake it. The answer is not readable
 * from here (no-cors) and is not needed.
 */
export async function wakeOrbitEngine(fetchImpl: typeof fetch = backendFetch): Promise<void> {
  try {
    const { healthUrl } = await (await fetchImpl('/api/mission-analysis/engine')).json();
    if (healthUrl) await fetchImpl(healthUrl, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch { /* Only a wake-up call: the analysis request reports any real failure. */ }
}

export async function runOrbitAnalysis(input: OrbitInput, {
  fetchImpl = backendFetch,
  serverAwake = whenAwake,
  sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); }),
  now = Date.now,
  onStarting = () => {}
}: { fetchImpl?: typeof fetch; serverAwake?: typeof whenAwake; sleep?: (ms: number) => Promise<void>; now?: () => number; onStarting?: (part: 'server' | 'engine') => void } = {}): Promise<unknown> {
  await serverAwake(() => onStarting('server'));
  const deadline = now() + START_LIMIT_MS;
  for (;;) {
    const response = await fetchImpl('/api/mission-analysis/orbit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(input)
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) return payload;
    const message = payload.error || payload.message || `Mission analysis failed (HTTP ${response.status}).`;
    if (!payload.engineStarting) throw new Error(message);
    if (now() + RETRY_GAP_MS > deadline) throw new Error(`The orbit engine did not start within 2 minutes. Try again shortly. (${message})`);
    onStarting('engine');
    // Not awaited: the host may hold this request open for the whole start-up.
    void wakeOrbitEngine(fetchImpl);
    await sleep(RETRY_GAP_MS);
  }
}
