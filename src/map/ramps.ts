import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { MarkingSpec } from '../markings/spec.ts';
import type { Point } from '../physics/polygon.ts';
import type { RoadPath } from './road-path.ts';
import type { Ramp, Road } from './types.ts';

/** The ramp runs beside the Autobahn for this long before it may turn. */
const PARALLEL = 180;

export interface RampStart {
  kind: Ramp['kind'];
  main: Road;
  side: 1 | -1;
  s: number;
  /** Points of the ramp road, with its end moved into the extra lane. */
  points: Point[];
}

/** Recognises a one-way road that starts (exit) or ends (entry) on an Autobahn. */
export function findRamp(points: readonly Point[], laneWidth: number, autobahns: readonly Road[]): RampStart | null {
  for (const main of autobahns) {
    for (const kind of ['exit', 'entry'] as const) {
      const end = kind === 'exit' ? points[0] : points[points.length - 1];
      const { s, offset } = main.path.project(end.x, end.y);
      if (Math.abs(offset) > main.section.half + laneWidth) continue;
      const side = offset < 0 ? -1 : 1;
      const beside = side * (main.section.laneEdge + laneWidth / 2);
      const start = main.path.beside(s, beside);
      // Exits leave with the traffic, entries arrive with it.
      const away = side * (kind === 'exit' ? 1 : -1);
      const { dx, dy } = main.path.at(s);
      const next = { x: start.x + dx * away * PARALLEL, y: start.y + dy * away * PARALLEL };
      const moved = kind === 'exit' ? [start, next, ...points.slice(1)] : [...points.slice(0, -1), next, start];
      return { kind, main, side, s, points: moved };
    }
  }
  return null;
}

/** Range of the extra lane along the main road: `from` is the open end, `full` where it has its full width. */
export function rampRange(ramp: Pick<Ramp, 'kind' | 'side' | 's'>, path: RoadPath, spec: MarkingSpec): {
  open: number;
  full: number;
} {
  const back = ramp.side * (ramp.kind === 'exit' ? -1 : 1);
  return {
    open: path.limit(ramp.s + back * (spec.ramp.block + spec.ramp.taper) * M),
    full: path.limit(ramp.s + back * spec.ramp.block * M),
  };
}

/** Asphalt of the extra lane, tapered at its open end. */
export function rampArea(ramp: RampStart, laneWidth: number, spec: MarkingSpec): Point[] {
  const { path, section } = ramp.main;
  const { open, full } = rampRange(ramp, path, spec);
  const inner = ramp.side * (section.laneEdge - 1);
  const outer = ramp.side * (section.laneEdge + laneWidth);
  const straight = path.line(Math.min(full, ramp.s), Math.max(full, ramp.s), outer);
  if (full > ramp.s) straight.reverse();
  const near = path.line(Math.min(open, ramp.s), Math.max(open, ramp.s), inner);
  if (open < ramp.s) near.reverse();
  return [path.beside(open, ramp.side * section.half), ...straight, ...near];
}
