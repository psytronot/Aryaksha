# Engineering review pack

For an aerospace engineer who has been asked to check Aryaksha's methods. It says what each part calculates, what it assumes, what evidence there is, and where we already know it is weak.

**Status:** Aryaksha is meant for learning, demonstrations and early studies. No independent engineer has reviewed it. Nothing here is flight certification.

## Where your time matters most

In our view these are the places where an error would mislead a user most:

1. **Solar power** (section 12). One loss stands for heat, angle and wiring. It starts at 28% and can be changed. The result is the most the panels can make. EO-1 gave 22% less, at a voltage we had to assume, and TRMM gave 19% more. The CubeSat MinXSS-1 took 36% less in flight, because it takes only what it can use. Is 28% a sensible start, and should panels joined straight to the battery start higher?
2. **Drag area** (sections 4 and 17). The propellant budget now uses the average area of panels that turn with the Sun (2/π of it) plus the largest body side. It used to hold the panels flat to the wind, which gave 59% too much height loss for EO-1. It is now 4% too little. For TRMM, the same rule gives 30 m² where the flight history fits about 13 m², so its fuel lasts 3 years instead of 16.6. For the CubeSat MinXSS-1, tumbling gives 0.068 m² and its fall fits 0.058 m². A known drag area can now be entered. What should the default be without one?
3. **Pointing check** (section 11). It passes when the pointing error is under a tenth of the field of view. The tenth is our own choice, not a published standard. It replaced a half-pixel rule that EO-1 would have failed by a factor of 16. Is a tenth right, and should steadiness during an exposure become an input with its own check?
4. **Sun-synchronous upkeep** (section 9). It now includes the tide the Sun raises in the solid Earth, and is about 3% high against EO-1. Is leaving out ocean tides and the Moon acceptable here?
5. **Thermal** (section 13). One average temperature with fixed view factors. We have compared it with no real satellite. Is it useful enough to keep as a pass or fail check?
6. **Radio link** (section 14). The link needs 10 dB before coding, over a room-temperature noise floor. Coding gain and pointing loss are now inputs, and both start at 0. Are 10 dB and room temperature right as starting points?
7. **Re-entry dates** (section 16). Two real satellites came out within 4%, using measured solar activity and areas we partly had to assume. For EO-1, which is still up, the app says about 2064, with a range of 2046 to 2090, and NASA about 2056. After 2041 the app plays the last five measured solar cycles again, in each possible starting order. Is that, with a factor of 1.5 on drag, a fair range for dates decades ahead?
8. **Burn time.** The Spacecraft page gives propellant divided by full thrust. Operations & Resources adds falling tank pressure and thrusters that switch off to steer. EO-1's planned burns still took 1.5 times longer, because its real thrust is not published. Is a warning about nameplate thrust enough?

## How to check it

- Open the app at https://aryaksha-orbital-lab.onrender.com. It can take about a minute to wake.
- **Model Evaluation** runs every check in this pack in your browser, and shows the EO-1, TRMM and MinXSS-1 comparisons. "Export results" saves the numbers.
- **Engineering Knowledge** works each equation through with the design you have open.
- In the code, `npm ci` then `npx vitest run` repeats all of it. The design calculations are in `src/engineering.ts`, orbits in `src/orbit.ts` and `src/orbitalLabDynamics.ts`.

## What supports it

| Kind of evidence | Meaning |
|---|---|
| Published | An example or formula printed by someone else |
| Exact | A known exact result, worked out separately from the app's code |
| Cross-check | A more detailed calculation, partly built on other parts of this app |
| Consistency | The model agrees with its own equation. This cannot show the equation is right |

Published examples were checked against copies other than the original book: [REFERENCE_VALUES.md](REFERENCE_VALUES.md).

**A real mission.** NASA's EO-1 was rebuilt and compared with 14 published figures. Ten match within 5%, two are within 20% and two miss (burn time and new solar panel output). Details and sources: [REAL_MISSION_COMPARISON.md](REAL_MISSION_COMPARISON.md). NASA's TRMM was then compared with 13 published figures, with nothing changed in the app: eight match, two are within 20% and three miss, all three because of its drag area ([SECOND_MISSION_TRMM.md](SECOND_MISSION_TRMM.md)). The CubeSat MinXSS-1 was compared with six: one matches, three are within 20% and two miss, both on solar power ([THIRD_MISSION_MINXSS.md](THIRD_MISSION_MINXSS.md)).

