import { angleDelta } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { besideLane } from '../map/flare.ts';
import type { Arm, Bays, MarkingObject, Road } from '../map/types.ts';
import type { Point } from '../physics/polygon.ts';
import { nearestRoad } from '../map/road-index.ts';
import type { Layout } from './layout.ts';
import type { LinePainter } from './lines.ts';
import { frameAt, LAYER, type Painter } from './paint.ts';
import { isKind, type DashType, type LineType } from './spec.ts';
import { arrow, bicycle, wheelchair, word, type Arrow, type Shapes } from './symbols.ts';

/** Rails begin to turn at most this far from the middle of a junction, in pixels. */
const RAIL_CURVE = 18 * M;
/** Two tram roads that meet at a flatter angle than this simply go on, in radians. */
const STRAIGHT_ON = 0.35;

/** Parking, rails, ramps and everything placed by hand in the `markings` layer. */
export class RoadsidePainter {
  private readonly layout: Layout;
  private readonly painter: Painter;
  private readonly lines: LinePainter;

  constructor(layout: Layout, painter: Painter, lines: LinePainter) {
    this.layout = layout;
    this.painter = painter;
    this.lines = lines;
  }

  paint(bays: readonly Bays[]): void {
    for (const row of bays) this.parkingBays(row);
    this.rails();
    this.paintRamps();
    for (const object of this.layout.input.objects) this.paintObject(object);
  }

  private paintRamps(): void {
    const { spec } = this.painter;
    for (const { ramp, road, main, from, to, nose, outerEdge } of this.layout.ramps) {
      if (!main.markings) continue;
      const edge = ramp.side * main.section.laneEdge;
      this.lines.line(main, 'block', edge, from, to, true);
      this.painter.lines.push({ road: main.id, role: 'lane', type: 'block', offset: edge, from, to });
      this.painter.stroke(outerEdge, spec.lineWidthPx[road.spec.profile].narrow, 'white', LAYER.paint, spec.wear[main.spec.wear]);
      const { dx, dy } = main.path.at(to);
      const flow = ramp.side * (ramp.kind === 'exit' ? 1 : -1);
      this.painter.hatched(nose, dx * flow, dy * flow);
      this.painter.stroke([...nose, nose[0]], spec.lineWidthPx[road.spec.profile].narrow, 'white', LAYER.paint);
    }
  }

  private paintObject(object: MarkingObject): void {
    const { kind } = object;
    if (isKind('symbol', kind)) this.symbol(object);
    if (isKind('line', kind)) this.freeLine(object);
    if (kind === 'hatched') {
      this.painter.hatched(object.points, 0, -1);
      this.painter.stroke([...object.points, object.points[0]], this.painter.spec.lineWidthPx.city.narrow, 'white', LAYER.paint, this.painter.spec.wear.light);
    }
    if (kind === 'car_park') this.carPark(object);
    if (isKind('roadside', kind)) this.stop(object);
  }

  /** Lines between the cars. The bays lie beyond the gutter, in the pavement. */
  private parkingBays({ road: id, side, from, to, count }: Bays): void {
    const road = this.layout.road(id);
    if (!road.markings) return;
    const { half, bay } = road.section;
    const { lineWidthPx, wear } = this.painter.spec;
    const width = lineWidthPx[road.spec.profile].narrow;
    for (let i = 1; i < count; i++) {
      const s = from + ((to - from) * i) / count;
      const [low, high] = [Math.min(side * half, side * (half + bay)), Math.max(side * half, side * (half + bay))];
      this.painter.exact(road, s - width / 2, s + width / 2, low, high, 'white', LAYER.paint, wear[road.spec.wear]);
    }
  }

  /** Two dark rails per track. Where one tram road ends on another one, curves lead into it. */
  private rails(): void {
    const { junctions, roads } = this.layout.input;
    const ends = new Map<number, { from: number; to: number }>();
    for (const road of roads) if (road.section.tracks.length > 0) ends.set(road.id, { from: 0, to: road.path.length });
    for (const { arms } of junctions) {
      const tram = arms.filter((arm) => ends.has(arm.road));
      for (const arm of tram) {
        if (tram.some((other) => other !== arm && other.road === arm.road)) continue;
        const others = tram.filter((other) => other.road !== arm.road);
        const range = ends.get(arm.road) as { from: number; to: number };
        if (others.length === 1 && Math.abs(angleDelta(arm.heading + Math.PI, others[0].heading)) < STRAIGHT_ON) continue;
        const start = arm.s + arm.direction * (others.length > 0 ? railReach(arm) : arm.clear);
        if (arm.direction === 1) range.from = start;
        else range.to = start;
        // Two roads that both end here share one pair of curves.
        for (const other of others) {
          const goesOn = others.some((third) => third !== other && third.road === other.road);
          if (goesOn || arms.indexOf(arm) < arms.indexOf(other)) this.railCurves(arm, other);
        }
      }
    }
    for (const [id, { from, to }] of ends) {
      const road = this.layout.road(id);
      this.painter.road = id;
      for (const track of road.section.tracks) {
        const count = Math.max(1, Math.ceil((to - from) / M));
        this.track(Array.from({ length: count + 1 }, (_, i) => besideLane(road, from + ((to - from) * i) / count, track)));
      }
    }
    this.painter.road = undefined;
  }

