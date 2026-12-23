// Statuses the host can return before the engine itself has answered. A normal cold start holds the
// request open instead, so quick failures get only a few retries and a broken service is reported soon.
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const RETRY_DELAYS_MS = [2_000, 5_000];

export class OrekitUnavailableError extends Error {}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function retryAfterMs(response) {
  const seconds = Number(response.headers?.get?.('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

/**
 * Orbit analysis is a pure calculation, so repeating the POST is safe.
 * All attempts share one deadline.
 */
export async function requestOrbitAnalysis(serviceUrl, input, {
  fetchImpl = globalThis.fetch,
  sleep = wait,
  now = Date.now,
  deadlineMs = 90_000
} = {}) {
  const deadline = now() + deadlineMs;
  let lastFailure = 'could not be reached';

  for (let attempt = 0; ; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, deadline - now()));
    let delay = RETRY_DELAYS_MS[attempt] ?? Infinity;
    try {
      const response = await fetchImpl(`${serviceUrl}/api/v1/orbit/analysis`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(input),
        signal: controller.signal
      });
      if (response.ok) return await response.json();
      lastFailure = `returned HTTP ${response.status}`;
      if (!RETRYABLE_STATUSES.has(response.status)) {
        throw new OrekitUnavailableError(`Orekit service ${lastFailure}.`);
      }
      delay = Math.max(delay, retryAfterMs(response));
      response.body?.cancel().catch(() => {});
    } catch (cause) {
      if (cause instanceof OrekitUnavailableError) throw cause;
      if (cause instanceof SyntaxError) throw new OrekitUnavailableError('Orekit service returned an invalid analysis response.');
      if (controller.signal.aborted) {
        throw new OrekitUnavailableError(`Orekit service did not answer within ${Math.round(deadlineMs / 1000)} seconds. It may still be starting; try again in a minute.`);
      }
      lastFailure = 'could not be reached';
    } finally {
      clearTimeout(timer);
    }

    if (now() + delay >= deadline) {
      throw new OrekitUnavailableError(`Orekit service ${lastFailure} after ${attempt + 1} attempt(s). Check its status and logs on the hosting dashboard.`);
    }
    await sleep(delay);
  }
}
