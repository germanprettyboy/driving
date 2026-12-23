import type { RoadTag } from './types.ts';

export interface Lane {
  /** 1 drives along the line, -1 against it. */
  direction: 1 | -1;
  /** Middle of the lane, positive to the right of the line. */
  offset: number;
  width: number;
  use: 'car' | 'bus';
}

export interface Strip {
  side: 1 | -1;
  /** Edge towards the middle of the road, then the outer edge. Both carry the sign of the side. */
  inner: number;
  outer: number;
}

/** What lies where across a road. */
export interface CrossSection {
  /** Half the width between the kerbs, without parking bays. */
  half: number;
  /** Depth of the parking bays beyond the kerb line, 0 for none. */
  bay: number;
  /** Half the width of the strip that separates the directions. */
  medianHalf: number;
  /** Outer end of the lanes, on both sides. */
  laneEdge: number;
  /** Inner end of the lanes; 0 without a median, negative `laneEdge` on one-way roads. */
  laneStart: number;
  /** From the middle outwards, forward lanes first. */
  lanes: Lane[];
  /** Borders between lanes of one direction. */
  laneLines: { direction: 1 | -1; offset: number; bus: boolean }[];
  cycle: Strip[];
  /** Middle of each track. */
  tracks: number[];
}

export interface SectionInput {
  lanes: number;
  laneWidth: number;
  oneway: boolean;
  shared: boolean;
  margin: number;
  shoulder: number;
  median: number;
  tags: readonly RoadTag[];
  cycleWidth: number;
  parkingWidth: number;
  /** Width of a tram bed of its own, used with the tag `tram_separate`. */
  tramBed: number;
}

export function crossSection(input: SectionInput): CrossSection {
  const { laneWidth, oneway, shared, tags } = input;
  const single = oneway || shared;
  const medianHalf = single ? 0 : Math.max(input.median, tags.includes('tram_separate') ? input.tramBed : 0) / 2;
  const carriage = input.lanes * laneWidth;
  const laneStart = single ? -carriage / 2 : medianHalf + input.margin;
  const laneEdge = laneStart + carriage;
  const lanes: Lane[] = [];
  const laneLines: CrossSection['laneLines'] = [];
  for (const direction of single ? ([1] as const) : ([1, -1] as const)) {
    for (let i = 0; i < input.lanes; i++) {
      const bus = tags.includes('bus_lane') && input.lanes > 1 && i === input.lanes - 1;
      lanes.push({
        direction, offset: direction * (laneStart + (i + 0.5) * laneWidth), width: laneWidth, use: bus ? 'bus' : 'car',
      });
      if (i > 0) laneLines.push({ direction, offset: direction * (laneStart + i * laneWidth), bus });
    }
  }
  let edge = laneEdge + (oneway ? input.margin : input.shoulder);
  const cycle: Strip[] = [];
  if (tags.includes('cycle_lane')) {
    const inner = edge;
    edge += input.cycleWidth;
    cycle.push({ side: 1, inner, outer: edge }, { side: -1, inner: -inner, outer: -edge });
  }
  let tracks: number[] = [];
  if (tags.includes('tram_separate')) tracks = [input.tramBed / 4, -input.tramBed / 4];
  else if (tags.includes('tram')) tracks = single ? [0] : [laneStart + laneWidth / 2, -laneStart - laneWidth / 2];
  const bay = tags.includes('parking') ? input.parkingWidth : 0;
  return { half: edge, bay, medianHalf, laneEdge, laneStart, lanes, laneLines, cycle, tracks };
}
