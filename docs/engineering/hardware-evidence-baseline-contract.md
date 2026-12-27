# Spacecraft hardware evidence baseline — Task 35

**Disposition:** CLOSED AT SOFTWARE-CONTRACT SCOPE; production hardware baseline population remains **BLOCKED — DATA REQUIRED**.

## Baseline identity

A hardware baseline is versioned by:
- `baselineId`
- `revision`
- `effectiveAt`
- spacecraft `busId` and `busRevision`
- subsystem manufacturer, model, part number and supported operating modes

## Evidence record

Each measured or manufacturer-specified parameter is tied to:
- subsystem, parameter, numeric value and explicit unit
- operating mode
- tolerance kind, value and unit (absolute tolerances use the evidence unit; relative tolerances use a dimensionless fraction from 0 to 1)
- environmental/electrical condition map
- issuer, document number, revision, issue date, page, section and source URI

The implementation rejects missing component identity, incomplete source traceability, non-finite values, unsupported units, mismatched tolerance units, duplicate evidence identifiers and contradictory values for the same subsystem/parameter/mode/conditions.

## Freshness and conflicts

No implicit document-age limit is assumed. A caller may supply an explicit `maxEvidenceAgeDays` policy; evidence older than that policy is rejected. Contradictory values are rejected rather than averaged or silently selecting the latest record. Revision precedence requires an explicit engineering decision and cannot be inferred from dates alone.

## Reproducible snapshots

`createHardwareBaselineSnapshot` creates a detached, deeply frozen baseline snapshot and computes a deterministic SHA-256 over canonical JSON. The hash does not include an implicit creation timestamp, so the same baseline content produces the same hash. A changed revision or parameter changes the snapshot hash.

## Demonstration data warning

The test fixture uses the literal label "Example Manufacturer", a fictitious part number and an `.invalid` URI. It exists only to exercise validation behavior. It is not a real supplier, component, rating or datasheet.

## Blocker

No selected spacecraft bus or subsystem hardware evidence has been supplied for Aryaksha's current mission baseline. Therefore:
- this schema and validator can be tested as software;
- no ADCS, EPS, thermal, communications or imaging hardware result may be upgraded to hardware-verified;
- Tasks 36–37 remain **BLOCKED — DATA REQUIRED** until manufacturer documents and mission operating conditions are entered and reviewed.
