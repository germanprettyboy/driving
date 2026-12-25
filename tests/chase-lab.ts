import { readFileSync } from 'node:fs';
import { Pilot, WAIT, type Errand } from '../src/ai/pilot.ts';
import { Senses } from '../src/ai/senses.ts';
import { Streets } from '../src/ai/streets.ts';
import { MapTerrain } from '../src/ai/terrain.ts';
import { TravelMap } from '../src/ai/travel-map.ts';
import { STARS } from '../src/ai/wanted.ts';
import { STEP } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { createRng } from '../src/core/rng.ts';
import { CATALOG, GARAGE, POLICE } from '../src/data.ts';
import { readMap } from '../src/map/load.ts';
import type { GameMap, MapInfo } from '../src/map/types.ts';
import { NO_INPUT, type DriveInput } from '../src/physics/vehicle.ts';
import { World } from '../src/sim/world.ts';

export function openMap(id: string): GameMap {
  const read = (file: string): unknown => JSON.parse(readFileSync(`maps/${id}/${file}`, 'utf8'));
  const { map } = readMap(id, read('map.json') as MapInfo, read('map.tmj'), CATALOG);
  if (!map) throw new Error(`${id} does not load`);
  return map;
}

export const CITY = openMap('hopfenstadt');

/** The city with police in it, and somebody who may flee from them. */
export class Chase {
  readonly world: World;
  readonly police: NonNullable<World['police']>;
  private readonly fugitive: { pilot: Pilot; senses: Senses; travel: TravelMap; streets: Streets; random: () => number; errand: Errand; pause: number };

  constructor(seed: number, car = 'aal', map = CITY) {
    this.world = new World(map, CATALOG, GARAGE.specs, POLICE, seed);
    if (!this.world.police) throw new Error('No police');
    this.police = this.world.police;
    if (car !== this.world.player.spec.id) this.world.changeCar(GARAGE.spec(car));
    const random = createRng(seed + 77);
    this.fugitive = {
      pilot: new Pilot(random), senses: new Senses(this.world.physics), travel: new TravelMap(new MapTerrain(map, CATALOG, [])),
      streets: new Streets(map), random, errand: WAIT, pause: 0,
    };
  }

  /** Gives the player so many stars. */
  want(level: number): this {
    this.police.wanted.points = 0;
    this.police.wanted.level = 0;
    this.police.wanted.add(STARS[level - 1]);
    this.police.quarry.update(this.world.player.body, true, 0, new Streets(this.world.map), STEP);
    return this;
  }

  /** Runs the world for some seconds or until `done`. Returns the seconds that passed. */
  run(seconds: number, controls: () => DriveInput = () => NO_INPUT, done: () => boolean = () => false): number {
    for (let i = 0; i < seconds / STEP; i++) {
      this.world.step(controls(), STEP);
      this.world.events.length = 0;
      if (done()) return i * STEP;
    }
    return seconds;
  }

  /** Pedals of a player who races from one end of the town to the other and never faster than `pace` m/s. */
  flee(pace: number): DriveInput {
    const { fugitive, world } = this;
    const { travel, streets, random, pilot, senses } = fugitive;
    const { body } = world.player;
    const { goal } = travel;
    travel.advance(20000);
    if (!travel.working && (!goal || Math.hypot(goal.x - body.x, goal.y - body.y) < 40 * M)) {
      const far = streets.spots.filter(({ x, y }) => Math.hypot(x - body.x, y - body.y) > 500 * M);
      travel.begin(far[Math.floor(random() * far.length)], 1e6);
    }
    if (goal && --fugitive.pause <= 0) {
      fugitive.pause = 12;
      fugitive.errand = { way: travel.way(body.x, body.y, 170 * M), pace, arrive: pace, prey: null, press: false };
    }
    return pilot.drive(world.player, fugitive.errand, senses, STEP);
  }
}
