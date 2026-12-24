import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { TramKind } from './tram-kinds.ts';

/**
 * public/<city>/trams.json, made by tools/munich/timetable.py: every tram of a working day. Lengths are decimetres, times seconds.
 * Tracks are numbered from 1, with a minus if a tram runs against the line of the track.
 */
export interface TimetableData {
  /** Names in data/trams.json. */
  kinds: string[];
  /** Length of each track. */
  lengths: number[];
  /** Ways of trips: line, tracks, and for each stop where its platform begins and ends, measured from the start of the first track. */
  patterns: { line: string; path: number[]; stops: number[] }[];
  /** From the last stop of one way to the first one of another. With `back` the driver changes ends in between, once the tail has got `turn` far along `path`, or right at the stop if that is -1. */
  links: { a: number; b: number; path: number[]; back?: number[]; turn?: number }[];
  /** Seconds from the start of a trip to its departure at each stop, and to its arrival at the last one. */
  profiles: number[][];
  /** Way, profile, second of the day, kind and the trip that the same tram makes afterwards (-1 for none), trip after trip in the order of their start. */
  trips: number[];
}

const FIELDS = 5;
const DAY = 86400;
/** Seconds that a tram stands at its last stop, and how early one appears at its first. */
const LEAVE = 20;
const EARLY = 60;
/** Nobody waits longer than this many seconds for the next trip. */
const LAYOVER = 2500;
const DM = M / 10;

/** A stop on the way of a tram: on which of its tracks the nose stands, how far along it in dm, and when it leaves, in seconds from the start of the journey. */
export interface Stop {
  index: number;
  at: number;
  due: number;
  /** A trip begins here. */
  first: boolean;
}

/** The way of a tram through the day, track by track, as far as it is known. */
export interface Journey {
  kind: TramKind;
  line: string;
  trips: number[];
  way: number[];
  stops: Stop[];
  /** Second of the day that `Stop.due` counts from. */
  start: number;
  /** Where the driver changes ends: right at the last stop, or once the tail has reached a place. Then the tram goes the other way on another journey. */
  turn: { tail: { index: number; at: number } | null; next: Journey } | null;
}

/** A tram that should be on its way at some moment. */
export interface Underway {
  trip: number;
  /** Seconds since the start of the trip. */
  late: number;
  /** On which track of the trip its nose is, and how far along it in dm. */
  index: number;
  at: number;
}

export class Timetable {
  private readonly data: TimetableData;
  private readonly kinds: readonly TramKind[];
  /** Where each track of a way begins, and the end of the last one. */
  private readonly begins: number[][];
  private readonly links: ReadonlyMap<string, TimetableData['links'][number]>;
  /** The trip that the same tram made before. */
  private readonly before: Int32Array;
  private readonly longest: number;

  constructor(data: TimetableData, kinds: ReadonlyMap<string, TramKind>) {
    this.data = data;
    this.kinds = data.kinds.map((name) => {
      const kind = kinds.get(name);
      if (!kind) throw new Error(`data/trams.json has no tram called ${name}`);
      return kind;
    });
    this.begins = data.patterns.map(({ path }) => {
      let at = 0;
      return [0, ...path.map((track) => (at += data.lengths[Math.abs(track) - 1]))];
    });
    this.links = new Map(data.links.map((link) => [`${link.a} ${link.b}`, link]));
    this.before = new Int32Array(this.size).fill(-1);
    for (let trip = 0; trip < this.size; trip++) if (this.field(trip, 4) >= 0) this.before[this.field(trip, 4)] = trip;
    this.longest = Math.max(...data.profiles.map((profile) => profile[profile.length - 1]));
  }

  /** Number of trips in a day. */
  get size(): number {
    return this.data.trips.length / FIELDS;
  }

  private field(trip: number, which: number): number {
    return this.data.trips[trip * FIELDS + which];
  }

  start(trip: number): number {
    return this.field(trip, 2);
  }

  kindOf(trip: number): TramKind {
    return this.kinds[this.field(trip, 3)];
  }

  lineOf(trip: number): string {
    return this.data.patterns[this.field(trip, 0)].line;
  }

  /** The tracks of a trip. */
  wayOf(trip: number): readonly number[] {
    return this.data.patterns[this.field(trip, 0)].path;
  }

  /** Length of a track in dm. */
  lengthOf(number: number): number {
    return this.data.lengths[Math.abs(number) - 1];
  }

