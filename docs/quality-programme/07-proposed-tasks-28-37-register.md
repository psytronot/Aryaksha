# Proposed Tasks 28–37 — Aryaksha engineering validation continuation

**Programme:** Aryaksha engineering quality programme  
**Status:** Proposed next batch, prepared 2026-12-02  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Parent:** Proposed Tasks 13–27 register and execution log  
**Authority:** These are newly proposed continuation tasks. They do not reconstruct the missing original authoritative 45-task register.

## Governing acceptance rules

1. Do not mark a task complete on implementation alone. Require focused regression tests, typecheck/build, relevant integration and browser evidence, and review of the numerical convention.
2. Keep scientific benchmark fixtures traceable to a named source, version, epoch, units, frame, tolerance and licence/redistribution basis.
3. Never fabricate Earth-orientation parameters, spacecraft hardware ratings, material properties, RF parameters or optical specifications.
4. When an authoritative external input is unavailable, complete the software contract and intake mechanism but retain the physical validation task as **BLOCKED — DATA REQUIRED**.
5. Preserve the isolated development branch and draft PR. No merge, production deployment or production configuration change is implied.
6. This remains an educational engineering workbench, not flight-certified or design-release software.

## Task register

### Task 28 — Complete Task 27 model-by-model defaults, clamps and provenance audit
**Objective:** Finish the inventory of exported engineering calculators and all user-visible result paths.

**Work**
- Enumerate exported functions and UI/API entry points across orbit, tracking, geometry, regional coverage, structural, ADCS, EPS, thermal, communications, imaging, mass and staging models.
- Search for implicit defaults, `??` fallbacks, truthy fallbacks, `Math.min/Math.max` clamps, unit coercions, swallowed exceptions and hard-coded physical constants.
- For each parameter, record required/optional status, units, valid range, default source, model version, source document and uncertainty.
- Ensure each result exposes model version, assumptions and validation state; identify where per-result provenance is still absent.

**Acceptance:** A complete function inventory with every finding classified as intentional/documented, corrected with regression coverage, or explicitly blocked. No unexplained silent clamp/default remains in the audited surface.

### Task 29 — Earth-orientation and high-fidelity coordinate transformation reference suite
**Objective:** Establish the exact transformation domain and quantify the current GMST/UTC approximation.

**Work**
- Define supported frame/time-scale paths and explicitly reject unsupported transformations.
- Add traceable UT1–UTC, polar-motion and Earth-orientation parameter fixtures from an authoritative IERS source, with source version and epoch.
- Compare ECI/ECEF forward and inverse transforms against an independent reference implementation over representative epochs and latitudes.
- Quantify position/velocity residuals and document the difference between GMST-only and EOP-corrected results.

**Acceptance:** Reproducible reference cases, documented tolerances and a clear supported/unsupported conversion matrix. If EOP data cannot be redistributed, provide a reproducible fixture-generation method and source metadata.

### Task 30 — Complete SGP4 reference, operation-mode and error-code verification
**Objective:** Extend the existing 33-object / 666-state Vallado comparison beyond nominal successful states.

**Work**
- Preserve the existing published reference cases and add tests for near-Earth, deep-space, moderate-drag and resonance-sensitive regimes where traceable reference vectors exist.
- Verify initialization and propagation error codes, invalid TLEs, decayed/decay-boundary objects, epoch boundaries and unsupported inputs.
- Check TEME frame, UTC epoch, units and TLE provenance end-to-end.
- Compare both supported SGP4 operation modes if the implementation exposes them; otherwise document the single supported mode.

**Acceptance:** Every tested object/state is traceable to a source vector and tolerance; all error-code paths have deterministic tests; no silent state substitution.

### Task 31 — Reproduce long-duration Orekit access benchmark
**Objective:** Reproduce the identified Orekit `testIssue136` 40-day reference rather than merely documenting it.

**Work**
- Pin the Orekit version, propagator, frames, station geometry, elevation detector settings, dates and time scale.
- Reproduce the published 314 rise / 314 set event-count reference.
- Compare each event epoch and report count differences, timing residuals, missed/extra events and numerical causes.
- Keep the existing nominal rise/set benchmark as a separate simple case.

**Acceptance:** A repeatable test fixture and event-by-event residual report. Any non-matching event count remains a failing benchmark, not an adjusted tolerance.

