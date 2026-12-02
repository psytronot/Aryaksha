# EPS preliminary energy-balance contract

**Status:** Scenario-based average energy balance is implemented with explicit assumptions and negative-energy reporting. Mission-specific hardware validation remains open.

## Inputs

- Orbit semi-major axis determines period and the circular-orbit eclipse approximation.
- Solar-array area, efficiency and end-of-life degradation are explicit spacecraft inputs.
- Payload power and payload duty cycle are separate inputs.
- Transmitter RF power and transmitter duty cycle are separate inputs; transmitter duty cycle is now explicit rather than a hidden 10% multiplier.
- Battery rated energy, depth of discharge and efficiency are explicit inputs.

## Named assumptions

- Solar-array performance factor: 0.72. This is a conceptual aggregate allowance, not a sourced cell, panel or installation value.
- Eclipse geometry: circular orbit and zero beta angle; no seasonal beta-angle or eccentric-orbit shadow integration.
- Average load is applied during both sunlight and eclipse.
- Orbit-average generation is compared with average load; this is not an instantaneous power simulation or a time-stepped battery state-of-charge model.

## Energy accounting

- Usable battery energy = rated battery Wh × DoD fraction × battery efficiency fraction.
- Eclipse energy demand = average load W × eclipse hours.
- Remaining battery energy is allowed to be negative; a negative result is reported as unmet eclipse energy and causes the scenario to fail.
- Average power margin = orbit-average solar generation − average load.

## Limitations

No cell-level degradation, temperature-dependent panel output, pointing/illumination geometry, charge-current limits, battery voltage model, cycle-life model, eclipse beta-angle variation, load timeline or hardware datasheet validation is included. Results are educational scenario estimates only.