  /** Both directions between two arms. Trams keep to the right as well. */
  private railCurves(a: Arm, b: Arm): void {
    for (const [from, to] of [[a, b], [b, a]]) {
      const end = (arm: Arm, side: 1 | -1): { x: number; y: number; dx: number; dy: number } => {
        const road = this.layout.road(arm.road);
        const { tracks } = road.section;
        const s = road.path.limit(arm.s + arm.direction * railReach(arm));
        const { dx, dy } = road.path.at(s);
        const track = tracks.find((offset) => Math.sign(offset) === side) ?? tracks[0];
        return { ...besideLane(road, s, track), dx: -dx * arm.direction, dy: -dy * arm.direction };
      };
      const [p, q] = [end(from, from.direction === 1 ? -1 : 1), end(to, to.direction)];
      const pull = Math.hypot(q.x - p.x, q.y - p.y) * 0.39;
      this.track(Array.from({ length: 25 }, (_, i) => {
        const t = i / 24;
        const [k, l, m, n] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
        return {
          x: p.x * (k + l) + p.dx * pull * l + q.x * (m + n) + q.dx * pull * m,
          y: p.y * (k + l) + p.dy * pull * l + q.y * (m + n) + q.dy * pull * m,
        };
      }));
    }
  }

  private track(middle: readonly Point[]): void {
    const { gauge } = this.painter.spec.tram;
    for (const rail of [-gauge / 2, gauge / 2]) {
      const line = beside(middle, rail * M);
      this.painter.stroke(line, 3, 'rail', LAYER.rail);
      this.painter.stroke(line, 1, 'cover', LAYER.rail);
    }
  }

  private symbol({ kind, x, y, angle, value }: MarkingObject): void {
    const { spec } = this.painter;
    const road = nearestRoad(this.layout.input.roads, x, y)?.road;
    const profile = road?.spec.profile === 'city' || !road ? 'city' : 'rural';
    const { letters } = spec;
    let shapes: Shapes;
    if (kind.startsWith('arrow_')) shapes = arrow(kind.slice(6) as Arrow, spec.arrows[profile]);
    else if (kind === 'speed') shapes = word(String(value), letters.digit, letters.height);
    else if (kind === 'cycle') shapes = bicycle();
    else if (kind === 'wheelchair') shapes = wheelchair();
    else shapes = word(kind.toUpperCase(), kind === 'taxi' ? letters.narrow : letters.width, letters.height);
    const frame = frameAt({ x, y }, Math.cos(angle), Math.sin(angle));
    for (const shape of shapes) this.painter.add(shape.map((p) => frame(p.x, p.y)), 'white', LAYER.paint, spec.wear.light);
  }

  /** A line of any type along any points, in the style of the nearest road. */
  private freeLine({ kind, points }: MarkingObject): void {
    const { spec } = this.painter;
    const profile = nearestRoad(this.layout.input.roads, points[0].x, points[0].y)?.road.spec.profile ?? 'city';
    const type = kind.slice(5) as LineType;
    const width = spec.lineWidthPx[profile][type === 'block' ? 'wide' : 'narrow'];
    const apart = (spec.doubleGapPx + width) / 2;
    const dashed = (offset: number, pattern: DashType): void => {
      const [dash, gap] = spec.dashes[profile][pattern];
      for (const piece of cutDashes(points, dash * M, gap * M)) this.painter.stroke(beside(piece, offset), width, 'white', LAYER.paint, spec.wear.light);
    };
    const solid = (offset: number): void => this.painter.stroke(beside(points, offset), width, 'white', LAYER.paint, spec.wear.light);
    if (type === 'solid') solid(0);
    else if (type === 'double' || type === 'one_sided') {
      solid(-apart);
      if (type === 'double') solid(apart);
      else dashed(apart, 'lane');
    } else dashed(0, type);
  }

