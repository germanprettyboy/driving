import { angleDelta } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';
import type { Track } from './tile.ts';
import type { Journey, Timetable } from './timetable.ts';

/** Slowest pace in a bend in m/s, and the sideways push in m/s² that standing passengers bear. */
const SLOWEST = 4.2;
const SIDEWAYS = 0.9;
const DM = M / 10;
/** Two trams get past each other where the middles of their tracks are farther apart than their width less this many px. */
export const TIGHT = 4;

interface TrackPoint extends Point {
  s: number;
  /** m/s that the place allows. */
  pace: number;
  level: number;
}

interface Joint {
  track: Track;
  /** 0 where the line of the track begins, 1 where it ends. */
  end: 0 | 1;
}

/** The rails around the player. */
export class Rails {
  readonly tracks = new Map<number, Track>();
  readonly nodes = new Map<number, Joint[]>();

  add(tracks: readonly Track[]): void {
    for (const track of tracks) {
      if (this.tracks.has(track.id) || track.points.length < 2) continue;
      this.tracks.set(track.id, track);
      ([track.a, track.b] as const).forEach((id, end) => {
        const node = this.nodes.get(id);
        const joint: Joint = { track, end: end as 0 | 1 };
        if (node) node.push(joint);
        else this.nodes.set(id, [joint]);
      });
    }
  }

  remove(tracks: readonly Track[]): void {
    for (const { id } of tracks) {
      const track = this.tracks.get(id);
      if (!track) continue;
      this.tracks.delete(id);
      for (const node of [track.a, track.b]) {
        const rest = (this.nodes.get(node) ?? []).filter((joint) => joint.track !== track);
        if (rest.length > 0) this.nodes.set(node, rest);
        else this.nodes.delete(node);
      }
    }
  }

  /** A place on a track, `share` of the way along it as somebody goes who enters it like the numbers of `Journey.way` say. Null if it is not loaded. */
  placeOn(number: number, share: number): Point | null {
    const track = this.tracks.get(Math.abs(number) - 1);
    if (!track) return null;
    const { points } = track;
    const lengths = points.slice(1).map(({ x, y }, i) => Math.hypot(x - points[i].x, y - points[i].y));
    let left = lengths.reduce((sum, length) => sum + length, 0) * (number > 0 ? share : 1 - share);
    for (let i = 0; i < lengths.length; i++) {
      if (left <= lengths[i] || i === lengths.length - 1) {
        const t = left / (lengths[i] || 1);
        return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
      }
      left -= lengths[i];
    }
    return points[0];
  }
}

export interface LineStop {
  s: number;
  /** Seconds from the start of the journey. */
  due: number;
  /** A trip begins here. */
  first: boolean;
  /** The driver changes ends here. */
  turns: boolean;
  /** The tram takes a break here, away from all platforms. */
  rests: boolean;
}

/** Single track that trams use in both directions: its pieces, numbered as in `Journey.way`, and where on the line they lie. */
export interface Single {
  from: number;
  to: number;
  pieces: { number: number; from: number; to: number }[];
  /** The way of the tram ends on it, as far as it is known: it will go back from there. */
  ends: boolean;
  /** How far a tram that has to wait may go without standing in the way of those that come out of it. */
  wait: number;
}

/** The way of one tram as a line, with bends and stops. It follows a journey, and any track once that is over. */
export class Line {
  points: TrackPoint[] = [];
  stops: LineStop[] = [];
  singles: Single[] = [];
  /** Nothing comes after the last point: there are no more rails, or the tram goes back from there. */
  ended = false;
  readonly journey: Journey;
  private readonly rails: Rails;
  private readonly timetable: Timetable;
  private readonly random: Rng;
  private readonly limit: (x: number, y: number) => number;
  /** Next track of the journey, and the last one that is laid out. */
  private index: number;
  private last: { track: Track; direction: 1 | -1 } | null = null;
  /** Next stop of the journey that is not laid out. */
  private stop = 0;
  /** Where each track of the journey begins on this line. */
  private readonly begins: number[] = [];
  /** Whether it is marked where the driver changes ends. */
  private marked = false;
  /** Up to which track of the journey `singles` is known. */
  private known = 0;

