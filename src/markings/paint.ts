import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { besideLane, laneStrip, openingAt } from '../map/flare.ts';
import type { Road } from '../map/types.ts';
import type { Point } from '../physics/polygon.ts';
import type { LineType, MarkingSpec, PaintColour } from './spec.ts';

/** Painted from the bottom up. Skid marks and everything that moves come above. */
export const LAYER = { damage: 0, surface: 1, paint: 2, temporary: 3, cover: 4, rail: 5 } as const;

/** Stripes in world coordinates: a pixel is painted where (x·dx + y·dy) mod period < stripe. */
export interface Hatch {
  dx: number;
  dy: number;
  period: number;
  stripe: number;
}

/** One flat patch of colour on the road. */
export interface Paint {
  points: Point[];
  colour: PaintColour;
  layer: number;
  /** Share of pixels worn off. */
  wear: number;
  hatch?: Hatch;
  /** Road that it belongs to, where one can say. */
  road?: number;
}

/** A painted line as traffic understands it. */
export interface RoadLine {
  road: number;
  role: 'centre' | 'lane' | 'bus' | 'edge' | 'cycle';
  type: LineType;
  offset: number;
  from: number;
  to: number;
}

/** Where traffic driving in `direction` has to wait. */
export interface StopLine {
  road: number;
  direction: 1 | -1;
  s: number;
  control: 'signals' | 'stop' | 'give_way';
}

/** Turns points given as (right, forward) of a driver into world coordinates. */
export type Frame = (right: number, forward: number) => Point;

export function frameAt(origin: Point, dx: number, dy: number): Frame {
  return (right, forward) => ({ x: origin.x + dx * forward - dy * right, y: origin.y + dy * forward + dx * right });
}

/** Frame on a road for somebody driving in the given direction. */
export function roadFrame(road: Road, s: number, offset: number, direction: 1 | -1): Frame {
  const { dx, dy } = road.path.at(s);
  return frameAt(besideLane(road, s, offset), dx * direction, dy * direction);
}

/** Collects paint and knows how worn it is. */
export class Painter {
  paints: Paint[] = [];
  readonly lines: RoadLine[] = [];
  readonly stops: StopLine[] = [];
  readonly spec: MarkingSpec;
  /** Road that is being painted. */
  road: number | undefined;

  constructor(spec: MarkingSpec) {
    this.spec = spec;
  }

  add(points: Point[], colour: PaintColour, layer: number, wear = 0, hatch?: Hatch): void {
    this.paints.push({ points, colour, layer, wear, ...(hatch && { hatch }), ...(this.road !== undefined && { road: this.road }) });
  }

  /** Paint is thinnest where wheels run. */
  wearAt(road: Road, offset: number): number {
    const { wear } = this.spec;
    const base = wear[road.spec.wear];
    if (base === 0) return 0;
    const [inner, outer] = wear.wheelTracks;
    const rolledOver = road.section.lanes.some((lane) => {
      const distance = Math.abs(offset - lane.offset) / M;
      return distance >= inner && distance <= outer;
    });
    return base + (rolledOver ? wear.inTracks : 0);
  }

  /** A band along the road between two offsets. Follows its lane where the road opens for a turn lane. */
  band(road: Road, from: number, to: number, inner: number, outer: number, colour: PaintColour, layer: number, wear = 0): void {
    for (const quad of laneStrip(road, from, to, inner, outer)) this.add(quad, colour, layer, wear);
  }

  /** A band between two true offsets, which ignores where lanes have moved to. */
  exact(road: Road, from: number, to: number, inner: number, outer: number, colour: PaintColour, layer: number, wear = 0): void {
    for (const quad of road.path.strip(Math.min(from, to), Math.max(from, to), inner, outer)) this.add(quad, colour, layer, wear);
  }

  /** Short bands across the road, from one true offset to another, each worn like the lane below it. */
  across(road: Road, from: number, to: number, low: number, high: number, dash: number, gap: number): void {
    const count = Math.floor((high - low + gap) / (dash + gap));
    const start = (low + high - count * (dash + gap) + gap) / 2;
    for (let i = 0; i < count; i++) {
      const inner = start + i * (dash + gap);
      this.exact(road, from, to, inner, inner + dash, 'white', LAYER.paint, this.wearAt(road, this.usual(road, from, inner + dash / 2)));
    }
  }

