import { expect } from 'vitest';
import { STEP } from '../src/config.ts';
import { PIXELS_PER_METRE } from '../src/core/units.ts';
import { CATALOG, GARAGE } from '../src/data.ts';
import { readMap } from '../src/map/load.ts';
import type { GameMap, MapInfo } from '../src/map/types.ts';
import type { Body } from '../src/physics/body.ts';
import { createPolygon, type Polygon } from '../src/physics/polygon.ts';
import { Physics } from '../src/physics/solver.ts';
import type { VehicleSpec } from '../src/physics/vehicle-spec.ts';
import { createVehicle, driveVehicle, NO_INPUT, type DriveInput, type Ground, type Vehicle } from '../src/physics/vehicle.ts';

export const ASPHALT: Ground = { front: { grip: 1, soft: 0 }, rear: { grip: 1, soft: 0 } };
export const GRASS: Ground = { front: { grip: 0.55, soft: 0.07 }, rear: { grip: 0.55, soft: 0.07 } };

export function wall(x: number, y: number, width: number, height: number): Polygon {
  return createPolygon([
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]);
}

export function speedOf(body: Body): number {
  return Math.hypot(body.vx, body.vy);
}

/** Drives one vehicle in an otherwise empty world. */
export class TestTrack {
  readonly vehicle: Vehicle;
  readonly physics: Physics;
  readonly others: Body[] = [];
  ground = ASPHALT;

  constructor(car: string | VehicleSpec = 'aal', walls: Polygon[] = [], angle = 0) {
    this.vehicle = createVehicle(1, typeof car === 'string' ? GARAGE.spec(car) : car, 0, 0, angle);
    this.physics = new Physics(walls);
  }

  run(seconds: number, input: Partial<DriveInput> = {}, each?: (time: number) => void): this {
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i++) {
      driveVehicle(this.vehicle, { ...NO_INPUT, ...input }, this.ground, STEP);
      this.physics.step([this.vehicle.body, ...this.others], STEP);
      each?.((i + 1) * STEP);
    }
    return this;
  }

  /** Drives until something is true. Returns the seconds it took. */
  until(input: Partial<DriveInput>, reached: () => boolean, longest = 40): number {
    let time = 0;
    while (!reached()) {
      if (time > longest) throw new Error(`Not reached within ${longest} s`);
      this.run(STEP, input);
      time += STEP;
    }
    return time;
  }

  /** px/s */
  get speed(): number {
    return speedOf(this.vehicle.body);
  }

  get kmh(): number {
    return (this.speed / PIXELS_PER_METRE) * 3.6;
  }
}

export const info: MapInfo = { name: 'Test', baseSurface: 'grass' };

type Properties = Record<string, string | number | boolean>;

/** A road object as Tiled writes it. */
export function road(type: string, points: [number, number][], properties: Properties = {}): object {
  const [[x, y]] = points;
  return {
    type, x, y,
    polyline: points.map(([px, py]) => ({ x: px - x, y: py - y })),
    properties: Object.entries(properties).map(([name, value]) => ({ name, value })),
  };
}

/** A Tiled map with the given object layers. Object numbers follow the order of the layers. */
export function tiled(layers: Record<string, object[]>, metres = 100): object {
  let id = 1;
  return {
    width: metres, height: 100, tilewidth: 20, tileheight: 20,
    layers: Object.entries(layers).map(([name, objects]) => ({
      name,
      type: 'objectgroup',
      objects: objects.map((object) => ({ id: id++, ...object })),
    })),
  };
}

export function load(layers: Record<string, object[]>, metres?: number): GameMap {
  const { map, problems } = readMap('test', info, tiled(layers, metres), CATALOG);
  expect(problems).toEqual([]);
  if (!map) throw new Error('No map');
  return map;
}
