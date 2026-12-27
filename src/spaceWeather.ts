import { useEffect, useState } from 'react';
import { activityIndex, atmosphericDensity, MEDIUM_ACTIVITY, type SolarActivity } from './orbitalLabDynamics';

/** The latest measured day and 81-day averages. `stale` means the last update could not be downloaded. */
export type SpaceWeather = SolarActivity & { date: string; apAverage: number; source: string; stale: boolean };
export type SpaceWeatherState = { status: 'loading' | 'live' | 'unavailable'; data: SpaceWeather | null };
/** 'cautious' takes whichever of live and medium activity gives more drag. A quiet Sun today says little about years ahead. */
export type DensityChoice = 'live' | 'medium' | 'cautious';
/** Drag over hours follows the latest day. A budget over years must not be set by one storm, so it follows the averages. */
export type DensityPeriod = 'day' | 'mission';

// Daily solar flux and magnetic activity. CelesTrak compiles this file from the GFZ Potsdam and Penticton
// observatory records. The browser reads it directly, like the satellite catalogue, because CelesTrak does
// not accept connections from the server's host. As CelesTrak asks: one download per update, and a pause after an error.
// Format: https://celestrak.org/SpaceData/SpaceWx-format.php
const SOURCE_URL = 'https://celestrak.org/SpaceData/SW-Last5Years.csv';
const STORAGE_KEY = 'orbital-lab-space-weather';
const RETRY_MS = 15 * 60_000;
const REFRESH_MS = 3 * 60 * 60_000;
const TIMEOUT_MS = 25_000;
const DAY_MS = 24 * 60 * 60_000;
/** Older readings than this no longer describe the present. */
const MAX_AGE_MS = 7 * DAY_MS;
const AVERAGE_DAYS = 81;
const MEASURED = new Set(['OBS', 'INT']);

type Reading = Omit<SpaceWeather, 'stale'>;
type Saved = { reading: Reading; fetchedAt: number };

const within = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;

function checkReading(reading: Reading, now: number): Reading {
  if (!within(reading.f107, 50, 500) || !within(reading.f107Average, 50, 400) || !within(reading.ap, 0, 400) || !within(reading.apAverage, 0, 400)) throw new Error('unexpected values');
  if (!(now - (Date.parse(`${reading.date}T00:00:00Z`) + DAY_MS) <= MAX_AGE_MS)) throw new Error('the latest measured day is out of date');
  return reading;
}

/** The latest fully measured day. Later rows in the file are forecasts. */
export function parseSpaceWeather(csv: string, now: number): Reading {
  const [header, ...lines] = csv.split(/\r?\n/).filter(Boolean).map(line => line.split(','));
  const column = Object.fromEntries((header ?? []).map((name, i) => [name.trim(), i]));
  const read = (row: string[], name: string) => row[column[name]]?.trim() ? Number(row[column[name]]) : NaN;
  const today = new Date(now).toISOString().slice(0, 10);
  const measured = lines.filter(row => row[column.DATE] < today && MEASURED.has(row[column['F10.7_DATA_TYPE']]) && Number.isFinite(read(row, 'AP_AVG')));
  const last = measured.at(-1);
  if (!last) throw new Error('no measured day in the file');
  const recent = measured.slice(-AVERAGE_DAYS);
  return checkReading({
    date: last[column.DATE],
    f107: read(last, 'F10.7_OBS'),
    f107Average: read(last, 'F10.7_OBS_CENTER81'),
    ap: read(last, 'AP_AVG'),
    apAverage: Math.round(10 * recent.reduce((sum, row) => sum + read(row, 'AP_AVG'), 0) / recent.length) / 10,
    source: 'CelesTrak'
  }, now);
}

const browserStorage = () => { try { return globalThis.localStorage; } catch { return undefined; } };