  /** The offset that this place would have without a turn lane. */
  private usual(road: Road, s: number, offset: number): number {
    const opening = openingAt(road, s);
    return Math.abs(offset) <= opening ? 0 : offset - Math.sign(offset) * opening;
  }

  /** A bar across the road between two true offsets, worn where wheels cross it. */
  bar(road: Road, from: number, to: number, inner: number, outer: number): void {
    const [a, b] = [Math.min(inner, outer), Math.max(inner, outer)];
    const opening = openingAt(road, from);
    const cuts = [a, b];
    for (const lane of road.section.lanes) {
      const middle = lane.offset + Math.sign(lane.offset) * opening;
      for (const track of this.spec.wear.wheelTracks) cuts.push(middle - track * M, middle + track * M);
    }
    const inside = [...new Set(cuts)].filter((cut) => cut >= a && cut <= b).sort((x, y) => x - y);
    for (let i = 0; i + 1 < inside.length; i++) {
      const wear = this.wearAt(road, this.usual(road, from, (inside[i] + inside[i + 1]) / 2));
      this.exact(road, from, to, inside[i], inside[i + 1], 'white', LAYER.paint, wear);
    }
  }

  /** A symbol made of shapes in (right, forward) coordinates, in pixels. */
  symbol(road: Road, s: number, offset: number, direction: 1 | -1, shapes: readonly Point[][]): void {
    const frame = roadFrame(road, s, offset, direction);
    for (const shape of shapes) {
      const middle = shape.reduce((sum, p) => sum + p.x, 0) / shape.length;
      this.add(shape.map((p) => frame(p.x, p.y)), 'white', LAYER.paint, this.wearAt(road, offset + middle * direction));
    }
  }

  /** A symbol at a true offset, as in a turn lane that has no lane number. */
  symbolAt(road: Road, s: number, offset: number, direction: 1 | -1, shapes: readonly Point[][]): void {
    const { dx, dy } = road.path.at(s);
    const frame = frameAt(road.path.beside(s, offset), dx * direction, dy * direction);
    for (const shape of shapes) this.add(shape.map((p) => frame(p.x, p.y)), 'white', LAYER.paint, this.spec.wear[road.spec.wear]);
  }

  /** Diagonal stripes at 45 degrees, seen in the given driving direction. */
  hatched(outline: Point[], dx: number, dy: number): void {
    const { stripe, gap, tightGap } = this.spec.hatch;
    const along = outline.map(({ x, y }) => x * dx + y * dy);
    const length = Math.max(...along) - Math.min(...along);
    const isSmall = length < 3 * (stripe + gap) * M * Math.SQRT2;
    const period = (stripe + (isSmall ? tightGap : gap)) * M;
    this.add(outline, 'white', LAYER.paint, this.spec.wear.light, {
      dx: (dx + dy) * Math.SQRT1_2, dy: (dy - dx) * Math.SQRT1_2, period, stripe: stripe * M,
    });
  }

  /** A stroke of even width through any points. */
  stroke(points: readonly Point[], width: number, colour: PaintColour, layer: number, wear = 0): void {
    const half = width / 2;
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 0.01) continue;
      const ux = ((b.x - a.x) / length) * half;
      const uy = ((b.y - a.y) / length) * half;
      // Half a width longer on inner joints, so that bends stay closed.
      const start = i > 0 ? 1 : 0;
      const end = i + 2 < points.length ? 1 : 0;
      this.add([
        { x: a.x - uy - ux * start, y: a.y + ux - uy * start },
        { x: b.x - uy + ux * end, y: b.y + ux + uy * end },
        { x: b.x + uy + ux * end, y: b.y - ux + uy * end },
        { x: a.x + uy - ux * start, y: a.y - ux - uy * start },
      ], colour, layer, wear);
    }
  }
}
