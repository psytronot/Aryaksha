"""How the Sun's gravity tilts a Sun-synchronous orbit once nobody corrects it.

Steps the inclination and the node twice a day with the Sun's torque and Earth's bulge (J2), from one tracked orbit,
and prints the result beside later tracked orbits, first without and then with the tide the Sun raises in the solid Earth. It checks the yearly average in src/missionOperations.ts
(sunSynchronous). It shares no code with the app. Run: python tools/sun-sync/tilt.py
"""
import math
from datetime import datetime, timezone

MU, R, J2 = 398600.4418, 6378.137, 1.08262668e-3
SUN_RATE = 2 * math.pi / (365.25636 * 86400)


def julian(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc).timestamp() / 86400 + 2440587.5


def sun(jd):
    t = (jd - 2451545) / 36525
    m = math.radians(357.529 + 35999.05 * t)
    lon = math.radians(280.46646 + 36000.76983 * t + 1.914602 * math.sin(m) + 0.019993 * math.sin(2 * m))
    tilt = math.radians(23.439)
    return math.cos(lon), math.cos(tilt) * math.sin(lon), math.sin(tilt) * math.sin(lon)


def run(name, *orbit):
    for love, label in ((0, "Sun only"), (0.3, "Sun and solid-Earth tide")):
        print(f"{name}: {label}")
        step(love, *orbit)


def step(love, start, a_start, inc, node, end, a_end, stops, dt=0.5):
    first, last = julian(start), julian(end)
    t, i, o = first, math.radians(inc), math.radians(node)
    stops = [(julian(when), when, tracked) for when, tracked in stops]
    while t < last:
        for when, text, tracked in stops:
            if -dt / 2 < t - when <= dt / 2:
                mean_sun = 280.46646 + 0.98564736 * (t - 2451545)
                hour = (12 + (math.degrees(o) - mean_sun) / 15) % 24
                print(f"  {text[:10]}  tilt {math.degrees(i):.4f}  tracked {tracked or '-'}  local time going north {int(hour):02d}:{int(hour % 1 * 60):02d}")
        a = a_start + (a_end - a_start) * (t - first) / (last - first)
        n, s = math.sqrt(MU / a ** 3), sun(t)
        on_normal = math.sin(o) * math.sin(i) * s[0] - math.cos(o) * math.sin(i) * s[1] + math.cos(i) * s[2]
        on_node = math.cos(o) * s[0] + math.sin(o) * s[1]
        i += (1 + love * (R / a) ** 5) * 1.5 * SUN_RATE ** 2 / n * on_normal * on_node * 86400 * dt
        o -= 1.5 * n * J2 * (R / a) ** 2 * math.cos(i) * 86400 * dt
        t += dt


run("EO-1, after its fuel ran out", "2011-03-01T02:34", 7064.218, 98.1372, 128.553, "2026-12-27T00:00", 7041.1, [
    ("2012-01-15T01:33", 98.0987), ("2013-05-08T11:01", 98.0336), ("2015-09-08T02:28", 97.9229),
    ("2017-03-12T03:50", 97.8493), ("2020-02-15T18:14", 97.8202), ("2026-12-25T00:00", 98.1454)])
run("Landsat 7, after its last tilt burn (NASA and USGS expected 9:00 am going south, 21:00 north, by the end of 2021)",
    "2017-09-09T04:15", 7080.643, 98.2043, 322.144, "2022-02-01T00:00", 7080.6, [("2021-12-31T04:00", None)])
