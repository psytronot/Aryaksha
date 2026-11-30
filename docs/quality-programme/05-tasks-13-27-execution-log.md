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

Task 15 implementation has now been committed and focused CI evidence is available; the remaining tasks retain their initial statuses unless explicitly updated below. In particular:

- Task 13 remains OPEN pending an explicit project frame/time-scale policy.
- Task 14 remains PARTIAL candidate; GMST/UTC approximation is not high-accuracy ITRF.
- Task 15 is IMPLEMENTED / TESTED at unit, typecheck and build level: `sampleOrbitAtEpoch` requires an explicit valid UTC Date, validates duration/step, includes the exact analysis-window endpoint, and returns Earth-fixed samples tied to that epoch. Mission geometry and system verification now receive the analysis epoch explicitly; the simulation and telemetry use the same named application epoch. The old `sampleOrbit` API remains as a deprecated compatibility wrapper. Browser E2E is still running, so do not mark Task 15 CLOSED yet.
- Task 16 is PARTIAL / TESTED: TLE ingestion now enforces 69-column records, checks both checksums, verifies line-pair catalog identity, and retains the original lines, catalog number, parsed TLE epoch and source identity. Propagated SGP4 states carry TEME, km, km/s, TLE epoch, state epoch and source identity. New tests cover valid ingestion, checksum mismatch and mismatched catalog IDs. Published Vallado-compatible reference-vector tests and gravity-constant/tolerance provenance remain OPEN, so the task is not CLOSED.
- Task 17 remains OPEN; current mission geometry still uses a small hard-coded target-name lookup.
- Task 18 remains BLOCKED pending area-coverage semantics and geometry implementation decision.
- Task 19 remains OPEN pending a defined access predicate, target/station inputs and independent reference cases.
- Task 20 remains OPEN pending a selected revisit metric and finite-window semantics.
- Task 21 remains BLOCKED pending traceable independent benchmark data and tolerances.
- Tasks 22–26 remain OPEN or input-dependent as defined in the proposed register; no hardware-specific or independent engineering validation is claimed.
- Task 27 remains OPEN; a complete engineering input/provenance audit and regression evidence are not yet recorded.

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
