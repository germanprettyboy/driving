import { COVERINGS, DECKS, PAINT, type CoveringName, type DeckName } from './materials.ts';
import { BLOCK, type Box, type Plan } from './plan.ts';

/** One line of a description together with the drawing it describes. */
export interface Step {
  text: string;
  paint(plan: Plan): void;
  /** Space taken by things that must not touch each other. */
  things: Box[];
}

export type Spot = readonly [x: number, y: number];

export interface Wing {
  /** Direction of the ridge, or a hip roof whose ridge follows the longer side. */
  shape: 'ridge_x' | 'ridge_y' | 'hip';
  box: Box;
  /** The slopes end this far from the edge in a flat top. */
  flatFrom?: number;
}

type Face = 'up' | 'left' | 'down' | 'right' | 'flat';
/** Highlight, surface and joint of each slope, as places in the ramp of a covering. */
const TONES: Record<Face, readonly [number, number, number]> = {
  up: [0, 1, 3], left: [1, 2, 4], down: [2, 3, 5], right: [3, 4, 5], flat: [1, 2, 4],
};
const SHADOW = 4;

const box = ([x, y, width, height]: Box): string => `x ${x} y ${y} w ${width} h ${height}`;
const spots = (list: readonly Spot[]): string => list.map(([x, y]) => `(${x},${y})`).join(' ');

/** Colour of the shadow that things cast on a roof. */
export function shadeOf(ground: CoveringName | DeckName): string {
  return ground in DECKS ? DECKS[ground as DeckName].shade : COVERINGS[ground as CoveringName].ramp[5];
}

/** Where a slope of tiles, slates or metal sheet shows a highlight, its surface or a joint. */
function texture(kind: 'tiles' | 'slates' | 'seams', along: number, down: number): 0 | 1 | 2 {
  if (kind === 'seams') return along % 24 < 2 ? 0 : along % 24 < 4 ? 2 : 1;
  if (down % 12 >= 10) return 2;
  if (kind === 'tiles') return along % 10 < 2 ? 0 : along % 10 >= 8 ? 2 : 1;
  return (along + (Math.floor(down / 12) % 2) * 12) % 24 < 2 ? 2 : 1;
}

function ridgeOf({ shape, box: [x, y, width, height] }: Wing): string {
  const flat = shape === 'ridge_x' || (shape === 'hip' && width >= height);
  const inset = shape === 'hip' ? Math.min(width, height) / 2 : 0;
  const [from, to] = flat
    ? [[x + inset, y + height / 2], [x + width - inset, y + height / 2]]
    : [[x + width / 2, y + inset], [x + width / 2, y + height - inset]];
  return from[0] === to[0] && from[1] === to[1] ? `all four hips meet in (${from})` : `ridge from (${from}) to (${to})`;
}

