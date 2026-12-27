# Aryaksha against a real mission: NASA's EO-1

EO-1 (Earth Observing-1, NORAD 26619) was launched on 21 November 2000 and switched off on 30 March 2017. It was chosen because it was an Earth observation satellite, like the app's sample mission, and because its mass, camera, power, fuel, radio and flight history are published.

Code: `src/evaluation/realMission.ts`. Page: Model Evaluation, "A real mission: NASA's EO-1". Test: `tests/realMission.test.ts` fails if any result below moves.

## Result

Of 14 results, 10 match within 5%, 2 are within 20% and 2 miss. The limits are the same for every row. No constant in the app was chosen to fit EO-1. The first version of this record had 13 results: 7, 2 and 4. The change in fuel flow is new, and the section on the misses says what changed.

| Result | EO-1 | Aryaksha | Difference | | Sources |
|---|---|---|---|---|---|
| Orbits per day | 14.60 | 14.56 | 0.2% lower | Matches | [NASA, EO-1 decommissioning overview, 2017](https://ntrs.nasa.gov/api/citations/20170005649/downloads/20170005649.pdf) |
| Turn of the orbit plane | 0.9856° per day | 0.99° per day | 0.4% higher | Matches | [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Tilt change with no fuel, 2011 to 2013 | -0.04736° per year | -0.04900° per year | 3.5% higher | Matches | [NORAD tracking of object 26619, CelesTrak](https://celestrak.org/satcat/search.php) |
| Height lost to air drag, 2011 to 2026 | 23.12 km | 22.27 km | 3.7% lower | Matches | [NORAD tracking of object 26619, CelesTrak](https://celestrak.org/satcat/search.php), [CelesTrak space weather data](https://celestrak.org/SpaceData/) |
| Size of one image pixel on the ground | 30 m | 29.78 m | 0.7% lower | Matches | [Lencioni and others, Lincoln Laboratory Journal 15-2, 2005](https://archive.ll.mit.edu/publications/journal/pdf/vol15_no2/15_2-02.pdf), [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Width of the strip it images | 37 km | 36.92 km | 0.2% lower | Matches | [Lencioni and others, Lincoln Laboratory Journal 15-2, 2005](https://archive.ll.mit.edu/publications/journal/pdf/vol15_no2/15_2-02.pdf) |
| Total ΔV | 85 m/s | 83.21 m/s | 2.1% lower | Matches | [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1), [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf), [L3Harris thruster data sheet (MR-103G)](https://www.l3harris.com/sites/default/files/2023-07/AJRD-LHX_Monopropellant_Rocket_Engines_SpecSheet_CMYK_061423_APPROVED.pdf) |
| Fuel for the first 60-second burn | 0.056 kg | 0.0579 kg | 3.4% higher | Matches | [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf) |
| Change in fuel flow, first burn to seventh | -28.4% | -29.1% | 2.6% higher | Matches | [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf), [Northrop Grumman tank list (80225-1)](https://www.northropgrumman.com/what-we-do/space/mission-enabling-products/diaphragm-tanks-data-sheets-sorted-by-part-number) |
| Burn time to use 3.695 kg | 4789 s | 3129 s | 34.7% lower | Misses | [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf), [Northrop Grumman tank list (80225-1)](https://www.northropgrumman.com/what-we-do/space/mission-enabling-products/diaphragm-tanks-data-sheets-sorted-by-part-number), [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Years of orbit upkeep from the fuel | 10.2 years | 11.09 years | 8.7% higher | Close | [NASA, EO-1 mission history, 2016](https://ntrs.nasa.gov/api/citations/20160011565/downloads/20160011565.pdf), [NASA, EO-1 decommissioning overview, 2017](https://ntrs.nasa.gov/api/citations/20170005649/downloads/20170005649.pdf), [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf) |
| Solar panel output when new | 618.8 W | 794.5 W | 28.4% higher | Misses | [EO-1 spacecraft bus report](https://corpora.tika.apache.org/base/docs/govdocs1/111/111134.pdf), [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Solar panel output at end of life | 600 W | 675.3 W | 12.5% higher | Close | [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Contact with one Alaska station | 92.86 min per day | 97.05 min per day | 4.5% higher | Matches | [Ingram and others, 2005](https://ntrs.nasa.gov/api/citations/20050210122/downloads/20050210122.pdf) |

The app's pointing check used to be a fifth disagreement: it allowed half a pixel, 15 m or 0.0012°, so it would have failed a satellite that worked for 16 years at 0.02° (246 m). Since 26 December 2026 it allows a tenth of the field of view, 0.3° here, and EO-1 passes. The tenth is our own choice. Sharp images depend on steadiness instead, about 0.27° per second for EO-1, which the app shows but does not check.

## The four that missed, and what was done

The first version (PR 166) missed on four results. Each cause was looked for in the published reports, and the app's method was changed only where the physics is general and the inputs are published.

| Result | First version | Now | |
|---|---|---|---|
| Height lost to drag | 59% too much | 3.7% too little | Fixed |
| Years of fuel | 39% too long | 8.7% too long | Mostly fixed |
| Burn time | 60% too short | 35% too short | Partly fixed, still misses |
| New solar panel output | 28% too much | 28% too much | Not fixed |

**Drag.** The app held the full panel area flat to the wind all the time. EO-1's panels followed the Sun, so they turned through the wind once an orbit. Averaged round the orbit, such a panel shows 2/π (64%) of its area when the Sun is in the orbit plane, and less otherwise. The app also measured height above the equator, but the ground is up to 21 km lower towards the poles, so a polar orbit flies about 10.7 km higher on average. With the height alone corrected the result was 29.9 km, and with both 22.3 km, against 23.1 km tracked. The old rule can still be chosen as the worst case. This makes budgets less cautious than before: the propellant in the app's sample mission now lasts 8.2 years instead of 5.0. A match this close is partly luck: the drag coefficient (2.2), the largest body side and the air density are each uncertain by more than 4%.

**Years of fuel.** Three things were wrong. The drag was too high. The Sun's tide was missing (below). And there was no place for the fuel used to reach the working orbit, which was 3.4 kg for EO-1, or 12.5 m/s. That is now an input, "Reaching the first orbit". It starts at zero, because only the user knows the launcher. What is still left out is flying in formation with Landsat 7, which would shorten the life further.

**Burn time.** The app divided propellant by full thrust. The flight paper says two thrusters were on "about 50% of the time while the other 2 are on almost all of the time", which is 75% on average. EO-1's tank held 30.6 litres, of which 22.1 was hydrazine, so the pressure fell 3.6 times from full to empty. The app now has both as inputs. The predicted fall in fuel flow over the seven planned burns, 29.1%, agrees with the 28.4% in the paper, and it does not depend on the thrust. The time still misses because the app is given 1 N per thruster, the size in the thruster's name. The burns fit about 0.65 N with a full tank. The data sheet allows 0.19 to 1.13 N, but we found no published tank pressure or thrust for EO-1, so 0.65 was not used: it would come from the answer.

**Solar panels.** This was not changed. (Since 27 December 2026 the 28% loss is an input on the Spacecraft page, and it still starts at 28%.) The published figure is 22.1 A with no voltage, and 618.8 W is our own multiplication by 28 V. The battery worked between 24 and 34 V, and the first readings reached 24 A, so the true output was somewhere between about 530 and 820 W. The app's 794 W is inside that range, near the top. EO-1 also connected its panels straight to the battery, which cannot draw their full power, while the app gives the most the panels can make. Changing the app's 0.72 factor to fit would be tuning to a number we made ourselves. The reports give no cell layout, temperature or voltage that would let us do better. Users should allow extra panel area.

## The Sun's pull on the orbit

A Sun-synchronous orbit turns with the Sun, so the Sun's gravity always pulls on it from the same side and tilts it. Undoing that costs up to about 7 m/s a year. The app first left this out and said EO-1's fuel would last 76 years. PR 166 added the direct pull. This version adds the tide.

`di/dt = ¾ · (n☉²/n) · cos⁴(ε/2) · sin i · sin 2(Ω − α☉) · (1 + k₂·(R/a)⁵)`

The Sun also raises a small bulge in the solid Earth. Its pull on the satellite has the same shape as the Sun's own and is k₂·(R/a)⁵ times the size, 18% at 705 km. k₂ = 0.30 is the standard value from the IERS Conventions. McKinley, [Long Term Mean Local Time of the Ascending Node Prediction](https://www.issfd.org/ISSFD_2007/11-2.pdf) (ISSFD 2007), found the same effect on NASA's Aqua: adding the solid-Earth tide cut the error in its local time from about 30 seconds a year to under 5.

| Check | Without the tide | With the tide |
|---|---|---|
| Against the torque added up daily for a year (`SSO-TILT` in Model Evaluation) | 0.4% apart | 0.4% apart |
| EO-1's tracked tilt change, 2011 to 2013 | 12.3% too small | 3.5% too large |
| EO-1 stepped from 2011 by a separate script, `tools/sun-sync/tilt.py`, to March 2017. Tracked: 97.849° | 97.879° | 97.834° |
| The same, February 2020. Tracked: 97.820° | 97.808° | 97.793° |
| The same, December 2026. Tracked: 98.145° | 98.053° | 98.127° |
| Landsat 7 with the same script, at the end of 2021. Its handbook expected 9:00 am | 9:17 am | 9:05 am |

The tide makes five of the six checks better or equal, and one worse (2020). It now slightly overstates the tilt. Ocean tides and the Moon are left out, and we have not tested whether they explain the rest.

## How it was set up

| Input | Value | Source |
|---|---|---|
| Launch mass, payload, propellant | 571, 90, 22.3 kg | Bus report, eoPortal, DeFazio |
| Thrust, Isp | 4 × 1 N, 213 s (middle of 202 to 224 s) | eoPortal, thruster data sheet |
| Tank | 30.6 litres in all (part 80225-1), hydrazine at 1.008 kg a litre | Bus report, Northrop Grumman |
| Thruster on-time in a burn | 75%, from "about 50%" and "almost all" for two thrusters each | DeFazio |
| Fuel to reach the working orbit | 3.4 kg | DeFazio |
| Orbit | 705 km, 98.2°, crossing the equator at 10:15 going south | eoPortal |
| Camera | 937.5 mm focal length (12.5 cm, f/7.5), 39.6 µm detector, 3° field | Lencioni, eoPortal |
| Solar panels | 5.405 m², 15% | eoPortal |
| Body | 1.4 × 1.4 × 2 m | eoPortal |
| Battery, average power | 50 Ah at 28 V, 330 W needed | eoPortal, bus report |
| Radio | 8,225 MHz, 105 Mbps, recorder 48 Gbit | eoPortal |
| Station | Fairbanks, 5° mask, 707 km and 98° as in the paper | Ingram |

**Assumed, because no published figure was found:** camera duty cycle 2%, transmitter 5 W and 15 dB antenna (they give the published 22 dBW together), ground antenna 57 dB, bandwidth 105 MHz, battery discharge 25%, panel wear 15%, inertia, settling time and all thermal values. Only the end-of-life power row depends on one of these.

**Where the sources disagree.** Launch mass is given as 571, 570.5, 572 and 588 kg. Inclination is given as 98.2° and 98.7°, and the flight paper measured 98.21° to 98.22°. The recorder is given as 48 and 40 Gbit. The downlink paper's table says 585 GB a day, but its own definition is in bits, and 585 GB would need over 12 hours of contact a day at 105 Mbps, so gigabits are used.

**Tracked orbit.** Mean semi-major axis and inclination were worked out from NORAD element sets: the latest from CelesTrak, older ones from public archives of the same sets. There are none between February 2020 and August 2026, so the chart shows that stretch dashed. Only the derived values are stored.

**Solar activity.** Monthly means of the measured F10.7 and Ap from CelesTrak, to 25 December 2026, in `src/evaluation/realMissionSolar.json`. The app's own drag function is stepped month by month. With the first version's area, stepping day by day changed the result by about 3%.

## EO-1 on the Verification page

It passes 8 of 10 checks and fails two. Neither means EO-1 was a bad design:

- **Target revisit:** the search covers two days with a camera pointing straight down. EO-1 repeated every 16 days and tilted sideways.
- **Communications/data capacity:** the page only knows Indian ground stations, so it does not use Alaska. The assumed duty cycle also matters. Operations & Resources does offer Fairbanks.

## Re-entry

EO-1 is still in orbit, so there is no true date to compare with. NASA expects about 2056. From the orbit tracked in March 2017 the app says about 2064, with a range of 2046 to 2090. It first said 2080, because it repeated one weak solar cycle for ever. By December 2026 the app has EO-1 falling 17.2 km, and it fell 16.1 km. See [REENTRY.md](REENTRY.md).

## Not compared

Time in shadow, battery discharge, temperature, radio link margin and revisit. We found no published figure that matches what the app calculates, or the app does not calculate it. A second and very different satellite is compared in [SECOND_MISSION_TRMM.md](SECOND_MISSION_TRMM.md). Neither says much about very small satellites, high orbits or electric propulsion.