  /** All trams that are under way at a second of the day. */
  underway(second: number): Underway[] {
    const found: Underway[] = [];
    // The day of a timetable ends long after midnight.
    for (const now of [second, second + DAY]) {
      let [low, high] = [0, this.size];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (this.start(middle) < now - this.longest - LEAVE) low = middle + 1;
        else high = middle;
      }
      for (let trip = low; trip < this.size && this.start(trip) < now + LAYOVER; trip++) {
        const late = now - this.start(trip);
        const profile = this.data.profiles[this.field(trip, 1)];
        const before = this.before[trip];
        if (late > profile[profile.length - 1] + LEAVE) continue;
        if (late < 0 && (before < 0 ? late < -EARLY : now <= this.start(before) + this.duration(before) + LEAVE)) continue;
        found.push({ trip, late, ...this.split(this.field(trip, 0), this.along(trip, late)) });
      }
    }
    return found;
  }

  private duration(trip: number): number {
    const profile = this.data.profiles[this.field(trip, 1)];
    return profile[profile.length - 1];
  }

  /** How far a tram has got along the tracks of its trip after so many seconds. */
  private along(trip: number, late: number): number {
    const [pattern, profile] = [this.field(trip, 0), this.data.profiles[this.field(trip, 1)]];
    const { length } = this.kindOf(trip);
    const last = profile.length - 1;
    let k = 0;
    while (k < last && profile[k + 1] <= late) k++;
    const from = this.nose(pattern, k, length);
    if (k === last || late <= profile[k]) return from;
    const way = this.nose(pattern, k + 1, length) - from;
    const there = Math.min(profile[k + 1] - (k + 1 === last ? 0 : 14), profile[k] + way / 85 + 10);
    return from + way * clamp((late - profile[k]) / Math.max(there - profile[k], 1), 0, 1);
  }

  /** Where the nose of a tram stands at a stop: right at the front of the platform, or its middle at that of a platform that is too short. */
  private nose(pattern: number, stop: number, length: number): number {
    const { stops } = this.data.patterns[pattern];
    const [rear, front] = [stops[stop * 2], stops[stop * 2 + 1]];
    const long = length / DM;
    return long + 30 > front - rear ? (rear + front + long) / 2 : front - 15;
  }

  private split(pattern: number, at: number): { index: number; at: number } {
    const begins = this.begins[pattern];
    let [low, high] = [0, begins.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (begins[middle] <= at) low = middle;
      else high = middle;
    }
    return { index: low, at: at - begins[low] };
  }

  /** What the tram of a trip does from the start of that trip on. */
  journey(trip: number): Journey {
    const journey: Journey = { kind: this.kindOf(trip), line: this.lineOf(trip), trips: [], way: [], stops: [], start: this.start(trip), turn: null };
    this.append(journey, trip, 0);
    return journey;
  }

  /** Adds what the tram does after its last trip so far. False if that was the last one of the day. */
  extend(journey: Journey): boolean {
    const trip = journey.trips[journey.trips.length - 1];
    const next = this.field(trip, 4);
    if (journey.turn || next < 0) return false;
    const { path, back, turn = -1 } = this.links.get(`${this.field(trip, 0)} ${this.field(next, 0)}`) as TimetableData['links'][number];
    const enters = (last: number): number => this.wayOf(next).indexOf(last) + 1;
    if (!back) {
      journey.way.push(...path.slice(1));
      this.append(journey, next, enters(path[path.length - 1]));
      return true;
    }
    let tail: { index: number; at: number } | null = null;
    if (turn >= 0) {
      let [index, at] = [0, turn];
      while (index < path.length - 1 && at >= this.data.lengths[Math.abs(path[index]) - 1]) at -= this.data.lengths[Math.abs(path[index++]) - 1];
      tail = { index: journey.way.length - 1 + index, at };
      journey.way.push(...path.slice(1));
    }
    const other: Journey = { ...journey, line: this.lineOf(next), trips: [], way: [...back], stops: [], turn: null };
    this.append(other, next, enters(back[back.length - 1]));
    journey.turn = { tail, next: other };
    return true;
  }

  /** Puts the tracks of a trip from one of them on behind those of a journey, and all its stops. */
  private append(journey: Journey, trip: number, first: number): void {
    const [pattern, next] = [this.field(trip, 0), this.field(trip, 4)];
    const { path } = this.data.patterns[pattern];
    const profile = this.data.profiles[this.field(trip, 1)];
    // Whoever goes on afterwards leaves this way behind the last stop, unless the driver changes ends right there.
    const link = next >= 0 ? this.links.get(`${pattern} ${this.field(next, 0)}`) : undefined;
    const end = link && link.turn !== -1 ? path.lastIndexOf(link.path[0]) + 1 : path.length;
    const shift = journey.way.length - first;
    for (let i = first; i < end; i++) journey.way.push(path[i]);
    const late = this.start(trip) - journey.start;
    for (let k = 0; k < profile.length; k++) {
      const { index, at } = this.split(pattern, this.nose(pattern, k, journey.kind.length));
      const place = Math.max(index, first - 1);
      journey.stops.push({ index: place + shift, at: place === index ? at : 0, due: late + profile[k] + (k === profile.length - 1 ? LEAVE - 5 : 0), first: k === 0 });
    }
    journey.line = this.lineOf(trip);
    journey.trips.push(trip);
  }
}