/** Pitched roof of one or more wings. Where wings cross, the higher one covers the lower one, which gives straight valleys. */
export function pitched(covering: CoveringName, ...wings: Wing[]): Step {
  const { ramp, kind } = COVERINGS[covering];
  const describe = (wing: Wing): string => {
    const name = wing.shape === 'hip' ? 'hip roof' : 'gable roof';
    if (wing.flatFrom) return `${name} ${box(wing.box)}, slopes ${wing.flatFrom} px wide on all sides, then a flat plain top`;
    return `${name} ${box(wing.box)}, ${ridgeOf(wing)}`;
  };
  return {
    text: `ROOF ${covering}: ${wings.map(describe).join('; ')}.${wings.length > 1 ? ' The wings join into one roof with 45 degree valleys.' : ''}`,
    things: [],
    paint(plan) {
      wings.forEach((wing) => plan.check(wing.box, 'wing'));
      const surface = (col: number, row: number): { face: Face; height: number } | null => {
        const [px, py] = [col * BLOCK + 1, row * BLOCK + 1];
        let best: { face: Face; height: number } | null = null;
        for (const { shape, box: [x, y, width, height], flatFrom = Infinity } of wings) {
          const sides: [Face, number][] = [['up', py - y], ['down', y + height - py], ['left', px - x], ['right', x + width - px]];
          if (sides.some(([, distance]) => distance < 0)) continue;
          const used = sides.filter(([face]) => shape === 'hip' || (shape === 'ridge_x') === (face === 'up' || face === 'down'));
          const [face, distance] = used.reduce((a, b) => (b[1] < a[1] ? b : a));
          const here = distance > flatFrom ? { face: 'flat' as const, height: flatFrom } : { face, height: distance };
          // Equal heights: the later wing wins, otherwise its slope would show a stray hip line.
          if (!best || here.height >= best.height) best = here;
        }
        return best;
      };
      const grid = Array.from({ length: plan.rows }, (_, row) => Array.from({ length: plan.cols }, (_, col) => surface(col, row)));
      const at = (col: number, row: number): { face: Face; height: number } | null => grid[row]?.[col] ?? null;
      const over: [number, number, string][] = [];
      grid.forEach((line, row) => line.forEach((here, col) => {
        if (!here) return;
        const { face } = here;
        const [px, py] = [col * BLOCK, row * BLOCK];
        const sideways = face === 'left' || face === 'right';
        const down = Math.floor(here.height / BLOCK) * BLOCK;
        const tone = face === 'flat' ? 1 : texture(kind, sideways ? py : px, down);
        plan.set(col, row, ramp[TONES[face][tone]]);
        for (const [dc, dr] of [[1, 0], [0, 1]]) {
          const next = at(col + dc, row + dr);
          if (!next || next.face === face) continue;
          const [before, after] = [at(col - 2 * dc, row - 2 * dr) ?? here, at(col + 3 * dc, row + 3 * dr) ?? next];
          const ridge = before.height + after.height <= here.height + next.height;
          for (const step of [0, 1]) over.push([col + dc * step, row + dr * step, ramp[ridge ? 0 : 5]]);
          if (ridge) over.unshift([col + dc * 2, row + dr * 2, ramp[5]]);
        }
      }));
      for (const [col, row, colour] of over) if (at(col, row)) plan.set(col, row, colour);
      grid.forEach((line, row) => line.forEach((here, col) => {
        if (here && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => !at(col + dc, row + dr))) plan.set(col, row, ramp[6]);
      }));
    },
  };
}

/** Flat roof with a raised edge. Several boxes join into one shape. */
export function flat(deck: DeckName, boxes: readonly Box[], parapet = 8): Step {
  const { field, parapet: top, light, shade, outline } = DECKS[deck];
  return {
    text: `FLAT ROOF ${deck}: ${boxes.map(box).join(' + ')}${boxes.length > 1 ? ', joined into one shape' : ''}, parapet ${parapet} px.`,
    things: [],
    paint(plan) {
      boxes.forEach((part) => plan.check(part, 'flat roof'));
      const inside = (col: number, row: number): boolean =>
        boxes.some(([x, y, width, height]) => col * BLOCK >= x && row * BLOCK >= y && col * BLOCK < x + width && row * BLOCK < y + height);
      const depths = parapet / BLOCK + 2;
      const grid = Array.from({ length: plan.rows }, (_, row) => Array.from({ length: plan.cols }, (_, col) => (inside(col, row) ? depths : -1)));
      // Rings from the edge inwards, corners included.
      for (let d = 0; d < depths; d++) {
        const outer = (col: number, row: number): boolean => (grid[row]?.[col] ?? -1) < d;
        for (let row = 0; row < plan.rows; row++) {
          for (let col = 0; col < plan.cols; col++) {
            if (grid[row][col] < depths) continue;
            if ([-1, 0, 1].some((dr) => outer(col - 1, row + dr) || outer(col, row + dr) || outer(col + 1, row + dr))) grid[row][col] = d;
          }
        }
      }
      const isField = (col: number, row: number): boolean => grid[row]?.[col] === depths;
      grid.forEach((line, row) => line.forEach((d, col) => {
        if (d < 0) return;
        const lit = d === 1 && (!inside(col - 2, row) || !inside(col, row - 2));
        const shadowed = [1, 2, 3, 4].some((n) => !isField(col, row - n)) || [1, 2].some((n) => !isField(col - n, row));
        plan.set(col, row, d === 0 || d === depths - 1 ? outline : d < depths ? (lit ? light : top) : shadowed ? shade : field);
      }));
    },
  };
}


