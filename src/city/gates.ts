import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point, Polygon } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import type { Motorist } from './motorist.ts';
import type { Outlook } from './on-rails.ts';

/** A level crossing in `trains.json`, in px: x and y of every track that the street crosses, then x, y, degrees, width and kind of every gate. */
export type GateData = readonly [tracks: readonly number[], gates: readonly number[]];

/** Metres from the player within which gates move. */
const NEAR = 330;
/** Seconds before a train and a tram arrive that the lights go on. What is known of trains already comes too early by the time that barriers take. */
const TRAIN = 5;
const TRAM = 15;
/** How far ahead trams are asked, in seconds and m. */
const FORESIGHT = 18;
const FARTHEST = 330;
/** Seconds that only the lights warn, that an arm takes to come down and to go up, and that the arms for those who leave wait. */
const WARNING = 3;
const FALL = 5;
const RISE = 4;
const LATER = 4;
/** Something on rails belongs to a track if it passes within so many m. */
const TRACK = 1.6;
/** Drivers stop so many m in front of a gate, unless they would have to brake harder than that, in m/s². */
const GAP = 2.4;
const HARDEST = 4.5;
const COMFORT = 2.1;
/** From here on an arm is low enough to be hit; how far it swings then, how fast, and for how many seconds it stays like that. */
const LOW = 0.5;
const SWING = 1.25;
const SNAP = 7;
const BROKEN = 60;
/** Seconds between two strokes of the bell, which stops once the arms are down. */
const RING = 1.4;

/** One arm with its post, or only a post with lights. */
export interface Gate extends Point {
  /** Where the arm points when it is down, and how many px of the street it closes. */
  readonly angle: number;
  readonly width: number;
  readonly kind: 'light' | 'entry' | 'exit';
  /** 0 is open, 1 is closed. */
  down: number;
  /** How far a car has pushed it aside, in radians, and how long ago. */
  bent: number;
  hit: number;
}

export interface Crossing extends Point {
  readonly tracks: readonly Point[];
  readonly gates: readonly Gate[];
  /** Seconds since the lights went on, null while the way is free. */
  alarm: number | null;
}

const KINDS = ['light', 'entry', 'exit'] as const;

function covers({ xs, ys, nxs, nys }: Polygon, x: number, y: number): boolean {
  return xs.every((cornerX, i) => (x - cornerX) * nxs[i] + (y - ys[i]) * nys[i] <= 0);
}

/** Seconds until something on rails gets to a place, 0 while it is there, null if it does not come. */
function comes({ points, length }: Outlook, { x, y }: Point): number | null {
  let soonest: number | null = null;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (a.level !== 0 && b.level !== 0) continue;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    if (Math.hypot(x - a.x - dx * t, y - a.y - dy * t) > TRACK * M) continue;
    const s = a.s + (b.s - a.s) * t;
    if (s < -length - 2 * M) continue;
    const after = s <= 0 ? 0 : a.after + (b.after - a.after) * t;
    soonest = soonest === null ? after : Math.min(soonest, after);
  }
  return soonest;
}

/** The gates and lights of all level crossings around the player. They close for whatever comes on the rails. */
export class Gates {
  /** Those near the player. */
  near: Crossing[] = [];
  readonly crossings: readonly Crossing[];
  private readonly world: World;
  private step = 0;

  constructor(world: World, data: readonly GateData[]) {
    this.world = world;
    this.crossings = data.map(([places, gates]): Crossing => {
      const tracks = Array.from({ length: places.length / 2 }, (_, i) => ({ x: places[i * 2], y: places[i * 2 + 1] }));
      return {
        x: tracks.reduce((sum, { x }) => sum + x, 0) / tracks.length,
        y: tracks.reduce((sum, { y }) => sum + y, 0) / tracks.length,
        tracks,
        gates: Array.from({ length: gates.length / 5 }, (_, i): Gate => {
          const [x, y, degrees, width, kind] = gates.slice(i * 5, i * 5 + 5);
          return { x, y, angle: (degrees * Math.PI) / 180, width, kind: KINDS[kind], down: 0, bent: 0, hit: 0 };
        }),
        alarm: null,
      };
    });
  }

  update(dt: number): void {
    const { world, near } = this;
    const { x, y } = world.player.body;
    if (this.step % 30 === 0) {
      this.near = this.crossings.filter((crossing) => Math.hypot(crossing.x - x, crossing.y - y) < NEAR * M);
      for (const gone of near) if (!this.near.includes(gone)) this.open(gone);
    }
    if (this.step++ % 10 === 0 && this.near.length > 0) this.watch();
    for (const { gates, alarm } of this.near) {
      for (const gate of gates) {
        const closes = alarm !== null && alarm > WARNING + (gate.kind === 'exit' ? LATER : 0);
        gate.down = clamp(gate.down + (closes ? dt / FALL : -dt / RISE), 0, 1);
        if (gate.kind === 'light') continue;
        if (gate.bent !== 0) this.swing(gate, dt);
        else if (gate.down > LOW && this.step % 2 === 0) this.touch(gate);
      }
    }
    for (const crossing of this.near) {
      if (crossing.alarm === null) continue;
      const { alarm } = crossing;
      crossing.alarm += dt;
      if (alarm < WARNING + FALL && Math.floor(alarm / RING) !== Math.floor((alarm - dt) / RING)) world.events.push({ type: 'bell', x: crossing.x, y: crossing.y });
    }
  }

