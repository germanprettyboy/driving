import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { kerbAt } from '../map/corners.ts';
import { besideLane, openingAt, type Flare } from '../map/flare.ts';
import { turnsFrom, turnTo, type Turn } from '../map/turn-lanes.ts';
import type { Junction, Road } from '../map/types.ts';
import type { Point } from '../physics/polygon.ts';
import { arrivingOn, trafficLanes } from './approach.ts';
import { cycleOf, type ArmLayout, type Layout } from './layout.ts';
import { LAYER, type Painter } from './paint.ts';
import { arrow, bicycle, word, type Arrow } from './symbols.ts';

/**
 * One arrow per lane, from the middle of the road outwards; null means that a lane gets none. Arrows only
 * appear where a lane is reserved for turning, because everywhere else they would tell nobody anything.
 */
export function laneArrows(lanes: number, turns: ReadonlySet<Turn>, hasTurnLane: boolean): (Arrow | null)[] {
  const none = Array.from({ length: lanes }, () => null);
  if (hasTurnLane) {
    // Beside a left-turn lane a single lane explains itself.
    if (lanes === 1) return none;
    return none.map((_, i) => (i === lanes - 1 && turns.has('right') ? 'straight_right' : 'straight'));
  }
  // Several lanes that all have to turn share out the directions.
  if (lanes < 2 || turns.has('straight') || turns.size < 2) return none;
  return none.map((_, i) => (i < lanes / 2 ? 'left' : 'right'));
}

/** Distances of the feet of the arrows from the stop line, in metres, the closest one first. */
export function arrowPlaces(storage: number, length: number, beforeLine: number, spacing: number): number[] {
  const places: number[] = [];
  for (let foot = beforeLine + length; foot <= storage; foot += length + spacing) places.push(foot);
  return places.length > 0 ? places : [beforeLine + length];
}

/** Everything painted across or inside junctions. */
export class CrossroadsPainter {
  private readonly layout: Layout;
  private readonly painter: Painter;

  constructor(layout: Layout, painter: Painter) {
    this.layout = layout;
    this.painter = painter;
  }

  paint(): void {
    for (const arm of this.layout.arms) if (arm.road.markings) this.paintArm(arm);
    for (const junction of this.layout.input.junctions) {
      this.paintArrows(junction);
      this.paintZones(junction);
      this.paintCycleCrossings(junction);
    }
    for (const { road, s, kind, depth } of this.layout.midway) {
      if (kind === 'zebra') this.zebra(road, s - depth / 2, s + depth / 2);
      else this.signalledCrossing(road, s, depth);
    }
    this.paintLaneEnds();
    this.paintCornerEdges();
  }

  private flareOf({ arm, road }: ArmLayout): Flare | undefined {
    return road.flares.find((flare) => flare.s === arm.s && flare.away === arm.direction);
  }

  private paintArm(layout: ArmLayout): void {
    const { arm, road, crossing, stop } = layout;
    const { direction, s, control } = arm;
    const at = (distance: number): number => s + direction * distance;
    if (crossing) {
      const width = this.painter.spec.lineWidthPx[road.spec.profile].narrow;
      const { dash, gap } = this.painter.spec.dashedCrossing;
      for (const distance of [crossing.from, crossing.to]) {
        const place = at(distance);
        this.painter.across(road, place - width / 2, place + width / 2, -kerbAt(road, arm, place, -1), kerbAt(road, arm, place, 1), dash * M, gap * M);
      }
    }
    const flare = this.flareOf(layout);
    if (flare) this.turnLane(layout, flare);
    const arriving = arrivingOn(arm);
    if (!stop) return;
    const { laneEdge, laneStart, cycle, medianHalf } = road.section;
    const cycleWidth = cycle.length > 0 ? Math.abs(cycle[0].outer - cycle[0].inner) : 0;
    const opening = openingAt(road, at(stop.from));
    let inner = arriving * laneStart;
    if (flare?.use === 'lane') inner = -arriving * opening;
    else if (flare?.use === 'median') inner = arriving * (medianHalf - this.painter.spec.turnLane.width * M);
    else if (flare?.use === 'hatched') inner = arriving * opening;
    // One-way roads arrive with all lanes, on both sides of the line.
    if (road.oneway) inner = -arriving * laneEdge;
    const outer = arriving * (laneEdge + cycleWidth + opening);
    if (control === 'give_way') {
      const { dash, gap } = this.painter.spec.giveWay;
      this.painter.across(road, at(stop.from), at(stop.to), Math.min(inner, outer), Math.max(inner, outer), dash * M, gap * M);
    } else this.painter.bar(road, at(stop.from), at(stop.to), inner, outer);
    if (control === 'signals' || control === 'stop' || control === 'give_way') {
      this.painter.stops.push({ road: road.id, direction: arriving, s: at(stop.to), control });
    }
  }

