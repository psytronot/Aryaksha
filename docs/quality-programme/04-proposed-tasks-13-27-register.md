# Proposed Tasks 13–27 — Engineering quality register

**Programme:** Aryaksha 45-task quality programme  
**Status:** PROPOSED REGISTER — user-authorised scope on 2026-11-30  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Parent work:** Tasks 01–12 audit/worklog  
**Authority note:** The original authoritative 45-task register and acceptance criteria were not present in the repository at the time of inspection. This file therefore defines a clearly labelled proposed Tasks 13–27 batch; it does not claim to reconstruct or replace the missing original register.

## Governing rules

1. Every task must identify model convention, units, frame, epoch/time scale, assumptions, source provenance and supported operating domain where relevant.
2. A task is not complete merely because code compiles. Closure requires focused tests, build/typecheck, relevant integration checks, and traceable evidence.
3. No external engineering constants, material properties, target polygons, station coordinates, spacecraft parameters, Earth-orientation data or accuracy limits may be fabricated.
4. Missing authoritative inputs produce a documented **BLOCKED** or **PARTIAL** status, not invented defaults.
5. These tasks improve an educational engineering workbench. They do not establish flight certification, safety-critical suitability, design release or validated flight-dynamics performance.
6. Work remains on this isolated branch and draft PR. No merge, production deployment, hosting change or destructive action is authorised.

## Status vocabulary

- **OPEN** — not yet implemented or verified.
- **IMPLEMENTED** — code/documentation exists, but required verification is incomplete.
- **PARTIAL** — a bounded subset is implemented and tested; the full acceptance criteria are not met.
- **BLOCKED** — cannot be responsibly implemented or validated without specified external inputs/decisions.
- **TESTED** — focused tests and required static/build checks pass; still not engineering sign-off.
- **CLOSED** — all acceptance criteria and evidence are met, reviewed, and no external blocker remains.

A task may carry multiple labels, e.g. **PARTIAL / TESTED**.

---

## Task 13 — Explicit units, frames, epochs and time-scale contract

**Purpose:** Prevent physically incompatible states from being silently combined.

**Proposed acceptance criteria**
- Define a documented state-vector contract for position, velocity, units, reference frame, epoch and time scale.
- Define explicit conversion boundaries for existing classical-orbit, Orekit and SGP4 paths; do not relabel TEME as EME2000/ECI.
- Add runtime/schema validation for unsupported or missing metadata at shared calculation boundaries.
- Preserve compatibility only through explicit adapters; reject ambiguous combinations.
- Add tests for valid conversions, rejected frame/unit mismatches and epoch/time-scale preservation.

**Evidence required:** contract/schema, adapter code, negative tests, API documentation and CI.
**Dependencies:** Tasks 04, 05 and 08; authoritative frame/time policy.
**Initial status:** OPEN.
**Blockers:** A project-wide supported frame and time-scale policy must be chosen; high-accuracy Earth orientation requires authoritative EOP data.

## Task 14 — Coordinate transformation accuracy and limits

**Purpose:** Make the existing inertial-to-Earth-fixed transform's accuracy boundary explicit.

**Proposed acceptance criteria**
- Document the current GMST/UTC approximation and its omitted UT1, polar motion and EOP corrections.
- Rename or annotate outputs so they cannot be mistaken for high-accuracy ITRF.
- Add rotation-matrix orthogonality, determinant, inverse/round-trip and vector-norm tests.
- Add independent reference cases before introducing a higher-fidelity transform.
- If EOP support is implemented, identify data source, interpolation, extrapolation and stale-data behavior.

**Evidence required:** transform contract, matrix tests and traceable reference dataset.
**Dependencies:** Task 13.
**Initial status:** PARTIAL candidate; invariant subset exists in prior worklog, full accuracy validation OPEN.
**Blockers:** EOP/reference data required for high-accuracy acceptance.

## Task 15 — Ground-track epoch and propagation-window handling

**Purpose:** Remove hidden epoch assumptions from ground-track generation.

