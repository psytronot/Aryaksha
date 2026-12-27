# Fleet and constellation workspace

Code: `src/fleet/`. Everything runs in the browser. No server endpoint was added.

## Scope

The request gave only a title, so the scope was chosen from what the app already had: one spacecraft, one orbit, one revisit check. This workspace adds what a single-satellite model cannot answer.

1. **Design a constellation.** Walker delta and star patterns, coverage of one place and of the world, a search for the smallest size that meets a longest-wait goal, the effect of losing any satellite, closest approach, and links between satellites.
2. **Read a real fleet.** Groups satellites from CelesTrak (or a saved CSV) by height and inclination, finds their planes, and points out satellites off their usual height, uneven spacing and old data. It also counts how many are overhead at a place.
3. **Close passes.** Puts the design on its orbit now, compares it with CelesTrak's list of active satellites (or a saved CSV), and lists which come nearest, when and how close.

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
| Close passes | SGP4 for both sides. The design gets no drag, and its elements are read as averages that hold at the start of the search |

The Mission and Verification pages search 48 hours and measure from the start of one pass to the start of the next, so their revisit figure can differ from this one.

## Close passes

Satellites whose height range cannot meet the design's are dropped first, with a 40 km margin. For the rest, the search steps ahead by the time the two would need to close the present gap at their top speeds, so no pass inside the chosen distance can fall between two steps. Below that it steps 10 seconds and solves for the closest moment. It runs in a web worker. One day against the 5,200 or so satellites that reach 550 km took about 1.5 s on a cloud computer, and seven days against 12,000 took about 16 s.

What the page leaves out on purpose:

- **No collision probability.** That needs the size of each position error, which the public data does not give.
- **No decimals.** Public orbits are off by about 1 km when new, growing by about 1.5 km a day (Levit and Marshall, https://arxiv.org/abs/1002.2277, for satellites without manoeuvres). Each row shows the age of its data at the pass. Data more than 14 days old is not used.
- **No debris.** CelesTrak's active list does not hold it.

The design does not exist yet, so its place along the orbit is an assumption, and so are the individual passes. The number of satellites that reach its height does not depend on that.

`src/catalogue.ts` keeps one copy of each CelesTrak set for two hours and serves Satellite Tracking and both Fleet tabs, because CelesTrak asks for one download per update.

## Limits

- No drag, station-keeping, manoeuvres, clouds, daylight, data capacity or link budget.
- Orbits show where a satellite is, not whether it works.
- Spacing in a design is ideal geometry. Close passes are for study, not collision screening.
- For learning and early design only.

## Checks

`tests/fleet-constellation.test.ts` compares closest approach with brute force, single-satellite losses with full reruns, sun-synchronous drift with the known 0.9856° a day, and coverage with the known GPS (four or more in view) and Iridium (near-global) results. Plane finding is tested on generated catalogues.

`tests/closePasses.test.ts` compares close passes with a second-by-second search and with 12 real pairs from SOCRATES, CelesTrak's own close-approach service. On 26 December 2026 all 1,011 SOCRATES pairs that used the same orbits as our download were checked: every pass was found, within 0.09 km and 0.02 s.