  /** Border, arrows and hatched area of the space that a road opens in front of a junction. */
  private turnLane({ arm, road }: ArmLayout, flare: Flare): void {
    const { spec } = this.painter;
    const at = (distance: number): number => arm.s + arm.direction * distance;
    const arriving = arrivingOn(arm);
    const width = spec.lineWidthPx[road.spec.profile].narrow;
    const wear = spec.wear[road.spec.wear];
    const border = flare.use === 'median' ? road.section.medianHalf : flare.opening;
    if (flare.use === 'hatched') {
      // Two solid lines enclose the space until both meet.
      const pieces = 24;
      const side = (sign: 1 | -1): Point[] => Array.from({ length: pieces + 1 }, (_, i) => {
        const s = at(flare.line + ((flare.end - flare.line) * i) / pieces);
        return road.path.beside(s, sign * openingAt(road, s));
      });
      const { dx, dy } = road.path.at(at(flare.line));
      this.painter.hatched([...side(1), ...side(-1).reverse()], dx * arriving, dy * arriving);
      this.painter.stroke(side(arriving), width, 'white', LAYER.paint, wear);
      const start = at(flare.line);
      this.painter.exact(road, start, start + arm.direction * width, -flare.opening, flare.opening, 'white', LAYER.paint, wear);
      return;
    }
    this.painter.exact(road, at(flare.line), at(flare.full), arriving * border - width / 2, arriving * border + width / 2, 'white', LAYER.paint, wear);
    const middle = flare.use === 'median' ? arriving * (border - (spec.turnLane.width * M) / 2) : 0;
    const length = spec.arrows[road.spec.profile];
    for (const foot of arrowPlaces((flare.full - flare.line) / M, length, spec.arrows.beforeLine, spec.arrows.spacing)) {
      this.painter.symbolAt(road, at(flare.line + foot * M), middle, arriving, arrow('left', length));
    }
  }

  /** Bars along the driving direction, spread evenly over the carriageway. */
  private zebra(road: Road, from: number, to: number): void {
    const { bar, gap } = this.painter.spec.zebra;
    this.painter.across(road, from, to, -road.section.half, road.section.half, bar * M, gap * M);
  }

  /** Crossing with traffic lights between junctions: two dashed lines, and stop lines on both sides. */
  private signalledCrossing(road: Road, s: number, depth: number): void {
    const { spec } = this.painter;
    const { half, laneEdge, laneStart } = road.section;
    const width = spec.lineWidthPx[road.spec.profile].narrow;
    for (const place of [s - depth / 2, s + depth / 2]) {
      this.painter.across(road, place - width / 2, place + width / 2, -half, half, spec.dashedCrossing.dash * M, spec.dashedCrossing.gap * M);
    }
    for (const direction of [1, -1] as const) {
      if (trafficLanes(road, direction).length === 0) continue;
      const line = s - direction * (depth / 2 + spec.stopLine.beforeCrossing * M);
      const inner = direction * (road.oneway ? -laneEdge : laneStart);
      this.painter.bar(road, line, line - direction * spec.stopLine.thickness * M, inner, direction * laneEdge);
      this.painter.stops.push({ road: road.id, direction, s: line - direction * spec.stopLine.thickness * M, control: 'signals' });
    }
  }

