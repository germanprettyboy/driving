import { PIXELS_PER_METRE as M } from '../core/units.ts';

/** public/<city>/buses.json, made by tools/munich/buses.py: every bus of a working day on its real streets. */
export interface BusesData {
  /** Numbers of the streets in use, each as the step from the one before, and how long they are in px. */
  streets: number[];
  lengths: number[];
  /**
   * Ways from stop to stop: how far along its first street the bus starts, in px, how far along the last one it stops, and the streets by their place in `streets` from 1 on, with a minus where it drives
   * against the line of the street.
   */
  legs: number[][];
  patterns: { line: string; legs: number[] }[];
  /** Leg from the last stop of one pattern to the first one of another. */
  links: [number, number, number][];
  /** Half minutes from stop to stop. */
  profiles: number[][];
  /** Pattern, profile, second of the day at the first stop, and the trip that the same bus makes afterwards (-1 for none), in the order of their start. */
  trips: number[];
}

const FIELDS = 4;
const DAY = 86400;
/** Seconds at a stop with nobody late, how fast a bus is in between in m/s with everything that holds it up, and what starting and stopping costs. */
const DWELL = 14;
const PACE = 11;
const PULLING = 8;
/** Nobody dawdles below this many m/s; whoever is too early waits at the next stop. */
const SLOWEST = 5;
/** Seconds that a bus is there before a trip and after its last one, and how long it takes to get from the end of one trip to the start of the next. */
const EARLY = 150;
const LATE = 40;
const CHANGE = 60;
/** Whoever has to wait longer than this for the next trip leaves the stop. */
const LAYOVER = 300;

/** A stop on the way of a bus. */
export interface BusStop {
  /** Which street of the itinerary, and how far along it in px, seen by the driver. */
  step: number;
  at: number;
  /** Seconds after the start of the trip when the timetable lets it go. */
  leaves: number;
  /** Whether the bus has been there. */
  served: boolean;
}

/** What the driver of a bus has to do: streets in order, as in `BusesData.legs` but with their own numbers plus one, and the stops along them. */
export interface Itinerary {
  streets: number[];
  stops: BusStop[];
}

/** Where a bus should be. */
export interface BusPlace {
  step: number;
  at: number;
  /** The stop that comes next, or at which it stands. */
  next: number;
}

interface Way {
  streets: number[];
  /** Px from the start of the first street to the start of each one, and to each stop. */
  starts: number[];
  stops: number[];
}

/** The timetable of all buses of a city. */
export class BusPlan {
  private readonly data: BusesData;
  private readonly ids: Int32Array;
  private readonly ways: readonly Way[];
  private readonly links = new Map<string, number>();
  private readonly known = new Map<string, readonly number[]>();
  /** Seconds after midnight when the bus of each trip gets to its first stop and when it leaves the last one, and how long the longest trip takes. */
  private readonly begins: Int32Array;
  private readonly ends: Int32Array;
  private readonly longest: number;
  /** The first trip of the day that the same bus makes. */
  private readonly roots: Int32Array;

  constructor(data: BusesData) {
    this.data = data;
    let id = 0;
    this.ids = Int32Array.from(data.streets, (step) => (id += step));
    this.ways = data.patterns.map(({ legs }) => this.wayOf(legs));
    for (const [a, b, leg] of data.links) this.links.set(`${a} ${b}`, leg);
    const { trips } = data;
    this.roots = Int32Array.from({ length: this.size }, (_, i) => i);
    this.begins = Int32Array.from({ length: this.size }, (_, i) => trips[i * FIELDS + 2] - EARLY);
    this.ends = new Int32Array(this.size);
    let longest = 0;
    // A trip always comes before the one that goes on from it.
    for (let trip = 0; trip < this.size; trip++) {
      const times = this.times(trip);
      const long = times[times.length - 1];
      const end = trips[trip * FIELDS + 2] + long;
      const next = trips[trip * FIELDS + 3];
      this.ends[trip] = next < 0 ? end + LATE : end;
      longest = Math.max(longest, long);
      if (next < 0) continue;
      this.roots[next] = this.roots[trip];
      this.begins[next] = Math.max(this.begins[next], end + CHANGE);
    }
    this.longest = longest;
  }

  get size(): number {
    return this.data.trips.length / FIELDS;
  }

  /** Two trips with the same one belong to the same bus. */
  rootOf(trip: number): number {
    return this.roots[trip];
  }

  lineOf(trip: number): string {
    return this.data.patterns[this.data.trips[trip * FIELDS]].line;
  }

  nextOf(trip: number): number {
    return this.data.trips[trip * FIELDS + 3];
  }

  /** Length of a street in the plan in px, by its number in the itinerary. */
  private lengthOf(street: number): number {
    return this.data.lengths[Math.abs(street) - 1];
  }

