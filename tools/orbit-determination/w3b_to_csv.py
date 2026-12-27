"""Turns Orekit's W3B tracking file into the CSV the Orbit Determination workspace reads.

Usage: python w3b_to_csv.py W3B.aer ../../tests/fixtures/w3b-tracking.csv
"""
import sys
from datetime import datetime

rows = {}
for line in open(sys.argv[1]):
    if line[0] == '#' or not line.strip():
        continue
    stamp, kind, station, *values = line.split()
    # Six decimals at most: Python cannot read more, and the file has four.
    when = datetime.fromisoformat((stamp + '000')[:26]).isoformat(timespec='milliseconds') + 'Z'
    row = rows.setdefault((when, station), ['', '', ''])
    if kind == 'RANGE':
        row[0] = values[0]
    else:
        row[1:] = values[:2]
with open(sys.argv[2], 'w') as out:
    out.write('timestamp,station,range_km,azimuth_deg,elevation_deg\n')
    for key in sorted(rows):
        out.write(','.join([*key, *rows[key]]) + '\n')