/** Things of one kind at several places, with their shadows. */
function placed(name: string, note: string, width: number, height: number, at: readonly Spot[], shade: string | null,
  draw: (plan: Plan, spot: Spot) => void): Step {
  const count = at.length === 1 ? `1 ${name}` : `${at.length} identical ${name}`;
  return {
    text: `${count}, ${width} x ${height} px each, top left corner at ${spots(at)}.${note ? ` ${note}` : ''}`,
    things: at.map(([x, y]) => [x, y, width, height]),
    paint(plan) {
      for (const spot of at) {
        const [x, y] = spot;
        plan.check([x, y, width, height], name);
        if (shade) plan.fill([x + SHADOW, y + SHADOW, width, height], shade);
        draw(plan, spot);
      }
    },
  };
}

function round(name: string, note: string, diameter: number, centres: readonly Spot[], shade: string | null,
  pick: (distance: number, dx: number, dy: number) => string): Step {
  const count = centres.length === 1 ? `1 ${name}` : `${centres.length} identical ${name}`;
  const radius = diameter / 2;
  return {
    text: `${count}, circle of ${diameter} px diameter, centre at ${spots(centres)}.${note ? ` ${note}` : ''}`,
    things: centres.map(([x, y]) => [x - radius, y - radius, diameter, diameter]),
    paint(plan) {
      for (const [x, y] of centres) {
        plan.check([x - radius, y - radius, diameter, diameter], name);
        if (shade) plan.disc(x + SHADOW, y + SHADOW, diameter, shade);
        plan.disc(x, y, diameter, pick);
      }
    },
  };
}

const edged = (light: string, body: string) => (u: number, v: number): string =>
  u < BLOCK || v < BLOCK ? light : body;

export function chimney(shade: string, ...at: Spot[]): Step {
  return placed('CHIMNEY', '', 20, 20, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, 20, 20], PAINT.brickOutline, edged(PAINT.brickLight, PAINT.brick));
    plan.fill([x + 6, y + 6, 8, 8], PAINT.hole);
  });
}

export function aircon(shade: string, ...at: Spot[]): Step {
  return placed('AIRCON', '', 32, 32, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, 32, 32], PAINT.outline, edged(PAINT.metalLight, PAINT.metal));
    plan.disc(x + 16, y + 16, 20, (distance) => (distance > 3 ? PAINT.metalDark : PAINT.outline));
  });
}

export function hut(shade: string, width: number, height: number, ...at: Spot[]): Step {
  return placed('HUT', '', width, height, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, width, height], PAINT.outline, PAINT.metalLight);
    plan.fill([x + 6, y + 6, width - 12, height - 12], PAINT.metal);
  });
}

export function roofWindow(shade: string, ...at: Spot[]): Step {
  return placed('ROOF WINDOW', '', 28, 40, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, 28, 40], PAINT.outline, PAINT.metal);
    plan.fill([x + 4, y + 4, 20, 32], edged(PAINT.glassLight, PAINT.glass));
  });
}

export function dormer(covering: CoveringName, ...at: Spot[]): Step {
  const { ramp } = COVERINGS[covering];
  return placed(`DORMER in ${covering}`, '', 40, 44, at, ramp[5], (plan, [x, y]) => {
    plan.panel([x, y, 40, 44], ramp[6], (u, v) => (v >= 34 ? PAINT.white : u < 16 ? ramp[1] : u < 20 ? ramp[0] : ramp[4]));
  });
}