  /** Arrows for the lanes beside a turn lane, and for roads that end with one lane for each side. */
  private paintArrows(junction: Junction): void {
    const { spec } = this.painter;
    for (const layout of this.layout.arms) {
      const { arm, road, stop } = layout;
      if (!junction.arms.includes(arm) || !stop || !road.markings || !road.spec.laneLines) continue;
      const lanes = trafficLanes(road, arrivingOn(arm)).filter((lane) => lane.use === 'car');
      const flare = this.flareOf(layout);
      const length = spec.arrows[road.spec.profile];
      const hasTurnLane = flare !== undefined && flare.use !== 'hatched';
      const arrows = laneArrows(lanes.length, turnsFrom(arm, junction, this.layout.roads), hasTurnLane);
      const storage = flare && hasTurnLane ? (flare.full - flare.line) / M : spec.approach.city.solid;
      for (const foot of arrowPlaces(storage, length, spec.arrows.beforeLine, spec.arrows.spacing)) {
        lanes.forEach((lane, i) => {
          const kind = arrows[i];
          if (kind) this.painter.symbol(road, arm.s + arm.direction * (layout.lines + foot * M), lane.offset, arrivingOn(arm), arrow(kind, length));
        });
      }
    }
  }

  /** The number on the road repeats the sign at the start of a 30 zone. Bus lanes are named behind each junction. */
  private paintZones(junction: Junction): void {
    const { spec } = this.painter;
    for (const arm of junction.arms) {
      if (arm.control === 'minor') continue;
      const road = this.layout.road(arm.road);
      if (!road.markings) continue;
      const layout = this.layout.arms.find((candidate) => candidate.arm === arm);
      const { lines, room } = layout ?? { lines: 0, room: road.path.length };
      const foot = (after: number): number => arm.s + arm.direction * (lines + after * M);
      const leaving = trafficLanes(road, arm.direction);
      const limit = spec.speedNumber.highest;
      const entersZone = road.spec.rank > 0 && road.speed <= limit && junction.roads.some((id) => this.layout.road(id).speed > limit);
      if (entersZone && room > 20 * M && !road.tags.includes('construction')) {
        const digits = word(String(road.speed), spec.letters.digit, spec.letters.height);
        for (const lane of leaving) {
          if (lane.use === 'car') this.painter.symbol(road, foot(spec.speedNumber.after), lane.offset, arm.direction, digits);
        }
      }
      if (room > 15 * M) {
        const bus = word('BUS', spec.letters.width, spec.letters.height);
        for (const lane of leaving) {
          if (lane.use === 'bus') this.painter.symbol(road, foot(spec.busWord.after), lane.offset, arm.direction, bus);
        }
      }
    }
  }

  /** Wide dashes and a red surface where a cycle lane crosses the mouth of another road. */
  private paintCycleCrossings(junction: Junction): void {
    const { spec } = this.painter;
    const arms = this.layout.arms.filter(({ arm, road }) => junction.arms.includes(arm) && road.markings && road.section.cycle.length > 0);
    arms.forEach((a, index) => {
      const b = arms.slice(index + 1).find((other) => turnTo(a.arm, other.arm) === 'straight');
      if (!b) return;
      for (const side of [1, -1] as const) {
        if (!this.layout.isOpen(a.road, side, junction.arms.filter((arm) => arm !== b.arm))) continue;
        // Both edges of the lane at each end, seen along the first road.
        const edges = ({ arm, road, mouth, crossing }: ArmLayout): [Point, Point] => {
          const s = arm.s + arm.direction * (crossing?.from ?? mouth);
          const { inner, outer } = road.section.cycle[(road === a.road || arm.direction !== a.arm.direction ? side : -side) > 0 ? 0 : 1];
          return [besideLane(road, s, inner), besideLane(road, s, outer)];
        };
        const [[a0, a1], [b0, b1]] = [edges(a), edges(b)];
        const mix = (p: Point, q: Point, t: number): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        const patch = (t0: number, t1: number, across0: number, across1: number): Point[] =>
          [[t0, across0], [t1, across0], [t1, across1], [t0, across1]].map(([t, u]) => mix(mix(a0, b0, t), mix(a1, b1, t), u));
        this.painter.add(patch(0, 1, 0, 1), 'cycle', LAYER.surface);
        const [dash, gap] = spec.cycle.crossingDash;
        const count = Math.floor(Math.hypot(b0.x - a0.x, b0.y - a0.y) / M / (dash + gap));
        const line = spec.lineWidthPx[a.road.spec.profile].wide / Math.hypot(a1.x - a0.x, a1.y - a0.y);
        for (let i = 0; i < count; i++) {
          const [t0, t1] = [i / count, (i + dash / (dash + gap)) / count];
          this.painter.add(patch(t0, t1, 0, line), 'white', LAYER.paint, spec.wear[a.road.spec.wear]);
          this.painter.add(patch(t0, t1, 1 - line, 1), 'white', LAYER.paint, spec.wear[a.road.spec.wear]);
        }
      }
    });
  }

