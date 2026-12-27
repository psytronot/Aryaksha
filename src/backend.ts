/**
 * Where the API lives. Empty when the backend serves this page itself. A build hosted as static files
 * sets VITE_API_ORIGIN, because the free backend sleeps when idle and has to be woken from here.
 */
const originOf = (value: string | undefined) => (value?.trim() ? new URL(value.trim()).origin : '');
export const API_ORIGIN = originOf(import.meta.env.VITE_API_ORIGIN);

const START_LIMIT_MS = 120_000;
const PROBE_LIMIT_MS = 30_000;
const PROBE_GAP_MS = 3_000;
/** A backend that answers sooner than this was awake, so the visitor is not told anything. */
const NOTICE_AFTER_MS = 2_500;
/** Shorter than the 15 idle minutes after which the host puts the backend to sleep. */
const AWAKE_FOR_MS = 10 * 60_000;

export function createBackend(origin: string, {
  fetchImpl = (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
  sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); }),
  now = Date.now
}: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number } = {}) {
  let lastAnswer = -Infinity;
  let starting: Promise<void> | null = null;

  const probeUntilAwake = async () => {
    const deadline = now() + START_LIMIT_MS;
    for (;;) {
      try {
        // While asleep the host answers with its own error page. It has no CORS header, so fetch rejects.
        const response = await fetchImpl(`${origin}/api/v1/health`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(PROBE_LIMIT_MS) });
        if (response.ok) { lastAnswer = now(); return; }
      } catch { /* Still starting. */ }
      if (now() + PROBE_GAP_MS > deadline) throw new Error('The Aryaksha server did not start within 2 minutes. Try again shortly.');
      await sleep(PROBE_GAP_MS);
    }
  };

  /** Resolves once the backend answers, waking it if needed. Callers that overlap share one wake-up. */
  const whenAwake = async (onStarting: () => void = () => {}): Promise<void> => {
    if (!origin || now() - lastAnswer < AWAKE_FOR_MS) return;
    starting ??= probeUntilAwake().finally(() => { starting = null; });
    const notice = setTimeout(onStarting, NOTICE_AFTER_MS);
    try { await starting; } finally { clearTimeout(notice); }
  };

  /** fetch() for this app's own /api paths. Other addresses pass straight through. */
  const backendFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!origin || typeof input !== 'string' || !input.startsWith('/api/')) return fetchImpl(input, init);
    await whenAwake();
    const response = await fetchImpl(origin + input, { ...init, mode: 'cors', credentials: 'omit' });
    lastAnswer = now();
    return response;
  };

  return { whenAwake, backendFetch };
}

export const { whenAwake, backendFetch } = createBackend(API_ORIGIN);