## The calculations

Units are km, s, kg, W and degrees unless stated. Earth's radius is 6378.137 km (equator) and μ is 398600.4418 km³/s². The simulation starts on 1 January 2026, 00:00 UTC.

### 1. Two-body orbit

Where is the satellite, if only Earth’s gravity acts on it?

```text
T = 2π·√(a³/μ)     M = E − e·sin E
```

T period, a semi-major axis, μ Earth’s gravity constant, M mean anomaly, E eccentric anomaly, e eccentricity.

**Assumes**

- Earth is a perfect sphere
- No air drag, Sun, Moon or thrust
- The orbit keeps its shape and direction forever

**Good for:** Orbit period, speed, altitude range and how elements shape a ground track.

**Not good for:** Predicting a position more than a few orbits ahead. Earth’s bulge alone moves a low satellite by hundreds of kilometres in a day, so Simulation and pass times add its steady effect.

**Used in:** Orbit & Maneuver. **Sources:** Vallado, Fundamentals of Astrodynamics and Applications, chapter 2.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `ORB-STATE` | Position from orbital elements: p 11,067.79 km, e 0.83285, i 87.87°, RAAN 227.89°, ω 53.38°, ν 92.335° | published: Vallado, Fundamentals of Astrodynamics and Applications, Example 2-6 | 6,525.34, 6,861.54, 6,449.13 km | 6,525.37, 6,861.53, 6,449.12 km | agrees, limit 0.001% |
| `ORB-PERIOD` | Position after one full period: 26,600 km orbit, e 0.74, i 63.4°. After one period it must be back where it started | exact: Periodicity of Kepler orbits | 4,210.83, −282.451, −5,837.17 km | 4,210.83, −282.451, −5,837.17 km | agrees, limit 0.001 km |

### 2. Coordinates and Earth rotation

Which place on the map is under the satellite?

```text
x′ = x·cos θ + y·sin θ     y′ = −x·sin θ + y·cos θ
```

x, y position in space, x′, y′ position fixed to Earth, θ sidereal angle (GMST).

**Assumes**

- Earth’s axis does not wobble or precess
- UTC and UT1 are the same, at most 0.9 s apart
- Ground height follows the WGS84 ellipsoid

**Good for:** Ground tracks, target access and look angles.

**Not good for:** Precise pointing or surveying. Leaving out precession, nutation and polar motion shifts positions by up to tens of kilometres when mixing J2000 and true-of-date data.

**Used in:** Simulation, Satellite Tracking. **Sources:** Vallado, Fundamentals of Astrodynamics and Applications, chapter 3; NIMA TR8350.2, World Geodetic System 1984.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `FRM-GMST` | Earth rotation angle (GMST): 20 August 1992, 12:14 UT1 | published: Vallado, Fundamentals of Astrodynamics and Applications, Example 3-5 | 152.579° | 152.579° | agrees, limit 0.001° |
| `FRM-WGS84` | Latitude, longitude from Earth-fixed position: Earth-fixed position 6524.834, 6862.875, 6448.296 km | published: Vallado, Fundamentals of Astrodynamics and Applications, Example 3-3 | 34.352, 46.446° | 34.352, 46.446° | agrees, limit 0.0001° |

### 3. Orbit with perturbations

How do Earth’s bulge, air and sunlight change the orbit?

```text
a = −μ·r/r³ + a(J2) + a(drag) + a(Sun, Moon) + a(sunlight)
```

a acceleration, r position. Each extra term can be switched on or off.

**Assumes**

- Earth’s shape is described by J2 only
- Sun and Moon stand still at example positions
- The step size adapts to keep the error below the chosen tolerance

**Good for:** Seeing the size and direction of each effect, one at a time.

**Not good for:** Operational prediction or long-term Sun and Moon effects, because their positions are fixed examples.

