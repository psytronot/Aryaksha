# Tasks 03–12 — Engineering validation work log

**Programme:** Aryaksha 45-task quality programme  
**Branch:** `work/aryaksha-quality-programme-2026`  
**Inspection date:** 2026-11-30  
**Baseline:** branch tree at commit `9ac2c926e572e78e944701304882d2049c69f0e7`  
**Overall disposition:** PARTIAL — one code-level test expansion committed; remaining tasks are evidence-gated findings and implementation requirements, not falsely marked complete.

This record distinguishes implemented evidence from audit findings and work that cannot be responsibly closed without additional model contracts, reference data or engineering requirements.

## Task 03 — Independent numerical reference cases

**Status: PARTIAL — analytical invariant tests added; external reference-vector comparison and CI execution pending.**

Committed change: `tests/orbit-propagation.test.ts` now adds:
- A circular 7,000 km orbit case checking radius, circular speed, period, specific orbital energy, and specific angular momentum against independently evaluated closed-form equations.
- A two-body conservation case checking specific orbital energy and angular momentum at the initial state and after 1,800 seconds.

Reference equations (km, s, km³/s²):
- (v_c = \sqrt{\mu/a})
- (T = 2\pi\sqrt{a^3/\mu})
- (\epsilon = -\mu/(2a))
- (h = \sqrt{\mu a}) for a circular orbit.

The test uses the application's declared `MU = 398600.4418 km³/s²`. This is a formula-derived regression baseline, not an external ephemeris or independently certified truth dataset. A Vallado/Orekit cross-engine vector and tolerance study remain open. The commit did not produce a workflow run; CI execution is therefore NOT VERIFIED.

## Task 04 — Orbital element conversions and state-vector transformations

**Status: OPEN — source reviewed; test and interface work required.**

The classical implementation converts six Keplerian elements to Cartesian state through a perifocal rotation matrix. It does not provide a state-to-elements inverse in the inspected module. The element record has no frame, epoch, angle-unit or gravitational-parameter metadata. The ECI-to-ECEF function is a GMST-style z-axis rotation evaluated from a JavaScript UTC Date; it does not consume UT1 or Earth-orientation parameters.

Required work:
1. Define an explicit supported inertial-frame convention for the classical state.
2. Add state-to-elements round-trip tests with singularity handling (circular/equatorial cases need documented conventions).
3. Add rotation orthogonality, determinant and vector-norm preservation tests.
4. Label the Earth-fixed result as approximate and state its time-scale assumptions; do not call it high-accuracy ITRF.

No production transformation behavior was changed in this task batch.

## Task 05 — Orekit two-body propagation

**Status: PARTIAL — existing service tests pass in a prior PR workflow; matched cross-engine reference not established.**

The Orekit controller constructs a Keplerian initial orbit in EME2000 at J2000, uses WGS-84 Earth μ, and propagates numerically with Dormand–Prince 8(5,3) plus Newtonian central attraction only. Its response labels TAI and EME2000 and discloses the two-body force model. Existing tests check a 550 km orbit's metrics, finite state, epoch progression and validation bounds.

The browser/API request shape supplies altitude, inclination and eccentricity, but not a full arbitrary initial Cartesian state or complete six-element set. The classical module and Orekit therefore do not yet share an identical state/epoch/frame input contract. A same-initial-state, same-epoch, same-μ differential comparison with explicit tolerances remains required. Live Orekit integration was skipped in the previously inspected PR workflow; no live-service claim is made here.

## Task 06 — J2 perturbation validation

**Status: NOT IMPLEMENTED ON THIS BRANCH BASELINE / BLOCKED.**

The inspected Orekit controller configures only `NewtonianAttraction`; no J2 force model is added in this branch's service implementation. A J2 option described in an open PR is not treated as a capability of this isolated quality branch unless its code is actually present here.

