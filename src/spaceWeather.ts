import { useEffect, useState } from 'react';
import { backendFetch } from './backend';
import { activityIndex, atmosphericDensity, MEDIUM_ACTIVITY, type SolarActivity } from './orbitalLabDynamics';

/** The answer of /api/live/space-weather: the latest measured day and 81-day averages. */
export type SpaceWeather = SolarActivity & { date: string; apAverage: number; source: string; stale: boolean };
export type SpaceWeatherState = { status: 'loading' | 'live' | 'unavailable'; data: SpaceWeather | null };
/** 'cautious' takes whichever of live and medium activity gives more drag. A quiet Sun today says little about years ahead. */
export type DensityChoice = 'live' | 'medium' | 'cautious';
/** Drag over hours follows the latest day. A budget over years must not be set by one storm, so it follows the averages. */
export type DensityPeriod = 'day' | 'mission';

const RETRY_MS = 15 * 60_000;
const REFRESH_MS = 3 * 60 * 60_000;

function readSpaceWeather(value: unknown): SpaceWeather {
  const data = value as SpaceWeather;
  if (!data || ![data.f107, data.f107Average, data.ap, data.apAverage].every(Number.isFinite) || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error('Unexpected space weather answer.');
  activityIndex(data);
  return data;
}

export function createSpaceWeatherLoader(fetchImpl: typeof fetch = backendFetch, now = Date.now) {
  let pending: Promise<SpaceWeather | null> | null = null;
  let askAgainAt = 0;
  /** Null when there is no usable reading. Pages opened close together share one request. */
  return function load(): Promise<SpaceWeather | null> {
    if (pending && now() < askAgainAt) return pending;
    askAgainAt = Infinity;
    pending = (async () => {
      try {
        const response = await fetchImpl('/api/live/space-weather', { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = readSpaceWeather(await response.json());
        askAgainAt = now() + REFRESH_MS;
        return data;
      } catch {
        askAgainAt = now() + RETRY_MS;
        return null;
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