**Used in:** Advanced Orbital Dynamics. **Sources:** Vallado, Fundamentals of Astrodynamics and Applications, chapters 8 and 9.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `NUM-KEPLER` | Position after 40 minutes, central gravity only: Start 1131.340, −2282.343, 6672.423 km | published: Vallado, Fundamentals of Astrodynamics and Applications, Example 2-4 | −4,219.75, 4,363.03, −3,958.77 km | −4,219.75, 4,363.03, −3,958.77 km | agrees, limit 0.001% |
| `NUM-ENERGY` | Orbital energy after 24 hours: 7,000 km circular orbit, central gravity only. Energy must not change | exact: Conservation of energy | −28.471 km²/s² | −28.471 km²/s² | agrees, limit 0.0001% |
| `NUM-J2-FORCE` | J2 acceleration: At 4000, −3500, 4800 km, compared with the slope of the J2 potential | exact: Numerical gradient of the J2 potential | 6.97e−6, −6.10e−6, −5.06e−6 km/s² | 6.97e−6, −6.10e−6, −5.06e−6 km/s² | agrees, limit 0.001% |
| `NUM-J2-NODE` | Orbit plane drift from J2: 7,000 km circular orbit at 98°, over 14 revolutions | exact: First-order secular rate, −3/2·n·J2·(R/a)²·cos i | 0.94569° | 0.94923° | agrees, limit 1% |

### 4. Upper-air density and drag

How much does thin air slow the satellite?

```text
ρ = ρ₀·exp(−(h − h₀)/H)·S     a = ½·ρ·v²·Cd·A/m
```

ρ density, h altitude, h₀ and ρ₀ the nearest table altitude below and its density, H scale height for that layer, S change with solar activity (1 at medium activity), v speed through the air, Cd drag coefficient, A area, m mass.

**Assumes**

- Average density for medium solar activity, from a table of 28 altitudes
- S comes from the measured solar flux F10.7 and magnetic index Ap, through a table fitted to NRLMSISE-00
- Density does not change with season, place or time of day
- The air turns with Earth

**Good for:** Comparing designs at any altitude, and first drag estimates.

**Not good for:** Predicting when a satellite comes down. For NASA’s EO-1 the drag budget came within 4% of the height tracking showed it lost over 15 years, but it was given the solar activity that was measured. Nobody has that in advance. For NASA’s TRMM the area from its outer size was more than twice too large, so enter the real drag area if you know it. For the CubeSat MinXSS-1 it was 17% too large, and the app had it down 56 days early after a year in orbit. The Sun changes over its 11-year cycle: at 500 km, density is about 8 times lower than medium when it is quiet and 4 times higher when it is very active.

**Used in:** Advanced Orbital Dynamics, Operations & Resources. **Sources:** Vallado, Fundamentals of Astrodynamics and Applications, section 8.6 and Table 8-4; NRLMSISE-00, for the change with solar activity and the comparison; CelesTrak space weather data, for the live readings.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `ATM-200` | Air density at 200 km: Standard density table against a world and season average at moderate solar activity (F10.7 = 140) | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 2.78e−10 kg/m³ | 2.79e−10 kg/m³ | agrees, limit 25% |
| `ATM-300` | Air density at 300 km: Standard density table against a world and season average at moderate solar activity (F10.7 = 140) | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 2.38e−11 kg/m³ | 2.42e−11 kg/m³ | agrees, limit 25% |
| `ATM-400` | Air density at 400 km: Standard density table against a world and season average at moderate solar activity (F10.7 = 140) | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 3.62e−12 kg/m³ | 3.73e−12 kg/m³ | agrees, limit 25% |
| `ATM-500` | Air density at 500 km: Standard density table against a world and season average at moderate solar activity (F10.7 = 140) | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 7.08e−13 kg/m³ | 6.97e−13 kg/m³ | agrees, limit 25% |
| `ATM-600` | Air density at 600 km: Standard density table against a world and season average at moderate solar activity (F10.7 = 140) | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 1.62e−13 kg/m³ | 1.45e−13 kg/m³ | agrees, limit 25% |
| `ATM-800` | Air density at 800 km: Standard density table against a world and season average at moderate solar activity (F10.7 = 140) | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 1.45e−14 kg/m³ | 1.17e−14 kg/m³ | agrees, limit 25% |
| `ATM-500-QUIET` | Air density at 500 km, quiet Sun: Density table scaled for solar activity against a world and season average at F10.7 = 70, Ap = 4 | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 9.20e−14 kg/m³ | 8.47e−14 kg/m³ | agrees, limit 25% |
| `ATM-500-ACTIVE` | Air density at 500 km, active Sun: Density table scaled for solar activity against a world and season average at F10.7 = 250, Ap = 15 | cross-check: NRLMSISE-00, run with pymsis (tools/atmosphere/reference.py) | 3.08e−12 kg/m³ | 2.98e−12 kg/m³ | agrees, limit 25% |