  private open(crossing: Crossing): void {
    crossing.alarm = null;
    for (const gate of crossing.gates) Object.assign(gate, { down: 0, bent: 0, hit: 0 });
  }

  /** Looks whether something is coming. */
  private watch(): void {
    const { trams, trains } = this.world;
    const outlooks = [
      ...(trains?.known ?? []).flatMap((train) => train.outlook().map((outlook) => ({ outlook, soon: TRAIN }))),
      ...(trams?.trams ?? []).flatMap((tram) => {
        const outlook = tram.outlook(FORESIGHT, FARTHEST);
        return outlook ? [{ outlook, soon: TRAM }] : [];
      }),
    ];
    for (const crossing of this.near) {
      const isClosed = crossing.tracks.some((place) => outlooks.some(({ outlook, soon }) => {
        const { minX, maxX, minY, maxY } = outlook;
        const room = TRACK * M;
        if (place.x < minX - room || place.x > maxX + room || place.y < minY - room || place.y > maxY + room) return false;
        const after = comes(outlook, place);
        // Once closed they stay so for a while longer, whatever a tram decides at its stop.
        return after !== null && after < soon + (crossing.alarm === null ? 0 : 3);
      }));
      if (isClosed) crossing.alarm ??= 0;
      else crossing.alarm = null;
    }
  }

  /** A car goes through an arm that is down: it swings away. */
  private touch(gate: Gate): void {
    const { x, y, angle, width } = gate;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const [endX, endY] = [x + dx * width, y + dy * width];
    this.world.physics.queryBodies(Math.min(x, endX), Math.min(y, endY), Math.max(x, endX), Math.max(y, endY), (body) => {
      if (body.railed || body.resting || body.up || gate.bent !== 0) return;
      const pace = body.vy * dx - body.vx * dy;
      if (Math.abs(pace) < 0.5 * M) return;
      for (let s = 0.6 * M; s < width - 2; s += 0.4 * M) {
        if (!covers(body.shape, x + dx * s, y + dy * s)) continue;
        gate.bent = 0.01 * Math.sign(pace);
        gate.hit = 0;
        return;
      }
    });
  }

  private swing(gate: Gate, dt: number): void {
    gate.hit += dt;
    gate.bent = clamp(gate.bent + Math.sign(gate.bent) * SNAP * dt, -SWING, SWING);
    if (gate.hit > BROKEN && gate.down === 0) Object.assign(gate, { bent: 0, hit: 0 });
  }

  /** Where a driver has to wait for an open gate, as a distance along the route, or null if there is none. */
  holds(motorist: Motorist): number | null {
    let line: number | null = null;
    const { x, y } = motorist.vehicle.body;
    const speed = Math.max(motorist.speed, 0);
    const reach = (speed * speed) / (2 * COMFORT) + 26;
    for (const crossing of this.near) {
      if (crossing.alarm === null || Math.hypot(crossing.x - x, crossing.y - y) > (reach + 30) * M) continue;
      const way = motorist.ahead(reach);
      for (const { x: postX, y: postY, angle, width, kind } of crossing.gates) {
        if (kind === 'exit') continue;
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        /** Px in front of the gate, on the side of the rails, and along it. */
        const inside = Math.sign((crossing.x - postX) * -dy + (crossing.y - postY) * dx) || 1;
        const before = (point: Point): number => ((point.x - postX) * -dy + (point.y - postY) * dx) * -inside;
        for (let i = 0; i + 1 < way.length; i++) {
          const [a, b] = [way[i], way[i + 1]];
          const [from, to] = [before(a), before(b)];
          if (from < 0 || to >= 0 || a.level !== 0) continue;
          const t = from / (from - to);
          const along = (a.x + (b.x - a.x) * t - postX) * dx + (a.y + (b.y - a.y) * t - postY) * dy;
          if (along < -0.6 * M || along > width + 0.8 * M) continue;
          const stop = a.s + (b.s - a.s) * t - GAP * M;
          const room = motorist.to(stop);
          // Whoever is about to pass and cannot stop any more goes on.
          if (room < -GAP * 0.6 || (speed * speed) / (2 * Math.max(room + GAP * 0.6, 0.1)) > HARDEST) continue;
          line = line === null ? stop : Math.min(line, stop);
          break;
        }
      }
    }
    return line;
  }
}