  /** Bays side by side along the first side of the rectangle; `value` of them are for wheelchairs. */
  private carPark({ points, value }: MarkingObject): void {
    const { spec } = this.painter;
    const [a, b, , d] = points;
    const across = Math.hypot(b.x - a.x, b.y - a.y);
    const depth = Math.hypot(d.x - a.x, d.y - a.y);
    const count = Math.max(1, Math.floor(across / (spec.parking.parkBay * M)));
    const [ux, uy] = [(b.x - a.x) / across, (b.y - a.y) / across];
    const [vx, vy] = [(d.x - a.x) / depth, (d.y - a.y) / depth];
    const at = (u: number, v: number): Point => ({ x: a.x + ux * u + vx * v, y: a.y + uy * u + vy * v });
    const width = spec.lineWidthPx.city.narrow;
    this.painter.stroke([at(0, 0), at(across, 0)], width, 'white', LAYER.paint, spec.wear.light);
    for (let i = 0; i <= count; i++) {
      const u = (across * i) / count;
      this.painter.stroke([at(u, 0), at(u, depth)], width, 'white', LAYER.paint, spec.wear.light);
      if (i >= Math.min(value, count)) continue;
      // Read by somebody who drives into the bay.
      const frame = frameAt(at(u + across / count / 2, depth * 0.7), -vx, -vy);
      for (const shape of wheelchair()) this.painter.add(shape.map((p) => frame(p.x, p.y)), 'white', LAYER.paint, spec.wear.light);
    }
  }

  /** Bus stops, taxi ranks and no-parking stretches at the kerb nearest to the point. */
  private stop({ kind, x, y, length }: MarkingObject): void {
    const spot = nearestRoad(this.layout.input.roads, x, y);
    if (!spot) return;
    const { spec } = this.painter;
    const { road, s, offset } = spot;
    const side = offset < 0 ? -1 : 1;
    const direction = road.oneway ? 1 : side;
    const reach = ((length || spec.roadside.length) * M) / 2;
    const [from, to] = [road.path.limit(s - reach), road.path.limit(s + reach)];
    const kerb = side * road.section.half;
    if (kind === 'taxi_rank') {
      const inner = kerb - side * spec.roadside.width * M;
      const width = spec.lineWidthPx[road.spec.profile].narrow;
      this.painter.band(road, from, to, inner, inner + side * width, 'white', LAYER.paint, this.painter.wearAt(road, inner));
      for (const end of [from, to]) {
        this.painter.band(road, end - width / 2, end + width / 2, inner, kerb, 'white', LAYER.paint, spec.wear.light);
      }
      const letters = word('TAXI', spec.letters.narrow, spec.letters.height);
      this.painter.symbol(road, s - direction * spec.letters.height * 3.5 * M, (inner + kerb) / 2, direction, letters);
      return;
    }
    this.zigzag(road, from, to, kerb - side * 4, -side);
    if (kind !== 'bus_stop') return;
    const lane = road.section.lanes.reduce((a, b) => (Math.abs(b.offset - kerb) < Math.abs(a.offset - kerb) ? b : a));
    const bus = word('BUS', spec.letters.narrow, spec.letters.height);
    this.painter.symbol(road, s - direction * spec.letters.height * 3.5 * M, lane.offset - side * (spec.zigzag.width * M) / 2, direction, bus);
  }

  private zigzag(road: Road, from: number, to: number, kerb: number, inwards: number): void {
    const { width, period } = this.painter.spec.zigzag;
    const count = Math.max(2, Math.round(((to - from) / (period * M)) * 2));
    const line = Array.from({ length: count + 1 }, (_, i) =>
      besideLane(road, from + ((to - from) * i) / count, kerb + (i % 2) * inwards * width * M));
    this.painter.stroke(line, this.painter.spec.lineWidthPx[road.spec.profile].narrow, 'white', LAYER.paint, this.painter.wearAt(road, kerb));
  }
}

/** Rails turn together with the kerb, so that they stay on the road. */
function railReach(arm: Arm): number {
  const kerbs = arm.corners.map(({ s }) => Math.abs(s - arm.s));
  return kerbs.length > 0 ? Math.min(RAIL_CURVE, ...kerbs) : RAIL_CURVE;
}

/** Moves a line sideways, to the right for positive offsets. */
function beside(points: readonly Point[], offset: number): Point[] {
  if (offset === 0) return [...points];
  return points.map((point, i) => {
    const a = points[Math.max(i - 1, 0)];
    const b = points[Math.min(i + 1, points.length - 1)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: point.x - ((b.y - a.y) / length) * offset, y: point.y + ((b.x - a.x) / length) * offset };
  });
}

function cutDashes(points: readonly Point[], dash: number, gap: number): Point[][] {
  const pieces: Point[][] = [];
  let travelled = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const at = (s: number): Point => ({ x: a.x + ((b.x - a.x) * s) / length, y: a.y + ((b.y - a.y) * s) / length });
    const period = dash + gap;
    for (let n = Math.floor(travelled / period); n * period < travelled + length; n++) {
      const from = Math.max(n * period - travelled, 0);
      const to = Math.min(n * period + dash - travelled, length);
      if (to - from > 1) pieces.push([at(from), at(to)]);
    }
    travelled += length;
  }
  return pieces;
}

