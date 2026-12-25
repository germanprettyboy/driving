import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';
import type { GateData } from './gates.ts';
import type { TrainKind } from './train-kinds.ts';

/** public/<city>/trains.json, made by tools/munich/trains.py: every train of a working day on its real tracks, in px from the north-west corner and seconds. */
export interface TrainsData {
  /** Names in data/trains.json. */
  kinds: string[];
  /** Level (-1 in tunnels, 1 on bridges), the first corner, and from each corner to the next. */
  tracks: number[][];
  /**
   * Ways of trips. A run is what a train goes without changing its direction: numbers of tracks from 1 on, with a minus against the line of the track, and where its middle stops, from the start of the first one.
   * The last stop of a run is the first one of the next. `ends` tells whether there are stations at both ends or the edge of the map.
   */
  ways: { line: string; runs: { path: number[]; stops: number[] }[]; ends: [number, number] }[];
  /** Arrival and departure at each stop, from the departure at the first one on. */
  profiles: number[][];
  /** Way, profile, second of the day at the first departure, kind and the trip that the same train makes afterwards (-1 for none), in the order of their start. */
  trips: number[];
  /** Level crossings that have gates or lights. */
  gates?: GateData[];
}

const FIELDS = 5;
const DAY = 86400;
/** Seconds that a train stands at its first station before it leaves and at its last one before it goes to a siding. */
const EARLY = 240;
const LATE = 420;
/** Seconds that it is known beyond the edge of the map. */
const BEYOND = 15;
/** m/s² of a train that leaves a station or gets there. */
export const PULL = 0.75;
/** Edge of the squares in px that know which ways pass them, and how many lines are kept. */
const CELL = 500 * M;
const LINES = 120;

/**
 * How far a train has got after some seconds on its way between two places, and how fast it is then in m/s, if it has to cover some metres in some seconds.
 * It starts from rest or not, and so it ends. Where it does not rest it goes on evenly before and after.
 */
export function ride(metres: number, seconds: number, after: number, fromRest: boolean, toRest: boolean): { metres: number; speed: number } {
  if (metres <= 0 || seconds <= 0) return { metres: Math.max(metres, 0), speed: 0 };
  const ends = Number(fromRest) + Number(toRest);
  let [speed, pull] = [metres / seconds, Infinity];
  if (ends > 0) {
    const spare = seconds * seconds - (2 * ends * metres) / PULL;
    // Without time to spare it pulls and brakes harder and never runs evenly.
    pull = spare > 0 ? PULL : (2 * ends * metres) / (seconds * seconds);
    speed = ((seconds - Math.sqrt(Math.max(spare, 0))) * pull) / ends;
  }
  const left = seconds - after;
  if (fromRest && after < speed / pull) return after <= 0 ? { metres: 0, speed: 0 } : { metres: (pull * after * after) / 2, speed: pull * after };
  if (toRest && left < speed / pull) return left <= 0 ? { metres, speed: 0 } : { metres: metres - (pull * left * left) / 2, speed: pull * left };
  return { metres: (after - (fromRest ? speed / pull / 2 : 0)) * speed, speed };
}

/** The rails under one run. */
export class RailLine {
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];
  /** Px from the start to each corner, and the level of the track that begins there. */
  private readonly at_: number[] = [];
  private readonly levels: number[] = [];
  /** Stretches in tunnels, from and to. */
  readonly tunnels: [number, number][] = [];

  constructor(tracks: readonly { level: number; points: readonly Point[] }[]) {
    for (const { level, points } of tracks) {
      const from = this.length;
      for (const { x, y } of points) {
        const last = this.xs.length - 1;
        const step = last < 0 ? 0 : Math.hypot(x - this.xs[last], y - this.ys[last]);
        if (last >= 0 && step < 0.5) {
          this.levels[last] = level;
          continue;
        }
        this.at_.push(last < 0 ? 0 : this.at_[last] + step);
        this.xs.push(x);
        this.ys.push(y);
        this.levels.push(level);
      }
      if (level >= 0) continue;
      const before = this.tunnels[this.tunnels.length - 1];
      if (before && before[1] >= from) before[1] = this.length;
      else this.tunnels.push([from, this.length]);
    }
  }

  get length(): number {
    return this.at_[this.at_.length - 1] ?? 0;
  }

  /** Place on the line; before its start and beyond its end it goes on straight. */
  at(s: number): { x: number; y: number; level: number } {
    const { xs, ys, at_ } = this;
    let [low, high] = [0, xs.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (at_[middle] <= s) low = middle;
      else high = middle;
    }
    const share = (s - at_[low]) / (at_[high] - at_[low] || 1);
    return { x: xs[low] + (xs[high] - xs[low]) * share, y: ys[low] + (ys[high] - ys[low]) * share, level: this.levels[low] };
  }
}