/** Glass divided into panes by white bars. */
export function skylight(shade: string | null, width: number, height: number, pane: Spot, ...at: Spot[]): Step {
  return placed('SKYLIGHT', `White bars divide it into panes of ${pane[0]} x ${pane[1]} px.`, width, height, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, width, height], PAINT.outline, (u, v) => {
      const [a, b] = [(u + BLOCK) % pane[0], (v + BLOCK) % pane[1]];
      return a < BLOCK || b < BLOCK ? PAINT.white : a < 2 * BLOCK || b < 2 * BLOCK ? PAINT.glassLight : PAINT.glass;
    });
  });
}

export function dome(shade: string, size: number, ...at: Spot[]): Step {
  return placed('DOME LIGHT', '', size, size, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, size, size], PAINT.outline, PAINT.white);
    plan.fill([x + 6, y + 6, size - 12, size - 12], PAINT.glass);
    plan.fill([x + 10, y + 10, size / 2 - 10, size / 2 - 10], PAINT.glassLight);
  });
}

export function parasol(shade: string, colour: string, ...centres: Spot[]): Step {
  return round('PARASOL', `Eight sectors, white and ${colour} in turn.`, 40, centres, shade, (distance, dx, dy) => {
    if (distance > 18) return PAINT.outline;
    if (distance < 3) return PAINT.outline;
    return Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 4) % 2 === 0 ? PAINT.white : colour;
  });
}

export function tree(shade: string, diameter: number, ...centres: Spot[]): Step {
  return round('TREE', '', diameter, centres, shade, (distance, dx, dy) => {
    if (distance > diameter / 2 - 3) return PAINT.leafDark;
    return Math.hypot(dx + diameter * 0.12, dy + diameter * 0.12) < diameter * 0.24 ? PAINT.leafLight : PAINT.leaf;
  });
}

export function helipad(diameter: number, centre: Spot): Step {
  const even = (share: number): number => Math.round((diameter * share) / 4) * 4;
  const [height, width, bar] = [even(0.42), even(0.34), even(0.08)];
  const [x, y] = centre;
  const pad = round('HELIPAD', `Dark disc, yellow ring 8 px wide that starts 8 px inside the edge, white letter H ${width} px wide and ${height} px high ` +
    `with bars ${bar} px thick, centred.`, diameter, [centre], null, (distance) => {
    const inset = diameter / 2 - distance;
    return inset >= 8 && inset < 16 ? PAINT.yellow : PAINT.asphalt;
  });
  return {
    ...pad,
    paint(plan) {
      pad.paint(plan);
      plan.fill([x - width / 2, y - height / 2, bar, height], PAINT.white);
      plan.fill([x + width / 2 - bar, y - height / 2, bar, height], PAINT.white);
      plan.fill([x - width / 2, y - bar / 2, width, bar], PAINT.white);
    },
  };
}

export function redCross(size: number, arm: number, [x, y]: Spot): Step {
  return placed('RED CROSS', `Both bars ${arm} px thick, flat paint without outline or shadow.`, size, size, [[x, y]], null, (plan) => {
    plan.fill([x + (size - arm) / 2, y, arm, size], PAINT.red);
    plan.fill([x, y + (size - arm) / 2, size, arm], PAINT.red);
  });
}

export function antenna(shade: string, ...at: Spot[]): Step {
  return placed('ANTENNA BASE', '', 60, 60, at, shade, (plan, [x, y]) => {
    plan.panel([x, y, 60, 60], PAINT.outline, edged(PAINT.metalLight, PAINT.metal));
    plan.disc(x + 30, y + 30, 40, (distance) => (distance > 16 ? PAINT.outline : distance > 6 ? PAINT.metalLight : PAINT.red));
  });
}

export function stack(shade: string, ...centres: Spot[]): Step {
  return round('SMOKESTACK', '', 80, centres, shade, (distance, dx, dy) => {
    if (distance > 37) return PAINT.brickOutline;
    if (distance < 20) return PAINT.hole;
    return dx + dy < -14 ? PAINT.brickLight : PAINT.brick;
  });
}

