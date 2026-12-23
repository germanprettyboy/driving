import { cutAway, spanOf, type Bridge } from '../map/bridges.ts';
import { boundsOf } from '../map/junctions.ts';
import type { Bays } from '../map/types.ts';
import { createPolygon } from '../physics/polygon.ts';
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
export function planMarkings(layout: Layout, bays: readonly Bays[], bridges: readonly Bridge[] = []): MarkingPlan {
  const painter = new Painter(layout.spec);
  const lines = new LinePainter(layout, painter);
  const crossroads = new CrossroadsPainter(layout, painter);
  for (const road of layout.input.roads) {
    if (!road.markings) continue;
    painter.road = road.id;
    paintDecor(road, layout, painter);
    lines.paintRoad(road);
    crossroads.paintCycleSymbols(road);
  }
  painter.road = undefined;
  crossroads.paint();
  new RoadsidePainter(layout, painter, lines).paint(bays);
  for (const bridge of bridges) painter.paints = coverBelow(painter.paints, bridge);
  return { paints: painter.paints.sort((a, b) => a.layer - b.layer), lines: painter.lines, stops: painter.stops };
}

/** Takes away what is painted below a bridge. */
function coverBelow(paints: readonly Paint[], bridge: Bridge): Paint[] {
  const holes = spanOf(bridge).map((quad) => createPolygon(quad));
  const area = boundsOf(spanOf(bridge).flat());
  return paints.flatMap((paint) => {
    if (paint.road === bridge.over.id || paint.points.every(({ x }) => x < area.minX) || paint.points.every(({ x }) => x > area.maxX)
      || paint.points.every(({ y }) => y < area.minY) || paint.points.every(({ y }) => y > area.maxY)) return [paint];
    let pieces = [paint.points];
    for (const hole of holes) pieces = pieces.flatMap((points) => cutAway(points, hole));
    return pieces.map((points) => ({ ...paint, points }));
  });
}
