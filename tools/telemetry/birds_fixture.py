"""Packs the power telemetry of the BIRDS CubeSats (https://github.com/BIRDSOpenSource/EPS_dataset) into a small test file.

Each recording starts with a line "satellite,date". Then one line per reading: seconds, the current of the +Y, +X, -Z, -X
and +Z panels in mA, battery voltage in V, battery current in mA (positive when discharging), battery temperature in degrees C.
The readings are copied as written. A reading that is missing or not a number in the source is left empty.
The two ground tests and all raw hexadecimal columns are left out. Needs openpyxl.
Usage: python3 birds_fixture.py EPS_dataset ../../tests/fixtures/birds-eps.txt.gz
"""
import gzip, sys
from datetime import datetime
from pathlib import Path
from openpyxl import load_workbook

source, target = Path(sys.argv[1]), sys.argv[2]
COLUMNS = ['Time', 'Ipy (mA)', 'Ipx (mA)', 'Imz (mA)', 'Imx (mA)', 'Ipz (mA)', 'Vbat (V)', 'Ibatt(mA)', 'Tbatt (']

def day(title):
    """The TSURU sheets name no year unless it is 2022. The satellite was released in March 2021."""
    words = title.split()
    if words[0].isalpha():
        words = [words[1], words[0], words[2] if len(words) > 2 else '2021']
    number, month, year = words
    return datetime.strptime(f'{number} {month[:3]} {year}', '%d %b %Y').date().isoformat()

recordings = []
for name in ['NEPALISAT', 'RAAVANA', 'TSURU', 'UGUISU']:
    for sheet in load_workbook(source / f'{name}.xlsx', data_only=True):
        if sheet.title.startswith('Test'):
            continue
        rows = sheet.iter_rows(values_only=True)
        header = [str(cell) for cell in next(rows)]
        at = [next(i for i, cell in enumerate(header) if cell.startswith(column) and 'raw' not in cell) for column in COLUMNS]
        lines = []
        for row in rows:
            values = [row[i] if isinstance(row[i], (int, float)) else None for i in at]
            if values[0] is not None:
                lines.append(','.join('' if v is None else format(v, '.10g') for v in values))
        recordings.append((name, day(sheet.title), lines))

recordings.sort(key=lambda item: item[:2])
text = ''.join('\n'.join([f'{name},{date}', *lines]) + '\n' for name, date, lines in recordings)
with open(target, 'wb') as file, gzip.GzipFile(fileobj=file, mode='wb', mtime=0, filename='') as packed:
    packed.write(text.encode())
