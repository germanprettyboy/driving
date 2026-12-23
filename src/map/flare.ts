import { smoothstep } from '../core/math.ts';
import type { Point } from '../physics/polygon.ts';
import type { Road } from './types.ts';

/** Offsets this close to the middle belong to the line between the directions. */
const CENTRE = 10;
/** Distance between the corners of a curved taper, in pixels. */
const TAPER_STEP = 8;

/**
 * Room for a left-turn lane in front of a junction. The road opens along its middle: every lane moves
 * outwards by `opening`, and the line between the directions moves to the left of arriving traffic. Two
 * roads that face each other therefore stay in line. A wide median gives the room without any opening.
 */
export interface Flare {
  use: 'lane' | 'hatched' | 'median';
  /** Middle of the junction on the road. */
  s: number;
  /** Direction along the road that leads away from the junction. */
  away: 1 | -1;
  /** Distances from `s`: the stop line, the end of the full width, and where the road has its old width again. */
  line: number;
  full: number;
  end: number;
  opening: number;
}

/** What one needs to know of a road to find its lanes. */
type Laned = Pick<Road, 'path' | 'flares'>;

/** Share of the full opening at a place, and the flare it belongs to. */
export function flareAt(road: Laned, s: number): { flare: Flare; share: number } | null {
  const { length, closed } = road.path;
  for (const flare of road.flares) {
    let distance = (s - flare.s) * flare.away;
    if (closed) distance = ((distance % length) + length) % length;
    if (distance >= 0 && distance < flare.end) return { flare, share: 1 - smoothstep(flare.full, flare.end, distance) };
  }
  return null;
}

/** How far the lanes have moved outwards at a place. */
export function openingAt(road: Road, s: number): number {
  const here = flareAt(road, s);
  return here ? here.flare.opening * here.share : 0;
}

/** How far something with this offset has moved sideways at a place. */
export function shiftAt(road: Laned, s: number, offset: number): number {
  const here = flareAt(road, s);
  if (!here) return 0;
  return here.flare.opening * here.share * (Math.abs(offset) < CENTRE ? here.flare.away : Math.sign(offset));
}

/** Places where a strip along a flare needs corners of its own. */
function cuts(road: Road, from: number, to: number): number[] {
  const { length, closed } = road.path;
  const found: number[] = [];
  for (const { s, away, full, end } of road.flares) {
    for (const lap of closed ? [-length, 0, length] : [0]) {
      const add = (distance: number): void => {
        const at = s + away * distance + lap;
        if (at > from && at < to) found.push(at);
      };
      add(-0.01);
      add(0);
      for (let distance = full; distance < end; distance += TAPER_STEP) add(distance);
      add(end);
    }
  }
  return found;
}

/** Quads between two offsets that follow the lanes through flares. */
export function laneStrip(road: Road, from: number, to: number, inner: number, outer: number): Point[][] {
  const middle = (inner + outer) / 2;
  if (road.flares.length === 0) return road.path.strip(from, to, inner, outer);
  const shift = (s: number): [number, number] => {
    const moved = shiftAt(road, s, middle);
    return [moved, moved];
  };
  return road.path.strip(from, to, inner, outer, shift, cuts(road, from, to));
}

/** Quads over the whole road, from one side to the other, that widen in flares. */
export function fullStrip(road: Road, from: number, to: number, half: number): Point[][] {
  if (road.flares.length === 0) return road.path.strip(from, to, -half, half);
  const shift = (s: number): [number, number] => {
    const moved = openingAt(road, s);
    return [-moved, moved];
  };
  return road.path.strip(from, to, -half, half, shift, cuts(road, from, to));
}

/** Point on the road that moves with its lane. */
export function besideLane(road: Laned, s: number, offset: number): Point {
  return road.path.beside(s, offset + shiftAt(road, s, offset));
}
