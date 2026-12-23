import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { blockBeyond } from '../map/arms.ts';
import type { Arm, Bays, Corner, Junction, MarkingObject, Ramp, Road } from '../map/types.ts';
import { layApproach, trafficLanes, type Approach } from './approach.ts';
import { rampShape, type RampShape } from './ramp-shape.ts';
import { isKind, type MarkingSpec } from './spec.ts';

export interface MarkingInput {
  roads: readonly Road[];
  junctions: readonly Junction[];
  ramps: readonly Ramp[];
  objects: readonly MarkingObject[];
  corners: readonly Corner[];
}

/** An arm and what is painted across it. */
export interface ArmLayout extends Approach {
  arm: Arm;
  road: Road;
  /** Free length until the next junction or the end of the road. */
  room: number;
}

/** A piece of road between two interruptions. */
export interface Stretch {
  from: number;
  to: number;
  /** What ends the stretch there. Lines change to warning lines before `soft` ends and turn solid before `hard` ones. */
  start: End;
  stop: End;
}

type End = 'none' | 'soft' | 'hard';

interface Break {
  from: number;
  to: number;
  end: End;
}

/**
 * What runs along a road: everything between the lanes, the island in the middle, the strip between the
 * ruts of a track, and on each side the edge line, the parking bays and the cycle lane.
 */
export type Part = 'middle' | 'median' | 'strip' | `${'right' | 'left'} ${'edge' | 'bays' | 'cycle'}`;

export function edgeOf(side: number): Part {
  return side > 0 ? 'right edge' : 'left edge';
}

export function cycleOf(side: number): Part {
  return side > 0 ? 'right cycle' : 'left cycle';
}

export function baysOf(side: number): Part {
  return side > 0 ? 'right bays' : 'left bays';
}

/** The outer lane of a road that continues with fewer lanes. */
export interface LaneEnd {
  road: Road;
  /** Traffic that loses the lane. */
  direction: 1 | -1;
  /** Where the taper begins and where the lane is gone. */
  taper: number;
  end: number;
  /** Remaining width beside the centre line. */
  edge: number;
}

/** Where a road with right of way passes side roads. */
export interface Passage {
  from: number;
  to: number;
  /** Sides on which another road joins. */
  open: ReadonlySet<1 | -1>;
  /** Range on each open side in which the edge line is interrupted, rounded corners included. */
  edges: Partial<Record<1 | -1, readonly [number, number]>>;
}

export interface RoadSpot {
  road: Road;
  s: number;
  offset: number;
}

/** Road under or next to a point. */
export function nearestRoad(roads: readonly Road[], x: number, y: number): RoadSpot | null {
  let best: RoadSpot | null = null;
  let nearest = Infinity;
  for (const road of roads) {
    const { s, offset } = road.path.project(x, y);
    const distance = Math.abs(offset) - road.section.half;
    if (distance >= nearest) continue;
    nearest = distance;
    best = { road, s, offset };
  }
  return best;
}

/** Works out where everything lies before anything is painted. */
export class Layout {
  readonly input: MarkingInput;
  readonly spec: MarkingSpec;
  readonly arms: ArmLayout[] = [];
  readonly ramps: RampShape[];
  readonly laneEnds: LaneEnd[] = [];
  /** Places where a road with right of way passes a side road. Lines run on there with other dashes. */
  readonly passages = new Map<number, Passage[]>();
  /** Crossings between junctions, placed by hand. */
  readonly midway: (RoadSpot & { kind: 'zebra' | 'dashed_crossing'; depth: number })[] = [];
  readonly roads: ReadonlyMap<number, Road>;
  private readonly breaks = new Map<string, Break[]>();

  constructor(input: MarkingInput, spec: MarkingSpec) {
    this.input = input;
    this.spec = spec;
    this.roads = new Map(input.roads.map((road) => [road.id, road]));
    for (const junction of input.junctions) this.layJunction(junction);
    this.ramps = input.ramps.map((ramp) => rampShape(ramp, this.road(ramp.road), this.road(ramp.main), spec));
    for (const { joint } of input.corners) {
      if (joint) this.interrupt(this.road(joint.road), edgeOf(joint.side), { from: joint.from, to: joint.to, end: 'none' });
    }
    // Beside turn lanes nobody parks.
    for (const road of input.roads) {
      for (const { s, away, end } of road.flares) {
        for (const side of [1, -1]) this.interrupt(road, baysOf(side), { from: Math.min(s, s + away * end), to: Math.max(s, s + away * end), end: 'none' });
      }
    }
    for (const { ramp, road, main, from, to, bare } of this.ramps) {
      this.interrupt(main, edgeOf(ramp.side), { from, to, end: 'none' });
      this.interrupt(road, edgeOf(-1), { ...bare, end: 'none' });
    }
    for (const object of input.objects) {
      if (isKind('crossing', object.kind)) this.layMidway(object);
      if (isKind('roadside', object.kind)) this.keepClear(object);
    }
  }

