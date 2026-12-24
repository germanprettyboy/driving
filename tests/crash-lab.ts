import { CATALOG, GARAGE } from '../src/data.ts';
import { readMap } from '../src/map/load.ts';
import { NO_INPUT } from '../src/physics/vehicle.ts';
import { World } from '../src/sim/world.ts';
import { info, tiled } from './helpers.ts';

const M = 20;

/** An empty plain with one obstacle right of the car, which starts just in front of it. */
export function crash(kmh: number, options: { into?: 'wall' | 'tree' | 'lamp' | 'car' | 'side'; angle?: number; offset?: number; car?: string; other?: string; god?: boolean } = {}): World {
  const { into = 'wall', angle = 0, offset = 0, car = 'aal', other = 'aal', god = false } = options;
  const [x, y] = [1000, 1000];
  const layers: Record<string, object[]> = {
    buildings: into === 'wall' ? [{ type: 'flat', x: x + 100, y: 500, width: 200, height: 1000 }] : [],
    props: into === 'tree' || into === 'lamp' ? [{ type: into, x: x + 100, y: y + offset, point: true }] : [],
    spawns: [
      { type: 'player', x, y, point: true, rotation: angle, properties: [{ name: 'vehicle', value: car }] },
      ...(into === 'car' || into === 'side'
        ? [{ type: 'vehicle', x: x + 140, y: y + offset, point: true, rotation: into === 'side' ? 90 : 0, properties: [{ name: 'vehicle', value: other }] }] : []),
    ],
  };
  const { map, problems } = readMap('test', info, tiled(layers), CATALOG);
  if (!map) throw new Error(problems.join('\n'));
  const world = new World(map, CATALOG, GARAGE.specs);
  world.driver.invincible = god;
  const { body } = world.player;
  const speed = (kmh / 3.6) * M;
  Object.assign(body, { vx: speed * Math.cos(body.angle), vy: speed * Math.sin(body.angle) });
  world.player.front.tread = world.player.rear.tread = kmh / 3.6;
  for (let i = 0; i < 60; i++) world.step(NO_INPUT, 1 / 60);
  return world;
}