/** Where a train is at some second of its trip. */
export interface Moment {
  run: number;
  /** Middle of the train from the start of the run in px. */
  s: number;
  speed: number;
  /** Seconds until it leaves if it stands at a station, otherwise 0. */
  stands: number;
  /** Seconds since it got there. */
  stood: number;
}

export interface Trip {
  way: number;
  profile: readonly number[];
  start: number;
  kind: TrainKind;
  next: number;
}

/** The timetable of all trains of a city. */
export class TrainPlan {
  readonly gates: readonly GateData[];
  private readonly data: TrainsData;
  private readonly kinds: readonly TrainKind[];
  private readonly tracks: readonly { level: number; points: Point[] }[];
  /** The first trip of the day that the same train makes. */
  private readonly roots: Int32Array;
  private readonly longest: number;
  /** Which ways pass each square of the city. */
  private readonly squares = new Map<string, Set<number>>();
  private readonly lines = new Map<string, RailLine>();

  constructor(data: TrainsData, kinds: ReadonlyMap<string, TrainKind>) {
    this.data = data;
    this.gates = data.gates ?? [];
    this.kinds = data.kinds.map((name) => {
      const kind = kinds.get(name);
      if (!kind) throw new Error(`data/trains.json has no train called ${name}`);
      return kind;
    });
    this.tracks = data.tracks.map(([level, ...steps]) => {
      let [x, y] = [0, 0];
      return { level, points: Array.from({ length: steps.length / 2 }, (_, i) => ({ x: x += steps[i * 2], y: y += steps[i * 2 + 1] })) };
    });
    this.longest = Math.max(0, ...data.profiles.map((profile) => profile[profile.length - 1]));
    this.roots = Int32Array.from({ length: this.size }, (_, i) => i);
    for (let trip = 0; trip < this.size; trip++) {
      const next = data.trips[trip * FIELDS + 4];
      if (next >= 0) this.roots[next] = this.roots[trip];
    }
    const passed = this.tracks.map(({ points }) => new Set(points.flatMap(({ x, y }, i) => {
      const last = points[Math.max(i - 1, 0)];
      const steps = Math.ceil(Math.hypot(x - last.x, y - last.y) / CELL) || 1;
      return Array.from({ length: steps }, (_, k) => TrainPlan.square(last.x + ((x - last.x) * (k + 1)) / steps, last.y + ((y - last.y) * (k + 1)) / steps));
    })));
    data.ways.forEach(({ runs }, way) => {
      for (const { path } of runs) {
        for (const number of path) {
          // Nobody sees what runs in a tunnel.
          if (this.tracks[Math.abs(number) - 1].level < 0) continue;
          for (const key of passed[Math.abs(number) - 1]) {
            const ways = this.squares.get(key);
            if (ways) ways.add(way);
            else this.squares.set(key, new Set([way]));
          }
        }
      }
    });
  }

  private static square(x: number, y: number): string {
    return `${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`;
  }

  /** How many trips there are. */
  get size(): number {
    return this.data.trips.length / FIELDS;
  }

  trip(number: number): Trip {
    const [way, profile, start, kind, next] = this.data.trips.slice(number * FIELDS, (number + 1) * FIELDS);
    return { way, profile: this.data.profiles[profile], start, kind: this.kinds[kind], next };
  }

