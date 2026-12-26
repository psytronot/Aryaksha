# Task 01 — System and integration inventory

**Programme:** Aryaksha 45-task quality programme  
**Baseline inspected:** `main` at `82f424c5a3ebaeff83353c63ba000b8c235da791`  
**Inventory date:** 2026-11-30  
**Status:** INVENTORIED — source-level inventory only; runtime connectivity and live-provider behaviour are not implied.

## 1. System topology

| Layer | Location | Technology / role | Evidence boundary |
|---|---|---|---|
| Web client | `src/`, `index.html` | React 19, TypeScript, Vite; SPA served from `dist` | Source inspected; deployed parity requires separate live check |
| Web/API host | `backend/server.mjs`, `backend/index.ts` | Express 4; serves SPA, health, orbit proxy, ISS TLE and propagation routes | Source and route inventory inspected |
| Orekit service | `orekit-service/` | Java 21, Spring Boot, Orekit 13.1.9; preliminary orbit analysis | Controller and test paths inventoried; live integration skipped in latest CI |
| Contract layer | `schemas/`, `docs/API_CONTRACT.md` | JSON Schema v1 request, response and error envelopes | Schema tests exist |
| Browser / visualisation | `src/Earth3DScene.tsx`, `src/earth3d*.ts`, `src/solarSystem.ts` | Three.js scenes, Earth and solar-system visualisation | Rendering is not a physical-scale validation |
| TLE / tracking | `src/tracking.ts`, `src/SatelliteTrackingView.tsx`, `satellite.js` | TLE parsing/SGP4-derived tracking and look-angle workflows | Exact behaviour needs numerical reference tests |
| Imagery | `backend/planetaryImagery.mjs`, `src/planetaryImagery.ts`, `src/earthImagery.ts` | Planetary imagery proxy and Earth imagery handling | Provider provenance is documented separately |
| External orbit data | CelesTrak | ISS TLE source | Network/provider dependency; freshness must be measured |
| External planetary data | JPL Horizons (described in PR #114, not this main baseline) | Ephemeris/state lookup | Not present as a confirmed main-branch runtime capability |
| Hosting | Render web/API and Orekit services; separate AppDeploy instance | Independent deployment paths | GitHub changes do not automatically update AppDeploy |

## 2. HTTP interfaces

### Express host

| Method | Route | Purpose | Main contract / risk |
|---|---|---|---|
| GET | `/api/_healthcheck` | Legacy health marker | Legacy endpoint |
| GET | `/api/v1/health` | API health | Service status |
| POST | `/api/mission-analysis/orbit` | Validate and proxy orbit analysis | 120–100,000 km altitude; 0–180° inclination; 0 ≤ e < 1; periapsis cross-check |
| GET | `/api/live/iss` | Retrieve current ISS TLE | CelesTrak availability and freshness; upstream failure returns 502 |
| POST | `/api/simulation/propagate` | TLE/SGP4 or supported state propagation | Input mode and TLE parsing determine result |

The route inventory says the proxy may return an analytical baseline when the Orekit upstream is not configured, while the current README says the app returns a clear service error rather than silently substituting the analytical fallback. This is a documentation/behaviour discrepancy to resolve in Task 02; this inventory does not choose which description is correct.

### Orekit service

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/v1/health` | Service health and engine/version metadata |
| POST | `/api/v1/orbit/analysis` | Preliminary Keplerian metrics and Cartesian state output |

### Orbit API conventions documented in v1

- Request altitude is kilometres above the WGS-84 equatorial radius.
- Inclination is degrees; eccentricity is dimensionless.
- Optional elapsed time is seconds from J2000 TAI, limited to 604,800 seconds.
- Returned Cartesian state is position in km and velocity in km/s, EME2000 frame.
- Epoch is TAI; it must not be treated as UTC or suffixed with `Z`.
- Earth-intersecting periapsis is rejected.
- Documented propagation fidelity is Orekit numerical propagation with Dormand–Prince 8(5,3) and Newtonian central gravity only; J2, drag, SRP and third-body forces are not configured on the main baseline.

## 3. Frontend workspaces

The documented navigation inventory lists:

1. Mission
2. Payload
3. Spacecraft
4. Orbit & Maneuver
5. Simulation
6. Satellite Tracking
7. Mission Analysis
8. Engineering Analysis
9. Verification
10. Design Report
11. Instructions & Glossary
12. Calculator & Reference

The existence of a navigation workspace does not establish that its calculations are validated or that data flows between workspaces are connected.

## 4. Calculation and domain modules found in the main tree

| Module / path | Domain responsibility indicated by source naming and route/docs | Validation status from inventory |
|---|---|---|
| `src/orbit.ts` | Orbit calculations / propagation support | Requires independent reference cases |
| `src/tracking.ts` | Satellite tracking calculations | Requires SGP4/reference validation |
| `src/time.ts` | Time utilities | Time-scale conventions need audit |
| `src/solarSystem.ts` | Solar-system model / scene data | Scientific assumptions need audit |
| `src/earth3dMath.ts`, `src/earth3dGeometry.ts` | Earth scene math and geometry | Visual correctness separate from physical fidelity |
| `src/daynight.ts` | Day/night calculation | Unit tests exist; independent reference needed |
| `src/engineering.ts` | Engineering analysis utilities | Equations/material assumptions require audit |
| `src/ScientificCalculator.tsx` | Calculator UI | Individual formula inventory still required |
| Orekit `OrbitAnalysisController.java` | Server-side preliminary orbit analysis | Controller tests exist; independent truth vectors still required |

This table is an initial source inventory, not a claim that every named module has been fully read or that every calculation is scientifically validated.

## 5. Data sources and external dependencies

| Source / dependency | Use | Availability / provenance risk |
|---|---|---|
| CelesTrak | Live ISS TLE retrieval | External availability, TLE epoch age and propagation validity |
| satellite.js | SGP4-related calculation support | Library version, input validation and reference-case accuracy |
| Orekit 13.1.9 | Numerical orbit propagation / analysis | External service availability, data configuration and force-model fidelity |
| Three.js | 3D rendering | Rendering output must not be confused with engineering-scale geometry |
| JPL Horizons | Described as an enhancement in PR #114 only | Not established as main-branch capability; ephemeris snapshot is not continuous SPK playback |
| Render | Hosting | Service configuration, cold starts, deployment parity and persistence |
| AppDeploy | Separate hosted instance | Independent deployment; repo CI/commits do not update it automatically |

## 6. Security and operational boundaries recorded in source documentation

- Express security headers and per-process in-memory rate limiting are documented.
- Rate limiting is not distributed and resets on process restart.
- No account-based authentication/authorization is documented for this version.
- CSP is report-only and reports are not collected server-side.
- JSON request bodies are capped at 64 KiB.
- Telemetry persistence/authentication enhancements described in PR #114 are not treated as main-branch capabilities in this inventory.
- Render's web and Orekit services are separate; AppDeploy is a third, independent deployment path.
- The deployment runbook records that a rollback drill has not been performed and that required-check branch protection was not verified.

## 7. Verification assets present

- Unit / API: `tests/api-contract.test.ts`, `tests/backend-api.test.mjs`, `tests/daynight.test.ts`, `tests/earth3dCore.test.ts`, `tests/orbit-propagation.test.ts`, `tests/planetaryImageryProxy.test.mjs`, `tests/security.test.mjs`.
- Browser: `tests/e2e/acceptance-workflows.spec.ts`, `tests/e2e/accessibility-performance.spec.ts`, Earth 3D acceptance/planetary/touch suites, live UI smoke and general smoke.
- Orekit: `OrbitAnalysisControllerTest.java`.
- AppDeploy scenario definitions: `tests/tests.json`; definitions are not evidence of execution.
- Workflows: `.github/workflows/ci.yml`, `codeql.yml`, `production-health.yml`, and `appdeploy-scenario-contract.yml`.

## 8. Current CI evidence observed during this inventory

GitHub Actions run [45242339939](https://github.com/psytronot/Aryaksha/actions/runs/45242339939) on PR #114 reported:
- Orekit service build and tests: **success**
- Web build and unit tests: **success**
- Browser smoke tests: **success**
- Live Orekit integration smoke tests: **skipped**
- Live deployed UI smoke tests: **skipped**

This is evidence for that PR workflow run only. It is not evidence of live production health, successful deployment, full nine-scenario acceptance, or scientific model validity.

## 9. Task 01 exit criteria

| Criterion | Status |
|---|---|
| Frontend, backend, Orekit service and contract layers identified | PASS — source inventory |
| HTTP routes and documented API conventions listed | PASS — documentation-derived |
| Frontend workspaces listed | PASS — documentation-derived |
| Calculation modules and external providers identified | PARTIAL — initial module inventory; source-level equation audit remains Task 02 |
| Runtime connectivity and deployed parity independently verified | NOT VERIFIED |
| Documentation discrepancy recorded for resolution | PASS — analytical fallback statement |
| Every model independently validated | OUT OF SCOPE — Tasks 02–14 |

**Task 01 disposition:** Source-level inventory completed and committed as a baseline artifact. Runtime verification, full code-level module tracing and scientific validation remain open; do not interpret this task as a quality sign-off.