### 5. SGP4 satellite tracking

Where is a real satellite in the catalogue now?

```text
position, velocity = SGP4(two-line elements, minutes since epoch)
```

The elements are averages fitted for this method. B* stands for drag.

**Assumes**

- The element set is recent
- The satellite has not manoeuvred since the epoch
- Drag is described by one number, B*

**Good for:** Pass times and live positions for catalogued satellites.

**Not good for:** Collision warnings, or element sets more than a few days old in low orbit.

**Used in:** Satellite Tracking. **Sources:** Hoots and Roehrich, Spacetrack Report No. 3; Vallado et al., AIAA 2006-6753.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `SGP4-0` | Position 0 min after epoch: Satellite 00005 (Vanguard 1) | published: AIAA 2006-6753, Revisiting Spacetrack Report #3 | 7,022.47, −1,400.08, 0.03995 km | 7,022.46, −1,400.09, 0.0374 km | agrees, limit 0.05 km |
| `SGP4-360` | Position 360 min after epoch: Satellite 00005 (Vanguard 1) | published: AIAA 2006-6753, Revisiting Spacetrack Report #3 | −7,154.03, −3,783.18, −3,536.19 km | −7,154.03, −3,783.17, −3,536.19 km | agrees, limit 0.05 km |
| `SGP4-1080` | Position 1080 min after epoch: Satellite 00005 (Vanguard 1) | published: AIAA 2006-6753, Revisiting Spacetrack Report #3 | 5,568.54, 4,492.07, 3,863.88 km | 5,568.54, 4,492.07, 3,863.87 km | agrees, limit 0.05 km |

### 6. Sun direction and eclipse

Is the satellite in sunlight or in shadow?

```text
in shadow when r·s < 0 and |r − (r·s)·s| < R
```

r satellite position, s direction to the Sun, R Earth’s radius.

**Assumes**

- The shadow is a cylinder, with no partial shade
- Sunlight does not bend in the atmosphere
- Sun position from a short formula, good to about 0.01°

**Good for:** Eclipse length, day and night on the map, and battery sizing.

**Not good for:** The exact second a satellite enters shadow. In low orbit partial shade lasts around 10 s.

**Used in:** Simulation, Engineering Analysis. **Sources:** Vallado, Fundamentals of Astrodynamics and Applications, sections 5.1 and 5.3; Meeus, Astronomical Algorithms, chapter 25.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `SUN-DIR` | Sun right ascension, declination: 2 April 2006, 00:00 UT | published: Vallado, Fundamentals of Astrodynamics and Applications, Example 5-1 | 11.141, 4.788° | 11.146, 4.791° | agrees, limit 0.05° |
| `ECL-TIME` | Longest eclipse per orbit: 550 km orbit with the Sun in the orbit plane, shadow tested at 20,000 points | cross-check: Point-by-point cylindrical shadow test | 35.615 min | 35.611 min | agrees, limit 0.5% |

### 7. Footprint and revisit

What can the camera see, and how often?

```text
λ = asin((R + h)/R · sin η) − η
```

λ half-angle at Earth’s centre, η half the field of view, h altitude, R Earth’s radius.

**Assumes**

- The camera points straight down
- The footprint is a circle on a round Earth
- Passes are searched for 48 hours from 1 January 2026, on an orbit that turns steadily with Earth’s bulge

**Good for:** Swath width, and a first estimate of revisit.

