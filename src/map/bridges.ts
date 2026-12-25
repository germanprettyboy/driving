import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { createPolygon, type Point, type Polygon } from '../physics/polygon.ts';
import { crossSegments } from './shape.ts';
import type { Junction, Road } from './types.ts';

/** One road leading over another. Only the span between the abutments has a level below it. */
export interface Bridge {
  over: Road;
  under: Road;
  /** Where the lines cross. */
  x: number;
  y: number;
  /** Range of the span along the road above. */
  from: number;
  to: number;
  /** Half the width of the deck, parapets included. */
  half: number;
}

/** Free room beside the carriageway below, and the thickness of the walls that carry the deck. */
const BESIDE = 1.2 * M;
export const ABUTMENT = 1.4 * M;
/** Parapets stand on the deck and for so far beside the road on both ends. */
export const PARAPET = 12;
export const APPROACH = 12 * M;
/** The bank rises over this length. */
export const BANK = 32 * M;
/** Ends of roads closer than this to a crossing make it a junction. */
const END = 25;

/** Whether two roads that cross do so on two levels: `bridge` leads over every Autobahn, and an Autobahn with it over everything. */
export function isBridge(a: Road, b: Road): boolean {
  const flies = (one: Road, other: Road): boolean => one.bridge && (one.spec.profile === 'autobahn' || other.spec.profile === 'autobahn');
  return flies(a, b) || flies(b, a);
}

function nearEnd(road: Road, { x, y }: Point): boolean {
  if (road.closed) return false;
  return [road.points[0], road.points[road.points.length - 1]].some((end) => Math.hypot(end.x - x, end.y - y) < END);
}

/** Takes the crossings on two levels out of a list of junctions. */
export function findBridges<T extends Omit<Junction, 'arms'>>(found: readonly T[], roads: ReadonlyMap<number, Road>, problems: string[]): { junctions: T[]; bridges: Bridge[] } {
  const bridges: Bridge[] = [];
  const junctions = found.filter((junction) => {
    if (junction.roads.length !== 2) return true;
    const [a, b] = junction.roads.map((id) => roads.get(id) as Road);
    if (!isBridge(a, b) || nearEnd(a, junction) || nearEnd(b, junction)) return true;
    const over = a.bridge && (!b.bridge || a.spec.profile !== 'autobahn') ? a : b;
    const bridge = layBridge(over, over === a ? b : a, junction);
    if (bridge) bridges.push(bridge);
    else problems.push(`Road ${over.id} crosses road ${(over === a ? b : a).id} at too flat an angle for a bridge`);
    return false;
  });
  for (const { over, from, to } of bridges) {
    for (const { roads: ids, x, y } of junctions) {
      if (!ids.includes(over.id)) continue;
      const { s } = over.path.project(x, y);
      if (s > from - APPROACH - over.section.half && s < to + APPROACH + over.section.half) {
        problems.push(`Road ${over.id} meets another road on its bridge near ${Math.round(x)},${Math.round(y)}`);
      }
    }
    if (from < APPROACH || to > over.path.length - APPROACH) problems.push(`Road ${over.id} ends on its bridge`);
  }
  return { junctions, bridges };
}

function layBridge(over: Road, under: Road, { x, y }: Point): Bridge | null {
  const s = over.path.project(x, y).s;
  const half = over.section.half + over.pavement + PARAPET;
  const [a, b] = [over.path.at(s), under.path.at(under.path.project(x, y).s)];
  const sine = Math.abs(a.dx * b.dy - a.dy * b.dx);
  if (sine < 0.45) return null;
  const cosine = Math.sqrt(1 - sine * sine);
  const reach = (under.section.half + under.pavement + BESIDE + half * cosine) / sine + ABUTMENT;
  return { over, under, x, y, from: s - reach, to: s + reach, half };
}

/** The span as quads. */
export function spanOf({ over, from, to, half }: Bridge, extra = 0): Point[][] {
  return over.path.strip(from, to, -half - extra, half + extra);
}

/** Walls of a bridge: `level` 1 stops only what is on the deck, -1 only what is below. */
export function bridgeWalls({ over, from, to, half }: Bridge): Polygon[] {
  const walls: Polygon[] = [];
  const add = (quads: Point[][], level: 1 | -1 | null): void => {
    for (const quad of quads) walls.push(level === null ? createPolygon(quad) : { ...createPolygon(quad), level });
  };
  for (const side of [1, -1]) {
    const [inner, outer] = [side * (half - PARAPET), side * half].sort((a, b) => a - b);
    add(over.path.strip(from, to, inner, outer), 1);
    add(over.path.strip(from - APPROACH, from, inner, outer), null);
    add(over.path.strip(to, to + APPROACH, inner, outer), null);
  }
  add(over.path.strip(from, from + ABUTMENT, -half, half), -1);
  add(over.path.strip(to - ABUTMENT, to, -half, half), -1);
  return walls;
}

/** Cuts a line into the parts outside and inside of spans. */
export function splitLine(points: readonly Point[], bridges: readonly Bridge[]): { points: Point[]; inside: Bridge | undefined }[] {
  const spans = bridges.map((bridge) => ({ bridge, quads: spanOf(bridge) }));
  const quads = spans.flatMap((span) => span.quads);
  const holds = (quad: Point[], { x, y }: Point): boolean => {
    const { xs, ys, nxs, nys } = createPolygon(quad);
    return xs.every((px, i) => (x - px) * nxs[i] + (y - ys[i]) * nys[i] <= 0.01);
  };
  const pieces: { points: Point[]; inside: Bridge | undefined }[] = [];
  const add = (a: Point, b: Point): void => {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.1) return;
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const inside = spans.find((span) => span.quads.some((quad) => holds(quad, middle)))?.bridge;
    const last = pieces.at(-1);
    if (last && last.inside === inside) last.points.push(b);
    else pieces.push({ points: [a, b], inside });
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const away = (p: Point): number => Math.hypot(p.x - a.x, p.y - a.y);
    const cuts = quads.flatMap((quad) => quad.map((p, k) => crossSegments(a, b, p, quad[(k + 1) % quad.length], 0)))
      .filter((p): p is Point => p !== null).sort((p, q) => away(p) - away(q));
    let from = a;
    for (const cut of [...cuts, b]) {
      add(from, cut);
      from = cut;
    }
  }
  return pieces;
}

/** What is left of a convex shape without a convex hole. */
export function cutAway(points: readonly Point[], hole: Polygon): Point[][] {
  const { xs, ys, nxs, nys } = hole;
  const left: Point[][] = [];
  let rest = [...points];
  for (let i = 0; i < xs.length && rest.length > 2; i++) {
    const beyond = ({ x, y }: Point): number => (x - xs[i]) * nxs[i] + (y - ys[i]) * nys[i];
    const outside = clip(rest, beyond);
    if (outside.length > 2) left.push(outside);
    rest = clip(rest, (p) => -beyond(p));
  }
  // Nothing of it lies in the hole.
  return rest.length > 2 ? left : [[...points]];
}

/** The part of a convex shape where `value` is not negative. */
function clip(points: readonly Point[], value: (p: Point) => number): Point[] {
  const kept: Point[] = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const [va, vb] = [value(a), value(b)];
    if (va >= 0) kept.push(a);
    if (va >= 0 !== vb >= 0) {
      const t = va / (va - vb);
      kept.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  });
  return kept;
}
