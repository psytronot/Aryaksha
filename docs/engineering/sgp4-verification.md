# SGP4 verification and operation-mode contract — Task 30

**Disposition:** IMPROVED-MODE / WGS72 PROVENANCE AND A REAL PROPAGATION ERROR PATH ARE TESTED; FULL ERROR-CODE AND MODE AUDIT REMAINS OPEN.

## Reference verification already present

The existing verification suite uses Vallado/CelesTrak SGP4 verification data, including:
- near-Earth object 00005;
- deep-space object 04632 and additional deep-space cases;
- a 33-object reference catalogue with 666 successful state rows;
- TEME position/velocity comparisons at pinned epochs and time offsets.

The reference values are retained in their source units (km and km/s) with explicit tolerances.

## Explicit library mode

The current `satellite.js` 6.0.1 `twoline2satrec` API initializes in improved mode (`i`) and uses the WGS-72 gravity constants. Aryaksha records `operationMode: IMPROVED` and `gravityModel: WGS72` in the parsed tracking object and propagated-state provenance, and rejects unexpected operation modes. The source identity now carries both choices.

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

Unknown codes remain explicit and are not silently converted into a successful state. The propagation wrapper now checks the library's post-propagation error field and refuses to return a state when the SGP4 engine reports a non-zero code. Real invalid-eccentricity, non-positive-mean-motion and decayed-satellite propagation cases verify error codes 1, 2 and 6 end-to-end; the full standard-code description map (1–6) is also tested.

## Remaining acceptance gates

- Add independent fixtures that force propagation-time error codes 3–5; the real error paths for codes 1, 2 and 6 are currently forced end-to-end.
- Verify the deep-space resonance branches and operation-mode behavior against independent reference vectors.
- Decide whether AFSPC support is required; if so, select a library/API that exposes it and pin its exact version.
- Include gravity-constant model selection and source provenance in the SGP4 result contract.

Task 30 remains open until these error-path and mode-specific gates pass.
