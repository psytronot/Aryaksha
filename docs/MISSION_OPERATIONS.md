# Operations & Resources workspace

Code: `src/missionOperations.ts` (calculations), `src/MissionOperationsView.tsx` and `src/mission-operations.css` (page), `tests/missionOperations.test.ts` and `tests/e2e/mission-operations.spec.ts` (tests). Everything runs in the browser, which reads space weather from CelesTrak directly; no API route is used.

## Scope

| Existing page | What it answers | What this workspace adds |
|---|---|---|
| Mission Analysis | Orbit metrics and one state vector from Orekit | Nothing changes there |
| Engineering Analysis, Verification | Budgets from daily averages | The same design followed event by event over 1, 3 or 7 days |
| Satellite Tracking | Passes of catalogue satellites over one station | Contacts of the design spacecraft with several stations |

The workspace covers pass and image scheduling, battery and recorder use over time, contact gaps, contingency cases and a lifetime propellant budget. The 10 Verification checks are not changed. Fault diagnosis, fleet scheduling and orbit estimation belong to their own modules.

## Method

- **Orbit:** `driftedState` in `src/access.ts`, from `SIMULATION_EPOCH` (2026-01-01 00:00 UTC). It is the two-body orbit with the steady turning of the node, the perigee and the position along the orbit that Earth's bulge (J2) causes. The entered elements are read as averages over an orbit. Added on 2026-12-26. Against SGP4 started from the same average orbit, with no drag, the largest shift of any pass over a 68° north station in 7 days is 0.9 s at 550 km. Without the turning it was over 12 minutes. Model Evaluation repeats this check (`ACC-WEEK`).
- **Windows:** sampled 240 times per perigee-speed orbit, then edges are bisected to better than 0.1 s. Windows between samples are found by searching around local maxima.
- **Contacts:** topocentric elevation above a WGS84 site, at least 5° or the mission's minimum elevation, whichever is higher. One transmitter: the first station keeps the link until it sets.
- **Images:** the target must be within the tilt limit and above the mission's minimum elevation. With daylight on, the Sun must be at least 10° above the target. Alternatively the camera runs at the design duty cycle on every orbit.
- **Conflicts:** image first, downlink first, or both together. The spacecraft settling time is kept clear on both sides.
- **Battery and recorder:** rates are constant between events, so each interval is integrated exactly, including the moment a limit is reached. Battery efficiency applies to charging. An image is refused if it would take the battery below its depth-of-discharge limit or if the recorder is full.
- **Delivery:** first in, first out.
- **Propellant:** drag make-up from the exponential atmosphere in `src/orbitalLabDynamics.ts` at perigee, at medium solar activity, or at the live 81-day average when that is higher. Either one can also be chosen. Without the feed it is medium activity, an avoidance allowance, one disposal burn (or a 300 km raise above 2,000 km) and a percentage reserve. The drag area is the known area entered on the Spacecraft page. When that is 0, it is worked out from the body and panels.
- **Panels in the wind:** panels that turn with the Sun count at 2/π of their area, the average over an orbit. The full area can be chosen as the worst case. Height for air density is measured above the flattened Earth.
- **Reaching the first orbit:** an input in m/s, zero until it is set.
- **Burning time:** propellant over flow, with flow falling as the tank empties (full ÷ empty pressure, 3 by default) and the share of the burn for which thrusters are on.
- **Keeping the local time:** added on 2026-12-26, after rebuilding NASA's EO-1 showed it was missing. When the orbit plane turns within 5% of the Sun's rate, the budget includes undoing the tilt caused by the Sun's gravity and the tide it raises in the solid Earth, at the local time set by the RAAN. It can be switched off for a satellite that lets its local time drift. Method and evidence: [REAL_MISSION_COMPARISON.md](REAL_MISSION_COMPARISON.md).
- **Coming back to Earth:** re-entry dates and the 5-year rule. Method, tests and limits: [REENTRY.md](REENTRY.md).

## Limits

No drag or manoeuvres in the propagated orbit, so passes move by up to about a minute in 7 days at 550 km if the altitude is not held. The wobble of a few kilometres within each orbit is left out. The Simulation map uses the same orbit (`stateOverEarth` in `src/access.ts`). There is no penumbra, no panel pointing, no rate change with elevation, no weather, no station booking. Drag density is a global average held at one activity level for the whole mission, while the real level changes over the 11-year solar cycle. Educational use only.
