import cars from '../data/cars.json';
import police from '../data/police.json';
import markings from '../data/markings.json';
import props from '../data/props.json';
import roads from '../data/roads.json';
import roofs from '../data/roofs.json';
import surfaces from '../data/surfaces.json';
import vehicles from '../data/vehicles.json';
import { parsePolice } from './ai/rules.ts';
import { parseRoofs } from './map/roofs.ts';
import type { Catalog } from './map/types.ts';
import { Garage } from './physics/garage.ts';
import { parseHandling } from './physics/handling.ts';

export const POLICE = parsePolice(police);

export const GARAGE = new Garage(cars, vehicles, POLICE.cars);

export const CATALOG: Catalog = {
  surfaces,
  roads: roads as Catalog['roads'],
  props,
  vehicles: new Set(GARAGE.cars.map(({ id }) => id)),
  roofs: parseRoofs(roofs),
  markings,
};

/** Cars that people leave at the kerb: nobody parks a racing car there. */
export const PARKED = GARAGE.cars.filter(({ group }) => !['Hypercar', 'Supercar', 'Rally and track'].includes(group)).map(({ id }) => id);

if (import.meta.hot) {
  // Edited tuning values reach the running game without a restart.
  import.meta.hot.accept('../data/vehicles.json', (module) => {
    if (module) GARAGE.handling = parseHandling(module.default);
  });
}