export function createSpaceWeatherLoader(fetchImpl: typeof fetch = (...request) => fetch(...request), now = Date.now, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = browserStorage()) {
  let pending: Promise<SpaceWeather | null> | null = null;
  let askAgainAt = 0;

  function recall(): Saved | null {
    try {
      const { reading, fetchedAt } = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') as Saved;
      if (!(fetchedAt <= now())) return null;
      const { date, f107, f107Average, ap, apAverage } = reading;
      return { reading: checkReading({ date, f107, f107Average, ap, apAverage, source: 'CelesTrak' }, now()), fetchedAt };
    } catch { return null; }
  }

  /** Null when there is no usable reading. Pages opened close together share one request. */
  return function load(): Promise<SpaceWeather | null> {
    if (pending && now() < askAgainAt) return pending;
    askAgainAt = Infinity;
    pending = (async () => {
      const saved = recall();
      if (saved && now() < saved.fetchedAt + REFRESH_MS) {
        askAgainAt = saved.fetchedAt + REFRESH_MS;
        return { ...saved.reading, stale: false };
      }
      try {
        const response = await fetchImpl(SOURCE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const reading = parseSpaceWeather(await response.text(), now());
        try { storage?.setItem(STORAGE_KEY, JSON.stringify({ reading, fetchedAt: now() })); } catch { /* Storage is full or blocked. */ }
        askAgainAt = now() + REFRESH_MS;
        return { ...reading, stale: false };
      } catch {
        askAgainAt = now() + RETRY_MS;
        return saved && { ...saved.reading, stale: true };
      }
    })();
    return pending;
  };
}

const loadSpaceWeather = createSpaceWeatherLoader();

export function useSpaceWeather(): SpaceWeatherState {
  const [state, setState] = useState<SpaceWeatherState>({ status: 'loading', data: null });
  useEffect(() => {
    let current = true;
    void loadSpaceWeather().then(data => { if (current) setState({ status: data ? 'live' : 'unavailable', data }); });
    return () => { current = false; };
  }, []);
  return state;
}

/** The activity index to calculate with. Undefined means medium solar activity. */
export function chosenActivity({ data }: SpaceWeatherState, choice: DensityChoice, period: DensityPeriod): number | undefined {
  if (choice === 'medium' || !data) return undefined;
  const live = activityIndex(period === 'day' ? data : { f107: data.f107Average, f107Average: data.f107Average, ap: data.apAverage });
  return choice === 'cautious' && live <= MEDIUM_ACTIVITY ? undefined : live;
}

const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Says which conditions a result uses, so a fallback is never mistaken for live data. */
export function describeDensity(state: SpaceWeatherState, choice: DensityChoice, period: DensityPeriod, altitudeKm: number): string {
  if (choice === 'medium') return 'Using medium solar activity (F10.7 = 140), not today’s conditions.';
  const { data } = state;
  if (!data) return `${state.status === 'loading' ? 'Loading live space weather. Until it arrives' : 'Live space weather is unavailable, so'} this uses medium solar activity (F10.7 = 140).`;
  const readings = period === 'day' ? `solar flux F10.7 ${data.f107.toFixed(0)}, magnetic index Ap ${data.ap.toFixed(0)}, measured ${day(data.date)}`
    : `81-day averages to ${day(data.date)}: solar flux F10.7 ${data.f107Average.toFixed(0)}, magnetic index Ap ${data.apAverage.toFixed(0)}`;
  const effect = altitudeKm >= 120 && altitudeKm <= 1500
    ? ` Air at ${altitudeKm.toFixed(0)} km is ${(atmosphericDensity(altitudeKm, chosenActivity(state, 'live', period)) / atmosphericDensity(altitudeKm)).toFixed(2)} times its density at medium solar activity.` : '';
  if (choice === 'cautious' && chosenActivity(state, choice, period) === undefined) {
    return `Using medium solar activity (F10.7 = 140), because the Sun is quieter than that now and its 11-year cycle will change. Live space weather from ${data.source}, ${readings}.${effect}${data.stale ? ' The latest update could not be downloaded.' : ''}`;
  }
  return `Live space weather from ${data.source}, ${readings}.${effect}${period === 'mission' ? ` The budget keeps these conditions for the whole mission, but the Sun’s 11-year cycle will change them.${choice === 'live' ? ' Check medium activity too.' : ''}` : ''}${data.stale ? ' The latest update could not be downloaded.' : ''}`;
}