  /** Begins with one track of the journey. `limit` tells how fast a tram may go at a place. */
  constructor(rails: Rails, timetable: Timetable, random: Rng, limit: (x: number, y: number) => number, journey: Journey, index: number) {
    this.rails = rails;
    this.timetable = timetable;
    this.random = random;
    this.limit = limit;
    this.journey = journey;
    this.index = index;
    while (this.stop < journey.stops.length && journey.stops[this.stop].index < index) this.stop++;
  }

  get length(): number {
    return this.points[this.points.length - 1]?.s ?? 0;
  }

  /** Lays out tracks up to a place, as far as they are loaded. */
  grow(s: number): void {
    const { journey, rails } = this;
    for (let i = 0; i < 90 && !this.ended && this.length < s; i++) {
      if (this.index < journey.way.length) {
        const number = journey.way[this.index];
        const track = rails.tracks.get(Math.abs(number) - 1);
        if (!track) return;
        this.append(track, number > 0 ? 1 : -1, this.index++);
      } else {
        // Out of service any way will do.
        const next = this.last && !journey.turn ? this.next(this.last.track, this.last.direction) : null;
        if (next) this.append(next.track, next.end === 0 ? 1 : -1, -1);
        else this.ended = true;
      }
    }
  }

  /** Forgets what lies behind a place. */
  prune(s: number): void {
    this.singles = this.singles.filter(({ to }) => to > s);
    let count = 0;
    while (count < this.points.length - 2 && this.points[count + 1].s < s) count++;
    if (count > 80) this.points.splice(0, count);
  }