**Proposed acceptance criteria**
- Require the caller to supply the analysis epoch and propagation interval.
- Remove the hard-coded global epoch from the ground-track sampling path.
- Ensure sample timestamps are monotonic and tied to the same epoch as the propagated state.
- Define behavior for invalid/empty windows and propagation failures.
- Add deterministic tests for epoch offsets, interval endpoints and repeatability.

**Evidence required:** implementation diff, tests and API/UI contract.
**Dependencies:** Task 13.
**Initial status:** OPEN.
**Blockers:** None for caller-supplied epoch; time-scale policy remains dependent on Task 13.

## Task 16 — SGP4/TLE state metadata and propagation diagnostics

**Purpose:** Preserve SGP4 model identity and prevent silent partial trajectories.

**Proposed acceptance criteria**
- Every SGP4 state carries TEME frame, km position and km/s velocity metadata, TLE epoch and source identity.
- Detailed sampling reports requested/succeeded/failed samples and failure reasons; partial output is explicitly marked.
- TLE line pairing/checksum and parse failures are surfaced.
- TLE mean elements are not passed into classical osculating-element APIs without a documented conversion.
- Add published Vallado-compatible reference-vector tests with documented gravity-constant convention and tolerances.

**Evidence required:** API contract, tests, source/version metadata and reference-vector provenance.
**Dependencies:** Task 13.
**Initial status:** PARTIAL / TESTED candidate: frame/unit labels and detailed sample diagnostics were previously added; published reference vectors and ingestion validation remain OPEN.
**Blockers:** Traceable reference vectors/source required for full closure.

## Task 17 — Ground-target coordinate and datum contract

**Purpose:** Replace ambiguous target-name lookup with explicit geodetic inputs.

**Proposed acceptance criteria**
- Define a target point using latitude, longitude, datum/ellipsoid and declared angular units.
- Replace string-to-hardcoded-coordinate assumptions with explicit target records or a clearly disclosed lookup catalogue.
- Reject unknown or ambiguous target names instead of silently selecting a coordinate.
- Add tests for bounds, longitude normalization policy and datum metadata preservation.
- Keep point targets distinct from area targets.

**Evidence required:** schema, UI/API migration, tests and documented catalogue provenance if one exists.
**Dependencies:** Task 13.
**Initial status:** OPEN.
**Blockers:** Any bundled place catalogue requires a sourced and maintained dataset; user-supplied coordinates can be supported without one.

## Task 18 — Regional target geometry and coverage semantics

**Purpose:** Support areas without pretending a single coordinate represents a region.

**Proposed acceptance criteria**
- Define supported polygon/area representation, coordinate reference system and boundary semantics.
- Validate ring closure, coordinate bounds, self-intersections and holes according to the selected geometry library/contract.
- Define whether access means centroid, any-point, full-area or percentage coverage; expose that choice in results.
- Do not silently convert a named country/region into a single point.
- Add deterministic geometry tests for simple polygons, boundaries, invalid rings and antimeridian cases.

**Evidence required:** geometry contract, tests and UI wording.
**Dependencies:** Task 17.
**Initial status:** BLOCKED.
**Blockers:** Product decision required on coverage semantics and an approved geometry implementation/dependency.

## Task 19 — Access-window event detection

**Purpose:** Replace coarse sampled pass boundaries with explicit event detection.

**Proposed acceptance criteria**
- Define access predicate, elevation/visibility threshold and time/frame conventions.
- Bracket rise/set events and refine event times using a deterministic root-finding method.
- Report solver tolerance, sample cadence and convergence/failure status.
- Handle grazing/tangent events, window boundaries and propagation errors without inventing a pass.
- Compare against independent reference passes for at least representative orbital regimes.

**Evidence required:** algorithm, tolerance analysis, edge-case tests and independent reference cases.
**Dependencies:** Tasks 13, 17 and 18.
**Initial status:** OPEN.
**Blockers:** Access predicate and reference station/target cases must be specified.

## Task 20 — Revisit-time and finite-window semantics