  road(id: number): Road {
    const road = this.roads.get(id);
    if (!road) throw new Error(`Road ${id} does not exist`);
    return road;
  }

  stretches(road: Road, part: Part): Stretch[] {
    const { length, closed } = road.path;
    const breaks: Break[] = [];
    for (const next of [...(this.breaks.get(`${road.id} ${part}`) ?? [])].sort((a, b) => a.from - b.from)) {
      const last = breaks.at(-1);
      if (last && next.from <= last.to) {
        last.to = Math.max(last.to, next.to);
        if (next.end !== 'none' && last.end !== 'hard') last.end = next.end;
      } else breaks.push({ ...next });
    }
    if (breaks.length === 0) return [{ from: 0, to: length, start: 'none', stop: 'none' }];
    const stretches = breaks.map((gap, i): Stretch => {
      const last: Omit<Break, 'to'> = closed ? { from: breaks[0].from + length, end: breaks[0].end } : { from: length, end: 'none' };
      const until = breaks[i + 1] ?? last;
      return { from: gap.to, to: until.from, start: gap.end, stop: until.end };
    });
    if (!closed) stretches.unshift({ from: 0, to: breaks[0].from, start: 'none', stop: breaks[0].end });
    return stretches.filter(({ from, to }) => to - from > 1);
  }

  private interrupt(road: Road, part: Part, gap: Break): void {
    const key = `${road.id} ${part}`;
    const gaps = this.breaks.get(key);
    if (gaps) gaps.push(gap);
    else this.breaks.set(key, [gap]);
  }

  private layJunction(junction: Junction): void {
    const { arms } = junction;
    if (arms.length > 0 && arms.every((arm) => arm.control === 'through')) {
      this.layLaneEnd(arms);
      return;
    }
    const layouts = arms.map((arm) => this.layArm(arm));
    this.arms.push(...layouts.filter(({ arm }) => arm.control !== 'minor' && arm.control !== 'through'));
    for (const id of new Set(arms.map((arm) => arm.road))) {
      const road = this.road(id);
      const own = layouts.filter(({ arm }) => arm.road === id);
      const { s } = own[0].arm;
      const reach = (direction: 1 | -1, distance: (layout: ArmLayout) => number): number => {
        const layout = own.find(({ arm }) => arm.direction === direction);
        // A road that ends here has nothing left to paint on that side.
        return s + direction * (layout ? distance(layout) : 0);
      };
      const toLines = { from: reach(-1, (arm) => arm.lines), to: reach(1, (arm) => arm.lines) };
      const toMouth = { from: reach(-1, (arm) => arm.mouth), to: reach(1, (arm) => arm.mouth) };
      const toCorner = (side: 1 | -1): readonly [number, number] => {
        const corner = (direction: 1 | -1, mouth: number): number =>
          own.find(({ arm }) => arm.direction === direction)?.arm.corners.find((c) => c.side === side)?.s ?? mouth;
        return [corner(-1, toMouth.from), corner(1, toMouth.to)];
      };
      const isMinor = own.every(({ arm }) => arm.control === 'minor');
      const passes = own.every(({ arm }) => arm.control === 'priority');
      // Lines run past side roads and unmarked tracks; everybody else's end at the junction.
      if (passes) {
        const open = new Set(([1, -1] as const).filter((side) => this.isOpen(road, side, arms)));
        const edges: Passage['edges'] = {};
        for (const side of open) edges[side] = toCorner(side);
        const known = this.passages.get(id);
        if (known) known.push({ ...toMouth, open, edges });
        else this.passages.set(id, [{ ...toMouth, open, edges }]);
      } else if (!isMinor || own.length === 1) this.interrupt(road, 'middle', { ...toLines, end: isMinor ? 'none' : 'hard' });
      if (!isMinor || own.length === 1) this.interrupt(road, 'median', { ...toLines, end: 'none' });
      this.interrupt(road, 'strip', { ...toMouth, end: 'none' });
      const crossed = own.some(({ crossing }) => crossing !== null);
      const clear = this.spec.parking.clearOfJunction * M;
      for (const side of [1, -1] as const) {
        const open = (own.length === 1 && !passes) || this.isOpen(road, side, arms);
        if (open) {
          const [from, to] = toCorner(side);
          this.interrupt(road, edgeOf(side), { from, to, end: 'none' });
        }
        if (open || crossed) {
          this.interrupt(road, cycleOf(side), { ...toLines, end: crossed ? 'hard' : 'soft' });
          this.interrupt(road, baysOf(side), { from: Math.min(toMouth.from - clear, toLines.from), to: Math.max(toMouth.to + clear, toLines.to), end: 'none' });
        }
      }
    }
  }

