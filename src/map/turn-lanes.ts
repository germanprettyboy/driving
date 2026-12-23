import { angleDelta } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { arrivingOn, layApproach, trafficLanes } from '../markings/approach.ts';
import type { MarkingSpec } from '../markings/spec.ts';
import { blockBeyond, clearDistance } from './arms.ts';
import type { Flare } from './flare.ts';
import type { Arm, Junction, Road } from './types.ts';

const RIGHT_ANGLE = Math.PI / 2;
/** Roads of this rank and above, and roads that meet them, get lanes for turning left. */
const MAIN_RANK = 3;

export type Turn = 'left' | 'straight' | 'right';

/** Which way another arm lies for somebody arriving on `from`. */
export function turnTo(from: Arm, to: Arm): Turn | 'back' {
  const turn = angleDelta(from.heading + Math.PI, to.heading);
  if (Math.abs(turn) > RIGHT_ANGLE * 1.7) return 'back';
  if (Math.abs(turn) < RIGHT_ANGLE * 0.4) return 'straight';
  return turn > 0 ? 'right' : 'left';
}

/** Where traffic arriving on an arm may go. */
export function turnsFrom(arm: Arm, junction: Junction, roads: ReadonlyMap<number, Road>): Set<Turn> {
  const turns = new Set<Turn>();
  for (const other of junction.arms) {
    if (other === arm || other.control === 'minor') continue;
    if (trafficLanes(roads.get(other.road) as Road, other.direction).length === 0) continue;
    const turn = turnTo(arm, other);
    if (turn !== 'back') turns.add(turn);
  }
  return turns;
}

/**
 * Gives approaches to large signalled junctions a lane for turning left. The arm on the other side opens
 * as well, so that lanes stay in line; where nobody can turn left there, the space is hatched. Without room
 * on both sides there is no turn lane.
 */
export function planTurnLanes(junctions: readonly Junction[], roads: ReadonlyMap<number, Road>, spec: MarkingSpec): void {
  const { width, storage, taper, shortest, medianLeft } = spec.turnLane;
  const roadOf = (arm: Arm): Road => roads.get(arm.road) as Road;
  for (const junction of junctions) {
    const arms = junction.arms.filter((arm) => arm.control === 'signals');
    if (!arms.some((arm) => roadOf(arm).spec.rank >= MAIN_RANK)) continue;
    const planned = new Map<Arm, Flare>();
    const plan = (arm: Arm, use: 'lane' | 'hatched'): void => {
      const road = roadOf(arm);
      const { section } = road;
      if (road.oneway || road.tags.some((tag) => tag === 'tram_separate' || tag === 'construction') || planned.has(arm)) return;
      const inMedian = section.medianHalf * 2 >= (width + medianLeft) * M;
      // A narrow median would have to end for the lane; better none at all.
      if (section.medianHalf > 0 && !inMedian) return;
      const { lines } = layApproach(arm, road, spec, arm.crossing);
      const { room, next } = blockBeyond(road, arm, junctions);
      // Traffic lights at the other end of the block need as much space.
      const free = (next?.control === 'signals' ? room / 2 : room - shortest * M) - (lines - arm.clear);
      const length = Math.min(storage * M, free - shortest * M);
      if (length < shortest * M) return;
      if (inMedian && use === 'hatched') return;
      planned.set(arm, {
        use: inMedian ? 'median' : use,
        s: arm.s, away: arm.direction,
        line: lines, full: lines + length, end: lines + length + Math.min(taper * M, free - length),
        opening: inMedian ? 0 : (width * M) / 2,
      });
    };
    for (const arm of arms) {
      const isBig = Math.max(...arms.filter((other) => other !== arm).map((other) => roadOf(other).spec.rank)) >= MAIN_RANK;
      const arrives = trafficLanes(roadOf(arm), arrivingOn(arm)).length > 0;
      const turns = turnsFrom(arm, junction, roads);
      if (arrives && turns.has('left') && turns.has('straight') && (isBig || roadOf(arm).spec.rank >= MAIN_RANK)) plan(arm, 'lane');
    }
    for (const [arm, { opening }] of [...planned]) {
      const opposite = arms.find((other) => other !== arm && turnTo(arm, other) === 'straight');
      if (opening === 0 || !opposite) continue;
      plan(opposite, 'hatched');
      if (!planned.has(opposite)) planned.delete(arm);
    }
    for (const [arm, flare] of planned) roadOf(arm).flares.push(flare);
    if (planned.size === 0) continue;
    // Wider roads push the edge of the junction outwards, and everything in front of it with them.
    for (const arm of junction.arms) {
      const others = junction.roads.filter((id) => id !== arm.road).map((id) => roads.get(id) as Road);
      const moved = clearDistance(roadOf(arm), arm.s, arm.direction, others) - arm.clear;
      arm.clear += moved;
      const flare = planned.get(arm);
      if (flare) for (const key of ['line', 'full', 'end'] as const) flare[key] += moved;
    }
  }
}
