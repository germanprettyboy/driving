import { lerp } from '../core/math.ts';

/**
 * How the traffic of a working day spreads over its 24 hours, in percent, as it was counted in many German cities: cars on main streets near the
 * centre, cars at the edge of town, trucks. From G. Schmidt and B. Thomas, "Hochrechnungsfaktoren für manuelle und automatische
 * Kurzzeitzählungen im Innerortsbereich", Forschung Straßenbau und Straßenverkehrstechnik 732, 1996, as the manual of the simulation SUMO quotes them.
 */
const TOWN = [0.8, 0.5, 0.4, 0.3, 0.4, 1.2, 4.5, 7.4, 6.6, 5.2, 5, 5, 5.2, 5.3, 5.6, 6.7, 8.4, 8.6, 7.4, 5, 3.9, 3, 2.1, 1.6];
const EDGE = [0.9, 0.5, 0.2, 0.2, 0.5, 1.3, 7, 9.3, 6.7, 4.2, 4, 3.8, 4.1, 4.6, 5, 6.7, 9.6, 9.2, 7.1, 4.8, 3.5, 2.7, 2.2, 1.9];
const TRUCKS = [0.3, 0.4, 0.4, 0.6, 0.8, 2, 4.8, 7.5, 9, 8.7, 9, 9, 7.5, 8.4, 7.8, 6.9, 5.4, 4, 2.7, 1.8, 1.2, 0.9, 0.6, 0.3];
/** The hour of an ordinary afternoon to which all others are compared. */
const USUAL = 13;

function share(row: readonly number[], hour: number): number {
  const at = (((hour - 0.5) % 24) + 24) % 24;
  const i = Math.floor(at);
  return lerp(row[i], row[(i + 1) % 24], at - i);
}

const compared = (row: readonly number[], hour: number): number => share(row, hour) / share(row, USUAL);

/** How many cars are on the way, 1 in the early afternoon. */
export function rush(hour: number, isFast = false): number {
  return compared(isFast ? EDGE : TOWN, hour);
}

/** How often one of them is a truck, 1 in the early afternoon. */
export function freight(hour: number): number {
  return compared(TRUCKS, hour) / rush(hour);
}
