import { CATALOG } from '../project.ts';
import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { kinds, pick } from './kinds.ts';
import type { Box, Site } from './site.ts';

export interface Laying {
  /** Metres between things. */
  gap?: number;
  /** Degrees, for what is not fixed. */
  turn?: number | 'any' | 'square';
}

/** Lays out things on ground of its own, such as one place or one yard. */
export class Kit {
  readonly site: Site;
  private readonly on: readonly string[];

  constructor(site: Site, ...on: string[]) {
    this.site = site;
    this.on = on;
  }

  /** Names of props, see `kinds`. */
  private list(words: string | readonly string[]): readonly string[] {
    return typeof words === 'string' ? kinds(words) : words;
  }

  private turnOf(turn: Laying['turn'] = 0): number {
    if (turn === 'any') return Math.round(this.site.random() * 359);
    return turn === 'square' ? Math.floor(this.site.random() * 4) * 90 : turn;
  }

  put(words: string | readonly string[], x: number, y: number, { gap = 0.3, turn = 0 }: Laying = {}): boolean {
    return this.site.put(pick(this.site, this.list(words)), x, y, this.turnOf(turn), { on: this.on, gap });
  }

  /** One of each kind after the other in rows, largest first. Whatever finds no room moves on along the row. Returns what was left over. */
  shelve(words: string | readonly string[], box: Box, { gap = 1, turn = 0 }: Laying = {}, times = 1): string[] {
    const upright = typeof turn === 'number' && Math.abs(turn % 180) === 90;
    const size = (kind: string): { w: number; d: number } => {
      const { length, width, fixed } = CATALOG.props[kind];
      return upright && !fixed ? { w: width / M, d: length / M } : { w: length / M, d: width / M };
    };
    const queue = this.list(words).flatMap((kind) => Array<string>(times).fill(kind)).sort((a, b) => size(b).d - size(a).d);
    let y = box.y0;
    while (queue.length > 0 && y < box.y1) {
      let [x, deep] = [box.x0, 0];
      while (x < box.x1 && queue.length > 0) {
        const { w, d } = size(queue[0]);
        if (y + d > box.y1 || x + w > box.x1) break;
        if (this.site.put(queue[0], x + w / 2, y + d / 2, this.turnOf(turn), { on: this.on, gap: Math.min(gap, 0.2) })) {
          queue.shift();
          deep = Math.max(deep, d);
          x += w + gap;
        } else x += 1;
      }
      y += Math.max(deep + gap, 1);
    }
    return queue;
  }

  /** The same few kinds again and again until the box is full. */
  fill(words: string | readonly string[], { x0, y0, x1, y1 }: Box, stepX: number, stepY: number, { gap = 0.2, turn = 0 }: Laying = {}, share = 1): void {
    for (let y = y0 + stepY / 2; y < y1; y += stepY) {
      for (let x = x0 + stepX / 2; x < x1; x += stepX) if (this.site.random() < share) this.put(words, x, y, { gap, turn });
    }
  }

  /** Along a line, one every `step` metres. */
  row(words: string | readonly string[], x0: number, y0: number, x1: number, y1: number, step: number, laying: Laying = {}): void {
    const length = Math.hypot(x1 - x0, y1 - y0);
    for (let at = step / 2; at < length; at += step) this.put(words, x0 + ((x1 - x0) * at) / length, y0 + ((y1 - y0) * at) / length, laying);
  }

  /** Strewn about, `count` in all if there is room. */
  strew(words: string | readonly string[], { x0, y0, x1, y1 }: Box, count: number, { gap = 0.6, turn = 'any' }: Laying = {}): number {
    const list = this.list(words);
    let placed = 0;
    for (let i = 0; i < count * 8 && placed < count; i++) {
      if (this.put(list, x0 + this.site.random() * (x1 - x0), y0 + this.site.random() * (y1 - y0), { gap, turn })) placed++;
    }
    return placed;
  }

  /** Fence round a box from parts of 4 m, with openings of `open` metres in the middle of the sides named in `gates` (n, e, s, w). */
  fence(kind: string, { x0, y0, x1, y1 }: Box, gates = '', open = 10): void {
    const sides: [string, number, number, number, number, string][] = [
      ['n', x0, y0, x1, y0, kind], ['s', x0, y1, x1, y1, kind], ['w', x0, y0, x0, y1, `${kind}_v`], ['e', x1, y0, x1, y1, `${kind}_v`],
    ];
    for (const [side, ax, ay, bx, by, part] of sides) {
      const length = Math.hypot(bx - ax, by - ay);
      const straight = part.replace(/_v$/, '');
      const variant = (size: string): string => `${straight}_${size}${part.endsWith('_v') ? '_v' : ''}`;
      // Most fences also come in long and in short parts.
      const parts = variant('double') in CATALOG.props ? [{ kind: variant('double'), long: 8 }, { kind: part, long: 4 }, { kind: variant('half'), long: 2 }] : [{ kind: part, long: 4 }];
      let at = (length % parts[parts.length - 1].long) / 2;
      while (at < length - 1.9) {
        const [from, to] = [length / 2 - open / 2, length / 2 + open / 2];
        const end = gates.includes(side) && at < from ? from : length;
        const next = parts.find(({ long }) => at + long <= end + 0.05);
        if (gates.includes(side) && at < to && at + 2 > from) at = to;
        else if (!next) at = end === length ? length : to;
        else {
          const [x, y] = [ax + ((bx - ax) * (at + next.long / 2)) / length, ay + ((by - ay) * (at + next.long / 2)) / length];
          this.site.put(next.kind, x, y, 0, { on: this.on, gap: -0.3 });
          at += next.long;
        }
      }
    }
  }
}
