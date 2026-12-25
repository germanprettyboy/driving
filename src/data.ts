import buses from '../data/buses.json';
import cars from '../data/cars.json';
import police from '../data/police.json';
import markings from '../data/markings.json';
import props from '../data/props.json';
import roads from '../data/roads.json';
import roofs from '../data/roofs.json';
import surfaces from '../data/surfaces.json';
import traffic from '../data/traffic.json';
import trains from '../data/trains.json';
import trams from '../data/trams.json';
import vehicles from '../data/vehicles.json';
import { parsePolice } from './ai/rules.ts';
import { busCars, busChoice, type BusSheet, type LineRule } from './city/bus-kinds.ts';
import { BusPlan, type BusesData } from './city/bus-plan.ts';
import type { BusService } from './city/buses.ts';
import { serviceCars, trafficMix, type TrafficCar, type TrafficRules } from './city/fleet.ts';
import { Timetable, type TimetableData } from './city/timetable.ts';
import { parseTrains, type TrainSheet } from './city/train-kinds.ts';
import { TrainPlan, type TrainsData } from './city/train-plan.ts';
import { parseTrams, type TramSheet } from './city/tram-kinds.ts';
import { parseRoofs } from './map/roofs.ts';
import type { Catalog } from './map/types.ts';
import type { Car } from './physics/cars.ts';
import { Garage } from './physics/garage.ts';
import { parseHandling } from './physics/handling.ts';

export const POLICE = parsePolice(police);

export const GARAGE = new Garage(cars, vehicles, [...POLICE.cars, ...serviceCars(traffic as TrafficRules, props), ...busCars(buses as BusSheet)]);

export const CATALOG: Catalog = {
  surfaces,
  roads: roads as Catalog['roads'],
  props,
  vehicles: new Set(GARAGE.cars.map(({ id }) => id)),
  roofs: parseRoofs(roofs),
  markings,
};

/** Everybody one meets in the city. */
export function trafficOf(isDrawn?: (car: Car) => boolean): TrafficCar[] {
  return trafficMix(traffic as TrafficRules, props, GARAGE.cars, isDrawn);
}

/** The trams of a real city, from the timetable that was made for it. */
export function timetableOf(city: string, data: TimetableData): Timetable {
  return new Timetable(data, parseTrams((trams as unknown as Record<string, TramSheet>)[city]));
}

/** The trains of a real city. */
export function trainsOf(data: TrainsData): TrainPlan {
  return new TrainPlan(data, parseTrains(trains as unknown as TrainSheet));
}

/** The buses of a real city. */
export function busesOf(city: string, data: BusesData): BusService {
  return { plan: new BusPlan(data), choose: busChoice((buses as unknown as Record<string, LineRule[]>)[city]) };
}

if (import.meta.hot) {
  // Edited tuning values reach the running game without a restart.
  import.meta.hot.accept('../data/vehicles.json', (module) => {
    if (module) GARAGE.handling = parseHandling(module.default);
  });
}