Required before closure:
- Specify Earth gravity field and reference radius/μ/J2 source.
- Define frame, epoch and osculating/mean element semantics.
- Validate secular RAAN and argument-of-periapsis rates against an independent analytical reference within a stated domain.
- Test zero-J2 convergence to two-body behavior and inclination/eccentricity boundary cases.

Do not expose a J2 selector as validated until these conditions pass.

## Task 07 — Drag, SRP and third-body model boundaries

**Status: PARTIAL — current absence and fidelity boundary documented; no optional force model added.**

The Orekit service explicitly discloses that atmospheric drag, solar radiation pressure and third-body forces are not configured. The current model should remain identified as numerical two-body propagation, not high-fidelity perturbed propagation.

Future models need explicit environmental data dependencies, spacecraft properties, force-model assumptions, frame/time requirements, uncertainty and test vectors. No placeholder force terms or unsupported accuracy claims should be introduced.

## Task 08 — TLE ingestion, SGP4 propagation and freshness

**Status: PARTIAL — source implementation reviewed; diagnostics and reference validation remain open.**

`src/tracking.ts` parses TLEs with `satellite.js`, derives the epoch from the parsed Julian date, propagates position/velocity and computes geodetic coordinates using `gstime`. Important limitations:
- Returned Cartesian arrays do not carry explicit TEME frame and km/km·s⁻¹ metadata.
- `sampleSgp4` catches and discards per-sample exceptions; consumers cannot see skipped sample count or causes.
- No freshness threshold is enforced in this module.
- TLE mean elements must not be treated as generic osculating Keplerian elements.

Required work: preserve source/epoch/age, identify TEME explicitly, report propagation errors and partial results, validate checksums/line pairing, and compare against published SGP4 reference vectors. No unsupported TLE freshness or accuracy guarantee is made.

## Task 09 — Rocket staging mass closure and delta-v

**Status: NOT IMPLEMENTED / BLOCKED BY MISSING STAGING MODEL.**

The inspected `src/engineering.ts` propulsion function implements a single ideal rocket-equation estimate from dry mass, payload mass, propellant mass and one effective Isp. It does not represent multiple stages, stage dry/propellant separation, residual propellant, jettison sequence, payload fairing or per-stage mass closure.

Required data model: ordered stages, each with inert/dry mass, usable propellant, residuals, Isp (and thrust where burn duration is modeled), plus payload and non-propellant mass. Closure must prove mass continuity at every staging event and report stage-by-stage mass ratios and delta-v. No fabricated stage results are provided.

## Task 10 — Staging optimisation convergence and infeasibility

**Status: NOT IMPLEMENTED / BLOCKED BY TASK 09.**

No staging optimiser or convergence/infeasibility contract was found in the inspected application source tree. Optimisation must not be built on an undefined staging model. Once Task 09 is implemented, define decision variables, bounds, objective, constraints, solver termination states, tolerances, reproducibility and clear infeasibility diagnostics. Distinguish infeasible inputs from numerical non-convergence.

## Task 11 — Spacecraft mass properties, centre of mass and inertia

**Status: NOT IMPLEMENTED / BLOCKED BY GEOMETRY AND COMPONENT DATA CONTRACT.**

The inspected spacecraft input interface contains scalar `inertiaX/Y/Z` fields consumed by a simplified ADCS torque estimate. No component-level mass-property aggregation, centre-of-mass calculation, products of inertia, coordinate transform or parallel-axis calculation was found in the reviewed source.

Required model: component mass, location, orientation and local inertia tensor; declared reference datum and body axes; mass-weighted centre of mass; tensor rotation and parallel-axis theorem; positive-semidefinite/physical validity checks. Diagonal-only inertia inputs must be labelled as assumptions, not a full inertia tensor.

## Task 12 — Structural analysis equations, materials and failure criteria

**Status: NOT IMPLEMENTED / BLOCKED BY REQUIREMENTS AND MATERIAL-DATA PROVENANCE.**

No structural solver, stress/strain field, material allowables database or failure-criterion implementation was identified in the reviewed application source tree. This is not a basis for claiming structural-analysis capability.

