"""Packs the OPSSAT-AD telemetry (segments.csv, https://zenodo.org/records/15108715, CC BY 4.0) into a small test file.

One line per labelled stretch: number, channel, fault label, training or test half, start time (ms since 1970),
milliseconds between readings, readings. The readings are copied as written.
Usage: python3 ops_sat_fixture.py segments.csv ../../tests/fixtures/ops-sat-ad.txt.gz
"""
import csv, gzip, hashlib, sys
from datetime import datetime

source, target = sys.argv[1:3]
MD5 = '72f109630abb933a386106897a631188'  # as listed on the Zenodo record
raw = open(source, 'rb').read()
if hashlib.md5(raw).hexdigest() != MD5:
    sys.exit('This is not version 2 of segments.csv.')

stretches = {}
for row in csv.DictReader(raw.decode().splitlines()):
    key = (row['segment'], row['channel'], row['anomaly'], row['train'])
    ms = round(datetime.fromisoformat(row['timestamp'].replace('Z', '+00:00')).timestamp() * 1000)
    stretches.setdefault(key, []).append((ms, row['value']))

lines = []
for key, readings in sorted(stretches.items(), key=lambda item: (item[0][1], item[1][0][0])):
    times = [ms for ms, _ in readings]
    steps = ' '.join(str(b - a) for a, b in zip(times, times[1:]))
    lines.append(','.join([*key, str(times[0]), steps, ' '.join(value for _, value in readings)]))
with open(target, 'wb') as file, gzip.GzipFile(fileobj=file, mode='wb', mtime=0, filename='') as packed:
    packed.write(('\n'.join(lines) + '\n').encode())
