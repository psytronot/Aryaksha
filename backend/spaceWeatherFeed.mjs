// Daily solar flux and magnetic activity. CelesTrak compiles this file from the GFZ Potsdam and Penticton
// observatory records. As with its other data: one download per update, and a pause after an error.
// Format: https://celestrak.org/SpaceData/SpaceWx-format.php
const SOURCE_URL = 'https://celestrak.org/SpaceData/SW-Last5Years.csv';
const FRESH_MS = 3 * 60 * 60 * 1000;
const ERROR_BACKOFF_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Older readings than this no longer describe the present. */
const MAX_AGE_MS = 7 * DAY_MS;
const AVERAGE_DAYS = 81;
const MEASURED = new Set(['OBS', 'INT']);

const within = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
const age = (reading, now) => now - (Date.parse(`${reading.date}T00:00:00Z`) + DAY_MS);

/** The latest fully measured day. Later rows in the file are forecasts. */
export function parseSpaceWeather(csv, now) {
  const [header, ...lines] = csv.split(/\r?\n/).filter(Boolean).map(line => line.split(','));
  const column = Object.fromEntries((header ?? []).map((name, i) => [name.trim(), i]));
  const read = (row, name) => row[column[name]]?.trim() ? Number(row[column[name]]) : NaN;
  const today = new Date(now).toISOString().slice(0, 10);
  const measured = lines.filter(row => row[column.DATE] < today && MEASURED.has(row[column['F10.7_DATA_TYPE']]) && Number.isFinite(read(row, 'AP_AVG')));
  const last = measured.at(-1);
  if (!last) throw new Error('no measured day in the file');
  const recent = measured.slice(-AVERAGE_DAYS);
  const reading = {
    date: last[column.DATE],
    f107: read(last, 'F10.7_OBS'),
    f107Average: read(last, 'F10.7_OBS_CENTER81'),
    ap: read(last, 'AP_AVG'),
    apAverage: Math.round(10 * recent.reduce((sum, row) => sum + read(row, 'AP_AVG'), 0) / recent.length) / 10
  };
  if (!within(reading.f107, 50, 500) || !within(reading.f107Average, 50, 400) || !within(reading.ap, 0, 400) || !within(reading.apAverage, 0, 400)) throw new Error('unexpected values');
  if (!(age(reading, now) <= MAX_AGE_MS)) throw new Error('the latest measured day is out of date');
  return reading;
}

export function createSpaceWeatherHandler({ fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 25_000 } = {}) {
  let latest = null;
  let retryAt = 0;
  let pending = null;

  async function refresh() {
    try {
      const response = await fetchImpl(SOURCE_URL, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      latest = { ...parseSpaceWeather(await response.text(), now()), fetchedAt: now(), source: 'CelesTrak' };
    } catch (cause) {
      retryAt = now() + ERROR_BACKOFF_MS;
      console.warn(`Space weather feed failed: ${cause?.message ?? cause}${cause?.cause?.code ? ` (${cause.cause.code})` : ''}`);
    }
  }

  return async function spaceWeather(_req, res) {
    const isFresh = () => latest !== null && now() - latest.fetchedAt < FRESH_MS;
    if (!isFresh() && now() >= retryAt) {
      pending ??= refresh().finally(() => { pending = null; });
      await pending;
    }
    if (!latest || age(latest, now()) > MAX_AGE_MS) return res.status(502).json({ error: 'Live space weather is unavailable. Try again in 15 minutes.' });
    return res.status(200).json({ ...latest, stale: !isFresh() });
  };
}
