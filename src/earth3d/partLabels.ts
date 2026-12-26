import * as THREE from 'three';
import type { SpacecraftPart } from './spacecraft';

export type PlacedLabel = { x: number; y: number; right: boolean };

/**
 * Puts labels in a column on each side of the picture, level with their parts where there is room.
 * Points are in pixels. Labels never overlap as long as the columns fit the height.
 */
export function placeLabels(points: { x: number; y: number }[], width: number, height: number, labelHeight: number, inset: number, top = 0, bottom = 0): PlacedLabel[] {
  const placed: PlacedLabel[] = new Array(points.length);
  const order = points.map((_, index) => index).sort((a, b) => points[a].x - points[b].x);
  const half = Math.ceil(order.length / 2);
  for (const [column, right] of [[order.slice(0, half), false], [order.slice(half), true]] as [number[], boolean][]) {
    column.sort((a, b) => points[a].y - points[b].y);
    const lowest = height - bottom - labelHeight / 2;
    let y = top - labelHeight / 2;
    const rows = column.map(index => (y = Math.max(y + labelHeight, Math.min(lowest, points[index].y))));
    // Push the column back up if it ran off the bottom.
    for (let i = rows.length - 1, limit = lowest; i >= 0; i -= 1, limit -= labelHeight) rows[i] = Math.min(rows[i], limit);
    column.forEach((index, i) => { placed[index] = { x: right ? width - inset : inset, y: rows[i], right }; });
  }
  return placed;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Labels with leader lines for the "Take apart" view. The same values are listed as text in the parts card. */
export function createPartLabels(container: HTMLElement) {
  const root = document.createElement('div');
  root.className = 'earth3d-part-labels';
  root.setAttribute('aria-hidden', 'true');
  const lines = document.createElementNS(SVG, 'svg');
  root.append(lines);
  root.hidden = true;
  container.append(root);
  const point = new THREE.Vector3();
  let shown = '';
  let items: { tag: HTMLElement; line: SVGLineElement; dot: SVGCircleElement }[] = [];

  return {
    update(parts: (SpacecraftPart & { anchor: THREE.Object3D })[], camera: THREE.Camera, visible: boolean) {
      root.hidden = !visible || parts.length === 0;
      if (root.hidden) return;
      const key = parts.map(part => `${part.name}|${part.value}`).join('\n');
      if (key !== shown) {
        shown = key;
        items.forEach(item => item.tag.remove());
        lines.replaceChildren();
        items = parts.map(part => {
          const tag = document.createElement('span');
          const name = document.createElement('b');
          name.textContent = part.name;
          tag.append(name, part.value);
          const line = document.createElementNS(SVG, 'line');
          const dot = document.createElementNS(SVG, 'circle');
          dot.setAttribute('r', '3');
          lines.append(line, dot);
          root.append(tag);
          return { tag, line, dot };
        });
      }
      const width = root.clientWidth, height = root.clientHeight;
      camera.updateMatrixWorld();
      const points = parts.map(part => {
        part.anchor.getWorldPosition(point).project(camera);
        return { x: (point.x * 0.5 + 0.5) * width, y: (0.5 - point.y * 0.5) * height };
      });
      placeLabels(points, width, height, 48, width > 640 ? width * 0.12 : 8, 76, 60).forEach((place, index) => {
        const { tag, line, dot } = items[index];
        tag.style.transform = `translate(${place.right ? '-100%' : '0'}, -50%) translate(${place.x}px, ${place.y}px)`;
        const edge = place.right ? place.x - tag.offsetWidth : place.x + tag.offsetWidth;
        line.setAttribute('x1', edge.toFixed(1)); line.setAttribute('y1', place.y.toFixed(1));
        line.setAttribute('x2', points[index].x.toFixed(1)); line.setAttribute('y2', points[index].y.toFixed(1));
        dot.setAttribute('cx', points[index].x.toFixed(1)); dot.setAttribute('cy', points[index].y.toFixed(1));
      });
    },
    dispose() { root.remove(); },
  };
}