### Task 32 — Independent revisit and finite-window metric validation
**Objective:** Validate revisit calculations against independently generated access-event truth data.

**Work**
- Define revisit metric semantics: start-to-start, end-to-start or another explicitly named metric; do not mix them.
- Include finite-window boundary censoring, zero/one-event cases, multiple targets and irregular revisit intervals.
- Compare against independent Orekit or published analytical/reference cases across more than one orbital regime.
- Report maximum, mean and percentile revisit only when their observation-window definitions are explicit.

**Acceptance:** Independent cases with source, interval, event list, metric definition and tolerances; no periodic wraparound or inferred events outside the analysis window.

### Task 33 — Regional coverage geodesy and topology validation
**Objective:** Establish where spherical winding and sampled area estimates are valid, and where ellipsoidal geodesy is required.

**Work**
- Define polygon semantics for holes, antimeridian crossings, polar caps, large regions and polygons approaching or exceeding a hemisphere.
- Compare spherical containment and area estimates against an independent geodesic reference on WGS84.
- Add convergence tests over grid resolution and report area/coverage error as resolution changes.
- Define and test whether coverage is instantaneous, accumulated over time, unioned across passes or revisit-based; do not conflate these products.

**Acceptance:** Independent WGS84 test polygons with known/reference areas and containment truth; explicit operating-domain limits and quantified numerical error.

### Task 34 — Adaptive access-event detection and grazing-event verification
**Objective:** Improve the four-way sub-cadence method without claiming global completeness.

**Work**
- Add adaptive subdivision driven by margin curvature, sign changes, local extrema and event-tolerance requirements.
- Add tangent contacts, two or more peaks per coarse interval, near-threshold plateaus, asymmetric windows and windows close to analysis boundaries.
- Compare detected events against high-resolution independent truth traces.
- Expose sample cadence, refinement tolerance, iteration limits and detection limitations in result metadata.

**Acceptance:** A regression matrix quantifying missed/extra events and event-time residuals across the declared operating domain. Any unproven domain remains explicitly unsupported.

### Task 35 — Spacecraft hardware baseline and evidence-ingestion contract
**Objective:** Convert hardware data collection into a controlled, auditable engineering input rather than free-form assumptions.

**Work**
- Define a spacecraft configuration baseline: bus, revision, mass properties, subsystem make/model, part number and operating mode.
- Define a datasheet evidence record: issuer, document number, revision, date, page/table/figure, units, conditions, tolerance, source URI or controlled-document identifier.
- Add schema validation for units, operating envelopes, missing fields, stale revisions and conflicting values.
- Support versioned scenario snapshots so each analysis can be reproduced against a specific hardware baseline.

**Acceptance:** A validated example using supplied, traceable documents; missing or contradictory hardware data produces a blocked result, never an invented default.

### Task 36 — Hardware-backed ADCS and EPS verification
**Objective:** Replace conceptual actuator and power assumptions with the selected spacecraft's actual subsystem evidence.

**ADCS work**
- Validate actuator torque, momentum capacity, wheel speed, power and thermal envelope against manufacturer data.
- Require spacecraft inertia tensor and disturbance torque budget with body-axis convention and uncertainty.
- Calculate worst-case torque/momentum margins and disclose omitted disturbance terms.

**EPS work**
- Validate solar-array generation, battery usable energy, depth-of-discharge, temperature derating, degradation and time-tagged loads.
- Run time-step energy balance over representative beta-angle/eclipses and mission-life cases.
- Report unmet energy and limit violations; never clamp negative energy into a passing result.

**Acceptance:** Both models pass against a named hardware baseline and independent calculations or vendor evidence. Until the baseline is supplied, status remains **BLOCKED — DATA REQUIRED**.

### Task 37 — Hardware-backed thermal, communications and imaging verification
**Objective:** Correlate the remaining payload/environment models against actual hardware specifications.

**Thermal work**
- Use material absorptivity/emissivity, component dissipation, radiator/heater geometry, interfaces and component temperature limits.
- Include hot/cold orbital cases, eclipse, albedo/IR assumptions and uncertainty.
- Compare against a correlated thermal model or thermal-vacuum evidence where available.

