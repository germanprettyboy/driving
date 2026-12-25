import type { Point } from '../physics/polygon.ts';
import type { RouteLine } from './route-line.ts';

/** Draws the part of the way that still lies ahead. `spot` turns px of the world into places on the picture. */
export function drawWay(pen: CanvasRenderingContext2D, route: RouteLine, spot: (at: Point) => Point, width: number, view: { x: number; y: number; width: number; height: number }): void {
  const { line, at } = route;
  const from = spot(route.ahead(0));
  pen.beginPath();
  pen.moveTo(from.x, from.y);
  let last = from;
  let isDrawn = true;
  for (let i = at + 1; i < line.length / 2; i++) {
    const next = spot({ x: line[i * 2], y: line[i * 2 + 1] });
    // Far zoomed out many points fall together, close by most lie outside.
    if (Math.abs(next.x - last.x) + Math.abs(next.y - last.y) < 0.7 && i < line.length / 2 - 1) continue;
    const isSeen = Math.max(next.x, last.x) > view.x - width && Math.min(next.x, last.x) < view.x + view.width + width
      && Math.max(next.y, last.y) > view.y - width && Math.min(next.y, last.y) < view.y + view.height + width;
    if (isSeen) {
      if (!isDrawn) pen.moveTo(last.x, last.y);
      pen.lineTo(next.x, next.y);
    }
    isDrawn = isSeen;
    last = next;
  }
  pen.lineJoin = pen.lineCap = 'round';
  pen.strokeStyle = '#ffffff';
  pen.lineWidth = width * 1.8;
  pen.stroke();
  pen.strokeStyle = '#5b3fd6';
  pen.lineWidth = width;
  pen.stroke();
}
