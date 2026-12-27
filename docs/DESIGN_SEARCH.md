# Design Search

Code: `src/designSearch/`. Runs in the browser, in a web worker, so the page stays responsive. No server endpoint was added.

## What it does

1. Starts from the open mission. Its requirements (target, revisit, detail, mass limit, lifetime) are never changed.
2. Tries every combination of the options below for the parts the user allows to change.
3. Runs each one through `systemVerification`, the same ten checks as the Verification page.
4. Keeps the designs that pass the most checks. Among equals, designs that pass two further tests come first:
   - the revisit requirement still holds over 60 days, counting only daylight passes for an Earth observation mission;
   - the propellant covers the mission, as budgeted in Operations & Resources.
5. Shows up to five of them (closest to the current design, lightest, sharpest, shortest wait, most data sent to the ground) and what each gives up.

## Options tried

| Part | Options |
|---|---|
| Orbit | Current orbit; current altitude, 450, 500, 600 and 700 km, and altitudes that repeat their ground track daily. Tilt is Sun-synchronous, the current one, or just past the target's latitude. New orbits are timed to pass the target at 10:30 local solar time |
| Camera | Current focal length, the shortest that meets the detail requirement, and one half as long again. Detector width of 1, 1.5 or 2 times today's |
| Imaging time | 100, 50, 20, 10, 5 or 2% of today's |
| Battery, solar panels | 0.5, 0.75, 1, 1.5 or 2 times today's, each |
| Radio | Current; S-band 5 Mbps; X-band 25 or 100 Mbps. The recorder grows to hold a day of data |

## Assumptions that are ours

Verification lets a part grow without adding mass. A search would exploit that, so these costs are added. They need an engineer's review.

- Batteries: 120 Wh/kg. Solar panels: 70 W/kg when new. New radio: 0.3 kg, 2 W, with a 6 dBi (S-band) or 16 dBi (X-band) antenna. These are round values inside the product ranges in NASA's [power](https://www.nasa.gov/smallsat-institute/sst-soa/power-subsystems) and [communications](https://www.nasa.gov/smallsat-institute/sst-soa/communications) chapters. The table figures were read through an automated summary of those pages, so check them against the source.
- New radios use a 3.7 m ground dish at 60% efficiency and 1 Hz of bandwidth for each bit per second. They keep the coding gain and pointing loss you entered for your own radio.
- Camera mass grows with the cube of focal length and in proportion to detector width. Power grows with width. Data rate grows with width and with finer detail.

## Limits

- It searches a fixed list, so a better design may lie between the options.
- It does not check fit inside the body, cost, launch, licences, station bookings, moments of inertia or cloud.
- A known drag area belongs to the panels you have now. When the search changes the panels, it adds or takes away 2/π of the difference, the average for panels that turn with the Sun.
- A daily repeating track works only while thrusters hold the altitude. Drag make-up is in the propellant budget; the accuracy of holding it is not modelled.
- The 60 days start at the simulation date, 1 January 2026.

## Evidence

`tests/designSearch.test.ts` checks that the quick pass finder gives the same passes as stepping through time, that every design shown passes in Verification itself, and that parts the user locks stay unchanged.
