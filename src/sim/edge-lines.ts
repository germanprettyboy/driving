import type { GameMap, Road } from '../map/types.ts';

/** Half the painted line plus half a tyre, in px. */
const REACH = 6;

interface EdgeLine {
  road: Road;
  offset: number;
  from: number;
  to: number;
}

/** The profiled edge lines of Autobahns, which rumble under a wheel. */
export class EdgeLines {
  private readonly lines: EdgeLine[] = [];

  constructor(map: GameMap) {
    const autobahns = new Map(map.roads.filter((road) => road.spec.profile === 'autobahn').map((road) => [road.id, road]));
    for (const { road: id, role, offset, from, to } of map.markings.lines) {
      const road = autobahns.get(id);
      if (road && role === 'edge') this.lines.push({ road, offset, from, to });
    }
  }

  touches(x: number, y: number): boolean {
    let last: Road | null = null;
    let place = { s: 0, offset: Infinity };
    for (const { road, offset, from, to } of this.lines) {
      if (road !== last) place = road.path.project(x, y);
      last = road;
      if (Math.abs(place.offset - offset) > REACH) continue;
      const lap = road.closed ? road.path.length : 0;
      if ([place.s, place.s + lap, place.s - lap].some((s) => s >= from && s <= to)) return true;
    }
    return false;
  }
}
