import land from './brand3d/land.json';

const paths = new Map<string, string>();

/** Rings hold longitude, latitude pairs in tenths of a degree. */
function ringPoints(ring: number[]): [number, number][] {
  const points: [number, number][] = [];
  let shift = 0;
  for (let i = 0; i < ring.length; i += 2) {
    // A coastline that crosses 180° jumps to the other map edge. Carry on past the edge instead.
    const step = i ? ring[i] - ring[i - 2] : 0;
    if (step > 1800) shift -= 3600;
    if (step < -1800) shift += 3600;
    points.push([ring[i] + shift, ring[i + 1]]);
  }
  const first = points[0], last = points[points.length - 1];
  // Antarctica goes all the way round, so close it along the pole.
  if (Math.abs(last[0] - first[0]) > 1800) points.push([last[0], -900], [first[0], -900]);
  return points;
}

/**
 * Natural Earth coastlines as an SVG path for an equirectangular map with 180°W at the left edge.
 * Fill it with the even-odd rule so inland seas stay open. Land that crosses 180° is drawn at both
 * edges and runs past them, so the map must clip it.
 */
export function worldLandPath(width: number, height: number): string {
  const key = `${width}x${height}`;
  let path = paths.get(key);
  if (path === undefined) {
    path = (land as number[][]).map(ring => {
      const points = ringPoints(ring);
      const longitudes = points.map(([lon]) => lon);
      const copies = [0, -3600, 3600].filter(offset => Math.max(...longitudes) + offset > -1800 && Math.min(...longitudes) + offset < 1800);
      return copies.map(offset => points.map(([lon, lat], i) =>
        `${i ? 'L' : 'M'}${((lon + offset + 1800) / 3600 * width).toFixed(1)} ${((900 - lat) / 1800 * height).toFixed(1)}`
      ).join('') + 'Z').join('');
    }).join('');
    paths.set(key, path);
  }
  return path;
}
