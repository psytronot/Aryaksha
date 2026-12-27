import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackend } from '../src/backend';

const API = 'https://api.test';
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A host that refuses the first `failures` health checks, as a sleeping free service does. */
function host(failures: number) {
  const urls: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    urls.push(String(input));
    if (String(input).endsWith('/health') && failures-- > 0) throw new TypeError('Failed to fetch');
    return new Response('{}');
  });
  return { urls, fetchImpl, backend: createBackend(API, { fetchImpl: fetchImpl as unknown as typeof fetch }) };
}

describe('calling a backend that may be asleep', () => {
  it('changes nothing when the backend serves the page itself', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('{}')), init = { mode: 'same-origin' as const };
    const backend = createBackend('', { fetchImpl });
    await backend.whenAwake();
    await backend.backendFetch('/api/x', init);
    expect(fetchImpl.mock.calls).toEqual([['/api/x', init]]);
  });

  it('wakes the backend once for overlapping calls, then sends them', async () => {
    const h = host(3), notice = vi.fn();
    const calls = [h.backend.whenAwake(notice), h.backend.backendFetch('/api/a', { mode: 'same-origin' }), h.backend.backendFetch('/api/b')];
    await vi.runAllTimersAsync();
    await Promise.all(calls);
    expect(notice).toHaveBeenCalledOnce();
    expect(h.urls).toEqual([...Array(4).fill(`${API}/api/v1/health`), `${API}/api/a`, `${API}/api/b`]);
    expect(h.fetchImpl).toHaveBeenCalledWith(`${API}/api/a`, { mode: 'cors', credentials: 'omit' });
  });

  it('says nothing when the backend is awake, and checks again only after a long pause', async () => {
    const h = host(0), notice = vi.fn();
    await h.backend.whenAwake(notice);
    await h.backend.whenAwake(notice);
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    expect(h.urls).toHaveLength(1);
    await h.backend.whenAwake(notice);
    expect(h.urls).toHaveLength(2);
    expect(notice).not.toHaveBeenCalled();
  });

  it('gives up after two minutes, and a later call can try again', async () => {
    const h = host(41);
    const failed = expect(h.backend.whenAwake()).rejects.toThrow('did not start within 2 minutes');
    await vi.runAllTimersAsync();
    await failed;
    const retry = h.backend.whenAwake();
    await vi.runAllTimersAsync();
    await expect(retry).resolves.toBeUndefined();
  });

  it('leaves other addresses alone', async () => {
    const h = host(0);
    await h.backend.backendFetch('https://engine.test/health', { mode: 'no-cors' });
    expect(h.fetchImpl.mock.calls).toEqual([['https://engine.test/health', { mode: 'no-cors' }]]);
  });
});
