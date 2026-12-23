import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Arm, Road } from '../map/types.ts';
import type { MarkingSpec } from './spec.ts';

interface Range {
  from: number;
  to: number;
}

/** What is painted across an arm, as distances from the middle of the junction. */
export interface Approach {
  /** Edge of the junction. */
  mouth: number;
  crossing: Range | null;
  /** Stop line or give-way line. */
  stop: Range | null;
  /** Lines along the road begin here. */
  lines: number;
}

/** Lanes of one driving direction. */
export function trafficLanes(road: Road, direction: 1 | -1): Road['section']['lanes'] {
  return road.section.lanes.filter((lane) => lane.direction === direction);
}

/** Direction along the road in which traffic arrives on an arm. */
export function arrivingOn(arm: Arm): 1 | -1 {
  return arm.direction === 1 ? -1 : 1;
}

/**
 * Lays out an arm from the junction outwards: crossing for pedestrians, 1 m of space, stop line. Who has
 * to give way waits right at the edge of the other road.
 */
export function layApproach(arm: Arm, road: Road, spec: MarkingSpec, withCrossing: boolean): Approach {
  const waits = arm.control === 'signals' || arm.control === 'stop' || arm.control === 'give_way';
  const stops = waits && trafficLanes(road, arrivingOn(arm)).length > 0;
  let reach = arm.clear;
  let crossing: Range | null = null;
  if (withCrossing) {
    const { fromJunction, intoCorner, depth } = spec.dashedCrossing;
    // People walk on in line with the pavement, so the crossing begins within the rounded corner.
    const from = reach + Math.max(fromJunction * M, road.spec.kerbRadius * intoCorner);
    crossing = { from, to: from + depth * M };
    reach = crossing.to;
  }
  let stop: Range | null = null;
  if (stops) {
    const thickness = arm.control === 'give_way' ? spec.giveWay.thickness : spec.stopLine.thickness;
    const from = reach + (crossing ? spec.stopLine.beforeCrossing : spec.stopLine.beforeJunction) * M;
    stop = { from, to: from + thickness * M };
    reach = stop.to;
  } else if (crossing) reach += spec.stopLine.beforeCrossing * M;
  return { mouth: arm.clear, crossing, stop, lines: reach };
}