**Not good for:** Scheduling. The camera is not tilted towards the target, and 48 hours is too short to show the full repeat pattern of most orbits.

**Used in:** Payload, Engineering Analysis. **Sources:** Wertz, Everett and Puschell, Space Mission Engineering: The New SMAD, space mission geometry.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `ACC-FOOT-12` | Footprint radius, 12° field of view: From 550 km altitude | exact: Law of sines in the Earth–satellite–edge triangle | 57.836 km | 57.836 km | agrees, limit 0.0001% |
| `ACC-FOOT-60` | Footprint radius, 60° field of view: From 550 km altitude | exact: Law of sines in the Earth–satellite–edge triangle | 322.383 km | 322.383 km | agrees, limit 0.0001% |
| `ACC-PASSES` | Target passes found in 48 hours: 550 km, 97.6°, 12° field of view, total over 56 targets spread around the world | cross-check: A separate count, testing every target every 3 s | 16 passes | 16 passes | agrees, limit 5% |
| `ACC-WEEK` | Largest shift of a pass time over 7 days: 550 km, 97.6°, every pass over a station at 68° north | cross-check: SGP4, the standard model for tracking data, started from the same average orbit with no drag | 0 s | 0.92 s | agrees, limit 5 s |

### 8. Orbit change

How much ΔV does it take to move to another orbit?

```text
ΔV = Hohmann transfer + 2·v₂·sin(Δi/2)
```

v₂ speed in the final orbit, Δi change of inclination.

**Assumes**

- Both orbits are circular
- Burns are instant
- The plane change is a separate burn in the final orbit

**Good for:** A first ΔV budget.

**Not good for:** Low-thrust transfers. Combining the plane change with the second burn also needs less ΔV than shown.

**Used in:** Orbit & Maneuver. **Sources:** Vallado, Fundamentals of Astrodynamics and Applications, chapter 6.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `MAN-HOHMANN` | Hohmann transfer ΔV: 191.34 km to 35,781.35 km, no plane change | published: Vallado, Fundamentals of Astrodynamics and Applications, Example 6-1 | 3,935.22 m/s | 3,935.22 m/s | agrees, limit 0.001% |

### 9. Keeping a Sun-synchronous orbit

What does it cost to pass overhead at the same time every day?

```text
di/dt = ¾·(n☉²/n)·cos⁴(ε/2)·sin i·sin 2(Ω − α☉)·(1 + k₂·(R/a)⁵)     ΔV = v·Δi
```

i inclination, n☉ Earth’s rate around the Sun, n orbit rate, ε tilt of Earth’s axis, Ω orbit node, α☉ mean direction of the Sun, k₂ = 0.30 how strongly the solid Earth answers a tide, R Earth’s radius, a orbit size, v orbit speed.

**Assumes**

- The Sun’s pull is averaged over a year
- The local time is held, so the Sun always pulls from the same side
- The tide the Sun raises in the solid Earth is counted. The Moon, ocean tides and small wobbles are left out
- Each burn is instant and turns only the plane

**Good for:** A yearly propellant allowance for a Sun-synchronous orbit.

**Not good for:** Planning real burns. NASA’s EO-1 tilted about 3% slower than this once its fuel had run out.

**Used in:** Operations & Resources. **Sources:** The Sun’s torque on a circular orbit, averaged by us; McKinley, ISSFD 2007, for the tide in the solid Earth; Checked against EO-1’s tracked orbit and Landsat 7’s published local times: docs/REAL_MISSION_COMPARISON.md.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `SSO-TILT` | Tilt of a Sun-synchronous orbit in a year: 705 km, 98.2°, crossing the equator at 22:15 local time going north, with the tide the Sun raises | exact: The Sun’s torque added up day by day, with the Sun’s true position | −0.04298° | −0.04315° | agrees, limit 3% |

### 10. Rocket equation

How much ΔV does the propellant give?

```text
ΔV = Isp·g₀·ln(m₀/m₁)
```

Isp specific impulse, g₀ standard gravity, m₀ mass before and m₁ mass after the burn.

**Assumes**

- Constant thrust and specific impulse
- All propellant can be used
- No losses from gravity, steering or drag

