import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { arrivingOn, trafficLanes } from '../markings/approach.ts';
import type { Layout } from '../markings/layout.ts';
import { openingAt } from './flare.ts';
import { insidePolygon } from './shape.ts';
import type { Arm, Building, Junction, PropPlacement, Road } from './types.ts';

/** Half the width of a plate, and its distance from the kerb in towns and from the edge elsewhere. */
const PLATE = 9;
const FROM_KERB = 0.5 * M;
const FROM_EDGE = 1.5 * M;
/** Signs keep this far from lamps, trees and each other, and move back in steps to find a place. */
const APART = 28;
const STEP = 1.5 * M;
const TRIES = 6;
/** Warnings outside towns stand well before the danger. */
const WARNING_DISTANCE = 100 * M;
/** Roads up to this speed form zones, which are signed once at their start. */
const ZONE_SPEED = 30;

/** Derives the traffic signs of a map from right of way, one-way roads, zones and road tags. */
export function planSigns(layout: Layout, buildings: readonly Building[], props: readonly PropPlacement[]): PropPlacement[] {
  const signs: PropPlacement[] = [];
  const { roads, junctions } = layout.input;

  const isApart = (other: PropPlacement, x: number, y: number): boolean => Math.hypot(other.x - x, other.y - y) > APART;
  const isFree = (x: number, y: number): boolean =>
    props.every((other) => isApart(other, x, y)) && signs.every((other) => isApart(other, x, y)) &&
    !buildings.some(({ parts }) => parts.some((part) => insidePolygon(x, y, part))) &&
    roads.every((road) => {
      const { s, offset } = road.path.project(x, y);
      return Math.abs(offset) >= road.section.half + openingAt(road, s) + PLATE - 1;
    });

  /** Puts a sign beside the road for traffic in `direction`, at `s` or as close to it as `away` allows. */
  const put = (
    kind: string, road: Road, s: number, direction: 1 | -1, { away = -direction, side = direction, along = false } = {},
  ): void => {
    const distance = PLATE + (road.pavement > 0 ? FROM_KERB : FROM_EDGE);
    for (let i = 0; i < TRIES; i++) {
      const at = s + away * i * STEP;
      if (at < 0 || at > road.path.length) return;
      const { x, y } = road.path.beside(at, side * (road.section.half + openingAt(road, at) + distance));
      if (!isFree(x, y)) continue;
      const { dx, dy } = road.path.at(at);
      const heading = Math.atan2(dy * direction, dx * direction);
      signs.push({ kind: `sign_${kind}`, x, y, angle: along ? heading : heading + Math.PI / 2 });
      return;
    }
  };

  /** Where the kerb begins to curve into the junction. */
  const before = (arm: Arm, side: 1 | -1): number =>
    arm.corners.find((corner) => corner.side === side)?.s ?? arm.s + arm.direction * (layout.arms.find((a) => a.arm === arm)?.lines ?? arm.clear);

  const signJunction = ({ arms }: Junction): void => {
    const signed = arms.filter(({ control }) => control !== 'minor' && control !== 'through');
    for (const arm of signed) {
      const road = layout.road(arm.road);
      const arriving = arrivingOn(arm);
      if (trafficLanes(road, arriving).length > 0 && arm.control !== 'none') {
        // Signs at traffic lights count while the lights are off.
        const priority = road.spec.rank > 1 ? 'priority_road' : 'priority_next';
        put(arm.main ? priority : arm.control === 'stop' ? 'stop' : 'give_way', road, before(arm, arriving), arriving, { away: arm.direction });
      }
      if (!road.oneway) continue;
      if (arm.direction === 1) put('one_way', road, before(arm, 1) + 2 * M, 1, { away: 1, along: true });
      else for (const side of [1, -1] as const) put('no_entry', road, before(arm, side), -1, { away: -1, side });
    }
    for (const arm of signed) {
      const road = layout.road(arm.road);
      const others = arms.map((other) => layout.road(other.road));
      const entersZone = road.spec.rank > 0 && road.speed <= ZONE_SPEED && others.some((other) => other.speed > ZONE_SPEED);
      const start = before(arm, arm.direction) + arm.direction * 2 * M;
      if (trafficLanes(road, arm.direction).length === 0) continue;
      if (entersZone) put('zone_30', road, start, arm.direction, { away: arm.direction });
      else if (road.speed !== road.spec.speed && road.speed < 100) put(`speed_${Math.round(road.speed / 10) * 10}`, road, start, arm.direction, { away: arm.direction });
      if (road.tags.includes('construction')) put('road_works', road, start + arm.direction * 3 * M, arm.direction, { away: arm.direction });
    }
  };

  for (const junction of junctions) signJunction(junction);
  for (const road of roads) {
    if (!road.tags.includes('blind_bend')) continue;
    const bends = road.path.bends(road.spec.corner, 0.4);
    const [first, last] = [bends[0], bends.at(-1)];
    if (!first || !last) continue;
    put('bend', road, Math.max(first.from - WARNING_DISTANCE, 12 * M), 1);
    put('bend', road, Math.min(last.to + WARNING_DISTANCE, road.path.length - 12 * M), -1);
  }
  for (const { kind, road, s, depth } of layout.midway) {
    if (kind !== 'zebra') continue;
    for (const direction of [1, -1] as const) {
      if (trafficLanes(road, direction).length > 0) put('zebra', road, s - direction * (depth / 2 + M / 2), direction);
    }
  }
  return signs;
}
