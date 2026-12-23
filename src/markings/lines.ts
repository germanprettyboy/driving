import { clamp, smoothstep } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { shiftAt } from '../map/flare.ts';
import type { Junction, Road } from '../map/types.ts';
import type { Point } from '../physics/polygon.ts';
import { LAYER, type Painter, type RoadLine } from './paint.ts';
import { cycleOf, edgeOf, type Layout, type Part, type Stretch } from './layout.ts';
import type { DashType, LineType, PaintColour } from './spec.ts';

/** Leftovers of dashes shorter than this are not painted, in pixels. */
const SHORTEST_DASH = 12;
/** Leftovers between a junction and a taper are not painted either. */
const SHORTEST_STRETCH = 40;

/** Where the dash pattern of a road starts, so that it runs on from one road into the next. */
interface Phase {
  origin: number;
  sign: 1 | -1;
  /** Slight stretch that makes the pattern close on loops. */
  scale: number;
}

/** Follows roads across joints where one simply turns into the next. */
export function dashPhases(roads: readonly Road[], junctions: readonly Junction[]): Map<number, Phase> {
  const phases = new Map<number, Phase>();
  const joints = junctions.filter(({ arms }) => arms.length === 2 && arms.every((arm) => arm.control === 'through'));
  const byId = new Map(roads.map((road) => [road.id, road]));
  for (const road of roads) {
    if (phases.has(road.id)) continue;
    phases.set(road.id, { origin: 0, sign: 1, scale: 1 });
    const queue = [road.id];
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      const phase = phases.get(id) as Phase;
      for (const { arms } of joints) {
        const here = arms.find((arm) => arm.road === id);
        const there = arms.find((arm) => arm.road !== id);
        if (!here || !there || phases.has(there.road) || !byId.has(there.road)) continue;
        // Arms point away from the joint, so distance grows against one arm and along the other.
        const sign = (phase.sign * -here.direction * there.direction) as 1 | -1;
        phases.set(there.road, { origin: phase.origin + phase.sign * here.s - sign * there.s, sign, scale: 1 });
        queue.push(there.road);
      }
    }
  }
  return phases;
}

/** Pieces of a dashed line between two distances. */
export function dashesBetween(from: number, to: number, dash: number, period: number, phase: Phase): [number, number][] {
  const at = (s: number): number => phase.origin + phase.sign * s;
  const [low, high] = [Math.min(at(from), at(to)), Math.max(at(from), at(to))];
  const pieces: [number, number][] = [];
  for (let start = Math.floor(low / period) * period; start < high; start += period) {
    const a = Math.max(start, low);
    const b = Math.min(start + dash, high);
    if (b - a < Math.min(SHORTEST_DASH, dash)) continue;
    const ends = [(a - phase.origin) * phase.sign, (b - phase.origin) * phase.sign];
    pieces.push([Math.min(...ends), Math.max(...ends)]);
  }
  return pieces;
}

interface Zone {
  from: number;
  to: number;
  type: 'junction' | 'solid' | 'warning' | 'lane';
}

type Range = readonly [from: number, to: number];

/** Splits a stretch by what lies closest: passages of side roads win over solid parts, those over warning lines. */
export function zonesOf(
  { from, to }: { from: number; to: number }, solid: readonly Range[], warning: readonly Range[], passages: readonly Range[] = [],
): Zone[] {
  const cuts = [from, to, ...solid.flat(), ...warning.flat(), ...passages.flat()].filter((s) => s >= from && s <= to).sort((a, b) => a - b);
  const zones: Zone[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    if (cuts[i + 1] - cuts[i] < 0.5) continue;
    const middle = (cuts[i] + cuts[i + 1]) / 2;
    const within = ([a, b]: Range): boolean => middle >= a && middle <= b;
    const type = passages.some(within) ? 'junction' : solid.some(within) ? 'solid' : warning.some(within) ? 'warning' : 'lane';
    const last = zones.at(-1);
    if (last?.type === type) last.to = cuts[i + 1];
    else zones.push({ from: cuts[i], to: cuts[i + 1], type });
  }
  return zones;
}

/** Paints everything that runs along the roads. */
export class LinePainter {
  private readonly layout: Layout;
  private readonly painter: Painter;
  private readonly phases: Map<number, Phase>;

  constructor(layout: Layout, painter: Painter) {
    this.layout = layout;
    this.painter = painter;
    this.phases = dashPhases(layout.input.roads, layout.input.junctions);
    for (const road of layout.input.roads) {
      const phase = this.phases.get(road.id);
      const [dash, gap] = painter.spec.dashes[road.spec.profile].lane;
      const period = (dash + gap) * M;
      if (phase && road.closed) phase.scale = road.path.length / (Math.max(Math.round(road.path.length / period), 1) * period);
    }
  }

