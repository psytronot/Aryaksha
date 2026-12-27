"""Builds public/earth/relief.webp, the land slope map Earth 3D lights its mountains with.

Source: Terrain Tiles on the AWS Open Data registry, "terrarium" PNGs at zoom 4. At that zoom the land is
USGS GMTED2010 and the sea is NOAA ETOPO1, both public domain. No account or key is needed.
Usage: python3 tools/earth-relief/build.py <folder for the downloaded tiles>     (needs numpy and Pillow)

Red and green hold the ground's slope towards east and north, blue its ruggedness. The sea is flat.
Slopes are stored as sign(s) * sqrt(|s| / MAX_SLOPE), so gentle ground keeps its detail in 8 bits.
"""
import io, os, sys, urllib.request
import numpy as np
from PIL import Image

ZOOM, WIDTH, HEIGHT, MAX_SLOPE, EARTH_RADIUS_M = 4, 2048, 1024, 0.25, 6378137
folder = sys.argv[1]
count = 2 ** ZOOM
rows = []
for y in range(count):
    row = []
    for x in range(count):
        path = os.path.join(folder, f'{ZOOM}_{x}_{y}.png')
        if not os.path.exists(path):
            urllib.request.urlretrieve(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{x}/{y}.png', path)
        rgb = np.asarray(Image.open(path).convert('RGB'), dtype=np.float64)
        row.append(rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768)
    rows.append(np.hstack(row))
mercator = np.maximum(np.vstack(rows), 0)  # metres above the sea

# Web Mercator to equal steps of latitude, sampled twice as finely as the result and then averaged.
size = mercator.shape[0]
latitude = np.pi * (0.5 - (np.arange(HEIGHT * 2) + 0.5) / (HEIGHT * 2))
limit = np.arctan(np.sinh(np.pi))
inside = np.abs(latitude) < limit
row = (0.5 - np.arcsinh(np.tan(np.clip(latitude, -limit, limit))) / (2 * np.pi)) * size - 0.5
low = np.clip(np.floor(row).astype(int), 0, size - 2)
part = np.clip(row - low, 0, 1)[:, None]
height = mercator[low] * (1 - part) + mercator[low + 1] * part
height = height.reshape(HEIGHT, 2, WIDTH, size // WIDTH).mean(axis=(1, 3))

latitude = np.pi * (0.5 - (np.arange(HEIGHT) + 0.5) / HEIGHT)
east_step = 2 * np.pi * EARTH_RADIUS_M * np.maximum(np.cos(latitude), 0.05) / WIDTH
north_step = np.pi * EARTH_RADIUS_M / HEIGHT
east = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * east_step[:, None])
north = -np.gradient(height, axis=0) / north_step
# The tiles stop at 85 degrees, so the slopes fade out before that edge.
fade = np.clip((np.radians(84) - np.abs(latitude)) / np.radians(4), 0, 1)[:, None]
east, north = east * fade, north * fade
rugged = Image.fromarray((np.clip(np.hypot(east, north) / 0.05, 0, 1) * 255).astype(np.uint8))
rugged = np.asarray(rugged.resize((WIDTH // 4, HEIGHT // 4), Image.BOX).resize((WIDTH, HEIGHT), Image.BICUBIC))

def pack(slope):
    return np.round(128 + 127 * np.sign(slope) * np.sqrt(np.clip(np.abs(slope) / MAX_SLOPE, 0, 1)))

out = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'earth', 'relief.webp')
os.makedirs(os.path.dirname(out), exist_ok=True)
Image.fromarray(np.dstack([pack(east), pack(north), rugged]).astype(np.uint8)).save(out, quality=92, method=6)
print(f'{os.path.getsize(out) // 1024} KB, highest point {height.max():.0f} m, steepest slope {np.hypot(east, north).max():.3f}')