  /** Two trips with the same one belong to the same train. */
  rootOf(trip: number): number {
    return this.roots[trip];
  }

  /** Whether a way begins and ends at a station. */
  endsOf(way: number): readonly [boolean, boolean] {
    const [a, b] = this.data.ways[way].ends;
    return [a === 1, b === 1];
  }

  line(way: number, run: number): RailLine {
    const key = `${way} ${run}`;
    let line = this.lines.get(key);
    if (!line) {
      line = new RailLine(this.data.ways[way].runs[run].path.map((number) => {
        const { level, points } = this.tracks[Math.abs(number) - 1];
        return { level, points: number > 0 ? points : [...points].reverse() };
      }));
      this.lines.set(key, line);
      if (this.lines.size > LINES) this.lines.delete(this.lines.keys().next().value as string);
    }
    return line;
  }

  /** Where the train of a trip is so many seconds after its first departure. */
  moment({ way, profile }: Trip, clock: number): Moment {
    const { runs, ends } = this.data.ways[way];
    const last = profile.length / 2 - 1;
    // The next station that it has not left yet.
    let [low, high] = [0, last + 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (profile[middle * 2 + 1] > clock) high = middle;
      else low = middle + 1;
    }
    let station = Math.min(low, last);
    const isHere = station === 0 ? ends[0] === 1 : station === last && clock >= profile[last * 2] ? ends[1] === 1 : clock >= profile[station * 2];
    // Whoever comes from beyond the edge of the map is on the way to the second stop.
    if (!isHere && station === 0) station = 1;
    let [run, first] = [0, 0];
    while (station - first > runs[run].stops.length - 1) first += runs[run++].stops.length - 1;
    const to = runs[run].stops[station - first];
    if (isHere) return { run, s: to, speed: 0, stands: station === last ? Infinity : profile[station * 2 + 1] - clock, stood: station === 0 ? Infinity : clock - profile[station * 2] };
    const from = runs[run].stops[station - first - 1];
    const leaves = profile[station * 2 - 1];
    const { metres, speed } = ride((to - from) / M, profile[station * 2] - leaves, clock - leaves, station > 1 || ends[0] === 1, station < last || ends[1] === 1);
    return { run, s: from + metres * M, speed, stands: 0, stood: 0 };
  }

  /** Trips whose trains should be somewhere around a place at a second of the day, and how many seconds they are on their way. */
  near(x: number, y: number, second: number, reach: number): { trip: number; clock: number }[] {
    const ways = new Set<number>();
    for (let row = Math.floor((y - reach) / CELL); row * CELL < y + reach; row++) {
      for (let column = Math.floor((x - reach) / CELL); column * CELL < x + reach; column++) for (const way of this.squares.get(`${column} ${row}`) ?? []) ways.add(way);
    }
    if (ways.size === 0) return [];
    const { trips, profiles } = this.data;
    const found: { trip: number; clock: number }[] = [];
    // The timetable of a day goes on after midnight.
    for (const now of [second, second + DAY]) {
      let [low, high] = [0, this.size];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (trips[middle * FIELDS + 2] > now + EARLY) high = middle;
        else low = middle + 1;
      }
      for (let trip = low - 1; trip >= 0 && trips[trip * FIELDS + 2] > now - this.longest - LATE; trip--) {
        const [way, profile, start, , next] = trips.slice(trip * FIELDS, (trip + 1) * FIELDS);
        if (!ways.has(way)) continue;
        const clock = now - start;
        const times = profiles[profile];
        const end = times[times.length - 1];
        const [fromStation, toStation] = this.endsOf(way);
        if (clock < 0 && (fromStation ? this.roots[trip] !== trip : clock < -BEYOND)) continue;
        if (clock > end && (next >= 0 ? now >= trips[next * FIELDS + 2] : clock > end + (toStation ? LATE : BEYOND))) continue;
        found.push({ trip, clock });
      }
    }
    return found;
  }
}