**Purpose:** Ensure revisit metrics are mathematically meaningful over finite analysis windows.

**Proposed acceptance criteria**
- Define revisit metric (point access, area access, repeat ground-track, or another explicit quantity).
- Remove or explicitly qualify wraparound gaps that assume periodic continuation beyond the analysis window.
- Distinguish observed in-window gaps from censored first/last intervals.
- Report analysis window, event count, sampling/refinement uncertainty and insufficient-data status.
- Add tests for zero/one/multiple events, boundary-censored intervals and known synthetic schedules.

**Evidence required:** metric definition, implementation and boundary-condition tests.
**Dependencies:** Task 19 and Task 18 for area revisit.
**Initial status:** OPEN.
**Blockers:** Metric semantics must be selected before implementation.

## Task 21 — Independent access/revisit benchmark suite

**Purpose:** Establish evidence beyond self-consistency tests.

**Proposed acceptance criteria**
- Add traceable benchmark scenarios with source, model assumptions, epoch, frame, units and expected outputs.
- Compare access/revisit event times against an independent trusted implementation or published reference.
- State tolerances and explain their derivation.
- Include at least one boundary/edge case and one representative nominal case.
- Keep synthetic tests clearly labelled as synthetic and separate from external truth data.

**Evidence required:** benchmark manifest, provenance, automated comparisons and CI.
**Dependencies:** Tasks 19 and 20.
**Initial status:** BLOCKED.
**Blockers:** Independent reference dataset and tolerances are not currently available in the inspected branch.

## Task 22 — ADCS estimator assumptions and validation boundary

**Purpose:** Prevent a simplified torque estimate from being mistaken for actuator feasibility.

**Proposed acceptance criteria**
- Document the existing estimator equation, assumptions, units and supported use.
- Require explicit inertia, manoeuvre angle/time and actuator assumptions; remove unexplained fixed actuator torque from any feasibility conclusion.
- Distinguish torque estimate from momentum storage, saturation, disturbance rejection and control-law performance.
- Add dimensional, limiting-case and invalid-input tests.
- Label outputs as preliminary estimates until validated actuator and disturbance data are supplied.

**Evidence required:** model documentation, tests and UI output labels.
**Dependencies:** Task 13; Task 11 for full inertia tensor.
**Initial status:** OPEN.
**Blockers:** Hardware-specific feasibility requires sourced actuator and disturbance parameters.

## Task 23 — EPS energy-balance assumptions and validation boundary

**Purpose:** Make power/energy estimates scenario-based and transparent.

**Proposed acceptance criteria**
- Expose orbit/eclipse, generation, load, duty-cycle and battery assumptions as inputs or clearly identified defaults with provenance.
- Separate instantaneous power balance from orbit-average energy balance and battery state-of-charge behavior.
- Report energy margin and unmet-load conditions without silently clamping invalid values.
- Add dimensional and synthetic scenario tests, including eclipse and no-generation cases.
- Avoid hardware feasibility claims without sourced cell/panel/battery characteristics and degradation assumptions.

**Evidence required:** model equations, assumption table, tests and provenance fields.
**Dependencies:** Task 13; orbit/eclipse geometry source.
**Initial status:** OPEN.
**Blockers:** Mission profile and hardware properties required for mission-specific validation.

## Task 24 — Thermal model assumptions and validation boundary

**Purpose:** Distinguish conceptual thermal estimates from geometry-resolved thermal analysis.

**Proposed acceptance criteria**
- Document radiative/conductive terms included and omitted, units, attitude and environmental assumptions.
- Require or explicitly disclose optical properties, areas, view factors, emissivity/absorptivity and environmental flux assumptions.
- Add energy-balance and limiting-case tests.
- Report sensitivity to user-supplied assumptions where feasible.
- Label the model as conceptual until compared with an independent thermal reference case.

**Evidence required:** equation/source documentation, input provenance, tests and reference comparison.
**Dependencies:** Task 13.
**Initial status:** OPEN.
**Blockers:** Geometry, attitude, material optical properties and reference thermal cases are absent.