**Good for:** Comparing propellant loads and engines.

**Not good for:** Launch vehicles without adding losses, or tanks with trapped propellant.

**Used in:** Spacecraft, Engineering Analysis. **Sources:** Wertz, Everett and Puschell, Space Mission Engineering: The New SMAD, space propulsion.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `PRO-ROCKET` | Available ΔV: Reference spacecraft, burn integrated in 20,000 steps | exact: Thrust divided by mass, added up over the burn | 327.516 m/s | 327.516 m/s | agrees, limit 0.001% |

### 11. Pointing and torque

Can the satellite turn and hold its aim well enough?

```text
τ = 4·I·θ/t²     pass if θ ≤ 0.1·FOV
```

τ torque, I largest moment of inertia, θ pointing angle, t settling time, FOV field of view.

**Assumes**

- Rigid body turning about one axis
- Full torque for half the time, then full braking
- Actuator torque is fixed at 0.002 N·m
- The aim may be off by a tenth of the field of view. This share is our own choice, not a published standard

**Good for:** Checking that the target lands inside the picture.

**Not good for:** Judging image sharpness: the steadiness needed is shown, but there is no input to check it against. Sizing reaction wheels. Disturbances, momentum build-up, flexible panels and sensor noise are left out.

**Used in:** Spacecraft, Engineering Analysis. **Sources:** Wertz, Everett and Puschell, Space Mission Engineering: The New SMAD, attitude determination and control.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `ADC-SLEW` | Angle turned with the calculated torque: 0.1 kg·m² turned 0.2° in 5 s, full torque then full braking | exact: Equation of motion for a rigid body, integrated | 0.2° | 0.2° | agrees, limit 0.1% |

### 12. Power balance

Do the solar panels and battery cover the load?

```text
P = S·A·η·(1 − d)·(1 − L)·(sunlit fraction)
```

S sunlight at 1361 W/m², A panel area, η cell efficiency, d loss by end of life, L loss to heat, angle and wiring.

**Assumes**

- One loss covers panel angle, heat and wiring. It starts at 28% and you can change it
- The eclipse is always the longest possible
- The transmitter is on 10% of the time

**Good for:** First sizing of panels and battery.

**Not good for:** Final panel area. This is the most the panels can make at their best voltage. Panels joined straight to a battery give less: NASA’s EO-1 produced about 619 W where this model gives 794 W, though its voltage is not published. Satellites whose panels do not face the Sun, unless the loss is raised to match.

**Used in:** Spacecraft, Engineering Analysis. **Sources:** Wertz, Everett and Puschell, Space Mission Engineering: The New SMAD, spacecraft power.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `PWR-GEN` | Average power balance: Reference spacecraft, generation and load added up over one orbit | consistency: Energy in minus energy out over one orbit | 62.323 W | 62.323 W | agrees, limit 0.0001% |

### 13. Average temperature

Roughly how hot or cold does the satellite get?

```text
T = (Q/(ε·σ·A))^¼
```

Q heat coming in, ε emissivity, σ Stefan–Boltzmann constant, A radiating area.

**Assumes**

- The whole satellite has one temperature
- Fixed shares of the area face the Sun and Earth
- Temperature has settled

**Good for:** Seeing how surface finish and heat load move the temperature.

**Not good for:** Component temperatures or hot spots. The app’s checks only show the heat balance is consistent, not that the area shares fit your satellite.

**Used in:** Spacecraft, Engineering Analysis. **Sources:** Gilmore, Spacecraft Thermal Control Handbook.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `THM-BALANCE` | Heat radiated at the calculated temperature: Reference spacecraft, nominal case | consistency: Stefan–Boltzmann law | 710.843 W | 710.842 W | agrees, limit 0.0001% |

### 14. Radio link

Is the signal strong enough, and how much data gets down?

```text
margin = P + G(tx) + G(rx) − path loss − pointing loss − noise − (10 dB − coding gain)
```

All in decibels. Path loss = 20·log₁₀(4π·d·f/c).

**Assumes**

- Clear air, with no rain or polarisation loss
- Coding gain and pointing loss are the values you enter, and both start at 0
- Receiver noise at room temperature
- Range taken at the minimum elevation
- Contact time is averaged over 3 days with one station