  paintRoad(road: Road): void {
    const { section, spec: kind } = road;
    const twoWay = !road.oneway && !(kind.shared ?? false);
    if (twoWay && section.medianHalf === 0 && kind.centre !== 'none') this.changing(road, 'centre', 0, 0);
    if (kind.laneLines) {
      for (const { direction, offset, bus } of section.laneLines) {
        if (bus) this.busLine(road, offset, direction);
        else this.changing(road, 'lane', offset, direction);
      }
    }
    if (kind.edgeLines) this.edges(road);
    for (const { side, inner } of section.cycle) this.everywhere(road, cycleOf(side), 'cycle', 'solid', inner, true);
  }

  /** Paints one line of a given type. Also used for lines placed by hand. */
  line(road: Road, type: LineType, offset: number, from: number, to: number, wide: boolean, shifted = 0, colour: PaintColour = 'white'): void {
    const { spec } = this.painter;
    const { profile } = road.spec;
    const width = spec.lineWidthPx[profile][wide ? 'wide' : 'narrow'];
    const apart = (spec.doubleGapPx + width) / 2;
    if (type === 'double') {
      this.stroke(road, offset - apart, width, from, to, shifted, colour);
      this.stroke(road, offset + apart, width, from, to, shifted, colour);
    } else if (type === 'one_sided') {
      this.stroke(road, offset - apart, width, from, to, shifted, colour);
      this.dashed(road, 'lane', offset + apart, width, from, to, shifted, colour);
    } else if (type === 'solid') {
      this.stroke(road, offset, width, from, to, shifted, colour);
    } else this.dashed(road, type, offset, width, from, to, shifted, colour);
  }

  /** Turning traffic may use the bus lane shortly before a junction. */
  private busLine(road: Road, offset: number, direction: 1 | -1): void {
    const open = this.painter.spec.approach[road.spec.profile].warning * M;
    for (const { from, to, start, stop } of this.layout.stretches(road, 'middle')) {
      const isOpen: Range[] = [];
      if (direction > 0 && stop === 'hard') isOpen.push([to - open, to]);
      if (direction < 0 && start === 'hard') isOpen.push([from, from + open]);
      for (const zone of zonesOf({ from, to }, [[from, to]], [], isOpen)) {
        this.put(road, 'bus', zone.type === 'junction' ? 'warning' : 'solid', offset, zone.from, zone.to, true);
      }
    }
  }

  private edges(road: Road): void {
    const { section, spec: kind } = road;
    const { spec } = this.painter;
    const wide = kind.profile === 'autobahn';
    const inset = spec.edgeInsetPx + spec.lineWidthPx[kind.profile].narrow / 2;
    const outer = wide ? section.laneEdge : section.half - inset;
    for (const side of [1, -1] as const) {
      this.everywhere(road, edgeOf(side), 'edge', 'solid', side * outer, wide);
      this.openEdges(road, side, side * outer);
      if (section.medianHalf > 0) this.everywhere(road, 'median', 'edge', 'solid', side * section.laneStart, wide);
    }
  }

  private everywhere(road: Road, part: Part, role: RoadLine['role'], type: LineType, offset: number, wide: boolean): void {
    for (const { from, to } of this.layout.stretches(road, part)) this.put(road, role, type, offset, from, to, wide);
  }

  /** Short wide dashes keep the edge readable where side roads join. */
  private openEdges(road: Road, side: 1 | -1, offset: number): void {
    const [dash, gap] = this.painter.spec.openEdge;
    const width = this.painter.spec.lineWidthPx[road.spec.profile].wide;
    for (const { edges } of this.layout.passages.get(road.id) ?? []) {
      const range = edges[side];
      if (!range) continue;
      const count = Math.max(1, Math.round((range[1] - range[0]) / M / (dash + gap)));
      const period = (range[1] - range[0]) / count;
      for (let i = 0; i < count; i++) {
        const from = range[0] + (i + 0.5) * period - (dash * M) / 2;
        this.painter.band(road, from, from + dash * M, offset - width / 2, offset + width / 2, 'white', LAYER.paint, this.painter.wearAt(road, offset));
      }
    }
  }

