import { describe, expect, it } from 'vitest';
import { Streets } from '../src/ai/streets.ts';
import { createUnit, type Unit } from '../src/ai/squad.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { GARAGE } from '../src/data.ts';
import type { Junction, Road } from '../src/map/types.ts';
import { Chase, CITY, openMap } from './chase-lab.ts';

const streets = new Streets(CITY);
const speedOf = ({ vehicle: { body } }: Unit): number => Math.hypot(body.vx, body.vy) / M;

describe('patrols drive like people who know the rules', () => {
  it.each([1, 4])('stay in lane, keep the limit and dent nothing (seed %i)', (seed) => {
    const chase = new Chase(seed);
    const { police } = chase;
    let [all, onStreet, between, inLane, tooFast, wrongSide, metres] = [0, 0, 0, 0, 0, 0, 0];
    let step = 0;
    chase.run(50, undefined, () => {
      if (++step % 6) return false;
      for (const unit of police.squad.units) {
        const { body, damage } = unit.vehicle;
        expect(damage.version).toBe(0);
        expect(unit.vehicle.alarm).toBe(false);
        all++;
        metres += speedOf(unit) / 10;
        const at = streets.at(body.x, body.y, Math.cos(body.angle), Math.sin(body.angle), 0);
        if (!at) continue;
        onStreet++;
        if (streets.toJunction(at.road, at.s) < 18 * M || speedOf(unit) < 2) continue;
        between++;
        const lanes = at.road.section.lanes.filter(({ direction }) => direction === at.direction);
        if (lanes.some(({ offset }) => Math.abs(offset - at.offset) < 1.1 * M)) inLane++;
        if (!at.road.oneway && at.offset * at.direction < -0.5 * M) wrongSide++;
        if (speedOf(unit) * 3.6 > at.road.speed + 12) tooFast++;
      }
      return false;
    });
    expect(metres).toBeGreaterThan(500);
    expect(onStreet / all).toBeGreaterThan(0.9);
    expect(inLane / between).toBeGreaterThan(0.8);
    expect(wrongSide / between).toBeLessThan(0.05);
    expect(tooFast).toBe(0);
  });

  it('wait at a junction for whoever has right of way', () => {
    // Finds a patrol on its way to a give way line, then sends the player along the road with priority.
    for (let seed = 1; seed < 12; seed++) {
      const chase = new Chase(seed);
      const { world, police } = chase;
      const found: { unit: Unit; x: number; y: number; dx: number; dy: number }[] = [];
      chase.run(40, undefined, () => {
        for (const unit of police.squad.units) {
          const { body } = unit.vehicle;
          const point = unit.route.find(({ gate }) => gate && !gate.passed);
          if (!point?.gate || point.gate.control !== 'give_way') continue;
          const away = Math.hypot(point.x - body.x, point.y - body.y) / M;
          if (away < 24 || away > 32 || speedOf(unit) < 6) continue;
          const arm = (point.gate.junction as Junction).arms.find(({ main, road }) => main && road !== (point.spot.road as Road).id);
          const road = CITY.roads.find(({ id }) => id === arm?.road);
          if (!arm || !road || arm.clear > 30 * M || road.path.length < 120 * M) continue;
          const { dx, dy } = road.path.at(arm.s);
          const lane = streets.lane({ road, s: arm.s, direction: 1 });
          const middle = road.path.beside(arm.s, lane);
          found.push({ unit, x: middle.x, y: middle.y, dx, dy });
          return true;
        }
        return false;
      });
      if (found.length === 0) continue;
      const [{ unit, x, y, dx, dy }] = found;
      const { body } = world.player;
      const pace = 11;
      let along = -58;
      let slowest = Infinity;
      let nearest = Infinity;
      chase.run(8, undefined, () => {
        along += pace / 60;
        const [px, py] = [x + dx * along * M, y + dy * along * M];
        Object.assign(body, { x: px, y: py, previousX: px, previousY: py, angle: Math.atan2(dy, dx), vx: dx * pace * M, vy: dy * pace * M, spin: 0 });
        slowest = Math.min(slowest, speedOf(unit));
        nearest = Math.min(nearest, Math.hypot(unit.vehicle.body.x - px, unit.vehicle.body.y - py) / M);
        return along > 25;
      });
      expect(slowest).toBeLessThan(1);
      expect(nearest).toBeGreaterThan(3);
      expect(unit.vehicle.damage.version).toBe(0);
      // Then it goes on.
      body.x = body.previousX = CITY.playerSpawn.x;
      body.y = body.previousY = CITY.playerSpawn.y;
      body.vx = body.vy = 0;
      chase.run(8, undefined, () => speedOf(unit) > 5);
      expect(speedOf(unit)).toBeGreaterThan(5);
      return;
    }
    throw new Error('No patrol came to a give way line');
  });

  it('come to a halt at a stop sign, in front of the line, even if nobody else is there', () => {
    const map = openMap('roadyard');
    const line = map.markings.stops.find(({ control }) => control === 'stop');
    const road = map.roads.find(({ id }) => id === line?.road);
    if (!line || !road) throw new Error('No stop sign');
    const chase = new Chase(1, 'aal', map);
    const { world, police } = chase;
    const { direction } = line;
    const s = line.s - direction * 32 * M;
    const { dx, dy } = road.path.at(s);
    const { x, y } = road.path.beside(s, new Streets(map).lane({ road, s, direction }));
    const vehicle = world.addVehicle(GARAGE.spec('patrol_estate'), x, y, Math.atan2(dy * direction, dx * direction));
    const unit = createUnit(vehicle, 'patrol', world.random);
    police.squad.units.push(unit);
    let stoodAt = Infinity;
    chase.run(14, undefined, () => {
      if (unit.waited > 0 && speedOf(unit) < 0.3 && stoodAt === Infinity) {
        const front = { x: vehicle.body.x + Math.cos(vehicle.body.angle) * vehicle.body.halfLength, y: vehicle.body.y + Math.sin(vehicle.body.angle) * vehicle.body.halfLength };
        const at = road.path.at(line.s);
        stoodAt = ((at.x - front.x) * dx + (at.y - front.y) * dy) * direction / M;
      }
      return stoodAt < Infinity && speedOf(unit) > 4;
    });
    expect(stoodAt).toBeGreaterThan(-0.3);
    expect(stoodAt).toBeLessThan(2.5);
    expect(speedOf(unit)).toBeGreaterThan(4);
  });
});
