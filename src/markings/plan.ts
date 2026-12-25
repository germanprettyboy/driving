import type { Bays } from '../map/types.ts';
import { CrossroadsPainter } from './crossroads.ts';
import { paintDecor } from './decor.ts';
import type { Layout } from './layout.ts';
import { LinePainter } from './lines.ts';
import { Painter, type Paint, type RoadLine, type StopLine } from './paint.ts';
import { RoadsidePainter } from './roadside.ts';

/** Everything painted on the roads of a map, and what traffic has to know about it. */
export interface MarkingPlan {
  /** Sorted from the bottom layer to the top. */
  paints: Paint[];
  lines: RoadLine[];
  stops: StopLine[];
}

/** Derives all road markings from the roads. Rules and sources are in docs/roads.md. */
export function planMarkings(layout: Layout, bays: readonly Bays[]): MarkingPlan {
  const painter = new Painter(layout.spec);
  const lines = new LinePainter(layout, painter);
  const crossroads = new CrossroadsPainter(layout, painter);
  for (const road of layout.input.roads) {
    if (!road.markings) continue;
    paintDecor(road, layout, painter);
    lines.paintRoad(road);
    crossroads.paintCycleSymbols(road);
  }
  crossroads.paint();
  new RoadsidePainter(layout, painter, lines).paint(bays);
  return { paints: painter.paints.sort((a, b) => a.layer - b.layer), lines: painter.lines, stops: painter.stops };
}
