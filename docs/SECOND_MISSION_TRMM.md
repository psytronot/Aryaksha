# A second real mission: NASA's TRMM

TRMM (Tropical Rainfall Measuring Mission, NASA and JAXA) was launched on 27 November 1997 and re-entered on 16 June 2015. It was chosen because it is unlike [EO-1](REAL_MISSION_COMPARISON.md): low (350 km, later 402.5 km), tilted 35°, six times heavier, and pushed down by thick air all its life. Its fuel use and its real re-entry date are both published.

Code: `src/evaluation/trmmMission.ts`. Page: Model Evaluation, "A second real mission: NASA's TRMM". Test: `tests/trmmMission.test.ts` fails if any result below moves.

## Result

Of 13 results, 8 match within 5%, 2 are within 20% and 3 miss. The limits are the same as for EO-1. Nothing in the app was changed to fit TRMM.

| Result | TRMM | Aryaksha | Difference | | Sources |
|---|---|---|---|---|---|
| Time for one orbit | 91.5 min | 91.5 min | 0.0% | Matches | 1, 2 |
| Days to return to the same time of day, 350 km | 46.4 | 46.2 | 0.4% lower | Matches | 5 |
| The same, 402.5 km | 47.5 | 47.4 | 0.3% lower | Matches | 5 |
| Longest time in shadow | 36 min | 36.3 min | 0.9% higher | Matches | 1 |
| Shortest time in shadow | 26 min | 27.0 min | 4.0% higher | Matches | 1 |
| Strip VIRS sees, 350 km | 720 km | 721 km | 0.1% higher | Matches | 3 |
| The same, 402.5 km | 833 km | 833 km | 0.0% | Matches | 4 |
| One VIRS pixel | 2.11 km | 2.11 km | 0.1% lower | Matches | 3 |
| Solar panel output in flight | 3,833 W | 3,210 W | 16.2% lower | Close | 1 |
| Battery used in the longest shadow | 16% | 15.1% | 5.4% lower | Close | 1 |
| Years of holding its height from 890 kg | 16.6 | 3.0 | 82.1% lower | Misses | 1, 2, 6, 7, 8, 10 |
| Days from running out of fuel to re-entry | 343 | 136 | 60.3% lower | Misses | 6, 9, 10 |
| Days from the final switch-off to re-entry | 62 | 43 | 31.4% lower | Misses | 2, 9, 10 |

## Why the three drag results miss

The app takes the body as a solid box of its published outer size, 3.6 × 3.6 × 5.1 m. With the panels that gives 29.9 m² for holding the height and 33.9 m² when tumbling. We then asked which area would make the app agree with each date on its own:

| What happened | Date | Area that fits |
|---|---|---|
| Fuel ran out | 8 July 2014 | 12.8 m² |
| 138 kg of fuel would be left (a NASA forecast made in flight) | about 1 January 2006 | 13.2 m² |
| Sunk back to 350 km with no fuel | 12 February 2015 | 12.9 m² |
| Re-entry from 402.5 km | 16 June 2015 | 13.7 m² |
| Re-entry from 335 km after the final switch-off | 16 June 2015 | 23.2 m² |

The first four come from different years, heights and solar activity, and agree within 7%. So the drag method holds up, and the area it is given is wrong. The last one is larger, as expected once nothing held the satellite steady.

We do not know why the true area is so much smaller. Two things are likely to matter. The published 3.6 × 5.1 m is the satellite's outer size, and nothing we found says how much of that outline is filled. And NASA parked one of the two solar wings for the rest of the mission (source 11, no date given), so it no longer turned through the wind. The panels alone cannot explain it: with no panels at all, the box's largest side is still 18.4 m². We found no published drag area.

**What this means for a user:** the app works out the drag area from the body's outer size. That worked for EO-1 (3.7% off) and is more than twice too large for TRMM. Operations & Resources shows the area it used. Since 27 December 2026 the Spacecraft page has an input for a known drag area. When it is filled in, the propellant budget and the re-entry forecast use it. With 13 m², TRMM's fuel lasts until February 2014 (really July 2014), and from the real end of its fuel it re-enters on 7 July 2015 (really 16 June 2015). That is a fit to TRMM's own history, so it is no evidence that the app predicts well.