  /** Bicycles at regular distances and behind every junction. */
  paintCycleSymbols(road: Road): void {
    const { symbolEvery, symbolAfter } = this.painter.spec.cycle;
    for (const { side, inner, outer } of road.section.cycle) {
      const forward = road.oneway ? 1 : side;
      for (const { from, to } of this.layout.stretches(road, cycleOf(side))) {
        const usable = to - from - 2 * symbolAfter * M;
        if (usable < 0) continue;
        const count = Math.max(1, Math.round(usable / (symbolEvery * M)));
        for (let i = 0; i <= count; i++) {
          const s = from + symbolAfter * M + (usable * i) / count;
          this.painter.symbol(road, s - forward * M, (inner + outer) / 2, forward, bicycle());
        }
      }
    }
  }

  /** Merge arrows, then a taper with a hatched area over the lane that ends. */
  private paintLaneEnds(): void {
    const { spec } = this.painter;
    for (const { road, direction, taper, end, edge } of this.layout.laneEnds) {
      const lane = trafficLanes(road, direction).reduce((a, b) => (Math.abs(b.offset) > Math.abs(a.offset) ? b : a));
      const length = spec.arrows[road.spec.profile];
      for (let n = 0; n < spec.laneEnd.arrows; n++) {
        const foot = taper - direction * (n * (spec.laneEnd.arrowSpacing + length) + length + 1) * M;
        // Arrows would only confuse people inside a junction further back.
        if (!this.layout.stretches(road, 'middle').some(({ from, to }) => foot > from && foot < to)) break;
        this.painter.symbol(road, foot, lane.offset, direction, arrow('merge_left', length));
      }
      const outer = road.section.laneEdge * direction;
      const pieces = 24;
      const slant: Point[] = [];
      const border: Point[] = [];
      for (let i = 0; i <= pieces; i++) {
        const s = taper + ((end - taper) * i) / pieces;
        slant.push(road.path.beside(s, outer + ((edge - road.section.laneEdge) * direction * i) / pieces));
        border.push(road.path.beside(s, outer));
      }
      const { dx, dy } = road.path.at((taper + end) / 2);
      this.painter.hatched([...slant, ...border.reverse()], dx * direction, dy * direction);
      const width = spec.lineWidthPx[road.spec.profile].wide;
      this.painter.stroke(slant, width, 'white', LAYER.paint, spec.wear[road.spec.wear]);
    }
  }

  /** Edge lines follow the curve from one road into the other. */
  private paintCornerEdges(): void {
    const { spec } = this.painter;
    for (const corner of this.layout.input.corners) {
      const [a, b] = corner.roads.map((id) => this.layout.road(id));
      if (!a.spec.edgeLines || !b.spec.edgeLines || !a.markings || !b.markings) continue;
      const width = spec.lineWidthPx.rural.narrow;
      this.painter.stroke(corner.curve(spec.edgeInsetPx + width / 2), width, 'white', LAYER.paint, spec.wear[a.spec.wear]);
    }
  }
}
