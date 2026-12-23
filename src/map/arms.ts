import { angleDelta } from '../core/math.ts';
import { openingAt } from './flare.ts';
import type { Arm, Control, Junction, Road, RoadEnd } from './types.ts';

/** Ends closer than this to a junction belong to it. */
const END_SLACK = 25;
/** A junction never reaches further than this along an arm. */
const LONGEST_MOUTH = 1200;
/** Pavements narrower than this carry no crossings. */
const NARROW_PAVEMENT = 40;
/** Two arms closer to a straight line than this are one road going on, in radians. */
const STRAIGHT_ON = 0.3;

/** Distance along the arm until the whole road width has left all other roads. */
export function clearDistance(road: Road, s: number, direction: 1 | -1, others: readonly Road[]): number {
  const { path, section } = road;
  const longest = path.closed ? LONGEST_MOUTH : Math.min(direction > 0 ? path.length - s : s, LONGEST_MOUTH);
  for (let distance = 0; distance < longest; distance += 2) {
    const half = section.half + openingAt(road, s + direction * distance);
    const free = [-half, 0, half].every((offset) => {
      const { x, y } = path.beside(s + direction * distance, offset);
      return others.every((other) => {
        const place = other.path.project(x, y);
        return Math.abs(place.offset) >= other.section.half + openingAt(other, place.s) - 0.01;
      });
    });
    if (free) return distance;
  }
  return longest;
}

/** Finds the arms of a junction. Who has right of way is decided separately. */
export function findArms(junction: { x: number; y: number; roads: number[] }, roads: ReadonlyMap<number, Road>): Arm[] {
  const here = junction.roads.map((id) => roads.get(id)).filter((road) => road !== undefined);
  const arms: Arm[] = [];
  for (const road of here) {
    const others = here.filter((other) => other !== road);
    const { path } = road;
    const { s } = path.project(junction.x, junction.y);
    for (const direction of [1, -1] as const) {
      const room = path.closed ? Infinity : direction > 0 ? path.length - s : s;
      if (room < END_SLACK) continue;
      const clear = clearDistance(road, s, direction, others);
      const ahead = path.at(s + direction * Math.min(clear + 40, room));
      arms.push({
        road: road.id, s, direction, clear, control: 'none', main: false, crossing: false, corners: [],
        heading: Math.atan2(ahead.dy * direction, ahead.dx * direction),
      });
    }
  }
  return arms;
}

/** Arms that differ from a straight line by more than this do not continue each other. */
const STRAIGHT = Math.PI / 3.5;

/** The pair of arms with right of way: the best road that leads on, or a single arm where none does. */
function mainArms(arms: readonly Arm[], rank: (arm: Arm) => number): Arm[] {
  const older = [...arms].sort((a, b) => a.road - b.road);
  let main: Arm[] = [older.reduce((a, b) => (rank(b) > rank(a) ? b : a))];
  let best = -Infinity;
  for (const [i, a] of older.entries()) {
    for (const b of older.slice(i + 1)) {
      const bend = Math.abs(angleDelta(a.heading + Math.PI, b.heading));
      if (bend > STRAIGHT && a.road !== b.road) continue;
      // The weaker half decides, then the stronger one, then how well they fit together.
      const score = Math.min(rank(a), rank(b)) * 100 + Math.max(rank(a), rank(b)) * 10 + (a.road === b.road ? 5 : 0) - bend;
      if (score <= best) continue;
      best = score;
      main = [a, b];
    }
  }
  return main;
}

/** Right of way from road classes, unless the map asks for something else. */
export function assignControl(junction: Junction, roads: ReadonlyMap<number, Road>, wanted: Control | null): void {
  const { arms } = junction;
  const roadOf = (arm: Arm): Road => roads.get(arm.road) as Road;
  const rank = (arm: Arm): number => roadOf(arm).spec.rank;
  const proper = arms.filter((arm) => rank(arm) > 0);
  for (const arm of arms) if (rank(arm) === 0) arm.control = 'minor';
  if (new Set(proper.map((arm) => arm.road)).size < 2) {
    for (const arm of arms) arm.control = 'minor';
    return;
  }
  if (proper.length === 2) {
    for (const arm of proper) arm.control = 'through';
    return;
  }

  const main = mainArms(proper, rank);
  const highest = (group: readonly Arm[]): number => Math.max(...group.map(rank));
  const first = highest(main);
  const second = highest(proper.filter((arm) => !main.includes(arm)));
  const isCity = proper.every((arm) => roadOf(arm).spec.profile === 'city');
  const busy = isCity && Math.min(first, second) >= 2 && (proper.length >= 4 || Math.max(first, second) >= 3);
  const quiet = isCity && Math.max(first, second) === 1;
  const usual: Control = busy ? 'signals' : quiet ? 'none' : proper.length >= 4 && !isCity ? 'stop' : 'give_way';
  const control = wanted ?? usual;
  for (const arm of proper) {
    arm.main = main.includes(arm);
    arm.control = control === 'signals' || control === 'none' ? control : arm.main ? 'priority' : control;
    // Only traffic lights come with a marked crossing. Zebras are placed by hand, away from junctions.
    arm.crossing = control === 'signals' && roadOf(arm).pavement >= NARROW_PAVEMENT;
  }
}

/** Free length beyond an arm, and the arm at the other end if another junction follows. */
export function blockBeyond(road: Road, arm: Arm, junctions: readonly Junction[]): { room: number; next: Arm | null } {
  const { length, closed } = road.path;
  let room = closed ? length - arm.clear : (arm.direction === 1 ? length - arm.s : arm.s) - arm.clear;
  let next: Arm | null = null;
  for (const { arms } of junctions) {
    for (const other of arms) {
      if (other.road !== road.id || other.direction === arm.direction || other.control === 'minor') continue;
      let apart = (other.s - arm.s) * arm.direction;
      if (closed && apart <= 0) apart += length;
      if (apart <= 0 || apart - arm.clear - other.clear >= room) continue;
      room = apart - arm.clear - other.clear;
      next = other;
    }
  }
  return { room: Math.max(room, 0), next };
}

/** Rounds off the ends of a road. On junctions they stay within the other roads. */
export function roadEnds(road: Road, junctions: readonly Junction[], roads: ReadonlyMap<number, Road>): RoadEnd[] {
  if (road.closed) return [];
  const { points, path, pavement } = road;
  const halfNear = (other: Road, x: number, y: number): number => other.section.half + openingAt(other, other.path.project(x, y).s);
  return [points[0], points[points.length - 1]].map(({ x, y }, i) => {
    const here = junctions.find((j) => j.roads.includes(road.id) && Math.hypot(j.x - x, j.y - y) < END_SLACK);
    const end = here?.arms.find((arm) => arm.road === road.id);
    // A lone corner needs the full width; where a road goes on, its end must not stick out.
    const goesOn = here?.arms.some((arm) => arm.road !== road.id && end && Math.abs(angleDelta(end.heading + Math.PI, arm.heading)) < STRAIGHT_ON);
    const others = here && (here.arms.length > 2 || goesOn) ? here.roads.filter((id) => id !== road.id).map((id) => roads.get(id) as Road) : [];
    const half = road.section.half + openingAt(road, i === 0 ? 0 : path.length);
    return {
      x, y,
      half: Math.min(half, ...others.map((other) => halfNear(other, x, y))),
      paved: Math.min(half + pavement, ...others.map((other) => halfNear(other, x, y) + other.pavement)),
    };
  });
}
