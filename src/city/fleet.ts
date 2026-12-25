import type { Catalog } from '../map/types.ts';
import { DRIVES, type Car } from '../physics/cars.ts';

/** One entry of data/traffic.json: vehicles whose pictures are props, and what their data sheet would say. */
interface TrafficClass {
  class: string;
  /** Names of props, `*` at the end stands for any colour. */
  props: string;
  not?: string;
  share: number;
  parks: number;
  /** Long ones stay on main streets. */
  streets?: 'main';
  /** Only where nobody knows the real timetable. */
  scheduled?: boolean;
  power_hp: number;
  mass_kg: number;
  zero_to_100_s: number;
  stop_from_100_m: number;
  top_speed_kmh: number;
  drive: string;
  handling: number;
  durability: number;
}

export interface TrafficRules {
  classes: TrafficClass[];
  cars: { share: number; parks: number };
  rare: { groups: string[]; share: number };
}

/** Somebody one may meet: how often on the road, how often at the kerb, and whether only on main streets. */
export interface TrafficCar {
  id: string;
  share: number;
  parks: number;
  main: boolean;
  /** Whether it only turns up by the timetable where there is one. */
  scheduled: boolean;
}

const FIRST_NUMBER = 1000;

function matches(name: string, words: string): boolean {
  return words.split(' ').some((word) => (word.endsWith('*') ? name.startsWith(word.slice(0, -1)) : name === word));
}

function kindsOf({ props, not = '' }: TrafficClass, catalog: Catalog['props']): string[] {
  const found = Object.keys(catalog).filter((name) => matches(name, props) && !(not && matches(name, not)));
  if (found.length === 0) throw new Error(`data/traffic.json: no prop is called ${props}`);
  return found;
}

/** Vans, trucks and buses as cars that can drive. */
export function serviceCars({ classes }: TrafficRules, props: Catalog['props']): Car[] {
  let number = FIRST_NUMBER;
  return classes.flatMap((sheet) => kindsOf(sheet, props).map((name): Car => {
    if (!DRIVES.includes(sheet.drive as Car['drive'])) throw new Error(`data/traffic.json: ${sheet.class} has no such drive`);
    const { sprite, length, width } = props[name];
    return {
      id: `traffic_${name}`, number: number++, name: sheet.class, group: 'Traffic', horsepower: sheet.power_hp, mass: sheet.mass_kg, sprint: sheet.zero_to_100_s, stop: sheet.stop_from_100_m,
      topKmh: sheet.top_speed_kmh, drive: sheet.drive as Car['drive'], engine: 'front', length, width, handling: sheet.handling, durability: sheet.durability, outline: null, beacon: null, sprite,
    };
  }));
}

/** Who drives and parks in the city. `isDrawn` leaves out cars without a picture. */
export function trafficMix(rules: TrafficRules, props: Catalog['props'], cars: readonly Car[], isDrawn: (car: Car) => boolean = () => true): TrafficCar[] {
  const everyday = cars.filter(isDrawn).map(({ id, group }) => ({ id, weight: rules.rare.groups.includes(group) ? rules.rare.share : 1 }));
  const sum = everyday.reduce((total, { weight }) => total + weight, 0);
  return [
    ...everyday.map(({ id, weight }) => ({ id, share: (rules.cars.share * weight) / sum, parks: (rules.cars.parks * weight) / sum, main: false, scheduled: false })),
    ...rules.classes.flatMap((sheet) => {
      const kinds = kindsOf(sheet, props);
      return kinds.map((name) => ({ id: `traffic_${name}`, share: sheet.share / kinds.length, parks: sheet.parks / kinds.length, main: sheet.streets === 'main', scheduled: sheet.scheduled ?? false }));
    }),
  ];
}

/** Draws lots. `roll` lies between 0 and 1. */
export function pickCar(fleet: readonly TrafficCar[], roll: number, weigh: (car: TrafficCar) => number): TrafficCar {
  let left = roll * fleet.reduce((sum, car) => sum + weigh(car), 0);
  return fleet.find((car) => (left -= weigh(car)) < 0) ?? fleet[0];
}

/** Colours a car may be painted in; 0 is the one in its picture. */
export const PAINTS = 8;

export function pickPaint(roll: number): number {
  return Math.floor(roll * PAINTS);
}