**Good for:** Comparing transmitters, antennas and frequencies.

**Not good for:** Booking real contacts. Operations & Resources plans them one by one and takes set-up time into account.

**Used in:** Spacecraft, Engineering Analysis. **Sources:** ITU-R Recommendation P.525; Wertz, Everett and Puschell, Space Mission Engineering: The New SMAD, communications; CCSDS 130.1-G-3 for typical coding gains.

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `LNK-FSPL` | Free-space path loss: 437 MHz at the 10° slant range from 550 km | published: ITU-R P.525, 32.4 + 20 log f(MHz) + 20 log d(km) | 150.39 dB | 150.438 dB | agrees, limit 0.1 dB |
| `LNK-CONTACT` | Ground contact time per day: 550 km, 97.6°, Sriharikota above 10°, averaged over 5 days | cross-check: Orbit propagated and elevation tested every 10 s | 16.633 min/day | 17.331 min/day | agrees, limit 20% |

### 15. Telemetry anomaly screening

Which readings are unusual for this channel?

```text
score = |x − median| ÷ (1.4826 × median |x − median|)
```

x one reading. A score of 4.5 or more is flagged.

**Assumes**

- Each channel is judged on its own
- Most readings in the file are healthy
- A repeating cycle, such as an orbit, is found and removed first
- A level the channel returns to at least three times is normal
- A sudden jump is judged against the steps around it, and switching between two levels the channel often holds is normal
- Lasting shifts are looked for in a running median, and frozen values by how long one exact value repeats

**Good for:** Finding spikes, sudden jumps and shifts, slow drift and frozen sensors.

**Not good for:** Relying on it alone: on real satellite telemetry it missed about a quarter of the faults. Also a drift that runs through the whole file, telling a planned change from a fault, or finding the cause of a fault. This is a fixed statistical rule, not a trained machine-learning model.

**Used in:** Telemetry Intelligence. **Sources:** Iglewicz and Hoaglin, How to Detect and Handle Outliers.

### 16. Falling back to Earth

When does a satellite come down after its mission ends?

```text
da/dt = −(2a²v/μ) · ½ρ·(Cd·A/m)·v²     averaged over each orbit
```

a average distance from Earth’s centre, v speed through the air, ρ air density, A area facing the wind, m mass. The shape of the orbit changes in the same way.

**Assumes**

- The satellite tumbles, so it shows a quarter of its body’s surface and half of its panel area on average, unless you enter its drag area
- Cd is 2.2
- The Sun’s activity is measured, then predicted to 2041, then follows the last five measured solar cycles
- The air is the same at every longitude and turns with Earth
- It has fallen when its lowest point reaches 120 km

**Good for:** Checking a low orbit against the 5-year disposal rule, and comparing disposal burns.

**Not good for:** Saying where or on which day something lands. Orbits that reach above 2,000 km, where the Sun and Moon matter. Dates decades ahead are rough: for EO-1 this method says about 2064, anywhere from 2046 to 2090, while NASA expects about 2056.

**Used in:** Operations & Resources. **Sources:** King-Hele, Satellite Orbits in an Atmosphere; CelesTrak space weather data. **Record:** [REENTRY.md](REENTRY.md).

| Check | What is compared | Evidence | Reference | Aryaksha | Result and limit |
|---|---|---|---|---|---|
| `REE-ERS2` | Years ESA’s ERS-2 took to fall: From 573 km when it was switched off on 5 September 2011. Body size assumed | published: ESA, ERS-2 re-entry, 21 February 2024 | 12.46 years | 12.95 years | agrees, limit 10% |
| `REE-RHESSI` | Years NASA’s RHESSI took to fall: From its launch orbit of 579 × 607 km on 5 February 2002. It had no thrusters. Panel area assumed | published: NASA, RHESSI re-entry, 20 April 2023 | 21.20 years | 21.31 years | agrees, limit 10% |

### 17. Lifetime propellant budget

In Operations & Resources (`lifetimeBudget` in `src/missionOperations.ts`). It adds up ΔV for reaching the first orbit, air drag, collision avoidance, holding the local time (section 9), disposal and a reserve, and compares the sum with the rocket equation.

