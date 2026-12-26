# Route and integration inventory

Source revision: main at the time this inventory was prepared. Re-check when routes or provider integrations change.

## HTTP API — standalone Express host

| Method | Path | Purpose | Notes |
|---|---|---|---|
| GET | /api/_healthcheck | Legacy health response | Returns service marker. |
| GET | /api/v1/health | Health check used by deploy smoke tests | Returns status ok and service aryaksha-api. |
| GET | /api/mission-analysis/engine | Give the browser the Orekit health address so it can wake a sleeping engine | Returns `healthUrl`, or null when OREKIT_SERVICE_URL is unset, invalid or not public. |
| POST | /api/mission-analysis/orbit | Validate orbit input and proxy to configured Orekit service | 120–100,000 km altitude, 0–180° inclination, 0 ≤ e < 1; rejects Earth-intersecting periapsis. Returns explicit Orekit engine metadata when upstream is configured; otherwise analytical baseline is returned with a different engine marker. |
| GET | /api/live/iss | Current ISS TLE from CelesTrak, falling back to wheretheiss.at | Cached for two hours; a failing source is left alone for 15 minutes. `stale: true` marks older data. 502 when no data has been retrieved. |
| GET | /api/live/space-weather | Latest measured solar flux (F10.7) and magnetic index (Ap), with 81-day averages, from CelesTrak | Cached for three hours; after a failure the source is left alone for 15 minutes. `stale: true` means the last update failed. 502 when there is no measured day from the last week. |
| POST | /api/simulation/propagate | Propagate a TLE with SGP4 | `mode` must be `tle`, each line 69 characters, `seconds` from 0 to 2,592,000 (30 days). Invalid inputs return 400 or 422 with a JSON error. |

Browsers on another site can read these answers only if that site is listed in `WEB_ORIGINS`. It is empty by default.

The Express host serves the built SPA from dist and falls back to dist/index.html for client-side routes. JSON request bodies are capped at 64 KiB. Errors are always JSON and never include a stack trace or file path.

## Orekit service API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/v1/health | Reports service status, Orekit engine and version. |
| POST | /api/v1/orbit/analysis | Computes preliminary two-body Keplerian orbit metrics and an EME2000 state vector with explicit TAI epoch metadata. |

See API_CONTRACT.md and the JSON schemas under schemas/.

## Frontend workspaces

The main React application exposes these navigation workspaces: Mission, Payload, Spacecraft, Orbit & Maneuver, Simulation, Satellite Tracking, Mission Analysis, Operations & Resources, Telemetry Intelligence, Fault Diagnosis, Advanced Orbital Dynamics, Orbit Determination, Fleet & Constellation, Regional Coverage, Engineering Analysis, Verification, Model Evaluation, Engineering Knowledge, Saved Missions, Design Report, Instructions & Glossary, and Calculator & Reference. Advanced Orbital Dynamics currently runs a client-side RK4 step-doubling model with optional J2, exponential-atmosphere drag, point-mass Sun/Moon terms and cylindrical-eclipse SRP; Sun/Moon vectors are illustrative fixed inputs, not ephemerides. Orbit Determination runs entirely in the browser, in a web worker, and sends no tracking data to a server.

## External dependencies and boundaries

- Orekit: independently hosted Java service; the web backend proxies mission analysis through OREKIT_SERVICE_URL.
- CelesTrak: live ISS TLE and space weather retrieval; availability and freshness are external dependencies.
- satellite.js: in-browser/backend SGP4 calculations for TLE-based tracking and propagation.
- Three.js: 3D scene rendering. The spacecraft is visually exaggerated; do not infer physical scale from the rendered geometry.
- Render: hosts the web/API service and the Orekit service. Free-tier cold starts can make first requests slow; proxy timeout is 90 seconds.

## Security and operational limitations

- Security headers and per-process in-memory rate limiting are applied by the Express host after the API-hardening change.
- Rate limits are a best-effort abuse control, not a distributed quota: the in-memory budget resets on restart and is not shared across multiple instances.
- The app has no authentication or account-based authorization in this version.
- A `Content-Security-Policy` header is enforced. Source audit found local app assets plus the direct browser connection to `https://celestrak.org`; external tracking sites are links opened by the user, not fetch origins. A new external origin must be added to `backend/security.mjs`, or the browser will block it.
- Uploaded CSV files are read in the browser, are never sent to the server, and are refused above 20 MB (`src/files.ts`). Text in the pass and operations CSV exports is protected against spreadsheet formulas.
- Saved missions are kept in the browser's `localStorage` (`aryaksha-saved-missions`), never on the server. A share link carries the whole design after `#mission=`, which browsers do not send to a server, but anyone who has the link can read it.
- A mission from a link is untrusted. `src/missionFile.ts` limits its length and accepts only known fields, finite numbers within fixed ranges, short text and orbits the app can propagate. Anything else is refused whole. Links already sent must keep opening: to add an input, raise the version in that file and keep reading version 1.
- The nine original AppDeploy scenarios are acceptance definitions; only tests explicitly run in CI or recorded manual QA count as executed.
