import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { rampRange } from '../map/ramps.ts';
import type { Ramp, Road } from '../map/types.ts';
import type { Point } from '../physics/polygon.ts';
import type { MarkingSpec } from './spec.ts';

/** The nose begins once ramp and main road are this far apart, in pixels. */
const NOSE_START = 4;
const STEP = 5;

/** Where the lines of an Autobahn and its ramp part, in the terms of both roads. */
export interface RampShape {
  ramp: Ramp;
  road: Road;
  main: Road;
  /** Range of the main road beside the extra lane, where a block line replaces the edge line. */
  from: number;
  to: number;
  /** Distances along the ramp between which its left edge line is missing. */
  bare: { from: number; to: number };
  /** Outline of the hatched nose: along the main road, then back along the ramp. */
  nose: Point[];
  /** Outer edge line of the extra lane. */
  outerEdge: Point[];
}

export function rampShape(ramp: Ramp, road: Road, main: Road, spec: MarkingSpec): RampShape {
  const inset = spec.edgeInsetPx + spec.lineWidthPx[road.spec.profile].narrow / 2;
  const isExit = ramp.kind === 'exit';
  const { length } = road.path;
  const along = (t: number): number => (isExit ? t : length - t);
  // Main traffic always passes on the left of the ramp.
  const leftEdge = (t: number): Point => road.path.beside(along(t), -road.section.half);
  const gap = (t: number): number => {
    const { x, y } = leftEdge(t);
    return ramp.side * main.path.project(x, y).offset - main.section.laneEdge;
  };
  let start = 0;
  while (start < length && gap(start) < NOSE_START) start += STEP;
  let end = start;
  while (end < length && gap(end) < spec.ramp.noseWidth * M) end += STEP;
  end = Math.min(end, length);

  const rampSide: Point[] = [];
  const mainSide: Point[] = [];
  for (let t = start; ; t = Math.min(t + STEP * 2, end)) {
    const edge = leftEdge(t);
    rampSide.push(edge);
    mainSide.push(main.path.beside(main.path.project(edge.x, edge.y).s, ramp.side * main.section.laneEdge));
    if (t >= end) break;
  }
  const tip = leftEdge(start);
  const noseAt = main.path.project(tip.x, tip.y).s;
  const { open, full } = rampRange(ramp, main.path, spec);
  // On loops the nose may lie beyond the seam.
  const lap = main.path.closed ? main.path.length : 0;
  const near = lap === 0 ? noseAt : noseAt + Math.round((ramp.s - noseAt) / lap) * lap;

  const outer = ramp.side * (main.section.laneEdge + road.laneWidth - inset);
  const straight = main.path.line(Math.min(full, ramp.s), Math.max(full, ramp.s), outer);
  if (full > ramp.s) straight.reverse();
  return {
    ramp, road, main,
    from: Math.min(open, near),
    to: Math.max(open, near),
    bare: isExit ? { from: 0, to: end } : { from: length - end, to: length },
    nose: [...mainSide, ...rampSide.reverse()],
    outerEdge: [main.path.beside(open, ramp.side * main.section.laneEdge), ...straight],
  };
}