  private wayOf(legs: readonly number[]): Way {
    const way: Way = { streets: [], starts: [], stops: [] };
    legs.forEach((leg, i) => {
      const [from, to, first, ...others] = this.data.legs[leg];
      // Each leg begins on the street where the one before ends.
      if (i === 0) {
        way.streets.push(first);
        way.starts.push(0);
        way.stops.push(from);
      }
      for (const street of others) {
        way.starts.push(way.starts[way.starts.length - 1] + this.lengthOf(way.streets[way.streets.length - 1]));
        way.streets.push(street);
      }
      way.stops.push(way.starts[way.starts.length - 1] + to);
    });
    return way;
  }

  /** Arrival and departure at each stop in seconds after the start of the trip: the timetable, at least as much later as it takes to get there. */
  times(trip: number): readonly number[] {
    const [pattern, profile] = this.data.trips.slice(trip * FIELDS, trip * FIELDS + 2);
    const key = `${pattern} ${profile}`;
    let times = this.known.get(key);
    if (!times) {
      const { stops } = this.ways[pattern];
      const list = [0, 0];
      let due = 0;
      this.data.profiles[profile].forEach((halves, i) => {
        due += halves * 30;
        const metres = (stops[i + 1] - stops[i]) / M;
        const before = list[list.length - 1];
        const isLast = i === stops.length - 2;
        const leaves = Math.max(due, before + metres / PACE + PULLING + (isLast ? 0 : DWELL));
        const arrives = isLast ? leaves : Math.min(leaves - DWELL, before + metres / SLOWEST + PULLING);
        list.push(Math.round(arrives), Math.round(leaves));
      });
      this.known.set(key, times = list);
    }
    return times;
  }

  /** Trips that are on the road at a second of the day, and how many seconds ago they began. */
  underway(second: number): { trip: number; clock: number }[] {
    const { trips } = this.data;
    const found: { trip: number; clock: number }[] = [];
    // The timetable of a day goes on after midnight.
    for (const now of [second, second + DAY]) {
      let [low, high] = [0, this.size];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (trips[middle * FIELDS + 2] > now + EARLY) high = middle;
        else low = middle + 1;
      }
      for (let trip = low - 1; trip >= 0; trip--) {
        const start = trips[trip * FIELDS + 2];
        if (start < now - this.longest - LATE) break;
        if (now >= this.begins[trip] && now <= this.ends[trip]) found.push({ trip, clock: now - start });
      }
    }
    return found;
  }

  /** Where the bus of a trip should be so many seconds after its start. Between two stops it is as fast all the way. */
  place(trip: number, clock: number): BusPlace {
    const times = this.times(trip);
    const { stops, starts } = this.ways[this.data.trips[trip * FIELDS]];
    const last = stops.length - 1;
    let [low, high] = [0, last];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (times[middle * 2 + 1] > clock) high = middle;
      else low = middle + 1;
    }
    const before = Math.max(low - 1, 0);
    const share = low === 0 ? 0 : Math.min((clock - times[before * 2 + 1]) / Math.max(times[low * 2] - times[before * 2 + 1], 1), 1);
    const s = stops[before] + (stops[low] - stops[before]) * share;
    let [step, end] = [0, starts.length - 1];
    while (step < end) {
      const middle = (step + end + 1) >> 1;
      if (starts[middle] <= s) step = middle;
      else end = middle - 1;
    }
    return { step, at: s - starts[step], next: low };
  }

  /** Number of a street of a trip in the network, and whether the bus drives along its line. */
  streetAt(trip: number, step: number): { id: number; direction: 1 | -1 } {
    const street = this.ways[this.data.trips[trip * FIELDS]].streets[step];
    return { id: this.ids[Math.abs(street) - 1], direction: street > 0 ? 1 : -1 };
  }

  /** The whole way of a trip. */
  itinerary(trip: number): Itinerary {
    const { streets, starts, stops } = this.ways[this.data.trips[trip * FIELDS]];
    const times = this.times(trip);
    let step = 0;
    return {
      streets: streets.map((street) => (this.ids[Math.abs(street) - 1] + 1) * Math.sign(street)),
      stops: stops.map((s, i) => {
        while (step < starts.length - 1 && starts[step + 1] <= s) step++;
        return { step, at: s - starts[step], leaves: times[i * 2 + 1], served: false };
      }),
    };
  }

  /** Adds the trip that a bus makes after `trip` to its itinerary, whose clock began with the trip `first`. Returns that next trip, or -1 if there is none soon. */
  prolong(itinerary: Itinerary, trip: number, first: number): number {
    const { trips, legs } = this.data;
    const next = this.nextOf(trip);
    const link = next < 0 ? undefined : this.links.get(`${trips[trip * FIELDS]} ${trips[next * FIELDS]}`);
    if (link === undefined || trips[next * FIELDS + 2] - this.ends[trip] > LAYOVER) return -1;
    const after = trips[next * FIELDS + 2] - trips[first * FIELDS + 2];
    const more = this.itinerary(next);
    const [, , , ...between] = legs[link];
    itinerary.streets.push(...between.map((street) => (this.ids[Math.abs(street) - 1] + 1) * Math.sign(street)));
    const base = itinerary.streets.length - 1;
    itinerary.streets.push(...more.streets.slice(1));
    itinerary.stops.push(...more.stops.map((stop) => ({ ...stop, step: base + stop.step, leaves: after + stop.leaves })));
    return next;
  }
}
