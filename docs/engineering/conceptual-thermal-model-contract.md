# Conceptual thermal model contract

**Status:** A radiative lumped-node balance, input validation and sensitivity deltas are implemented. Independent reference-case validation and geometry-resolved thermal analysis remain open.

## Included energy terms

- Absorbed direct solar: solar constant × thermal area × absorptivity × assumed solar incidence factor (0.5).
- Absorbed albedo: assumed albedo flux 0.25 × thermal area × absorptivity × assumed view factor (0.25).
- Absorbed Earth infrared: assumed Earth IR flux 237 W/m² × thermal area × absorptivity × assumed view factor (0.25).
- Internal heat: payload electrical power is treated as heat input.
- Conductive heat: explicitly set to zero because no conductive network or interface conductance model is implemented.

## Radiative equilibrium

The lumped-node temperature is calculated from Stefan–Boltzmann equilibrium using emissivity and an assumed radiating area of 1.35 × supplied thermal area. Hot and cold scenarios apply explicit multipliers to the nominal heat terms. Temperature limits of -40 °C and 70 °C are illustrative placeholders, not approved component requirements.

## User inputs and sensitivity

Thermal area, absorptivity, emissivity, hot-case factor and cold-case factor are required and range-validated. The model reports finite-difference temperature changes for +10% changes in area, absorptivity and emissivity.

## Exclusions and limitations

No conductive heat transfer, multi-node geometry, view-factor ray tracing, attitude/seasonal beta-angle variation, eclipse transitions, heater/control logic, thermal contact resistance, temperature-dependent properties, component gradients, transient thermal capacitance or independent reference-case comparison is included. The model is conceptual only and is not a thermal design or qualification result.
