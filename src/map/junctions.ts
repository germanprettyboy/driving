import type { Bounds } from '../physics/grid.ts';
import type { Point } from '../physics/polygon.ts';
import { crossSegments } from './shape.ts';
import type { Junction } from './types.ts';

/** Roads count as joined when they come this close, in pixels. */
const JOIN_DISTANCE = 15;

interface Line {
  id: number;
  points: Point[];
  closed: boolean;
}

export function boundsOf(points: readonly Point[]): Bounds {
  const box: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const { x, y } of points) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

function apart(a: Bounds, b: Bounds): boolean {
  return (
    a.minX > b.maxX + JOIN_DISTANCE || b.minX > a.maxX + JOIN_DISTANCE ||
    a.minY > b.maxY + JOIN_DISTANCE || b.minY > a.maxY + JOIN_DISTANCE
  );
}

/** Finds every place where two road lines touch or cross. */
export function findJunctions(lines: readonly Line[]): Omit<Junction, 'arms'>[] {
  const junctions: Omit<Junction, 'arms'>[] = [];
  const add = (point: Point, first: number, second: number): void => {
    let junction = junctions.find((j) => Math.hypot(j.x - point.x, j.y - point.y) <= JOIN_DISTANCE * 2);
    if (!junction) junctions.push((junction = { x: point.x, y: point.y, roads: [] }));
    for (const id of [first, second]) if (!junction.roads.includes(id)) junction.roads.push(id);
  };
  const bounds = lines.map((line) => boundsOf(line.points));
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (apart(bounds[i], bounds[j])) continue;
      const a = lines[i];
      const b = lines[j];
      const lastA = a.closed ? a.points.length : a.points.length - 1;
      const lastB = b.closed ? b.points.length : b.points.length - 1;
      for (let m = 0; m < lastA; m++) {
        for (let n = 0; n < lastB; n++) {
          const hit = crossSegments(
            a.points[m], a.points[(m + 1) % a.points.length],
            b.points[n], b.points[(n + 1) % b.points.length],
            JOIN_DISTANCE,
          );
          if (hit) add(hit, a.id, b.id);
        }
      }
    }
  }
  return junctions;
}
