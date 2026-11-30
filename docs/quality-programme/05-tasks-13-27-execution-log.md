# Tasks 13–27 execution log — 2026-11-30

**Programme:** Aryaksha 45-task quality programme  
**Batch:** Proposed Tasks 13–27 (user-authorised on 2026-11-30)  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Pull request:** Draft #137 — https://github.com/psytronot/Aryaksha/pull/137  
**Register:** `docs/quality-programme/04-proposed-tasks-13-27-register.md`

## Baseline confirmation

The proposed register is committed at `046caa5771002e1879413c9b681e863a5c883f5b`. It explicitly does not claim to reconstruct the missing original 45-task register.

The following GitHub Actions runs associated with that register commit were rechecked on 2026-11-30:

| Workflow | Run ID | Result |
|---|---:|---|
| Aryaksha CI | 46399676780 | success |
| CodeQL Security Analysis | 46399676743 | success |
| AppDeploy acceptance scenario contract | 46399676800 | success |

These results establish that those workflows passed for the register commit only. They do not establish scientific accuracy, live Orekit connectivity, deployed UI acceptance, or completion of Tasks 13–27.

## Execution status at checkpoint

Tasks 13–17 now have implementation commits and focused CI evidence; Tasks 18–27 retain their initial statuses unless explicitly updated below. In particular:

- Task 13 is IMPLEMENTED / TESTED: a canonical Cartesian state-vector contract now fixes km/km·s⁻¹ field units and explicit frame, time scale and epoch; runtime validation rejects invalid vectors and incompatible frame/time-scale pairings. Classical Keplerian states are labelled `KEPLERIAN_ECI_APPROX`/UTC, SGP4 remains TEME/UTC, and the Orekit schema remains EME2000/TAI. Compatibility checks reject cross-frame or cross-epoch arithmetic; no unsupported conversion is silently performed.
- Task 14 is PARTIAL / TESTED: the GMST/UTC approximation and omitted UT1, polar motion and EOP corrections are documented; a mathematically inverse `ecefToEci` rotation and finite-vector/date guards were added, with norm-preservation and round-trip tests. Independent EOP/reference cases and high-accuracy transformation remain OPEN.
- Task 15 is TESTED: `sampleOrbitAtEpoch` requires an explicit valid UTC Date, validates duration/step, includes the exact analysis-window endpoint, and returns Earth-fixed samples tied to that epoch. Mission geometry and system verification receive the analysis epoch explicitly; simulation and telemetry share the same named application epoch. The legacy `sampleOrbit` API remains as a deprecated compatibility wrapper. The browser smoke suite passed on the implementation commit; live deployed integration was skipped on PR events.
- Task 16 is PARTIAL / TESTED: TLE ingestion enforces 69-column records, checks both checksums, verifies line-pair catalog identity, and retains original lines, catalog number, parsed TLE epoch and source identity. Propagated SGP4 states carry TEME/UTC, km, km/s, TLE epoch, state epoch and source identity. Tests cover valid ingestion, checksum mismatch, mismatched catalog IDs and state metadata. Published Vallado-compatible reference-vector tests and gravity-constant/tolerance provenance remain OPEN.
- Task 17 is IMPLEMENTED / TESTED: mission geometry now requires explicit WGS84 geodetic point coordinates in degrees; target text is a label only and no longer maps to hard-coded place coordinates. Latitude/longitude bounds and missing coordinates are rejected, with no silent longitude wrapping. The mission UI exposes coordinate inputs; regional polygon targets remain out of scope for this point-target contract.
- Task 18 remains BLOCKED pending area-coverage semantics and geometry implementation decision.
- Task 19 remains OPEN pending a defined access predicate, target/station inputs and independent reference cases.
- Task 20 remains OPEN pending a selected revisit metric and finite-window semantics.
- Task 21 remains BLOCKED pending traceable independent benchmark data and tolerances.
- Tasks 22–26 remain OPEN or input-dependent as defined in the proposed register; no hardware-specific or independent engineering validation is claimed.
- Task 27 remains OPEN; a complete engineering input/provenance audit and regression evidence are not yet recorded.

