# Hardware validation data request — Aryaksha Tasks 22–26

**Purpose:** collect traceable, programme-specific data required to replace conceptual engineering assumptions with hardware-backed assessments. Do not populate fields with generic values or engineering guesses.

For each submitted item, retain: document title, manufacturer/author, part number/model, document number, revision, issue date, applicable temperature/voltage/frequency range, units, uncertainty/tolerance, page/table/figure, and permission/source URL or controlled-document reference.

## Task 22 — ADCS / actuator and disturbance environment

Required:
- Reaction wheel / CMG / magnetorquer / thruster actuator make, model and datasheet.
- Rated and peak torque, torque-speed curve, momentum storage, wheel inertia, maximum speed, power draw, voltage, thermal limits and operating envelope.
- Spacecraft mass properties and inertia tensor with body-axis convention and uncertainty.
- Pointing accuracy, jitter, settling time, slew profile and control bandwidth requirements.
- Disturbance torque budget: gravity gradient, aerodynamic drag, solar radiation pressure, residual dipole, flexible appendages and any mission-specific sources.
- Control-law assumptions and saturation / momentum-dumping strategy.

Acceptance evidence: model-to-datasheet traceability, worst-case torque/momentum margin, operating envelope, independent calculation or vendor sizing report.

## Task 23 — EPS / generation, storage and load timeline

Required:
- Solar-cell technology and datasheet: beginning-of-life efficiency, temperature coefficient, radiation degradation, incidence-angle response, coverglass and string topology.
- Array geometry, deployed area, pointing/off-pointing constraints, harness and regulator losses.
- Battery manufacturer/model, chemistry, rated Wh/Ah, voltage range, charge/discharge efficiency, allowable depth of discharge, cycle life, temperature derating and end-of-life capacity.
- Time-tagged subsystem load profile: nominal/peak/safe modes, duty cycles, transmitter schedules, heater loads, eclipse operation and startup/inrush.
- Orbit beta-angle / seasonal illumination timeline and mission lifetime/radiation environment.

Acceptance evidence: time-step energy balance over representative worst-case orbits and mission-life cases; battery state-of-charge and power margins remain inside approved limits.

## Task 24 — Thermal model and thermal-control hardware

Required:
- Surface material optical properties (solar absorptivity and IR emissivity) with temperature/age/degradation dependence.
- Radiator/heater geometry, view factors, MLI properties, coatings, contact conductance and conductive interfaces.
- Component dissipation profiles by operating mode.
- Orbit/attitude hot and cold boundary conditions, albedo and Earth IR assumptions, eclipse and seasonal cases.
- Component allowable temperature ranges and qualification/acceptance margins.
- Thermal-vacuum test reports or correlated thermal model, if available.

Acceptance evidence: geometry-resolved thermal network or approved thermal analysis, hot/cold cases, uncertainty/sensitivity and test correlation.

## Task 25 — Communications / RF and ground segment

Required:
- Radio make/model, frequency band, modulation/coding, occupied bandwidth, data rate, output power and duty cycle.
- Transmit/receive antenna gain patterns, polarization, pointing loss, feeder/cable losses and temperature limits.
- Receiver noise figure, system noise temperature, implementation loss, required Eb/N0 or C/N and BER/PER curves.
- Ground-station coordinates, antenna patterns, G/T, EIRP, elevation mask, operating schedule and network availability.
- Regulatory allocations/coordination and weather/rain-fade assumptions where relevant.

Acceptance evidence: independently reproducible link budget, margin by pass geometry and weather case, data-volume/storage closure and station schedule constraints.

## Task 26 — Imaging / payload optical system

Required:
- Telescope/camera focal length, aperture, detector pitch, active dimensions and distortion calibration.
- Field-of-view and boresight alignment, off-nadir steering limits, detector MTF/PSF, smear limits and integration/readout times.
- Spacecraft attitude knowledge/control errors and jitter spectrum.
- Terrain elevation/DEM source and resolution, target geodetic datum, geoid/ellipsoid convention.
- Spectral band, SNR requirements, radiometric calibration and delivered-resolution requirement.

Acceptance evidence: geometry-resolved off-nadir GSD/footprint, terrain intersection, MTF/smear budget and calibrated payload performance.

## Submission rule

A value is not considered hardware-validated until its exact source and revision are attached to the model result. If no source exists, mark it `UNVERIFIED`; do not substitute a nominal value and do not report the task as complete.
