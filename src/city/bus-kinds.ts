import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Car } from '../physics/cars.ts';

/** One entry of `kinds` in data/buses.json. */
interface Sheet {
  name: string;
  length_m: number;
  power_hp: number;
  mass_kg: number;
  zero_to_100_s: number;
  stop_from_100_m: number;
  top_speed_kmh: number;
  drive: string;
  handling: number;
  durability: number;
  /** In front of the middle. */
  doors_m: number[];
  rear?: { length_m: number; mass_kg: number; reach_m: number; gap_m: number; axle_m: number; joint: string; doors_m: number[] };
}

export interface BusSheet {
  kinds: Record<string, Sheet>;
  width_m: number;
  liveries: string[];
}

/** Which buses run on the lines whose number matches, and how many of each: a kind with its colours, or the name of a prop. The first rule that fits counts. */
export interface LineRule {
  lines: string;
  buses: Record<string, number>;
}

const FIRST_NUMBER = 1200;

/** Folder of pictures that the game draws itself, see `render/bus-art.ts`. */
export const BUS_ART = 'buses/';

function idOf(bus: string): string {
  return bus.includes(' ') ? `bus_${bus.replace(' ', '_')}` : `traffic_${bus}`;
}

/** Every kind of bus in every colour as a car that can drive. */
export function busCars({ kinds, width_m, liveries }: BusSheet): Car[] {
  let number = FIRST_NUMBER;
  return Object.entries(kinds).flatMap(([kind, sheet]) => liveries.map((livery): Car => {
    const { rear } = sheet;
    const width = Math.round(width_m * M);
    const px = (metres: number): number => Math.round(metres * M);
    return {
      id: idOf(`${kind} ${livery}`), number: number++, name: sheet.name, group: 'Traffic', horsepower: sheet.power_hp, mass: sheet.mass_kg, sprint: sheet.zero_to_100_s, stop: sheet.stop_from_100_m,
      topKmh: sheet.top_speed_kmh, drive: sheet.drive as Car['drive'], engine: 'front', length: px(sheet.length_m), width, handling: sheet.handling, durability: sheet.durability, outline: null, beacon: null,
      sprite: `${BUS_ART}${livery} ${rear ? 'front' : 'whole'} ${px(sheet.length_m)}`, doors: sheet.doors_m.map(px), lit: true,
      ...(rear && { trailer: { length: px(rear.length_m), width, mass: rear.mass_kg, reach: px(rear.reach_m), gap: px(rear.gap_m), axle: px(rear.axle_m), sprite: `${BUS_ART}${livery} ${rear.joint} ${px(rear.length_m)}`, doors: rear.doors_m.map(px) } }),
    };
  }));
}

/** Says which bus serves a line. The same bus of the timetable always looks the same. */
export function busChoice(rules: readonly LineRule[]): (line: string, roll: number) => string {
  const read = rules.map(({ lines, buses }) => ({ fits: new RegExp(`^(${lines})$`), buses: Object.entries(buses).map(([bus, share]) => ({ id: idOf(bus), share })) }));
  return (line, roll) => {
    const buses = read.find(({ fits }) => fits.test(line))?.buses ?? read[read.length - 1].buses;
    let left = roll * buses.reduce((sum, { share }) => sum + share, 0);
    return (buses.find(({ share }) => (left -= share) < 0) ?? buses[0]).id;
  };
}