  /** Whether another road leaves on this side. */
  isOpen(road: Road, side: 1 | -1, arms: readonly Arm[]): boolean {
    return arms.some((arm) => {
      if (arm.road === road.id) return false;
      const { path } = this.road(arm.road);
      const { x, y } = path.at(arm.s + arm.direction * (road.section.half + M));
      return Math.sign(road.path.project(x, y).offset) === side;
    });
  }

  private layArm(arm: Arm): ArmLayout {
    const road = this.road(arm.road);
    const { room } = blockBeyond(road, arm, this.input.junctions);
    const wanted = layApproach(arm, road, this.spec, arm.crossing);
    // Too short for both ends of the block: leave the crossing out.
    const fits = !wanted.crossing || room >= (wanted.lines - arm.clear) * 2 + 3 * M;
    return { arm, road, room, ...(fits ? wanted : layApproach(arm, road, this.spec, false)) };
  }

  private layLaneEnd(arms: readonly Arm[]): void {
    const [a, b] = arms.filter((arm) => arm.control === 'through');
    if (!a || !b) return;
    for (const [wide, narrow] of [[a, b], [b, a]]) {
      const road = this.road(wide.road);
      const next = this.road(narrow.road);
      const direction = wide.direction === 1 ? -1 : 1;
      if (!road.markings || trafficLanes(road, direction).length <= trafficLanes(next, narrow.direction).length) continue;
      if (trafficLanes(next, narrow.direction).length === 0) continue;
      this.laneEnds.push({
        road, direction,
        taper: road.path.limit(wide.s + wide.direction * this.spec.laneEnd.taper * M),
        end: wide.s,
        edge: next.section.laneEdge,
      });
    }
  }

  private layMidway(object: MarkingObject): void {
    const spot = nearestRoad(this.input.roads, object.x, object.y);
    if (!spot) return;
    const kind = object.kind as 'zebra' | 'dashed_crossing';
    const { zebra, dashedCrossing, stopLine, parking } = this.spec;
    const depth = (kind === 'dashed_crossing' ? dashedCrossing.depth : zebra.depth) * M;
    this.midway.push({ ...spot, kind, depth });
    // Traffic lights bring stop lines with them; at a zebra drivers only slow down.
    const reach = depth / 2 + (stopLine.beforeCrossing + (kind === 'dashed_crossing' ? stopLine.thickness : 0)) * M;
    const gap = { from: spot.s - reach, to: spot.s + reach };
    this.interrupt(spot.road, 'middle', { ...gap, end: kind === 'dashed_crossing' ? 'hard' : 'soft' });
    this.interrupt(spot.road, 'median', { ...gap, end: 'none' });
    for (const side of [1, -1]) {
      this.interrupt(spot.road, cycleOf(side), { ...gap, end: 'hard' });
      this.interrupt(spot.road, baysOf(side), { from: gap.from - parking.clearOfJunction * M, to: gap.to + parking.clearOfJunction * M, end: 'none' });
    }
  }

  /** No parking bays at bus stops, taxi ranks and where stopping is forbidden. */
  private keepClear({ x, y, length }: MarkingObject): void {
    const spot = nearestRoad(this.input.roads, x, y);
    if (!spot) return;
    const reach = ((length || this.spec.roadside.length) * M) / 2;
    this.interrupt(spot.road, baysOf(spot.offset), { from: spot.s - reach, to: spot.s + reach, end: 'none' });
  }

  /** Rows of parking bays that fit between junctions, crossings and driveways. */
  bays(): Bays[] {
    const { bay } = this.spec.parking;
    return this.input.roads.filter((road) => road.section.bay > 0).flatMap((road) => ([1, -1] as const).flatMap((side) =>
      this.stretches(road, baysOf(side)).flatMap(({ from, to }): Bays[] => {
        // The kerb needs room to swing out and back.
        const count = Math.floor((to - from - 4 * M) / (bay * M));
        if (count < 1) return [];
        const start = (from + to - count * bay * M) / 2;
        return [{ road: road.id, side, from: start, to: start + count * bay * M, count }];
      })));
  }
}