None of the results in the table use the fitted areas.

## Solar panels

The app gives 16% too little here and 28% too much for EO-1. Both use one factor, 0.72, for heat, angle and wiring. TRMM's electronics kept the panels at their best voltage, and EO-1's panels were joined straight to the battery. Two satellites on opposite sides of one factor suggest it should be an input, so since 27 December 2026 it is: "Solar losses" on the Spacecraft page. It still starts at 28%. TRMM's published output needs 14%, and EO-1's needs 44% at the voltage we assumed. The table above keeps 28%.

## How it was set up

| Input | Value | Source |
|---|---|---|
| Launch mass, fuel | 3,523, 890 kg | 1 |
| Body | 3.6 m across, 5.1 m tall | 1, 2 |
| Solar panels | 18.1 m², 18.1% cells, no wear (the figure compared is from early in flight) | 1 |
| Battery, average load | 2 × 50 Ah, 700 W | 1 |
| Orbit | 350 km, 402.5 km from 24 August 2001, 35° | 2 |
| Camera | 6.02 mrad pixel, 45° to each side | 3 |
| Isp | 227.6 s, the middle of the measured 224.32 to 230.97 s | 7 |
| Solar activity | Monthly means of the measured F10.7 and Ap | 10 |

**Assumed:** the battery's voltage (28 V, the middle of the published 28 ± 7 V), how the mass splits between instruments and the rest, radio and antenna figures, inertia, settling time and all thermal values. Only the battery row depends on one of these. At 26.4 V, usual for 22 cells, it gives 16%.

**Choices in our calculation.** Fuel is stepped month by month with the real mass on the day. The app's own budget uses the empty mass throughout, which would give about 2.6 years instead of 3.0. The climb of August 2001 is one move of 29.9 m/s. Turning the satellite round every few weeks and avoiding debris also used fuel and are left out, so the true drag area is a little smaller than the fits say.

**Where the sources disagree.** Launch mass is given as 3,523, 3,524 and 3,620 kg, and fuel as 890 kg or 903 kg with the gas that pushes it.

## TRMM on the Verification page

It passes 8 of 10 checks and fails two, the cold temperature limit and the radio link. Both rest on assumed values, and TRMM did not use ground stations at all.

## Not compared

Radio and ground contact, fuel for the 2001 climb, temperature, and tilt upkeep. The page gives the reason for each.

## Sources

1. Moran and others, [TRMM power subsystem](https://ntrs.nasa.gov/api/citations/19980236695/downloads/19980236695.pdf), 1998
2. Nio and others, [TRMM operation summary](https://ntrs.nasa.gov/api/citations/20150022471/downloads/20150022471.pdf), 2015
3. Kummerow and others, [TRMM sensor package](https://core.ac.uk/download/193531027.pdf), 1998
4. NASA, [VIRS](https://gpm.nasa.gov/TRMM/VIRS)
5. Negri and others, [sampling of the daily cycle](https://ntrs.nasa.gov/api/citations/20020043137/downloads/20020043137.pdf), 2002
6. NASA, [TRMM out of station-keeping fuel](https://gpm.nasa.gov/mission-updates/gpm-news/trmm-satellite-out-station-keeping-fuel), 2014
7. Hamilton Standard, [thruster study for TRMM](https://ntrs.nasa.gov/api/citations/19920017292/downloads/19920017292.pdf), 1992
8. National Research Council, [report on extending TRMM](https://www.nap.edu/read/11195/chapter/3), for the 138 kg forecast
9. NASA, [TRMM re-enters over the tropics](https://gpm.nasa.gov/missions/trmm/trmm-spacecraft-re-enters-over-tropics), 2015, and [data resumes](https://gpm.nasa.gov/mission-updates/data-news/trmm-pr-data-resumes), for 350 km in February 2015
10. CelesTrak, [space weather data](https://celestrak.org/SpaceData/). Months before 2000 are in `src/evaluation/trmmSolar.json`
11. [GPM orbit upkeep paper](https://ntrs.nasa.gov/api/citations/20180003357/downloads/20180003357.pdf), 2018, for the parked wing