## Task 13 implementation evidence

- Added `src/stateContract.ts`, epoch-bound classical state output, SGP4 state-vector validation and `docs/engineering/cartesian-state-vector-contract.md`.
- CI run [46402216652](https://github.com/psytronot/Aryaksha/actions/runs/46402216652): web typecheck, unit tests, build and Orekit Maven tests passed. Browser smoke was still running at the last check; live deployed tests are skipped for PR events.

## Task 14 implementation evidence

- Added inverse GMST rotation `ecefToEci`, shared rotation-angle calculation and input guards; added norm-preservation, round-trip and invalid-input tests.
- Independent UT1/EOP reference data is still required for accuracy closure.

## Task 15 implementation evidence

- Test-first red commit: `7f2c42030545dbca69ef649ed0c365f097fa7a57`; the expected TypeScript failure was observed because the new API had not yet been implemented.
- Implementation commits: `91a475e6ab89dddf416915f1c6ee69e1912aed79` (explicit-epoch sampler), `e8b8f7000eb39cd9236ba9e5aae9aeee9570cb2e` (mission geometry and verification propagation), `4675cde03b90762925d0376d9346bc9781398937` (shared application epoch).
- CI run: [46401367847](https://github.com/psytronot/Aryaksha/actions/runs/46401367847). Web typecheck, unit tests, production build and Orekit Maven tests passed. Browser smoke tests are pending at the time of this update; live Orekit and deployed UI jobs were skipped because this is a pull-request run.
- New unit coverage: explicit epoch controls Earth-fixed output, non-step-aligned windows include the endpoint, and invalid epoch/duration/step inputs are rejected.

## Task 16 implementation evidence

- Test-first red commit: `0dd6c7b2a8acc9c32d1c5373eab8ce2921730600`; TypeScript failed as expected because the new TLE provenance fields were not yet present.
- Implementation commit: `4043c25bfb48147c7d6a93f6c5a815f11e124873`.
- CI run: [46401698348](https://github.com/psytronot/Aryaksha/actions/runs/46401698348). Web typecheck, unit tests, production build and Orekit Maven tests passed. Browser smoke tests are queued; live integration jobs are not run on PR events.
- Remaining Task 16 acceptance gap: add independently sourced SGP4 reference vectors with source/version, gravity model and explicit tolerances.

## Task 17 implementation evidence

- Implementation commits: `431b002f07667e23260d5554c9b068f6907d3f60` (WGS84 target contract and no name lookup), `469effdd933504c25d873a028d651e47547e85b3` (mission UI coordinate fields), and `5e744283063e14c68f4b4c36e9062fd10e3078fc` (coordinate-contract documentation).
- CI run: [46403023707](https://github.com/psytronot/Aryaksha/actions/runs/46403023707). Web typecheck, unit tests and build passed. Browser E2E was still pending at the time of the checkpoint.

## Immediate next execution sequence

1. Agree and document the supported state/frame/time-scale policy without mislabelling TEME or treating UTC as UT1.
2. Add an explicit-epoch propagation/ground-track API and migrate callers; preserve compatibility only through a visibly deprecated adapter if required.
3. Add SGP4 TLE ingestion checks and provenance metadata, then add traceable Vallado-compatible reference vectors.
4. Replace silent target-name coordinate assumptions with validated explicit geodetic target records.
5. Define point-access semantics and implement deterministic rise/set event bracketing/refinement.
6. Define revisit metrics with finite-window censoring.
7. Implement model-boundary validation and assumptions/provenance reporting for ADCS, EPS, thermal, RF and imaging modules.
8. Keep regional coverage and independent access/revisit benchmarking blocked until required decisions and authoritative datasets are supplied.

## Release restrictions

Work remains isolated on the named branch and draft PR. Do not merge, deploy, change hosting, or describe the educational models as certified, flight-ready, or independently validated. Every task must be advanced with code/test evidence and its own status update.