## Task 25 — Communications link budget and ground-station geometry

**Purpose:** Separate RF link feasibility from geometric contact opportunity.

**Proposed acceptance criteria**
- Keep link-budget terms explicit with units and traceable antenna/RF assumptions.
- Compute contact windows from orbit and station latitude/longitude/elevation mask, rather than a station-name heuristic.
- Report link margin separately from contact duration, data volume and contact count.
- Validate free-space path loss and dB arithmetic with independent dimensional test cases.
- Do not imply real station availability or network capacity without sourced schedules and station data.

**Evidence required:** link-budget test vectors, station-coordinate contract, pass geometry tests and source provenance.
**Dependencies:** Tasks 13, 17 and 19.
**Initial status:** OPEN.
**Blockers:** Station coordinates, masks, antenna/RF parameters and any availability schedules must be sourced or user-supplied.

## Task 26 — Imaging geometry and GSD domain definition

**Purpose:** Make the current nadir pinhole GSD estimate's domain explicit.

**Proposed acceptance criteria**
- Document the nadir geometric relation and input units.
- Validate dimensional consistency and known synthetic cases.
- Explicitly identify omitted off-nadir projection, terrain elevation, distortion, MTF, motion smear and sampling criteria.
- If off-nadir/terrain support is added, define coordinate and attitude conventions and validate against an independent geometric reference.
- Do not label geometric GSD as delivered image resolution.

**Evidence required:** model contract, unit tests and UI/report caveats.
**Dependencies:** Task 13; attitude and target geometry for expanded model.
**Initial status:** OPEN.
**Blockers:** Off-nadir/terrain capability requires attitude and terrain data contracts.

## Task 27 — Strict engineering input validation and result provenance

**Purpose:** Stop invalid inputs from being silently clamped into plausible-looking outputs.

**Proposed acceptance criteria**
- Audit engineering model inputs for silent clamping, coercion and swallowed exceptions.
- Separate validation errors from model outputs and preserve actionable field-level diagnostics.
- Every engineering result identifies model/version, units, assumptions and source/parameter provenance where applicable.
- Add negative tests for non-finite values, invalid signs/ranges, missing required fields and incompatible units.
- Preserve valid zero values where physically meaningful; do not replace them with truthy fallbacks.
- Maintain backwards compatibility only through explicit, tested adapters.

**Evidence required:** audit matrix, implementation, negative tests and API/UI regression checks.
**Dependencies:** Tasks 13–26; can begin with isolated input-boundary audits.
**Initial status:** OPEN.
**Blockers:** Domain-specific valid ranges require engineering requirements; do not invent them.

---

## Execution and release ledger

This register defines scope and acceptance criteria; it does not claim implementation. Each task's actual code changes and evidence must be appended to a separate execution log, with commit SHA, exact commands/workflow URLs, test counts, and unresolved blockers.

| Task | Initial status | Primary dependency |
|---|---|---|
| 13 | OPEN | Frame/time policy |
| 14 | PARTIAL candidate | 13; EOP/reference data for high accuracy |
| 15 | OPEN | 13 |
| 16 | PARTIAL candidate | 13; published SGP4 vectors |
| 17 | OPEN | 13 |
| 18 | BLOCKED | 17; coverage semantics |
| 19 | OPEN | 13, 17, 18 |
| 20 | OPEN | 19; metric semantics |
| 21 | BLOCKED | 19, 20; independent benchmarks |
| 22 | OPEN | 13, 11; actuator data for feasibility |
| 23 | OPEN | 13; mission/hardware profile |
| 24 | OPEN | 13; thermal properties/geometry |
| 25 | OPEN | 13, 17, 19; station/RF data |
| 26 | OPEN | 13; attitude/terrain for expanded scope |
| 27 | OPEN | Domain-specific input requirements |

**Release gate:** no task is marked CLOSED until its criteria are evidenced. The batch is not complete merely because this register has been committed.