  /** A line that changes on its way: solid before junctions and in bends, with a warning line in front. */
  private changing(road: Road, role: 'centre' | 'lane', offset: number, direction: -1 | 0 | 1): void {
    const { spec } = this.painter;
    const reach = spec.approach[road.spec.profile];
    const [solidLength, warningLength] = [reach.solid * M, reach.warning * M];
    const isDouble = role === 'centre' && road.spec.centre === 'double';
    const bends = role === 'centre' ? this.bends(road) : [];
    const passages = (this.layout.passages.get(road.id) ?? []).filter(({ open }) => open.size > 0).map(({ from, to }): Range => [from, to]);
    const openings = road.flares.filter(({ opening }) => opening > 0).map(({ s, away, end }): Range => (away > 0 ? [s, s + end] : [s - end, s]));
    for (const full of this.layout.stretches(road, 'middle')) {
      const stretch = this.beforeTaper(road, direction, offset, full);
      const { from, to } = stretch;
      if (to - from < SHORTEST_STRETCH) continue;
      const solid: Range[] = role === 'centre' ? [...bends, ...openings] : [];
      const warning: Range[] = solid.map(([a, b]) => [a - warningLength, b + warningLength]);
      const before = (end: Stretch['stop'], at: number, back: 1 | -1): void => {
        if (end === 'none') return;
        const range = (length: number): Range => (back < 0 ? [at - length, at] : [at, at + length]);
        if (end === 'hard') solid.push(range(solidLength));
        warning.push(range(end === 'hard' ? solidLength + warningLength : warningLength));
      };
      if (direction >= 0) before(stretch.stop, to, -1);
      if (direction <= 0) before(stretch.start, from, 1);
      for (const zone of zonesOf(stretch, solid, warning, passages)) {
        const type = isDouble && zone.type !== 'junction' ? 'double' : zone.type;
        const last = this.painter.lines.at(-1);
        this.put(road, role, type, offset, zone.from, zone.to, false, isDouble && last?.type === 'double' && last.to === zone.from && last.road === road.id);
      }
    }
  }

  /** The line beside a lane that ends stops where the taper begins. */
  private beforeTaper(road: Road, direction: -1 | 0 | 1, offset: number, stretch: Stretch): Stretch {
    const end = this.layout.laneEnds.find((e) => e.road === road && e.direction === direction && Math.abs(offset) >= e.edge - 1);
    if (!end || end.taper <= stretch.from || end.taper >= stretch.to) return stretch;
    return direction === 1 ? { ...stretch, to: end.taper, stop: 'none' } : { ...stretch, from: end.taper, start: 'none' };
  }

  private bends(road: Road): Range[] {
    const { bend } = this.painter.spec;
    const blind = road.tags.includes('blind_bend');
    const { radius, margin } = bend[road.spec.profile];
    if (radius === 0) return [];
    const found = road.path.bends(radius * M * (blind ? 4 : 1), (bend.minTurnDegrees * Math.PI) / 180);
    if (blind && found.length === 0) return [[0, road.path.length]];
    return found.map(({ from, to }) => [from - margin * M, to + margin * M]);
  }

  /** `goesOn` lengthens the line before instead of starting a new one in the list for traffic. */
  private put(
    road: Road, role: RoadLine['role'], type: LineType, offset: number, from: number, to: number, wide: boolean, goesOn = false,
  ): void {
    const { lines } = this.painter;
    if (goesOn) lines[lines.length - 1].to = to;
    else lines.push({ road: road.id, role, type, offset, from, to });
    if (!road.tags.includes('construction')) {
      this.line(road, type, offset, from, to, wide);
      return;
    }
    // The old lines were removed and left dark traces; yellow ones beside them count now.
    this.line(road, type, offset, from, to, wide, 0, 'ghost');
    this.line(road, type, offset, from, to, wide, this.painter.spec.construction.shift * M, 'yellow');
  }

  private dashed(
    road: Road, type: DashType, offset: number, width: number, from: number, to: number,
    shifted: number, colour: PaintColour,
  ): void {
    const phase = this.phases.get(road.id) ?? { origin: 0, sign: 1, scale: 1 };
    const [dash, gap] = this.painter.spec.dashes[road.spec.profile][type];
    const period = (dash + gap) * M * phase.scale;
    for (const [a, b] of dashesBetween(from, to, dash * M, period, phase)) this.stroke(road, offset, width, a, b, shifted, colour);
  }

  private stroke(road: Road, offset: number, width: number, from: number, to: number, shifted: number, colour: PaintColour): void {
    const layer = colour === 'yellow' ? LAYER.temporary : LAYER.paint;
    const wear = colour === 'yellow' ? 0 : this.painter.wearAt(road, offset);
    if (shifted === 0) {
      this.painter.band(road, from, to, offset - width / 2, offset + width / 2, colour, layer, wear);
      return;
    }
    // Shifted lines leave the old position gently at both ends of the works.
    const ease = this.painter.spec.construction.ease * M;
    const line: Point[] = [];
    const pieces = Math.max(1, Math.ceil((to - from) / M));
    for (let i = 0; i <= pieces; i++) {
      const s = from + ((to - from) * i) / pieces;
      const share = smoothstep(0, 1, clamp(Math.min(s, road.path.length - s) / ease, 0, 1));
      line.push(road.path.beside(s, offset + shiftAt(road, s, offset) + shifted * share));
    }
    this.painter.stroke(line, width, colour, layer, wear);
  }
}
