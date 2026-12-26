# Orbital Lab integration into Aryaksha

## Purpose
Integrate the separately developed Orbital Lab engineering capabilities into the existing Aryaksha React application without replacing or reconfiguring the live Aryaksha web or Orekit services.

## Integration boundary
- Canonical application: existing Aryaksha React/Vite frontend and Express API.
- Orbit-analysis engine: existing Java 21 / Orekit service remains the authoritative server-side propagation adapter for its declared two-body model.
- New client module: src/orbitalLabDynamics.ts contains a separately named educational perturbation model and does not modify src/orbit.ts or Orekit API contracts.
- New UI: src/OrbitalDynamicsView.tsx is exposed as the Advanced Orbital Dynamics navigation workspace.
- No existing production service, environment variable, custom domain, or production branch is changed by this integration commit.

## First integrated slice
- Earth central gravity baseline.
- J2 acceleration.
- Exponential-atmosphere density approximation and co-rotating-atmosphere drag.
- Differential point-mass third-body acceleration for Sun and Moon.
- Cylindrical eclipse screening and SRP.
- Adaptive RK4 step-doubling with a bounded step budget and configurable relative tolerance.
- Comparison against a two-body baseline and visible integrator diagnostics.
- Unit and browser acceptance tests.

## Explicit limitations
- The Sun and Moon vectors in the initial UI are fixed illustrative vectors, not time-tagged ephemerides.
- The atmospheric density model is exponential and is not NRLMSISE-00/JB2008.
- Eclipse is cylindrical; penumbra and umbra transition modelling are not implemented.
- No high-degree gravity, Earth orientation parameters, attitude-dependent area, covariance, manoeuvre estimation, or independent authoritative ephemeris benchmark is included.
- This is educational analysis, not flight-certified or operational flight-dynamics software.

## Remaining integration work
The standalone Orbital Lab package contains additional Python workstreams for telemetry ingestion, anomaly/fault diagnosis, constellation analysis, mission operations, orbit determination, and model evaluation. Those modules are not silently copied into production. Each needs an explicit API/UI contract, test fixtures, dependency/security review, and an independently deployed preview before production inclusion.

## Release procedure
1. Keep integration on the isolated quality branch.
2. Run GitHub Actions unit, typecheck, build, Java service, browser, and preview acceptance workflows.
3. Inspect the Render preview web and Orekit services.
4. Run the serial-number acceptance register against the integrated Aryaksha implementation.
5. Obtain release approval before merging to main.
6. Preserve the existing production web and Orekit deployments as the rollback baseline.