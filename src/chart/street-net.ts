import { CONTROL, Reader, type LaneEdge } from '../city/tile.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';

/** Seconds that lights, and streets with right of way before one's own, take on average. */
const LIGHTS = 7;
const WAIT = 3;
/** Seconds that it costs to turn around. */
const TURN_BACK = 18;
/** A line may be so many metres off when it is made simpler. */
const SLACK = 1.2;

/** A place in px of the world, for a car with its heading and whether it is on a bridge (1) or in a tunnel (-1). */
export interface RouteEnd extends Point {
  dx?: number;
  dy?: number;
  level?: number;
}

export interface FoundRoute {
  /** x, y, x, y, … in px of the world, from the street at the start to the one at the end. */
  line: Float32Array;
}

/** Leaves out points of a line that lie almost straight between others. */
function simpler(points: readonly Point[]): Point[] {
  const keep = new Uint8Array(points.length);
  const split = (from: number, to: number): void => {
    keep[from] = keep[to] = 1;
    let [worst, most] = [0, SLACK * M];
    const [a, b] = [points[from], points[to]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    for (let i = from + 1; i < to; i++) {
      const { x, y } = points[i];
      const off = long < 1 ? Math.hypot(x - a.x, y - a.y) : Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / long;
      if (off > most) [worst, most] = [i, off];
    }
    if (worst === 0) return;
    split(from, worst);
    split(worst, to);
  };
  split(0, points.length - 1);
  return points.filter((_, i) => keep[i] === 1);
}

/** In km/h: nobody is sent through a lane for buses who can go another way. */
const BUSWAY = 10;

/** Packs all streets of a city: their ends, speeds, waits and lines in metres. `npm run ways` writes the file, `StreetNet` reads it. */
export function packStreets(edges: readonly LaneEdge[]): Uint8Array {
  const bytes: number[] = [];
  const number = (value: number): void => {
    let rest = value < 0 ? -value * 2 - 1 : value * 2;
    while (rest >= 128) {
      bytes.push((rest % 128) + 128);
      rest = Math.floor(rest / 128);
    }
    bytes.push(rest);
  };
  const names = new Map<number, number>();
  const nameOf = (node: number): number => {
    let name = names.get(node);
    if (name === undefined) names.set(node, (name = names.size));
    return name;
  };
  const wait = (control: number): number => (control === CONTROL.signals ? 2 : control === CONTROL.giveWay || control === CONTROL.stop ? 1 : 0);
  number(edges.length);
  let [x, y] = [0, 0];
  for (const { a, b, oneway, level, speed, busway, control, points } of edges) {
    const known = names.size;
    number(known - nameOf(a));
    number(known - nameOf(b));
    number((oneway ? 1 : 0) + (level + 1) * 2 + wait(control[0]) * 6 + wait(control[1]) * 18);
    number(Math.round((busway ? Math.min(speed, BUSWAY) : speed) / 5));
    const line = simpler(points);
    number(line.length);
    for (const point of line) {
      const [px, py] = [Math.round(point.x / M), Math.round(point.y / M)];
      number(px - x);
      number(py - y);
      [x, y] = [px, py];
    }
  }
  return Uint8Array.from(bytes);
}

/** A place on a street: number of the street, metres from its beginning. */
interface Foot {
  edge: number;
  along: number;
  /** Whether a car there looks along the line of the street (1) or against it (-1). */
  heading: number;
}

/** All streets of a city as a net, to find the quickest way through it. */
export class StreetNet {
  readonly count: number;
  private readonly a: Int32Array;
  private readonly b: Int32Array;
  private readonly oneway: Uint8Array;
  private readonly level: Int8Array;
  /** Metres, and seconds along the line and against it. */
  private readonly length: Float32Array;
  private readonly there: Float32Array;
  private readonly back: Float32Array;
  /** Points of all lines in metres, and where the line of each street begins among them. */
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly from: Int32Array;
  private readonly nodeX: Float32Array;
  private readonly nodeY: Float32Array;
  /** For each node the first of its arms; an arm is twice the number of a street, plus 1 at its far end. */
  private readonly first: Int32Array;
  private readonly arms: Int32Array;
  private readonly fastest: number;

  constructor(bytes: Uint8Array) {
    const read = new Reader(bytes);
    const count = (this.count = read.number());
    const [a, b, level, oneway] = [new Int32Array(count), new Int32Array(count), new Int8Array(count), new Uint8Array(count)];
    const [length, there, back] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
    const from = new Int32Array(count + 1);
    const [xs, ys]: [number[], number[]] = [[], []];
    let [nodes, x, y, fastest] = [0, 0, 0, 1];
    for (let i = 0; i < count; i++) {
      const known = nodes;
      a[i] = known - read.number();
      b[i] = known - read.number();
      nodes = Math.max(nodes, a[i] + 1, b[i] + 1);
      const flags = read.number();
      const speed = (read.number() * 5) / 3.6;
      oneway[i] = flags % 2;
      level[i] = (Math.floor(flags / 2) % 3) - 1;
      const wait = (kind: number): number => (kind === 2 ? LIGHTS : kind === 1 ? WAIT : 0);
      from[i] = xs.length;
      let sum = 0;
      for (let left = read.number(), k = 0; k < left; k++) {
        const [dx, dy] = [read.number(), read.number()];
        x += dx;
        y += dy;
        if (k > 0) sum += Math.hypot(dx, dy);
        xs.push(x);
        ys.push(y);
      }
      length[i] = Math.max(sum, 0.5);
      fastest = Math.max(fastest, speed);
      there[i] = length[i] / speed + wait(Math.floor(flags / 18) % 3);
      back[i] = oneway[i] ? Infinity : length[i] / speed + wait(Math.floor(flags / 6) % 3);
    }
    from[count] = xs.length;
    [this.a, this.b, this.level, this.oneway, this.length, this.there, this.back, this.from] = [a, b, level, oneway, length, there, back, from];
    [this.xs, this.ys, this.fastest] = [Float32Array.from(xs), Float32Array.from(ys), fastest];
    this.nodeX = new Float32Array(nodes);
    this.nodeY = new Float32Array(nodes);
    this.first = new Int32Array(nodes + 1);
    for (let i = 0; i < count; i++) {
      this.first[a[i] + 1]++;
      this.first[b[i] + 1]++;
      [this.nodeX[a[i]], this.nodeY[a[i]]] = [xs[from[i]], ys[from[i]]];
      [this.nodeX[b[i]], this.nodeY[b[i]]] = [xs[from[i + 1] - 1], ys[from[i + 1] - 1]];
    }
    for (let i = 0; i < nodes; i++) this.first[i + 1] += this.first[i];
    const next = this.first.slice();
    this.arms = new Int32Array(count * 2);
    for (let i = 0; i < count; i++) {
      this.arms[next[a[i]]++] = i * 2;
      this.arms[next[b[i]]++] = i * 2 + 1;
    }
  }

  /** The quickest way by car, null if there is none. */
  route(start: RouteEnd, end: RouteEnd): FoundRoute | null {
    const [from, to] = [this.foot(start), this.foot(end)];
    if (!from || !to) return null;
    const { a, b, length, there, back } = this;
    const turned = (heading: number): number => (from.heading === heading ? 0 : TURN_BACK);
    const direct = to.along - from.along;
    if (from.edge === to.edge && (direct >= 0 || !this.oneway[from.edge]) && turned(direct >= 0 ? 1 : -1) === 0) {
      return { line: this.join([], from, to) };
    }
    const [endX, endY] = [this.nodeX[a[to.edge]], this.nodeY[a[to.edge]]];
    const nodes = this.nodeX.length;
    const cost = new Float32Array(nodes).fill(Infinity);
    /** The arm that led to a node, -1 at the start. */
    const via = new Int32Array(nodes).fill(-1);
    const done = new Uint8Array(nodes);
    const open = new Heap();
    // The last street is as long as its end is away, so that the guess never exceeds what is left.
    const guess = (node: number): number => Math.max(Math.hypot(this.nodeX[node] - endX, this.nodeY[node] - endY) - length[to.edge], 0) / this.fastest;
    const reach = (node: number, seconds: number, arm: number): void => {
      if (seconds >= cost[node]) return;
      cost[node] = seconds;
      via[node] = arm;
      open.push(node, seconds + guess(node));
    };
    const share = from.along / length[from.edge];
    reach(b[from.edge], there[from.edge] * (1 - share) + turned(1), -1);
    if (!this.oneway[from.edge]) reach(a[from.edge], back[from.edge] * share + turned(-1), -1);
    const last = to.along / length[to.edge];
    let [best, bestNode] = [Infinity, -1];
    while (open.size > 0) {
      const { least } = open;
      if (least >= best) break;
      const node = open.pop();
      if (done[node]) continue;
      done[node] = 1;
      const spent = cost[node];
      if (node === a[to.edge] && spent + there[to.edge] * last < best) [best, bestNode] = [spent + there[to.edge] * last, node];
      if (node === b[to.edge] && spent + back[to.edge] * (1 - last) < best) [best, bestNode] = [spent + back[to.edge] * (1 - last), node];
      for (let k = this.first[node]; k < this.first[node + 1]; k++) {
        const arm = this.arms[k];
        const edge = arm >> 1;
        // Only the first street can be worth driving twice, out and back again.
        const now = spent + (edge === from.edge ? TURN_BACK : 0);
        if (arm % 2 === 0) reach(b[edge], now + there[edge], arm);
        else if (back[edge] < Infinity) reach(a[edge], now + back[edge], arm);
      }
    }
    if (bestNode < 0) return null;
    const arms: number[] = [];
    for (let node = bestNode; via[node] >= 0;) {
      const arm = via[node];
      arms.push(arm);
      node = arm % 2 === 0 ? a[arm >> 1] : b[arm >> 1];
    }
    return { line: this.join(arms.reverse(), from, to) };
  }

  /** The line along streets from one place to another, in px. */
  private join(arms: readonly number[], from: Foot, to: Foot): Float32Array {
    const line: number[] = [];
    const add = (x: number, y: number): void => {
      if (line.length === 0 || Math.hypot(line[line.length - 2] - x, line[line.length - 1] - y) > 0.3) line.push(x, y);
    };
    /** Part of a street between two distances, in either direction. */
    const part = (edge: number, start: number, end: number): void => {
      const [first, last] = [this.from[edge], this.from[edge + 1] - 1];
      const inner: [number, number][] = [];
      let sum = 0;
      const place = (at: number): [number, number] => {
        let gone = 0;
        for (let i = first; i < last; i++) {
          const long = Math.hypot(this.xs[i + 1] - this.xs[i], this.ys[i + 1] - this.ys[i]);
          if (gone + long >= at || i === last - 1) {
            const share = long > 0 ? Math.min((at - gone) / long, 1) : 0;
            return [this.xs[i] + (this.xs[i + 1] - this.xs[i]) * share, this.ys[i] + (this.ys[i + 1] - this.ys[i]) * share];
          }
          gone += long;
        }
        return [this.xs[first], this.ys[first]];
      };
      const [low, high] = [Math.min(start, end), Math.max(start, end)];
      for (let i = first; i <= last; i++) {
        if (i > first) sum += Math.hypot(this.xs[i] - this.xs[i - 1], this.ys[i] - this.ys[i - 1]);
        if (sum > low && sum < high) inner.push([this.xs[i], this.ys[i]]);
      }
      if (start > end) inner.reverse();
      for (const [x, y] of [place(start), ...inner, place(end)]) add(x, y);
    };
    const nodeAt = (arm: number, far: boolean): number => ((arm % 2 === 0) === far ? this.b[arm >> 1] : this.a[arm >> 1]);
    if (arms.length === 0 && from.edge === to.edge) part(from.edge, from.along, to.along);
    else {
      const { length } = this;
      // Without a street in between, both share a node.
      const shared = [this.a[from.edge], this.b[from.edge]].find((node) => node === this.a[to.edge] || node === this.b[to.edge]) ?? -1;
      const begin = arms.length > 0 ? nodeAt(arms[0], false) : shared;
      const end = arms.length > 0 ? nodeAt(arms[arms.length - 1], true) : shared;
      part(from.edge, from.along, begin === this.b[from.edge] ? length[from.edge] : 0);
      for (const arm of arms) part(arm >> 1, arm % 2 === 0 ? 0 : length[arm >> 1], arm % 2 === 0 ? length[arm >> 1] : 0);
      part(to.edge, end === this.a[to.edge] ? 0 : length[to.edge], to.along);
    }
    return Float32Array.from(line, (metres) => metres * M);
  }

  /** The closest street. A car looks for one on its own level that runs its way. */
  private foot({ x: px, y: py, dx = 0, dy = 0, level = 0 }: RouteEnd): Foot | null {
    const [x, y] = [px / M, py / M];
    const facing = Math.hypot(dx, dy);
    let best: Foot | null = null;
    let least = Infinity;
    for (let edge = 0; edge < this.count; edge++) {
      const own = this.level[edge];
      if (own < 0 !== level < 0) continue;
      let gone = 0;
      for (let i = this.from[edge]; i < this.from[edge + 1] - 1; i++) {
        const [ax, ay] = [this.xs[i], this.ys[i]];
        const [lx, ly] = [this.xs[i + 1] - ax, this.ys[i + 1] - ay];
        const long = Math.hypot(lx, ly);
        const share = long > 0 ? Math.min(Math.max(((x - ax) * lx + (y - ay) * ly) / (long * long), 0), 1) : 0;
        let off = Math.hypot(ax + lx * share - x, ay + ly * share - y);
        if (off < least) {
          const along = facing > 0 && long > 0 ? (dx * lx + dy * ly) / (facing * long) : 1;
          // Driving across a street, or against its only direction, counts like being next to it.
          if (facing > 0) off += (1 - (this.oneway[edge] ? along : Math.abs(along))) * 9 + (own === level ? 0 : 4);
          if (off < least) {
            least = off;
            best = { edge, along: Math.min(gone + long * share, this.length[edge]), heading: facing > 0 && !this.oneway[edge] && along < 0 ? -1 : 1 };
          }
        }
        gone += long;
      }
    }
    return best;
  }
}

/** Always knows the smallest entry. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  get least(): number {
    return this.keys[0];
  }

  push(item: number, key: number): void {
    const { items, keys } = this;
    let at = items.length;
    items.push(item);
    keys.push(key);
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (keys[up] <= key) break;
      items[at] = items[up];
      keys[at] = keys[up];
      at = up;
    }
    items[at] = item;
    keys[at] = key;
  }

  pop(): number {
    const { items, keys } = this;
    const top = items[0];
    const [item, key] = [items.pop() as number, keys.pop() as number];
    if (items.length === 0) return top;
    let at = 0;
    for (;;) {
      let down = at * 2 + 1;
      if (down >= items.length) break;
      if (down + 1 < items.length && keys[down + 1] < keys[down]) down++;
      if (keys[down] >= key) break;
      items[at] = items[down];
      keys[at] = keys[down];
      at = down;
    }
    items[at] = item;
    keys[at] = key;
    return top;
  }
}
