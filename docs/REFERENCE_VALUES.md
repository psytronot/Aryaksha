# Checks on published reference values

Model Evaluation compares the app with worked examples from books and papers. Some were first entered from memory, so the ones below were each compared with a published copy on 26 December 2026. All agree to the digits the app uses, and none had to change.

The book itself (Vallado, *Fundamentals of Astrodynamics and Applications*) was not available. The copies used are its author's own corrections and code, and tests in other projects that quote the book.

| Check in the app | Example | Compared with | Result |
|---|---|---|---|
| `ORB-STATE` | 2-6, position from elements | Author's [corrections to the 2nd edition](https://celestrak.org/software/vallado/errataver2.pdf), page 125 | Same: 6525.344, 6861.535, 6449.125 km. The author's current [code](https://github.com/CelesTrak/fundamentals-of-astrodynamics) gives 6525.368, 6861.532, 6449.119, within the 0.001% tolerance |
| `NUM-KEPLER` | 2-4, position after 40 minutes | Tests in [poliastro](https://github.com/poliastro/poliastro) | Same |
| `FRM-WGS84` | 3-3, latitude and longitude | Tests in [SatelliteToolboxTransformations.jl](https://github.com/JuliaSpace/SatelliteToolboxTransformations.jl) | Same |
| `FRM-GMST` | 3-5, Earth rotation angle | Author's [corrections to the 3rd edition](https://celestrak.org/software/vallado/errataver3.pdf), −232,984,181.090 925 5 s | Same: 152.578 787 81° |
| `SUN-DIR` | 5-1, direction of the Sun | Same corrections, and tests in the [satkit](https://crates.io/crates/satkit) library | Same within 0.0001° |
| `MAN-HOHMANN` | 6-1, transfer ΔV | Tests in poliastro | Same: 3,935.224 m/s |
| First orbit tests | 7-3 and 7-4, Gibbs and Herrick-Gibbs | Tests in the author's code | Same |
| `SGP4-0`, `-360`, `-1080` | AIAA 2006-6753, satellite 00005 | Published output file `tcppver.out` in the [sgp4](https://pypi.org/project/sgp4/) package | Same |
