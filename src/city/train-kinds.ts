import { PIXELS_PER_METRE as M } from '../core/units.ts';

/** Shape of an end of a car seen from above, `none` where the next one follows. */
export type Nose = 'round' | 'sharp' | 'flat' | 'none';

/** Rows of machines, a smooth roof with few of them, or one with ribs along it. */
export type Roof = 'machines' | 'smooth' | 'ribbed';

/** What is never taken apart, as in data/trains.json: metres and tonnes. */
interface Unit {
  livery: string;
  /** What is on the roof, `machines` if nothing is said. */
  roof?: Roof;
  width: number;
  mass: number;
  nose: Nose;
  /** Where there are cabs; at both ends if nothing is said. */
  cabs?: 'rear' | 'none';
  /** Two neighbours stand on one bogie. */
  shared?: boolean;
  /** Length of each car. */
  parts: number[];
  /** Doors on each side of a car. */
  doors: number;
  /** Cars with a pantograph. */
  arms: number[];
}

export interface TrainSheet {
  units: Record<string, Unit>;
  /** Units that are coupled to a train, from front to back. */
  trains: Record<string, string[]>;
}

/** One car of a train, in px and kg. */
export interface TrainPart {
  /** Name of its picture. */
  look: string;
  livery: string;
  roof: Roof;
  length: number;
  width: number;
  /** How far its middle lies behind the front of the train. */
  behind: number;
  mass: number;
  /** From its middle to where the rails carry it, in front and behind. */
  front: number;
  rear: number;
  ends: readonly [front: Nose, rear: Nose];
  arm: boolean;
  doors: number;
  /** What joins it to the car in front. */
  joint: 'bellows' | 'coupling' | null;
}

export interface TrainKind {
  id: string;
  length: number;
  width: number;
  parts: readonly TrainPart[];
}

/** From the end of a car to its bogie in m if neighbours share the others, and the share of a car from its middle to a bogie of its own. */
const OVERHANG = 3.4;
const BOGIES = 0.36;

export function parseTrains({ units, trains }: TrainSheet): ReadonlyMap<string, TrainKind> {
  return new Map(Object.entries(trains).map(([id, names]) => {
    let behind = 0;
    const parts: TrainPart[] = [];
    for (const name of names) {
      const { livery, roof = 'machines', width, mass, nose, cabs, shared = false, parts: lengths, doors, arms } = units[name];
      const whole = lengths.reduce((sum, length) => sum + length, 0);
      lengths.forEach((length, i) => {
        const [isFirst, isLast] = [i === 0, i === lengths.length - 1];
        const reach = (isOuter: boolean): number => (shared ? length / 2 - (isOuter ? OVERHANG : 0) : length * BOGIES);
        const ends = [isFirst && !cabs ? nose : 'none', isLast && cabs !== 'none' ? nose : 'none'] as const;
        const before = parts[parts.length - 1];
        parts.push({
          look: `${name} ${i}`, livery, roof, length: Math.round(length * M), width: Math.round(width * M), behind: (behind + length / 2) * M, mass: (mass * 1000 * length) / whole, front: reach(isFirst) * M, rear: reach(isLast) * M,
          ends, arm: arms.includes(i), doors, joint: !before ? null : !isFirst || (before.ends[1] === 'none' && ends[0] === 'none') ? 'bellows' : 'coupling',
        });
        behind += length;
      });
    }
    return [id, { id, length: behind * M, width: Math.max(...parts.map((part) => part.width)), parts }];
  }));
}
