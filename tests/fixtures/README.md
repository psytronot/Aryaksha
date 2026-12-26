# Test data

| File | What it is | Source |
|---|---|---|
| `w3b-tracking.csv` | Real range and angle tracking of the W3B satellite from five stations, 2 November 2010. The satellite was leaking propellant. | Orekit test data, `src/test/resources/orbit-determination/W3B/W3B.aer` at commit 456fa360. Copyright 2011 Telespazio, licensed to CS GROUP under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0). Reformatted by `tools/orbit-determination/w3b_to_csv.py`; the values are unchanged. |
| `iss-tracking.csv`, `iss-reference.json` | Tracking calculated from NASA's published orbit of the International Space Station, with noise added. The orbit is NASA's, the measurements are not real. | NASA/JSC trajectory file created 18 December 2026, https://nasa-public-data.s3.amazonaws.com/iss-coords/current/ISS_OEM/ISS.OEM_J2K_EPH.txt. Made by `tools/orbit-determination/iss_tracking.py`. |
| `space-weather.csv` | Solar flux and magnetic activity, 20 September to 30 December 2026. Days from 26 December are forecasts. | CelesTrak, https://celestrak.org/SpaceData/SW-Last5Years.csv, downloaded 26 December 2026. Only the rows were cut; the values are unchanged. |
| `orbit-determination-observations.csv`, `orbit-determination-reference.json` | Simulated tracking and an independent SciPy fit of it | `tools/orbit-determination/reference.py` |
| `ops-sat-ad.txt.gz` | Real magnetometer and photodiode telemetry from ESA's OPS-SAT satellite, 2022, in 2,123 stretches that ESA engineers marked as healthy or faulty. | OPSSAT-AD version 2 by Ruszczak, Kotowski, Evans and Nalepa, https://zenodo.org/records/15108715, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Repacked by `tools/telemetry/ops_sat_fixture.py`; the readings are unchanged. |