**Communications work**
- Use radio output power, frequency, modulation/coding, bandwidth, antenna patterns, feeder losses, receiver noise, ground-station G/T and availability.
- Compute pass-dependent link margin and data volume with weather/regulatory assumptions clearly identified.

**Imaging work**
- Use optical prescription or verified focal length, detector pitch/format, distortion, MTF, smear and pointing stability.
- Validate nadir and off-nadir GSD, swath and delivered resolution against independent optical references.

**Acceptance:** Each subsystem has traceable hardware inputs, independent reference calculations and operating-envelope checks. Missing data leaves the affected model blocked; it does not prevent unrelated software tasks from closing.

## Execution order and dependencies

| Order | Task | Can proceed without spacecraft datasheets? |
|---:|---|---|
| 1 | 28 — Complete model audit | Yes |
| 2 | 29 — EOP transformations | Yes, once public IERS reference data are obtained |
| 3 | 30 — SGP4 verification | Yes, with traceable public reference vectors |
| 4 | 31 — Orekit long-duration access | Yes |
| 5 | 32 — Revisit benchmarks | Yes, with independent access-event references |
| 6 | 33 — Regional geodesy | Yes, with independent WGS84 geodesic references |
| 7 | 34 — Adaptive event detection | Yes |
| 8 | 35 — Hardware evidence intake | Schema and tooling yes; actual baseline requires user-supplied documents |
| 9 | 36 — ADCS/EPS hardware validation | No; actual hardware baseline required |
| 10 | 37 — Thermal/comms/imaging hardware validation | No; actual hardware baseline required |

## Release gates

- Tasks 28–34 are software/reference-data work and should be progressed immediately in the isolated branch.
- Task 35 can be implemented before the hardware baseline arrives.
- Tasks 36–37 may have their schemas, calculation contracts and regression harnesses prepared, but must remain blocked until actual hardware evidence is supplied.
- The complete batch requires CI, relevant integration and browser acceptance. Passing CI alone does not establish scientific validity.
- No production deployment or merge is authorised by this task register.


## Execution status — 2026-12-02

This section records implementation evidence separately from task closure. A partial implementation is not an acceptance sign-off.

| Task | Current disposition | Evidence / remaining gate |
|---:|---|---|
| 28 | Closed at software-audit scope | 169-test source baseline and CI evidence recorded in the Task 28 closure document. |
| 29 | Closed at TEME-to-ITRF position scope | IERS EOP interpolation, UT1 GMST and polar-motion TEME position transform; three Orekit 13.1.9 vectors have a maximum residual of approximately 0.567 m. EME2000/GCRS and velocity transforms remain follow-on work. |
| 30 | Partial | 33-object / 666-state reference suite, explicit improved-mode and near/deep-space provenance, standard error descriptions. Direct propagation-error fixtures and AFSPC-mode support decision remain. |
| 31 | Partial | Orekit 13.1.9 reproduces 314 rises / 314 sets. Aryaksha's J2-secular mission geometry currently reports 304 windows; the 10-window discrepancy is unresolved. |
| 32 | Closed at finite-window metric scope | All 314 Issue 136 rise epochs and the 40,156.3124 s maximum gap are pinned; an analytical 15:1 repeat-ground-track case independently validates the sidereal-day gap. A second propagated orbit regime remains follow-on qualification. |
| 33 | Partial | GeographicLib WGS84 geodesic area/perimeter and ellipsoidal cell-area weights implemented with independent reference vectors. Cell-centre boundary approximation and grid-convergence/topology gates remain. |
| 34 | Partial | Bounded curvature-adaptive subdivision and an off-grid narrow-peak regression implemented. Independent grazing-event truth cases and completeness limits remain. |
| 35 | Closed at software-contract scope | Versioned JSON Schema, evidence validator, strict date/unit/mode/conflict policy, explicit freshness rules and deterministic SHA-256 snapshots. Actual spacecraft baseline population still requires selected hardware and supplier evidence. |
| 36 | Blocked — data required | ADCS and EPS hardware verification cannot be closed without selected component part numbers, datasheets, limits and mission operating conditions. |
| 37 | Blocked — data required | Thermal, communications and imaging hardware verification cannot be closed without selected component part numbers, datasheets, limits and mission operating conditions. |

**Release boundary:** all work remains on `work/aryaksha-quality-programme-2026` and PR #137 remains draft. No merge or production deployment is authorized by this execution ledger.
