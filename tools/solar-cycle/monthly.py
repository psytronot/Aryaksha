"""Turns CelesTrak's space weather file into the monthly means in src/solarCycle.json.

Run: python tools/solar-cycle/monthly.py SW-All.csv 2026-12 > src/solarCycle.json
The file is https://celestrak.org/SpaceData/SW-All.csv. The second argument is the last month to take from
measured days. Later months are CelesTrak's published prediction. It has no Ap, so Ap repeats from 11 years earlier.
"""
import csv
import json
import sys

FIRST, CYCLE_MONTHS = "2000-01", 132
path, measured_to = sys.argv[1], sys.argv[2]
flux, ap = {}, {}
with open(path) as file:
    for row in csv.DictReader(file):
        month = row["DATE"][:7]
        if month < FIRST:
            continue
        measured = row["F10.7_DATA_TYPE"] in ("OBS", "INT")
        if month <= measured_to and not measured:
            continue
        flux.setdefault(month, []).append(float(row["F10.7_OBS"]))
        if month <= measured_to and row["AP_AVG"]:
            ap.setdefault(month, []).append(float(row["AP_AVG"]))
months = sorted(flux)
mean = lambda values: round(sum(values) / len(values))
rows = []
for k, month in enumerate(months):
    rows.append([mean(flux[month]), mean(ap[month]) if month in ap else rows[k - CYCLE_MONTHS][1]])
print(json.dumps({"start": FIRST, "measuredTo": measured_to, "months": rows}, separators=(",", ":")))
