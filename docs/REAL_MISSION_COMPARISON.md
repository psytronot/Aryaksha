# Aryaksha against a real mission: NASA's EO-1

EO-1 (Earth Observing-1, NORAD 26619) was launched on 21 November 2000 and switched off on 30 March 2017. It was chosen because it was an Earth observation satellite, like the app's sample mission, and because its mass, camera, power, fuel, radio and flight history are published.

Code: `src/evaluation/realMission.ts`. Page: Model Evaluation, "A real mission: NASA's EO-1". Test: `tests/realMission.test.ts` fails if any result below moves.

## Result

Of 13 results, 7 match within 5%, 2 are within 20% and 4 miss. The limits are the same for every row. No constant in the app was changed to fit EO-1.

| Result | EO-1 | Aryaksha | Difference | | Sources |
|---|---|---|---|---|---|
| Orbits per day | 14.60 | 14.56 | 0.2% lower | Matches | [NASA, EO-1 decommissioning overview, 2017](https://ntrs.nasa.gov/api/citations/20170005649/downloads/20170005649.pdf) |
| Turn of the orbit plane | 0.9856° per day | 0.99° per day | 0.4% higher | Matches | [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Tilt change with no fuel, 2011 to 2013 | -0.04736° per year | -0.04152° per year | 12.3% lower | Close | [NORAD tracking of object 26619, CelesTrak](https://celestrak.org/satcat/search.php) |
| Height lost to air drag, 2011 to 2026 | 23.12 km | 36.85 km | 59.4% higher | Misses | [NORAD tracking of object 26619, CelesTrak](https://celestrak.org/satcat/search.php), [CelesTrak space weather data](https://celestrak.org/SpaceData/) |
| Size of one image pixel on the ground | 30 m | 29.78 m | 0.7% lower | Matches | [Lencioni and others, Lincoln Laboratory Journal 15-2, 2005](https://archive.ll.mit.edu/publications/journal/pdf/vol15_no2/15_2-02.pdf), [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Width of the strip it images | 37 km | 36.92 km | 0.2% lower | Matches | [Lencioni and others, Lincoln Laboratory Journal 15-2, 2005](https://archive.ll.mit.edu/publications/journal/pdf/vol15_no2/15_2-02.pdf) |
| Total ΔV | 85 m/s | 83.21 m/s | 2.1% lower | Matches | [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1), [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf), [L3Harris thruster data sheet (MR-103G)](https://www.l3harris.com/sites/default/files/2023-07/AJRD-LHX_Monopropellant_Rocket_Engines_SpecSheet_CMYK_061423_APPROVED.pdf) |
| Fuel for the first 60-second burn | 0.056 kg | 0.0579 kg | 3.4% higher | Matches | [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf) |
| Burn time to use 3.695 kg | 4788 s | 1930 s | 59.7% lower | Misses | [DeFazio and others, AAS 01-450, 2001](https://ntrs.nasa.gov/api/citations/20010095418/downloads/20010095418.pdf) |
| Years of orbit upkeep from the fuel | 10.2 years | 14.14 years | 38.6% higher | Misses | [NASA, EO-1 mission history, 2016](https://ntrs.nasa.gov/api/citations/20160011565/downloads/20160011565.pdf), [NASA, EO-1 decommissioning overview, 2017](https://ntrs.nasa.gov/api/citations/20170005649/downloads/20170005649.pdf) |
| Solar panel output when new | 618.8 W | 794.5 W | 28.4% higher | Misses | [EO-1 spacecraft bus report](https://corpora.tika.apache.org/base/docs/govdocs1/111/111134.pdf), [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Solar panel output at end of life | 600 W | 675.3 W | 12.5% higher | Close | [eoPortal, EO-1](https://www.eoportal.org/satellite-missions/eo-1) |
| Contact with one Alaska station | 92.86 min per day | 96.33 min per day | 3.7% higher | Matches | [Ingram and others, 2005](https://ntrs.nasa.gov/api/citations/20050210122/downloads/20050210122.pdf) |

The app's pointing check is a fifth disagreement. It allows an error of half a pixel, 15 m or 0.0012° for EO-1. EO-1 was specified at 0.02° (246 m), so the app would fail a satellite that worked for 16 years.

## Why the misses happen

- **Height lost to drag (59% too much).** The app adds the full panel area to the largest side of the body, 8.2 m² for EO-1, and always faces that into the wind. With the panel area alone (5.4 m²) the same calculation gives 21.6 km against 23.1 km tracked, so the air density is reasonable over a full solar cycle and the area is what is too large. The rule was left alone: it is on the safe side for a propellant budget, and one satellite is not enough evidence for a new one.
- **Burn time (60% too short).** The app divides propellant by full thrust. The mission's plan for its first seven burns was 3.695 kg in about 4,788 s, where four 1 N thrusters at full thrust need 1,930 s. We did not find out how much of this comes from pulsing and how much from lower tank pressure.
- **Years of fuel (39% too long, after a fix).** See below.
- **Solar panels (28% too much when new).** The app multiplies by one factor, 0.72, for heat, angle and wiring. EO-1's 22.1 A at 28 V means about 0.56. The panels were partly gallium arsenide (22%) and the app was given 15% for all of them, so the real gap is larger. The voltage at the panel is not published, and a higher one would narrow the gap.

## The defect this found, and the fix

The propellant budget in Operations & Resources left out a whole kind of upkeep. A Sun-synchronous orbit turns with the Sun, so the Sun's gravity always pulls on it from the same side and tilts it. Undoing that costs up to 6 m/s a year. Without it the app said EO-1's fuel would last 76 years. With it, 14. The fuel really lasted about 10.

The new term is general physics, not a fit: the Sun's torque on a circular orbit, averaged over an orbit and then a year.

`di/dt = ¾ · (n☉²/n) · cos⁴(ε/2) · sin i · sin 2(Ω − α☉)`

Evidence:

| Check | Result |
|---|---|
| Against the torque added up daily for a year (`SSO-TILT` in Model Evaluation) | 0.4% apart |
| EO-1's tracked tilt, 2011 to 2013, with no fuel | App 12% smaller |
| EO-1 stepped forward from 2011 by a separate script, `tools/sun-sync/tilt.py` | March 2017: 97.879° against 97.849° tracked. December 2026: 98.053° against 98.145° |
| Landsat 7 with the same script, after its last tilt burn in 2017 | 9:17 am at the end of 2021. Its handbook expected 9:00 am |

It is somewhat low against both EO-1 dates and Landsat 7. The Moon and tides are left out, and we have not tested whether they explain the gap.

The 14 years is still generous. It leaves out fuel used to reach the first orbit (3.4 kg, about 15%) and to fly in formation with Landsat 7. It also sets the collision, disposal and reserve allowances to zero, because EO-1 spent its fuel on upkeep. With the app's normal allowances, including lowering the orbit to 200 km at the end, EO-1's fuel would not be enough at all. In fact it could not lower its orbit that far, and NASA expects it to re-enter around 2056.

## How it was set up

| Input | Value | Source |
|---|---|---|
| Launch mass, payload, propellant | 571, 90, 22.3 kg | Bus report, eoPortal, DeFazio |
| Thrust, Isp | 4 × 1 N, 213 s (middle of 202 to 224 s) | eoPortal, thruster data sheet |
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

**Solar activity.** Monthly means of the measured F10.7 and Ap from CelesTrak, to 25 December 2026, in `src/evaluation/realMissionSolar.json`. The app's own drag function is stepped month by month. Stepping day by day gave 35.7 km instead of 36.9 km.

## EO-1 on the Verification page

It passes 7 of 10 checks and fails three. None of the three means EO-1 was a bad design:

- **Target revisit:** the search covers two days with a camera pointing straight down. EO-1 repeated every 16 days and tilted sideways.
- **Pointing ground error:** the half-pixel rule above.
- **Communications/data capacity:** the page only knows Indian ground stations, so it does not use Alaska. The assumed duty cycle also matters. Operations & Resources does offer Fairbanks.

## Not compared

Time in shadow, battery discharge, temperature, radio link margin, revisit and re-entry date. We found no published figure that matches what the app calculates, or the app does not calculate it. One mission is one test. It says little about very small satellites, high orbits or electric propulsion.
