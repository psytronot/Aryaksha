# ADCS preliminary torque-estimate contract

**Status:** Preliminary manoeuvre-torque estimate and explicit actuator-input boundary implemented. Hardware feasibility remains unvalidated.

## Estimate

The current educational estimate is:

`T_required ≈ 4 × I_max × θ / t_settle²`

where:

- `I_max` is the largest supplied principal inertia in kg·m².
- `θ` is the requested pointing angle in radians.
- `t_settle` is the supplied settling time in seconds.
- The result is an approximate torque in N·m.

The estimate requires positive finite principal inertias, a finite pointing angle in [0, 90) degrees, positive finite settling time, positive orbit altitude and positive payload ground-resolution input.

## Actuator boundary

- No actuator torque is assumed by default.
- If `actuatorMaxTorqueNm` is absent, actuator margin is `NOT_ASSESSED`.
- If the user supplies a positive finite actuator maximum torque, the tool reports the arithmetic difference from the preliminary requirement as `USER_INPUT_NOT_VERIFIED`.
- A user-entered rating is not manufacturer evidence and must not be interpreted as validated actuator capability.

## Excluded physics

This estimate does not calculate reaction-wheel momentum storage, wheel saturation, magnetic torque rods, thruster torque authority, disturbance rejection, control-law stability, flexible-body coupling, actuator bandwidth, jitter or closed-loop performance. It is not an ADCS sizing approval or flight-readiness result.