Before implementation, define load cases, boundary conditions, geometry idealisation, material properties and provenance, temperature/environment, safety factors, failure modes (e.g. yield, ultimate, buckling, fatigue where applicable), units and verification benchmarks. Any initial calculator must be explicitly scoped as a hand-calculation aid and must not imply FEM or certification.

## Cross-task release evidence and blockers

| Task | Disposition | Evidence / next gate |
|---|---|---|
| 03 | PARTIAL | Added analytical invariant tests; workflow run and external vector still pending |
| 04 | OPEN | Frame/epoch contract and round-trip/rotation tests |
| 05 | PARTIAL | Existing Orekit tests; matched cross-engine state comparison and live integration |
| 06 | BLOCKED | J2 force model and authoritative reference cases absent on this branch |
| 07 | PARTIAL | Two-body boundary disclosed; optional force models not implemented |
| 08 | PARTIAL | SGP4 exists; frame metadata, freshness and error diagnostics missing |
| 09 | BLOCKED | Multi-stage mass model absent |
| 10 | BLOCKED | Depends on Task 09 |
| 11 | BLOCKED | Component geometry/mass-property model absent |
| 12 | BLOCKED | Structural requirements, materials and benchmark cases absent |

**Safety and fidelity rule:** a blocked or partial task is not a pass. Do not use these modules for flight certification, detailed design release or safety-critical engineering decisions. The appropriate next implementation sequence is 04 → 05 → 06/08 → 09 → 10 → 11 → 12, with Task 07's model boundaries maintained throughout.


## Implementation addendum — 2026-11-30

The following bounded implementation work was added after the initial audit entries above. These additions improve the baseline but do not close the broader engineering tasks.

### Task 03 — Reference regression coverage (implemented subset)
- `tests/orbit-propagation.test.ts` now checks circular-orbit closed-form values and conservation of specific orbital energy and angular momentum.
- The formula reference uses the repository's declared Earth μ; it is an analytical regression oracle, not an external truth dataset.
- Verification at commit `128ca1408f6021865e3d86b3c3d040831ad2c9c4`: web unit suite passed 79/79 tests; typecheck and Vite build passed. Orekit Maven test job passed. Browser smoke suite was still running at the time this addendum was authored.

### Task 04 — Transformation invariants (implemented subset)
- `tests/earth3dCore.test.ts` now checks that the approximate ECI→ECEF z-axis rotation preserves vector norm and z component for basis and nontrivial vectors.
- This does not validate UT1/EOP corrections, a high-accuracy terrestrial frame, or element↔state round-trip singularities. Those remain open.

### Task 05 — Orekit (existing service tests re-verified)
- The same CI run completed the Orekit service build and test job successfully.
- This still does not establish a matched arbitrary-state differential comparison with the classical engine or live deployed-service availability. Live integration is skipped on pull-request CI.

### Task 08 — SGP4 diagnostics and metadata (implemented subset)
- `propagateSgp4` now returns explicit `frame: TEME`, `positionUnit: km` and `velocityUnit: km/s` labels.
- `sampleSgp4Detailed` validates duration/step inputs and returns requested/successful/failed sample counts, failure timestamps/messages and a completeness flag.
- Existing `sampleSgp4` remains points-only for compatibility; consumers must migrate to the detailed API to surface partial-result diagnostics.
- Tests cover invalid intervals and accounting for failed samples. A published Vallado reference-vector comparison and live TLE age policy remain open.

### Task 09 — Staging mass closure (implemented subset)
- Added `stagingMassClosure` for ordered idealised stages with dry mass, loaded propellant, residual propellant and Isp.
- It reports stage ignition/burnout/post-separation masses, jettison mass, ideal delta-v, final payload mass and closure error; invalid and non-physical inputs are rejected.
- This is an instantaneous ideal rocket-equation mass model only. It does not yet include thrust-time integration, pressure/mixture variation, feed-system residuals beyond the explicit residual input, gravity/drag/steering losses, or optimiser coupling. Task 09 remains PARTIAL pending those requirements and independent stage reference cases.

