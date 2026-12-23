import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { APPROACH, BANK, spanOf, type Bridge } from '../map/bridges.ts';
import { boundsOf } from '../map/junctions.ts';
import type { Body } from '../physics/body.ts';
import { SpatialGrid } from '../physics/grid.ts';

/** Drivers must see a bridge as their way from this far away, so what drives towards it counts as up already. */
const EARLY = BANK * 2;
/** Something this close beside a span may already reach below it. */
const NEAR = 15 * M;

/** Tells on which level things are. */
export interface Levels {
  /** Works out where a body is. `fresh` things were put there and did not drive in. */
  update(body: Body, fresh?: boolean): void;
  /** Name of the ground under the wheels of something below a bridge or in a tunnel, null where it is the ground of the map. */
  below(body: Body): string | null;
}

/**
 * Tells what is up on a bridge from what passes below. The ground of the game has no height, so the way in decides: who comes along
 * the road above is up, everybody else is below, until they have left the span.
 */
export class BridgeLevels implements Levels {
  private readonly places = new SpatialGrid<Bridge>(1280);

  constructor(bridges: readonly Bridge[]) {
    for (const bridge of bridges) {
      const { over, from, to, half } = bridge;
      const line = over.path.line(from - EARLY, to + EARLY, 0);
      const { minX, minY, maxX, maxY } = boundsOf([...line, ...spanOf(bridge).flat()]);
      this.places.insert(bridge, { minX: minX - half - NEAR, minY: minY - half - NEAR, maxX: maxX + half + NEAR, maxY: maxY + half + NEAR });
    }
  }

  /** Works out `up` and `span` of a body. `fresh` things were put there and did not drive in: on a span they lie on the deck. */
  update(body: Body, fresh = false): void {
    const { x, y } = body;
    let [up, span] = [false, false];
    this.places.query(x, y, x, y, (bridge) => {
      const { over, from, to, half } = bridge;
      const { s, offset } = over.path.project(x, y);
      if (s < from - EARLY || s > to + EARLY) return;
      const inside = s > from && s < to;
      if (Math.abs(offset) < half + 2 && (inside ? body.up || fresh : s > from - EARLY && s < to + EARLY)) up = true;
      if (s > from - APPROACH && s < to + APPROACH && Math.abs(offset) < half + NEAR) span = true;
    });
    body.up = up;
    body.span = span;
  }

  /** The ground under the wheels of something below a bridge, null everywhere else. */
  below({ x, y, up, span }: Body): string | null {
    if (up || !span) return null;
    let ground: string | null = null;
    this.places.query(x, y, x, y, ({ over, under, from, to, half }) => {
      const { s, offset } = over.path.project(x, y);
      if (s > from && s < to && Math.abs(offset) < half) ground = under.surface;
    });
    return ground;
  }
}
