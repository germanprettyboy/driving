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
/** Trams take their break on a siding if it is worth so many seconds, and are back at the platform so long before they leave. */
const WORTH = 45;
const BOARDING = 40;
/** How far their ends stay away from the switches there in dm, at least and if there is room: others need some to get past. */
const ROOM = 20;
const CLEAR = 180;
/** From the switch to the tail of a tram that has just passed it, in dm. */
const PAST = 30;

/** A stop on the way of a tram: on which of its tracks the nose stands, how far along it in dm, and when it leaves, in seconds from the start of the journey. */
export interface Stop {
  index: number;
  at: number;
  due: number;
  /** A trip begins here. */
  first: boolean;
  /** Nobody gets on or off: the tram only stands here out of the way of all others until it is time for its next trip. */
  rests: boolean;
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
  /** On which track its nose is, how far along it in dm, and the place of that track in the journey. */
  number: number;
  at: number;
  index: number;
  /** What it does. Whoever still has its break is on a journey that began with the trip before. */
  journey: () => Journey;
}

export class Timetable {
  private readonly data: TimetableData;
  private readonly kinds: readonly TramKind[];
  /** Where each track of a way begins, and the end of the last one. */
  private readonly begins: number[][];
  private readonly links: ReadonlyMap<string, TimetableData['links'][number]>;
  /** The trip that the same tram made before. */
  private readonly before: Int32Array;
  /** Tracks that trips use, and those that trams use in both directions. */
  private readonly busy = new Set<number>();
  private readonly single = new Set<number>();
  /** Which ends of tracks meet: each one points to another one of the same place. The end of a track has its number, its start the negative one. */
  private readonly meets = new Map<number, number>();
  /** Places where tracks meet that trips pass. */
  private readonly passed = new Set<number>();
  /** Where the tram of a trip takes its break afterwards, and how many seconds before its next one that ends. */
  private readonly breaks = new Map<number, { number: number; index: number; at: number; until: number } | null>();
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
    for (const { path } of data.patterns) for (const number of path) this.busy.add(Math.abs(number));
    for (const way of [...data.patterns.map(({ path }) => path), ...data.links.flatMap(({ path, back = [] }) => [path, back])]) {
      for (let i = 0; i + 1 < way.length; i++) {
        const [a, b] = [this.meeting(way[i]), this.meeting(-way[i + 1])];
        if (a !== b) this.meets.set(a, b);
      }
    }
    for (const { path } of data.patterns) for (const number of path.slice(0, -1)) this.passed.add(this.meeting(number));
    const used = new Set([...data.patterns.flatMap(({ path }) => path), ...data.links.flatMap(({ path, back = [] }) => [...path.slice(1), ...back])]);
    for (const number of used) if (number > 0 && used.has(-number)) this.single.add(number);
  }

  /** The place where a track ends, as the number of one of the ends that meet there. */
  private meeting(end: number): number {
    let at = end;
    for (let next = this.meets.get(at); next !== undefined; next = this.meets.get(at)) at = next;
    return at;
  }

  /** Stretches of a way that no trip uses or crosses, from track to track. */
  private sidings(way: readonly number[]): { from: number; to: number }[] {
    const found: { from: number; to: number }[] = [];
    way.forEach((number, index) => {
      if (this.busy.has(Math.abs(number))) return;
      const last = found[found.length - 1];
      if (last?.to === index - 1 && !this.passed.has(this.meeting(way[index - 1]))) last.to = index;
      else found.push({ from: index, to: index });
    });
    return found;
  }

  /** Whether trams meet head-on on a track unless one of them waits. */
  isSingle(number: number): boolean {
    return this.single.has(Math.abs(number));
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
        const rest = late < 0 && before >= 0 ? this.breakAfter(before) : null;
        if (rest && late < -rest.until) found.push({ trip, late, number: rest.number, at: rest.at, index: rest.index, journey: () => this.rest(before) });
        else {
          const place = this.placeOf(trip, this.along(trip, late));
          found.push({ trip, late, ...place, journey: () => {
            const journey = this.journey(trip);
            if (place.index >= journey.way.length) this.extend(journey);
            return journey;
          } });
        }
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

  /** The way from the last stop of a trip to the first one of the next, and how many tracks of its own the trip uses until there. */
  private after(trip: number): { link: TimetableData['links'][number] | null; end: number } {
    const [pattern, next] = [this.field(trip, 0), this.field(trip, 4)];
    const { path } = this.data.patterns[pattern];
    const link = next >= 0 ? this.links.get(`${pattern} ${this.field(next, 0)}`) : undefined;
    // Whoever changes ends right at the last stop does not leave this way.
    return { link: link ?? null, end: link && link.turn !== -1 ? path.lastIndexOf(link.path[0]) + 1 : path.length };
  }

  /** The track so many dm from the start of a trip, and where on it that is. The nose at the last stop may already stand on the way to the next trip. */
  private placeOf(trip: number, along: number): { number: number; index: number; at: number } {
    const pattern = this.field(trip, 0);
    const { index, at } = this.split(pattern, along);
    const { link, end } = this.after(trip);
    if (!link || index < end) return { number: this.wayOf(trip)[index], index, at };
    const place = this.walk(link.path, along - this.begins[pattern][end - 1]);
    const number = link.path[place.index];
    return { number, index: end - 1 + place.index, at: Math.min(place.at, this.lengthOf(number)) };
  }

  /** What the tram of a trip does from the start of that trip on. */
  journey(trip: number): Journey {
    const journey: Journey = { kind: this.kindOf(trip), line: this.lineOf(trip), trips: [], way: [], stops: [], start: this.start(trip), turn: null };
    this.append(journey, trip, 0);
    return journey;
  }

  /** The journey on which the tram of a trip takes its break afterwards. */
  private rest(trip: number): Journey {
    const journey = this.journey(trip);
    this.extend(journey);
    return journey.turn?.next ?? journey;
  }

  private breakAfter(trip: number): { number: number; index: number; at: number; until: number } | null {
    let found = this.breaks.get(trip);
    if (found === undefined) {
      const { way, stops } = this.rest(trip);
      const k = stops.findIndex(({ rests }) => rests);
      found = k < 0 ? null : { number: way[stops[k].index], index: stops[k].index, at: stops[k].at, until: stops[k + 1].due - stops[k].due };
      this.breaks.set(trip, found);
    }
    return found;
  }

  /** Adds what the tram does after its last trip so far. False if that was the last one of the day. */
  extend(journey: Journey): boolean {
    const trip = journey.trips[journey.trips.length - 1];
    const next = this.field(trip, 4);
    const { link } = this.after(trip);
    if (journey.turn || !link) return false;
    const { path, back, turn = -1 } = link;
    const enters = (last: number): number => this.wayOf(next).indexOf(last) + 1;
    const last = journey.stops[journey.stops.length - 1];
    if (!back) {
      const count = journey.stops.length;
      journey.way.push(...path.slice(1));
      this.append(journey, next, enters(path[path.length - 1]));
      this.addBreak(journey, count, last, last.due);
      return true;
    }
    const other: Journey = { ...journey, line: this.lineOf(next), trips: [], way: [...back], stops: [], turn: null };
    this.append(other, next, enters(back[back.length - 1]));
    let tail: { index: number; at: number } | null = null;
    if (turn >= 0) {
      const place = this.clear(path, turn, journey.kind.length / DM);
      const { index, at } = this.walk(path, place);
      tail = { index: journey.way.length - 1 + index, at };
      journey.way.push(...path.slice(1));
      // Where its tail was, its nose is afterwards.
      this.addBreak(other, 0, this.walk(back, this.sum(path) - place - PAST), last.due);
    }
    journey.turn = { tail, next: other };
    return true;
  }

  private sum(way: readonly number[]): number {
    return way.reduce((sum, number) => sum + this.lengthOf(number), 0);
  }

  /** The place so many dm from the start of a way. */
  private walk(way: readonly number[], at: number): { index: number; at: number } {
    let index = 0;
    while (index < way.length - 1 && at >= this.lengthOf(way[index])) at -= this.lengthOf(way[index++]);
    return { index, at };
  }

  /** How far the tail has to go before the driver changes ends: past the switch, and where the rails go on beyond those of all others, so far that nobody has to wait. */
  private clear(path: readonly number[], turn: number, length: number): number {
    const last = this.sidings(path).pop();
    if (last?.to !== path.length - 1) return turn;
    const [from, to] = [this.sum(path.slice(0, last.from)), this.sum(path)];
    if (from < turn || from + PAST + length + ROOM / 2 >= to) return turn;
    return from + clamp((to - from - length) / 2 - PAST, 0, CLEAR - PAST);
  }

  /**
   * Adds a break before one of the stops of a journey, where the whole tram stands on rails that no trip uses. `from` is where its nose comes from,
   * `since` when it has left its last stop.
   */
  private addBreak({ way, stops, kind }: Journey, stop: number, from: { index: number; at: number }, since: number): void {
    const to = stops[stop];
    const long = kind.length / DM;
    let best: { index: number; at: number } | null = null;
    for (const siding of this.sidings(way.slice(0, to.index))) {
      const tracks = way.slice(siding.from, siding.to + 1);
      const free = this.sum(tracks);
      if (free < long + ROOM || from.index > siding.to) continue;
      const passed = from.index < siding.from ? 0 : this.sum(way.slice(siding.from, from.index)) + from.at;
      const at = Math.max(free - clamp((free - long) / 2, ROOM / 2, CLEAR), passed);
      if (at > free) continue;
      const place = this.walk(tracks, at);
      best = { index: siding.from + place.index, at: place.at };
    }
    if (!best) return;
    const rest = this.lengthOf(way[best.index]) - best.at + this.sum(way.slice(best.index + 1, to.index)) + to.at;
    const due = to.due - rest / 55 - 12 - BOARDING;
    if (due - since > WORTH) stops.splice(stop, 0, { ...best, due, first: false, rests: true });
  }

  /** Puts the tracks of a trip from one of them on behind those of a journey, and all its stops. */
  private append(journey: Journey, trip: number, first: number): void {
    const pattern = this.field(trip, 0);
    const path = this.wayOf(trip);
    const profile = this.data.profiles[this.field(trip, 1)];
    const { end } = this.after(trip);
    const shift = journey.way.length - first;
    for (let i = first; i < end; i++) journey.way.push(path[i]);
    const late = this.start(trip) - journey.start;
    for (let k = 0; k < profile.length; k++) {
      const { index, at } = this.placeOf(trip, this.nose(pattern, k, journey.kind.length));
      const place = Math.max(index, first - 1);
      journey.stops.push({ index: place + shift, at: place === index ? at : 0, due: late + profile[k] + (k === profile.length - 1 ? LEAVE - 5 : 0), first: k === 0, rests: false });
    }
    journey.line = this.lineOf(trip);
    journey.trips.push(trip);
  }
}