### Task 11 — Component mass properties (implemented subset)
- Added `aggregateMassProperties` for components whose centres and inertia tensors are already expressed in a common spacecraft body-axis frame.
- It computes total mass, centre of mass and assembly inertia tensor using the parallel-axis theorem, and validates finite mass/position/tensor data plus positive-semidefinite component inertia tensors.
- Component orientation transforms are not applied internally; callers must transform each component tensor into the common axes first. No CAD geometry extraction, configuration persistence or independent CAD cross-check is present. Task 11 remains PARTIAL.

### Latest CI evidence
- Commit: `128ca1408f6021865e3d86b3c3d040831ad2c9c4`
- Workflow: [Aryaksha CI](https://github.com/psytronot/Aryaksha/actions/runs/46371413204)
- Web typecheck: PASS
- Web unit tests: PASS — 10 files, 79 tests
- Vite production build: PASS
- Orekit service build/tests: PASS
- Live Orekit integration: SKIPPED (pull-request event)
- Browser smoke tests: pending at addendum authoring time; check the workflow run before treating it as passed.

**Revised task disposition:** Task 03 PARTIAL; Task 04 PARTIAL; Task 05 PARTIAL; Task 06 BLOCKED; Task 07 PARTIAL; Task 08 PARTIAL; Task 09 PARTIAL; Task 10 BLOCKED; Task 11 PARTIAL; Task 12 BLOCKED. No task in this ten-task group is declared fully closed.


## Structural mechanics foundation — 2026-11-30

**Status: IMPLEMENTED SUBSET — analytical cantilever mechanics and one-dimensional sizing only.**

Added `src/structural/beam.ts` and `tests/structural-foundation.test.ts`.

### Implemented model
- SI-only inputs: m, N, Pa, kg/m³.
- Material record requires Young's modulus, density, user-supplied allowable bending stress and provenance source/revision. The application supplies no default real-world material allowables.
- Load case is an explicit fixed-free prismatic rectangular cantilever with a transverse point load at the free end.
- Euler-Bernoulli small-deflection equations compute second moment of area, maximum bending moment/stress, tip deflection, stress utilisation and beam mass.
- A deterministic bounded bisection sizing routine minimises section height (and mass for fixed width/length) subject to the supplied bending-stress and tip-deflection limits.
- Optimiser distinguishes OPTIMAL, INFEASIBLE and MAX_ITERATIONS outcomes; it does not silently relax constraints.

### Model boundary
This is not a general structural solver or FEM implementation. It does not cover shear stress, distributed loads, self-weight deflection, shear deformation, stress concentrations, fatigue, buckling, plasticity, composites, thermal loads, dynamic loads, joints, plates, shells or 3D geometry. The allowable stress must be supplied by the user with traceable provenance and appropriate design factors already resolved by the responsible engineering process. The synthetic test material is explicitly not an engineering allowable.

### Verification status
- CI at test-contract commit `cade971a18c3511f1ad1fdbb202c965b21b75081` exposed four TypeScript nullability errors in test assertions; these were corrected in `41db814b2146ab305bd12f1e3f866574e5e46cdb`.
- The workflow for `41db814b2146ab305bd12f1e3f866574e5e46cdb` was running at the time this addendum was authored. No passing CI claim is made until its final job results are inspected.
- The red phase was not observed locally because this session has GitHub repository access but no local checkout/test runner. The initial contract commit did trigger CI, but it was a typecheck failure caused by test nullability, not a demonstrated missing-production-behavior failure. This does not satisfy the strict recorded TDD red-green requirement.

**Next engineering gates:** add axial and torsional members; introduce load combinations and boundary-condition schemas; add beam reference benchmarks with independently sourced material/allowable provenance; then build truss/frame solvers and a FEM assembly pipeline. No structural release or certification claim is made.
