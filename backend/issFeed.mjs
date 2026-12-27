// CelesTrak publishes new element sets every two hours and asks clients to download once per update,
// and to wait at least 15 minutes after an error. See https://celestrak.org/usage-policy.php
const FRESH_MS = 2 * 60 * 60 * 1000;
const ERROR_BACKOFF_MS = 15 * 60 * 1000;
const MAX_EPOCH_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function elementEpochMs(line1) {
  const year = Number(line1.slice(18, 20));
  const day = Number(line1.slice(20, 32));
  if (!Number.isFinite(year) || !Number.isFinite(day) || day < 1) return NaN;
  return Date.UTC(year < 57 ? 2000 + year : 1900 + year, 0, 1) + (day - 1) * 86_400_000;
}

function validateElements({ name, line1, line2 }, now) {
  if (!/^1 25544/.test(line1 ?? '') || !/^2 25544/.test(line2 ?? '')) throw new Error('unexpected element-set payload');
  const age = now - elementEpochMs(line1);
  if (!(Math.abs(age) <= MAX_EPOCH_AGE_MS)) throw new Error('element set is out of date');
  return { name: name || 'ISS (ZARYA)', line1, line2 };
}

const SOURCES = [
  {
    label: 'CelesTrak GP',
    url: 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE',
    async read(response) {
      const lines = (await response.text()).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      return {
        name: lines.find(line => !/^[12] /.test(line)),
        line1: lines.find(line => line.startsWith('1 ')),
        line2: lines.find(line => line.startsWith('2 '))
      };
    }
  },
  {
    label: 'wheretheiss.at',
    url: 'https://api.wheretheiss.at/v1/satellites/25544/tles',
    async read(response) {
      const { header, line1, line2 } = await response.json();
      return { name: header, line1, line2 };
    }
  }
];

export function createIssFeedHandler({ fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 8_000 } = {}) {
  const retryAt = new Map();
  let latest = null;
  let pending = null;

  async function refresh() {
    for (const source of SOURCES) {
      if (now() < (retryAt.get(source.label) ?? 0)) continue;
      try {
        const response = await fetchImpl(source.url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const elements = validateElements(await source.read(response), now());
        latest = { ...elements, fetchedAt: now(), source: source.label };
        return;
      } catch (cause) {
        retryAt.set(source.label, now() + ERROR_BACKOFF_MS);
        console.warn(`ISS feed: ${source.label} failed: ${cause?.message ?? cause}${cause?.cause?.code ? ` (${cause.cause.code})` : ''}`);
      }
    }
  }

  return async function issFeed(_req, res) {
    const cached = latest !== null && now() - latest.fetchedAt < FRESH_MS;
    if (!cached) {
      pending ??= refresh().finally(() => { pending = null; });
      await pending;
    }
    if (!latest) return res.status(502).json({ error: 'Live ISS feed is unavailable. Try again in 15 minutes.' });
    const stale = now() - latest.fetchedAt >= FRESH_MS;
    return res.status(200).json({ ...latest, cached: cached || stale, stale });
  };
}
