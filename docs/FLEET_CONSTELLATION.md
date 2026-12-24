# Fleet and constellation workspace

Code: `src/fleet/`. Everything runs in the browser. No server endpoint was added.

## Scope

The request gave only a title, so the scope was chosen from what the app already had: one spacecraft, one orbit, one revisit check. This workspace adds the two things a single-satellite model cannot answer.

1. **Design a constellation.** Walker delta and star patterns, coverage of one place and of the world, a search for the smallest size that meets a longest-wait goal, the effect of losing any satellite, closest approach, and links between satellites.
2. **Read a real fleet.** Groups satellites from CelesTrak (or a saved CSV) by height and inclination, finds their planes, and points out satellites off their usual height, uneven spacing and old data. It also counts how many are overhead at a place.

It takes its starting orbit, target, camera view, minimum elevation and revisit goal from the current mission. It does not change the mission or the Verification checks.

## Models

| Part | Method |
|---|---|
| Orbits in a design | Circular, with secular J2 drift of the node and argument of latitude |
| Target visibility | WGS-84 ground point and local vertical. Camera mode also needs the target inside a cone pointed at Earth's centre |
| Sampling | 2 to 60 s, about a quarter of the time a satellite takes to cross its footprint |
| Longest wait | Longest time with no satellite in view, including gaps cut off by the ends of the study |
| Size search | Common sizes up to 60, at most 12 planes, up to four phasings each. It stops at the first size that meets the goal |
| Closest approach and link range | Exact for equal circular orbits. A link is blocked below 80 km height |
| Real fleet planes | Nodes are moved to one time with J2, then split at the largest jump in spacing. No clear jump means no planes are reported |
| Real fleet overhead count | SGP4 |

The Mission and Verification pages use two-body motion over 48 hours and measure from the start of one pass to the start of the next, so their revisit figure can differ from this one.

## Limits

- No drag, station-keeping, manoeuvres, clouds, daylight, data capacity or link budget.
- Orbits show where a satellite is, not whether it works.
- Spacing in a design is ideal geometry. It is not collision screening against other objects.
- For learning and early design only.

## Checks

`tests/fleet-constellation.test.ts` compares closest approach with brute force, single-satellite losses with full reruns, sun-synchronous drift with the known 0.9856° a day, and coverage with the known GPS (four or more in view) and Iridium (near-global) results. Plane finding is tested on generated catalogues.
