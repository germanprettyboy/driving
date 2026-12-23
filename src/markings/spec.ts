import type { MarkingProfile } from '../map/types.ts';

/** Patterns of dash and gap. `junction` replaces the ordinary lane line inside junctions. */
export type DashType = 'lane' | 'warning' | 'block' | 'junction';
export type LineType = DashType | 'solid' | 'double' | 'one_sided';
export type PaintColour = 'white' | 'yellow' | 'ghost' | 'cycle' | 'rail' | 'patch' | 'crack' | 'cover';

type PerProfile<T> = Record<MarkingProfile, T>;

/** Contents of data/markings.json. Lengths in metres unless the name ends in Px. */
export interface MarkingSpec {
  colours: Record<PaintColour, string>;
  lineWidthPx: PerProfile<{ narrow: number; wide: number }>;
  /** Length of dash and gap. */
  dashes: PerProfile<Record<DashType, readonly number[]>>;
  /** Edge line of a road with right of way where a side road joins. */
  openEdge: readonly number[];
  doubleGapPx: number;
  edgeInsetPx: number;
  /** How far solid and warning lines reach back from a junction. */
  approach: PerProfile<{ solid: number; warning: number }>;
  /** Bends tighter than `radius` get a solid centre line, `margin` further on both sides. */
  bend: PerProfile<{ radius: number; margin: number }> & { minTurnDegrees: number };
  stopLine: { thickness: number; beforeCrossing: number; beforeJunction: number };
  giveWay: { dash: number; gap: number; thickness: number };
  zebra: { bar: number; gap: number; depth: number };
  /** `intoCorner`: how far it reaches into the rounded corner, as a share of the radius. */
  dashedCrossing: { dash: number; gap: number; depth: number; fromJunction: number; intoCorner: number };
  sharkTeeth: { width: number; height: number; gap: number };
  /** Lanes for turning left. `medianLeft` is what has to remain of a median beside them. */
  turnLane: { width: number; storage: number; taper: number; shortest: number; medianLeft: number };
  ramp: { block: number; taper: number; noseWidth: number };
  laneEnd: { taper: number; arrowSpacing: number; arrows: number };
  /** Lengths by profile. The last arrow points at the stop line from `beforeLine` away. */
  arrows: PerProfile<number> & { beforeLine: number; spacing: number };
  /** Size of one block of a letter; letters are seven blocks high. */
  letters: { height: number; width: number; narrow: number; digit: number };
  speedNumber: { after: number; highest: number };
  busWord: { after: number };
  cycle: { lane: number; symbolEvery: number; symbolAfter: number; crossingDash: readonly number[] };
  parking: { lane: number; bay: number; clearOfJunction: number; parkBay: number };
  tram: { gauge: number; reserved: number };
  zigzag: { width: number; period: number };
  roadside: { length: number; width: number };
  /** Small areas use `tightGap`, because fewer than three stripes do not read as closed. */
  hatch: { stripe: number; gap: number; tightGap: number };
  construction: { shift: number; ease: number };
  /** Share of paint worn off. */
  wear: { crisp: number; light: number; heavy: number; inTracks: number; wheelTracks: readonly number[] };
  /** Average distance between repairs, cracks, manholes and gutter drains; 0 for none. */
  decor: PerProfile<{ patchEvery: number; crackEvery: number; coverEvery: number; drainEvery: number }>;
}

/** Names allowed in the `markings` layer of a map, by the shape they need. */
export const MARKING_KINDS = {
  junction: ['signals', 'stop', 'give_way', 'right_before_left'],
  symbol: [
    'arrow_straight', 'arrow_left', 'arrow_right', 'arrow_straight_left', 'arrow_straight_right',
    'arrow_merge_left', 'arrow_merge_right', 'speed', 'bus', 'taxi', 'cycle', 'wheelchair',
  ],
  roadside: ['bus_stop', 'taxi_rank', 'no_parking'],
  crossing: ['zebra', 'dashed_crossing'],
  line: ['line_lane', 'line_warning', 'line_block', 'line_solid', 'line_double', 'line_one_sided'],
  area: ['hatched', 'car_park'],
} as const;

export const ALL_MARKING_KINDS: readonly string[] = Object.values(MARKING_KINDS).flat();

export function isKind(group: keyof typeof MARKING_KINDS, kind: string): boolean {
  return (MARKING_KINDS[group] as readonly string[]).includes(kind);
}
