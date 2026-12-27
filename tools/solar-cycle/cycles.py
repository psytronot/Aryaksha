"""Turns CelesTrak's space weather file into the measured solar cycles in src/solarCycles.json.

Run: python tools/solar-cycle/cycles.py SW-All.csv > src/solarCycles.json
Monthly means of F10.7 and Ap for solar cycles 20 to 24, the last five that are complete. Each starts at the
month of its sunspot minimum: October 1964, March 1976, September 1986, August 1996 and December 2008.
"""
import csv
import json
import sys

STARTS, END = ["1964-10", "1976-03", "1986-09", "1996-08", "2008-12"], "2019-12"
flux, ap = {}, {}
with open(sys.argv[1]) as file:
    for row in csv.DictReader(file):
        month = row["DATE"][:7]
        if STARTS[0] <= month < END:
            flux.setdefault(month, []).append(float(row["F10.7_OBS"]))
            if row["AP_AVG"]:
                ap.setdefault(month, []).append(float(row["AP_AVG"]))
mean = lambda values: round(sum(values) / len(values))
months = sorted(flux)
print(json.dumps({
    "startMonths": [months.index(start) for start in STARTS],
    "months": [[mean(flux[month]), mean(ap[month])] for month in months]
}, separators=(",", ":")))