  /** Place on the line; before its start or beyond its end it goes on straight. */
  at(s: number): { x: number; y: number; level: number } {
    const { points } = this;
    let [low, high] = [0, points.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle].s <= s) low = middle;
      else high = middle;
    }
    const [a, b] = [points[low], points[high]];
    const share = (s - a.s) / (b.s - a.s || 1);
    return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, level: share < 0.5 ? a.level : b.level };
  }

  /** The place on the line that is closest to another one. */
  nearest(x: number, y: number): number {
    let [best, least] = [0, Infinity];
    for (let i = 0; i + 1 < this.points.length; i++) {
      const [a, b] = [this.points[i], this.points[i + 1]];
      const length = b.s - a.s || 1;
      const along = ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length;
      const t = Math.min(Math.max(along, i === 0 ? -Infinity : 0), length);
      const off = Math.hypot(a.x + ((b.x - a.x) * t) / length - x, a.y + ((b.y - a.y) * t) / length - y);
      if (off < least) [best, least] = [a.s + t, off];
    }
    return best;
  }

  private next(track: Track, direction: 1 | -1): Joint | null {
    const [a, b] = this.points.slice(-2);
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    const options: { joint: Joint; score: number }[] = [];
    for (const joint of this.rails.nodes.get(direction > 0 ? track.b : track.a) ?? []) {
      const { track: other, end } = joint;
      if (other === track || (end === 0 ? other.heading < 0 : other.heading > 0)) continue;
      const line = end === 0 ? other.points : [...other.points].reverse();
      const turn = Math.abs(angleDelta(heading, Math.atan2(line[1].y - line[0].y, line[1].x - line[0].x)));
      if (turn < 0.7) options.push({ joint, score: 1 / (0.12 + turn) });
    }
    let left = this.random() * options.reduce((sum, { score }) => sum + score, 0);
    return (options.find(({ score }) => (left -= score) < 0) ?? options[0])?.joint ?? null;
  }

  /** Lays out one more track. `index` is its place in the journey, -1 for none. */
  private append(track: Track, direction: 1 | -1, index: number): void {
    const { points, journey, stops } = this;
    this.last = { track, direction };
    const line = direction > 0 ? track.points : [...track.points].reverse();
    const first = points.length;
    const start = this.length;
    const { level } = track;
    for (const { x, y } of line) {
      const last = points[points.length - 1];
      const step = last ? Math.hypot(x - last.x, y - last.y) : 0;
      if (last && step < 2) continue;
      // Long straight pieces are cut, so that bends show their true radius.
      const pieces = Math.max(Math.ceil(step / (4 * M)), 1);
      for (let i = 1; i <= pieces; i++) {
        const share = i / pieces;
        const [px, py] = last ? [last.x + (x - last.x) * share, last.y + (y - last.y) * share] : [x, y];
        points.push({ x: px, y: py, s: last ? last.s + step * share : 0, pace: this.limit(px, py), level });
      }
    }
    for (let i = Math.max(first - 3, 1); i < points.length - 1; i++) {
      const [a, b, c] = [points[Math.max(i - 2, 0)], points[i], points[Math.min(i + 2, points.length - 1)]];
      const turn = Math.abs(angleDelta(Math.atan2(b.y - a.y, b.x - a.x), Math.atan2(c.y - b.y, c.x - b.x)));
      if (turn > 0.02) b.pace = Math.min(b.pace, Math.max(Math.sqrt((SIDEWAYS * (c.s - a.s)) / 2 / M / turn), SLOWEST));
    }
    if (index < 0) return;
    this.begins[index] = start;
    do {
      for (; this.stop < journey.stops.length && journey.stops[this.stop].index <= index; this.stop++) {
        const { index: on, at, due, first: isFirst, rests } = journey.stops[this.stop];
        stops.push({ s: Math.min((this.begins[on] ?? start) + at * DM, this.length), due, first: isFirst, turns: false, rests });
      }
      // What comes after the last stop has to be known before the tram gets there.
    } while ((this.stop === journey.stops.length || index >= journey.way.length - 1) && !journey.turn && this.timetable.extend(journey));
    this.watchFor(index, start);
    const { turn } = journey;
    if (!turn || this.marked) return;
    if (!turn.tail) {
      if (stops.length > 0) stops[stops.length - 1].turns = true;
    } else if (turn.tail.index in this.begins) {
      // The tail has to be past the switch before the tram can go back.
      stops.push({ s: this.begins[turn.tail.index] + turn.tail.at * DM + journey.kind.length + 3 * M, due: 0, first: false, turns: true, rests: false });
    } else return;
    this.marked = true;
  }

  /** Notes a stretch of single track as a whole where it begins, however much of it is laid out by then. */
  private watchFor(index: number, start: number): void {
    const { journey: { way }, singles, timetable } = this;
    if (index < this.known) return;
    let last = singles[singles.length - 1];
    if (!timetable.isSingle(way[index])) {
      if (last && index === this.known) last.ends = false;
      return;
    }
    // It may go on where the way ended until now.
    if (!last?.ends || index > this.known) singles.push(last = { from: start, to: start, pieces: [], ends: false, wait: this.clearOf(start, way[index], way[index - 1] ?? 0) });
    for (this.known = index; this.known < way.length && timetable.isSingle(way[this.known]); this.known++) {
      const to = last.to + timetable.lengthOf(way[this.known]) * DM;
      last.pieces.push({ number: way[this.known], from: last.to, to });
      last.to = to;
    }
    last.ends = this.known === way.length;
  }

  /** Where a tram has to stop before a switch to leave room on all other tracks that meet there. */
  private clearOf(from: number, first: number, own: number): number {
    const wide = this.journey.kind.width - TIGHT;
    const track = this.rails.tracks.get(Math.abs(first) - 1);
    const joints = track ? this.rails.nodes.get(first > 0 ? track.a : track.b) ?? [] : [];
    const others = joints.filter((joint) => joint.track !== track && joint.track.id !== Math.abs(own) - 1).map(({ track: { points }, end }) => (end === 0 ? points : [...points].reverse()));
    const isClose = (x: number, y: number): boolean => others.some((points) => {
      for (let i = 0; i + 1 < points.length; i++) {
        const [a, b] = [points[i], points[i + 1]];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const t = Math.min(Math.max(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0), 1);
        if (Math.hypot(a.x + dx * t - x, a.y + dy * t - y) < wide) return true;
      }
      return false;
    });
    for (let s = from; s > from - 60 * M; s -= M) {
      const { x, y } = this.at(s);
      if (!isClose(x, y)) return s;
    }
    return from;
  }
}