export function tank(shade: string, diameter: number, ...centres: Spot[]): Step {
  return round('TANK', '', diameter, centres, shade, (distance, dx, dy) => {
    const inset = diameter / 2 - distance;
    if (inset < 3 || (inset > 13 && inset < 16) || Math.abs(distance - 14) < 1.5) return PAINT.outline;
    if (distance < 14) return PAINT.metalDark;
    return dx + dy < -diameter * 0.12 ? PAINT.white : PAINT.metalLight;
  });
}

export function vent(shade: string, ...centres: Spot[]): Step {
  return round('ROUND VENT', '', 40, centres, shade, (distance) =>
    distance > 17 ? PAINT.outline : distance > 9 ? PAINT.metalLight : distance > 7 ? PAINT.outline : PAINT.metalDark);
}

const AREAS = {
  DECKING: (u: number, v: number): string => (v % 12 >= 10 || (u + (Math.floor(v / 12) % 2) * 40) % 80 < 2 ? PAINT.woodDark : PAINT.wood),
  PAVING: (u: number, v: number): string => (u % 20 >= 18 || v % 20 >= 18 ? PAINT.pavingLine : PAINT.paving),
  LAWN: (u: number, v: number): string => (Math.floor(u / 24) % 2 === Math.floor(v / 24) % 2 ? PAINT.lawn : PAINT.lawnLight),
  ASPHALT: (): string => PAINT.asphalt,
} as const;

/** A level area on or beside a roof with an outline of 2 px. */
export function area(kind: keyof typeof AREAS, ...boxes: Box[]): Step {
  return {
    text: `${kind} area: ${boxes.map(box).join('; ')}.`,
    things: [],
    paint(plan) {
      for (const part of boxes) {
        plan.check(part, kind);
        plan.panel(part, PAINT.outline, AREAS[kind]);
      }
    },
  };
}

/** Plain painted rectangles, such as lines of parking bays or pipes. */
export function plain(name: string, colour: string, ...boxes: Box[]): Step {
  return {
    text: `${name}, plain ${colour}: ${boxes.map(box).join('; ')}.`,
    things: [],
    paint(plan) {
      for (const part of boxes) {
        plan.check(part, name);
        plan.fill(part, colour);
      }
    },
  };
}

/** White lines between parking bays that stand side by side. */
export function bays(count: number, [x, y]: Spot, width: number, depth: number): Step {
  const lines = Array.from({ length: count + 1 }, (_, i): Box => [x + i * width, y, 4, depth]);
  return {
    text: `${count} PARKING BAYS side by side, each ${width} x ${depth} px, the row starts at x ${x} y ${y}: ${count + 1} white lines, 4 px wide and ` +
      `${depth} px long, one every ${width} px. No cars.`,
    things: [[x, y, count * width + 4, depth]],
    paint(plan) {
      for (const line of lines) {
        plan.check(line, 'bay line');
        plan.fill(line, PAINT.white);
      }
    },
  };
}

/** Saw-tooth roof: every tooth is a metal slope that ends in upright glass. */
export function sawTeeth(count: number, [x, y, width, height]: Box, glass: number): Step {
  const { ramp } = COVERINGS.ZINC;
  const tooth = width / count;
  return {
    text: `SAW-TOOTH ROOF: ${box([x, y, width, height])}, ${count} identical teeth side by side, each ${tooth} px wide and ${height} px high. In every tooth the ` +
      `left ${tooth - glass} px are ZINC with horizontal seams, the right ${glass} px glass in panes of 40 px with white bars. Dark line of 2 px between teeth.`,
    things: [],
    paint(plan) {
      plan.check([x, y, width, height], 'saw teeth');
      plan.panel([x, y, width, height], ramp[6], (u, v) => {
        const along = (u + BLOCK) % tooth;
        if (along < BLOCK) return ramp[6];
        if (along < tooth - glass) return v % 24 < 2 ? ramp[0] : v % 24 < 4 ? ramp[3] : along < 6 ? ramp[0] : ramp[1];
        return v % 40 < 2 || along < tooth - glass + 2 ? PAINT.white : along < tooth - glass + 4 ? PAINT.glassLight : PAINT.glass;
      });
    },
  };
}