**Assumes**

- Drag at the lowest point of the orbit applies all the way round, on the lighter end-of-life mass, with Cd 2.2, the largest body side and 2/π of the panel area. The full panel area can be chosen as the worst case
- Height for air density is the average above the flattened Earth
- One solar activity level for the whole mission: medium, or the live 81-day average if higher
- Reaching the first orbit 0 m/s until the user enters it, avoidance 2 m/s a year, disposal by one burn to 200 km, 10% reserve. All four can be changed
- Burning time: tank pressure falls 3 times from full to empty, thrusters are on all the time. Both can be changed. Specific impulse stays constant
- Above 2,000 km, disposal is a 300 km raise instead

**Not good for:** formation flying or attitude control. Neither is included.

**Evidence:** EO-1, 11.1 years against about 10.2. Fuel flow over its first seven burns fell 29.1% against 28.4%, but burning time was 35% too short.

### 18. Verification checks

Ten pass or fail checks in `systemVerification`: valid inputs, mass, revisit, image pixel size, pointing, power, hot and cold temperature, data return, and ΔV for a 100 km raise. The app's sample mission fails two of them (revisit and data return). That is deliberate and is not a defect.

**Known limits:** revisit is searched for two days with a camera that points straight down. Data return uses only Indian ground stations. A launch site with any other name gets a general India station.

## Other parts, with their own records

| Part | What it does | Evidence so far | Main weakness | Record |
|---|---|---|---|---|
| Operations planning | Schedules images, contacts, battery and recorder over 1 to 7 days | Unit tests | No drag in the pass times: up to about a minute in 7 days at 550 km | [MISSION_OPERATIONS.md](MISSION_OPERATIONS.md) |
| Orbit determination | Fits an orbit, biases, drag and burns to tracking | Vallado examples, a separate SciPy solution, real W3B tracking, NASA space station orbits | No Sun, Moon or gravity beyond J2: about 1 km in low orbit | [ORBIT_DETERMINATION.md](ORBIT_DETERMINATION.md) |
| Fleet & Constellation | Walker patterns, coverage, plane finding, close passes | Brute-force comparison, known GPS and Iridium coverage, CelesTrak's SOCRATES close approaches | Ideal geometry; close passes use public orbits, off by kilometres | [FLEET_CONSTELLATION.md](FLEET_CONSTELLATION.md) |
| Design Search | Tries many designs and keeps those that pass the most checks | Its results equal Verification's; its pass finder equals stepping through time | Added mass uses round estimates for batteries, panels, radios and cameras | [DESIGN_SEARCH.md](DESIGN_SEARCH.md) |
| Fault Diagnosis | Names the part that explains broken relations | Its own simulator, and real power logs from four BIRDS CubeSats | Only one stand-in check ran on real data. It can notice 8 of the 39 faults | [FAULT_DIAGNOSIS.md](FAULT_DIAGNOSIS.md) |
| Telemetry anomalies | Flags unusual readings | Labelled ESA OPS-SAT data: 77% of faulty stretches found, 7% false alarms | Weak on light sensors | [TELEMETRY_DETECTOR.md](TELEMETRY_DETECTOR.md) |
| Result Confidence | Recalculates the mission with varied inputs, for likely ranges and chances of passing | An exact answer for mass, and the same results as Verification when nothing varies | The starting spreads are our own assumptions, and inputs vary independently | [RESULT_CONFIDENCE.md](RESULT_CONFIDENCE.md) |
| Mission Analysis | Orekit service, numerical orbit | Orekit's own library, Java tests | Central gravity only, no J2 or drag | [README](../README.md) |

## What the app does not do

Launch and ascent, where debris lands, attitude dynamics with real sensors and wheels, structures, radiation, detailed thermal nodes, link coding and interference, collision screening, cost and schedule.

## Recording your review

For each section, please note: correct, correct with a condition, or wrong. For anything wrong, a reference or a worked number helps most, because it can become a permanent test.

| Section | Verdict | Comment or reference |
|---|---|---|
| | | |

Reviewer, qualification, date and app version (commit):
