import { parseCars, type Car } from './cars.ts';
import { parseHandling, specOf, type Handling } from './handling.ts';
import type { VehicleSpec } from './vehicle-spec.ts';

/** All cars of the game together with their handling. */
export class Garage {
  /** Cars that the player may choose. */
  readonly cars: readonly Car[];
  /** These and the ones of the police. */
  readonly fleet: readonly Car[];
  readonly specs: ReadonlyMap<string, VehicleSpec>;
  private rules: Handling;

  constructor(cars: unknown, handling: unknown, service: readonly Car[] = []) {
    this.cars = parseCars(cars);
    this.fleet = [...this.cars, ...service];
    this.rules = parseHandling(handling);
    this.specs = new Map(this.fleet.map((car) => [car.id, specOf(car, this.rules)]));
  }

  get handling(): Handling {
    return this.rules;
  }

  /** Applies new rules to every car, also to those that are on the road right now. */
  set handling(rules: Handling) {
    this.rules = rules;
    for (const car of this.fleet) Object.assign(this.spec(car.id), specOf(car, rules));
  }

  car(id: string): Car {
    const found = this.fleet.find((car) => car.id === id);
    if (!found) throw new Error(`Unknown car "${id}"`);
    return found;
  }

  spec(id: string): VehicleSpec {
    const found = this.specs.get(id);
    if (!found) throw new Error(`Unknown car "${id}"`);
    return found;
  }
}
