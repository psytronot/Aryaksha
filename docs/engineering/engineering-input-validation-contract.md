# Engineering input validation and provenance boundary

**Status:** Central field-level validation and model-version reporting are implemented. The complete audit of every model's coercion/default behavior and per-result provenance is still in progress.

## Central validator

`validateEngineeringInputs` checks mission, target, ground station, payload, spacecraft and orbit inputs. It returns:

- `valid`: whether all checked inputs satisfy the current software domain.
- `issues[]`: stable field paths and actionable validation messages.

The validator checks finite values and domain ranges without coercing or silently clamping inputs. Physically meaningful zeros are preserved where supported, including zero duty cycle, zero payload power, zero transmitter duty cycle and equatorial coordinates.

## Model reporting

System verification reports `ENGINEERING_MODEL_VERSION` and the central input-validation result. Individual model contracts document assumptions and exclusions where implemented.

## Remaining audit work

- Review every remaining model function for `Math.max/min` clamps, truthy fallbacks, implicit unit coercion and swallowed exceptions.
- Add source/version provenance for externally sourced constants and material/spacecraft data.
- Add field-level validation to each standalone calculator and UI/API boundary.
- Confirm that each result reports its own assumptions, supported domain and model version.
- Add regression tests for every valid zero, invalid sign/range and missing required input.

This validator does not replace engineering review, independent model verification or certification compliance evidence.
