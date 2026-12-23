import { describe, expect, it } from 'vitest';
import { Streets } from '../src/ai/streets.ts';
import type { Unit } from '../src/ai/squad.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { Chase, CITY } from './chase-lab.ts';

const streets = new Streets(CITY);

describe('a pursuit', () => {
  // Seeds whose driver keeps moving: whoever is caught early gives too few samples.
  it.each([1, 4])('stays on the street as long as the player does (seed %i)', (seed) => {
    const chase = new Chase(seed).want(2);
    let [all, onStreet] = [0, 0];
    let step = 0;
    chase.run(30, () => chase.flee(30), () => {
      const { quarry } = chase.police;
      if (++step % 6 || quarry.offStreet > 0 || quarry.caught) return false;
      for (const { vehicle: { body }, role } of chase.police.squad.units) {
        if (role === 'wreck' || role === 'block') continue;
        all++;
        if (streets.at(body.x, body.y, body.vx, body.vy, 0)) onStreet++;
      }
      return false;
    });
    expect(all).toBeGreaterThan(200);
    expect(onStreet / all).toBeGreaterThan(0.7);
  });

  it('never lets cars appear or vanish where the player could see it', () => {
    const chase = new Chase(2).want(5);
    const { world, police } = chase;
    const known = new Map<Unit, number>();
    let arrived = 0;
    chase.run(30, () => chase.flee(34), () => {
      const { body } = world.player;
      const away = ({ vehicle }: Unit): number => Math.hypot(vehicle.body.x - body.x, vehicle.body.y - body.y) / M;
      for (const unit of police.squad.units) {
        if (!known.has(unit)) {
          arrived++;
          expect(away(unit)).toBeGreaterThan(100);
        }
        known.set(unit, away(unit));
      }
      for (const [unit, last] of known) {
        if (police.squad.units.includes(unit)) continue;
        expect(last).toBeGreaterThan(100);
        known.delete(unit);
      }
      return false;
    });
    expect(arrived).toBeGreaterThan(8);
  });

  it.each([[1, 95, 100], [5, 0, 60]])('pins somebody who gives up, %i stars leave %i to %i health', (level, least, most) => {
    const left = [2, 3, 4].map((seed) => {
      const chase = new Chase(seed).want(level);
      const { driver } = chase.world;
      chase.run(40, undefined, () => driver.dead || chase.police.captured);
      expect(chase.police.quarry.caught || driver.dead).toBe(true);
      return driver.dead ? 0 : driver.health;
    });
    const mean = left.reduce((sum, health) => sum + health, 0) / left.length;
    expect(mean).toBeGreaterThanOrEqual(least);
    expect(mean).toBeLessThanOrEqual(most);
  });

  it('puts road blocks across the street from three stars on', () => {
    const chase = new Chase(3).want(4);
    let blocked = 0;
    chase.run(40, () => chase.flee(34), () => {
      const cars = chase.police.squad.units.filter(({ role }) => role === 'block').length;
      blocked = Math.max(blocked, cars);
      return blocked > 1 && chase.police.spikes.length > 0;
    });
    expect(blocked).toBeGreaterThan(1);
    expect(chase.police.spikes.length).toBeGreaterThan(0);
  });

  it('brings the helicopter at four stars, which sees behind houses', () => {
    const chase = new Chase(1).want(4);
    const { helicopter } = chase.police;
    const { body } = chase.world.player;
    chase.run(20, undefined, () => helicopter.sees(body.x, body.y));
    expect(helicopter.flying).toBe(true);
    expect(chase.police.inSight).toBe(true);
  });

  it('ends for good at a new start or when switched off', () => {
    const chase = new Chase(2).want(5);
    const { world, police } = chase;
    chase.run(10);
    expect(police.squad.units.length).toBeGreaterThan(2);
    const before = world.vehicles.length - police.squad.units.length;
    world.resetPlayer();
    expect(police.squad.units).toHaveLength(0);
    expect(world.vehicles).toHaveLength(before);
    expect(police.level).toBe(0);
    expect(police.helicopter.flying).toBe(false);
    police.enabled = false;
    chase.run(5);
    expect(police.squad.units).toHaveLength(0);
  });

  it('runs the same way twice', () => {
    const place = (): number[] => {
      const chase = new Chase(7).want(4);
      chase.run(15, () => chase.flee(34));
      return chase.world.vehicles.flatMap(({ body }) => [body.x, body.y, body.angle]);
    };
    expect(place()).toEqual(place());
  });
});
