# Third real mission: the CubeSat MinXSS-1

MinXSS-1 (University of Colorado, funded by NASA) was a 3.5 kg CubeSat. The space station released it at 411 km on 16 May 2016, and it was last heard at 174 km on 6 May 2017. It was chosen because [EO-1](REAL_MISSION_COMPARISON.md) and [TRMM](SECOND_MISSION_TRMM.md) are far bigger than the app's sample mission, and because it had no thrusters, which makes its fall a clean test of air drag.

Nothing in the app was changed or tuned for it. The defaults for solar losses (28%) and drag area (worked out from the size) were kept.

## Result

One of six results matches within 5%, three are within 20% and two miss.

| Result | Published | App | Difference | Verdict | Sources |
|---|---|---|---|---|---|
| Time for one orbit (min) | 93 | 92.8 | 0.2% lower | Matches | 1, 2 |
| Longest time in shadow (min) | 38 | 36.1 | 5.1% lower | Close | 1 |
| Solar output the team designed for (W) | 22 | 16.9 | 23.4% lower | Misses | 1, 2 |
| Mean solar power in sunlight (W) | 10.81 | 16.9 | 55.9% higher | Misses | 2 |
| Solar power over a day of science (W) | 8.91 | 10.3 | 15.6% higher | Close | 2 |
| Days from release to last contact | 355 | 299 | 15.9% lower | Close | 1, 2, 3, 4 |

## What it shows

**Drag area from the size works for this CubeSat.** The app takes a falling satellite to tumble, which gives 0.068 m². The real date needs 0.058 m². For TRMM the size gave an area more than twice too large. The app's range of dates, for 1.5 times more or less drag, is 17 November 2016 to 30 August 2017, and the real date is inside. The Sun's activity was the measured one, which nobody has in advance.

**Solar power needs care.** The team's 22 W takes 6% off the most the cells can make, and the app takes off 28%. In flight the satellite took far less than either, because its simple power system takes only what the battery and electronics can use. The app gives the most the panels can make. It has no model of a satellite that turns power down.

## Inputs

- Mass 3,511.2 g, 19 cells of 30% efficiency, X-ray sensor 2.78 W and 324 g, height, tilt, 9,600 bits a second and 437 MHz are published (1, 2). Average use in science mode, 8.01 W, was measured in flight (2).
- Cell area is worked out: the published most, 23.41 W (2), divided by sunlight (1,361 W/m²) and 30% gives 0.0573 m². That is 94% of 19 rectangles of 40 × 80 mm (1), as expected for cells with clipped corners. So 23.41 W itself is not compared.
- The papers give no measured outer size, so a standard 10 × 10 × 34 cm was used.
- Battery voltage (7.4 V), turning inertia, settling time and thermal values are assumed. No result above uses them.
- 38 minutes of shadow was the team's setting for a ground test (1). It was not measured in flight.
- The final date is the last radio contact, 02:37 UTC on 6 May 2017 (3). It burned up within hours.

## Not compared

- **Data sent down.** The team expected 449 to 600 kB a day (1). Contact time over Boulder above 10° allows about 2.2 MB a day in the app. Transmit power and the antenna pattern are not published there, so the link could not be worked out.
- **Battery use per shadow and temperature.** No published figure matches what the app calculates.
- **Pointing.** It is an input to the app.

## Sources

1. Mason and others, [Miniature X-Ray Solar Spectrometer: A Science-Oriented, University 3U CubeSat](https://arxiv.org/pdf/1508.05354), 2015
2. Mason and others, [MinXSS-1 CubeSat On-Orbit Pointing and Power Performance](https://arxiv.org/pdf/1706.06967), 2017
3. University of Colorado, [MinXSS-1 deorbited](https://lasp.colorado.edu/minxss/2017/05/08/minxss-1-deorbited/), 2017
4. [CelesTrak space weather data](https://celestrak.org/SpaceData/)
