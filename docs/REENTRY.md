# Coming back to Earth

When a satellite falls after its mission ends, and whether that meets the 5-year rule. Code: `src/reentry.ts`. Page: Operations & Resources, "Coming back to Earth". Tests: `tests/reentry.test.ts`, and `REE-ERS2` and `REE-RHESSI` in Model Evaluation.

## Method

- **Orbit:** the change in size and shape caused by drag is averaged over one orbit (24 points), then stepped forward by at most half a kilometre of perigee, 2 km of apogee or one month. The satellite has fallen when its perigee reaches 120 km.
- **Air:** the app's own atmosphere (`src/orbitalLabDynamics.ts`), at the average height above the flattened Earth, turning with Earth.
- **The Sun's activity:** monthly F10.7 and Ap in `src/solarCycle.json`, made by `tools/solar-cycle/monthly.py` from CelesTrak's file. Measured from 2000 to December 2026, then the prediction in the same file to October 2041, then the last 11 years again and again. The prediction has no Ap after its first weeks, so Ap repeats from 11 years earlier.
- **Area:** nobody is steering, so the satellite is taken to tumble. Any box then shows a quarter of its surface on average, and a thin panel half of one side. Cd is 2.2. Mass is without propellant.
- **Range:** the early and late dates use 1.5 times more and less drag.
- **The rule:** 47 CFR 25.283(e) in the United States: down within 5 years of the end of the mission, for orbits below 2,000 km. PASS needs the late date to be in time. If only the likely date is, the page says it is too close to call.
- **Smallest last burn:** the highest perigee, to 1 km, from which the late date is in time, reached with one burn at the top of the orbit.

## Tested on satellites that really fell

Nothing was adjusted to fit these. The areas were partly assumed, so the last column shows how much that matters.

| Satellite | Really took | This method | Difference | Range given | If the assumed part changes |
|---|---|---|---|---|---|
| ERS-2, 573 km, September 2011 to 21 February 2024 | 12.46 years | 12.95 years | 3.9% | 11.0 to 15.8 | 13.5 to 12.4 years for a body area of 4 to 12 m² |
| RHESSI, 579 × 607 km, February 2002 to 20 April 2023 | 21.20 years | 21.31 years | 0.5% | 12.6 to 25.1 | 22.4 to 17.1 years for 1.5 to 3.5 m² of panels |
| EO-1, height lost from March 2017 to December 2026 | 16.1 km | 17.2 km | 7% | not worked out | body and panel sizes are published |

Two results this close are partly luck. The atmosphere, the drag coefficient and the area are each uncertain by more than 4%. Both also used solar activity that was already measured. A forecast has to use a predicted Sun, which is why the range is wide.

**EO-1's own date.** NASA expects re-entry around 2056. This method says about 2080, with a range of 2058 to 2114, so NASA's date falls just outside it. We do not know which area and solar forecast NASA used. Treat dates decades ahead as rough.

### Inputs

| Input | Value | Source |
|---|---|---|
| ERS-2 mass without fuel | 2,294 kg | [ESA blog](https://blogs.esa.int/rocketscience/?p=4992) |
| ERS-2 solar array and radar antenna | 11.7 × 2.4 m, 10 × 1 m | [ESA](https://www.esa.int/Enabling_Support/Operations/ERS-2) |
| ERS-2 body | 2 × 2 × 3 m | **Assumed** |
| ERS-2 end of mission and height | 5 September 2011, about 573 km | [ESA](https://www.esa.int/Enabling_Support/Operations/ERS-2_operations) |
| ERS-2 re-entry | 21 February 2024, 17:17 UTC | [ESA blog](https://blogs.esa.int/rocketscience/2024/02/05/ers-2-reentry-live-updates/) |
| RHESSI mass, body | 293 kg, 1.1 m across and 2.16 m long | [NASA](https://hesperia.gsfc.nasa.gov/rhessi3/mission/mission-facts/index.html) |
| RHESSI orbit and re-entry | 579 × 607 km, 38.04°; 20 April 2023, 00:21 UTC | [Wikipedia](https://en.wikipedia.org/wiki/Reuven_Ramaty_High_Energy_Solar_Spectroscopic_Imager) |
| RHESSI solar panels | 2.3 m² | **Assumed**: the area that gives its published 534 W with this app's power model, 26% cells and 10% wear |

RHESSI kept spinning and facing the Sun for most of its life, so tumbling is only an approximation for it.

## Limits

- No date closer than the range, and nothing about where debris lands or what survives.
- The pull of the Sun and Moon and the pressure of sunlight are left out. That is why orbits reaching above 2,000 km are refused.
- One average area for the whole fall. A satellite that settles into a steady attitude can take much longer or shorter.
- The rule here is the US one. Other countries and customers set their own.
