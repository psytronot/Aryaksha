# SGP4 verification and operation-mode contract — Task 30

**Disposition:** VALLADO REFERENCE REGIMES AND ERROR DESCRIPTIONS IMPLEMENTED; FULL MODE/ERROR-PATH AUDIT REMAINS OPEN.

## Reference verification already present

The existing verification suite uses Vallado/CelesTrak SGP4 verification data, including:
- near-Earth object 00005;
- deep-space object 04632 and additional deep-space cases;
- a 33-object reference catalogue with 666 successful state rows;
- TEME position/velocity comparisons at pinned epochs and time offsets.

The reference values are retained in their source units (km and km/s) with explicit tolerances.

## Explicit library mode

The current `satellite.js` 6.0.1 `twoline2satrec` API initializes in improved mode (`i`). Aryaksha now records this as `operationMode: IMPROVED` in the parsed tracking object and propagated state provenance, and rejects unexpected modes.

The current public wrapper does not expose an AFSPC-mode selection argument. Therefore, Aryaksha does not claim AFSPC-mode parity with historical Vallado output. The existing object 00005 test documents the expected small differences from the AFSPC reference.

The parser also records whether the element set is near-Earth or deep-space based on the SGP4 library's selected method.

## Standard error mapping

The standard Vallado SGP4 codes are mapped to deterministic descriptions:
1. mean eccentricity out of range;
2. non-positive mean motion;
3. perturbed eccentricity out of range;
4. negative semi-latus rectum;
5. sub-orbital epoch elements;
6. satellite decay.

Unknown codes remain explicit and are not silently converted into a successful state.

## Remaining acceptance gates

- Add direct regression fixtures that force each propagation-time error code, not only test the description map.
- Verify the deep-space resonance branches and operation-mode behavior against independent reference vectors.
- Decide whether AFSPC support is required; if so, select a library/API that exposes it and pin its exact version.
- Include gravity-constant model selection and source provenance in the SGP4 result contract.

Task 30 remains open until these error-path and mode-specific gates pass.
