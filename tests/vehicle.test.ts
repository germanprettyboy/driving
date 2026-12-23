import { describe, expect, it } from 'vitest';
import { angleDelta } from '../src/core/math.ts';
import { GARAGE } from '../src/data.ts';
import { slipFor, tyreForce } from '../src/physics/tyre.ts';
import type { DriveInput } from '../src/physics/vehicle.ts';
import { GRASS, TestTrack, wall } from './helpers.ts';

const DEGREE = Math.PI / 180;

function slipAngle(track: TestTrack): number {
  const { body } = track.vehicle;
  return Math.abs(angleDelta(body.angle, Math.atan2(body.vy, body.vx)));
}

/** Widest slip angle while driving on. */
function widest(track: TestTrack, seconds: number, input: Partial<DriveInput>): number {
  let worst = 0;
  track.run(seconds, input, () => {
    worst = Math.max(worst, slipAngle(track));
  });
  return worst;
}

describe('tyres', () => {
  it('push hardest at slip 1 and keep part of it while sliding', () => {
    expect(tyreForce(0, 0.8)).toBe(0);
    expect(tyreForce(1, 0.8)).toBe(1);
    expect(tyreForce(0.5, 0.8)).toBeCloseTo(0.8);
    expect(tyreForce(20, 0.8)).toBeGreaterThan(0.8);
    expect(tyreForce(20, 0.8)).toBeLessThan(0.85);
    for (const share of [0.1, 0.5, 0.9]) expect(tyreForce(slipFor(share), 0.8)).toBeCloseTo(share);
  });
});

describe('handling of an average car', () => {
  it('leans into its gears: hard at first, less in every higher one', () => {
    const track = new TestTrack();
    const { force } = track.vehicle.spec;
    track.run(0.5, { throttle: 1 });
    expect(track.vehicle.surge).toBeGreaterThan(0.45 * 9.81 * force);
    const pulls = new Map<number, number>();
    track.run(9, { throttle: 1 }, () => {
      const { gear, surge } = track.vehicle;
      pulls.set(gear, Math.max(pulls.get(gear) ?? 0, surge));
    });
    // Leaving out the gear it was in at the start of each measurement: the body still leans from the one before.
    const [first, , third, , fifth] = [...pulls.values()];
    expect(first).toBeGreaterThan(third);
    expect(third).toBeGreaterThan(fifth);
    expect(track.vehicle.shifts).toBeGreaterThanOrEqual(4);
  });

  it('stops pushing for a moment at every change of gear', () => {
    const track = new TestTrack();
    let pauses = 0;
    let before = 0;
    track.run(4, { throttle: 1 }, () => {
      const { shifting, surge } = track.vehicle;
      if (shifting > 0 && surge < before) pauses++;
      before = surge;
    });
    expect(pauses).toBeGreaterThan(5);
  });

  it('brakes from 100 km/h within 25 metres, then reverses', () => {
    const track = new TestTrack();
    track.until({ throttle: 1 }, () => track.kmh >= 100);
    const { x } = track.vehicle.body;
    track.until({ brake: 1 }, () => track.kmh < 1);
    expect((track.vehicle.body.x - x) / 20).toBeLessThan(25);
    track.run(2.5, { brake: 1 });
    expect(track.vehicle.gear).toBe(-1);
    expect(track.vehicle.forward).toBeLessThan(-100);
    expect(track.kmh).toBeLessThan(45);
  });

  it('rolls on without gas and stays put once it stands', () => {
    const track = new TestTrack();
    track.until({ throttle: 1 }, () => track.kmh >= 100);
    track.run(3);
    expect(track.kmh).toBeGreaterThan(65);
    track.until({ brake: 1 }, () => track.kmh < 3);
    track.run(3);
    expect(track.speed).toBeLessThan(0.5);
  });

  it('turns a street corner at 45 km/h', () => {
    const track = new TestTrack();
    track.until({ throttle: 1 }, () => track.kmh >= 45);
    track.run(1.2, { throttle: 0.2, steer: 1 });
    expect(track.vehicle.body.angle).toBeGreaterThan(85 * DEGREE);
  });

  it('answers steering at 200 km/h within a quarter of a second and does not spin', () => {
    const track = new TestTrack();
    track.until({ throttle: 1 }, () => track.kmh >= 200);
    track.run(0.25, { throttle: 1, steer: 1 });
    expect(track.vehicle.body.angle).toBeGreaterThan(4 * DEGREE);
    expect(widest(track, 3, { throttle: 1, steer: 1 })).toBeLessThan(14 * DEGREE);
  });

  it('drifts on the handbrake for as long as the gas holds it, and catches itself', () => {
    const track = new TestTrack();
    track.until({ throttle: 1 }, () => track.kmh >= 80);
    track.run(0.3, { throttle: 1, steer: 1, handbrake: true });
    expect(widest(track, 1, { throttle: 1, steer: 0.5 })).toBeGreaterThan(20 * DEGREE);
    expect(slipAngle(track)).toBeGreaterThan(12 * DEGREE);
    track.run(0.8, { throttle: 0.3 });
    expect(slipAngle(track)).toBeLessThan(5 * DEGREE);
    expect(track.kmh).toBeGreaterThan(50);
  });

  it('smokes its driven wheels when both pedals are down', () => {
    const track = new TestTrack('brawler').run(1.5, { throttle: 1, brake: 1 });
    expect(track.vehicle.rear.skid).toBeGreaterThan(0.8);
    expect(track.vehicle.front.skid).toBeLessThan(0.1);
    expect(track.kmh).toBeLessThan(30);
  });

  it('struggles on grass', () => {
    const [road, grass] = [new TestTrack(), new TestTrack()];
    grass.ground = GRASS;
    for (const track of [road, grass]) track.run(8, { throttle: 1 });
    expect(grass.kmh).toBeGreaterThan(40);
    expect(grass.kmh).toBeLessThan(road.kmh * 0.55);
  });

  it('does not spin on the spot when standing', () => {
    const track = new TestTrack().run(1, { steer: 1 });
    expect(Math.abs(track.vehicle.body.angle)).toBeLessThan(0.001);
  });

  it('steers the other way round in reverse, like a real car', () => {
    const track = new TestTrack().run(1.5, { brake: 1, steer: 1 });
    expect(track.vehicle.body.angle).toBeLessThan(-0.3);
  });

  it('runs the same every time', () => {
    const drive = (): number[] => {
      const { body } = new TestTrack().run(1, { throttle: 1 }).run(1, { throttle: 1, steer: 0.7 }).vehicle;
      return [body.x, body.y, body.angle, body.vx, body.vy];
    };
    expect(drive()).toEqual(drive());
  });

  it('does not pass through a thin wall at 400 km/h', () => {
    const track = new TestTrack('titan', [wall(3000, -1500, 20, 3000)]);
    track.vehicle.body.vx = (400 / 3.6) * 20;
    track.run(3, { throttle: 1 });
    expect(track.vehicle.body.x).toBeLessThan(3000 - 25);
  });
});

describe('a driver with arrow keys and slow reactions', () => {
  /** Follows a road with a bend, pressing keys fully or not at all, 0.2 s after seeing the reason. Returns the worst distance in m. */
  function follow(kmh: number, radius: number): number {
    const track = new TestTrack();
    track.until({ throttle: 1 }, () => track.kmh >= kmh);
    const { body } = track.vehicle;
    Object.assign(body, { x: 0, y: 0 });
    const lead = (kmh / 3.6) * 2;
    const road = [
      ...Array.from({ length: Math.round(lead) }, (_, i) => [i, 0]),
      ...Array.from({ length: Math.round((radius * Math.PI) / 2) }, (_, i) => [
        lead + radius * Math.sin(i / radius), radius * (1 - Math.cos(i / radius)),
      ]),
      ...Array.from({ length: 200 }, (_, i) => [lead + radius, radius + i]),
    ];
    const seen: number[] = [];
    let [at, worst, key] = [0, 0, 0];
    for (let step = 0; step < 1500 && at < road.length - 120; step++) {
      const [x, y, speed] = [body.x / 20, body.y / 20, track.speed / 20];
      const distance = (i: number): number => Math.hypot(road[i][0] - x, road[i][1] - y);
      while (at < road.length - 1 && distance(at + 1) <= distance(at)) at++;
      worst = Math.max(worst, distance(at));
      const [aimX, aimY] = road[Math.min(at + Math.round(5 + speed * 0.8), road.length - 1)];
      const off = angleDelta(Math.atan2(body.vy, body.vx), Math.atan2(aimY - y, aimX - x));
      seen.push((2 * Math.sin(off) * speed * speed) / (Math.hypot(aimX - x, aimY - y) * 9.81 * track.vehicle.spec.force));
      const wish = seen[Math.max(seen.length - 13, 0)];
      if (Math.abs(wish) > 0.35) key = Math.sign(wish);
      else if (Math.abs(wish) < 0.12 || wish * key < 0) key = 0;
      track.run(1 / 60, { steer: key, throttle: track.kmh < kmh ? 1 : 0 });
    }
    expect(at).toBeGreaterThanOrEqual(road.length - 120);
    return worst;
  }

  it.each([[50, 25], [100, 70], [130, 130], [200, 300], [250, 500]])('keeps to the road at %i km/h in a bend of %i m', (kmh, radius) => {
    expect(follow(kmh, radius)).toBeLessThan(9);
  });
});

describe('cars of different kinds', () => {
  const drift = (id: string): number => {
    const track = new TestTrack(id);
    track.until({ throttle: 1 }, () => track.kmh >= 80);
    track.run(0.3, { throttle: 1, steer: 1, handbrake: true }).run(1.5, { throttle: 1, steer: 1 });
    return slipAngle(track);
  };

  it('hold a drift with rear-wheel drive and pull themselves straight otherwise', () => {
    expect(drift('kaiser')).toBeGreaterThan(30 * DEGREE);
    expect(drift('stier')).toBeLessThan(8 * DEGREE);
    expect(drift('funke')).toBeLessThan(8 * DEGREE);
  });

  it('spin their wheels only where the drive goes', () => {
    const skids = (id: string): [number, number] => {
      let [front, rear] = [0, 0];
      const track = new TestTrack(id);
      track.run(1, { throttle: 1 }, () => {
        front = Math.max(front, track.vehicle.front.skid);
        rear = Math.max(rear, track.vehicle.rear.skid);
      });
      return [front, rear];
    };
    const [front, rear] = skids('brawler');
    expect(rear).toBeGreaterThan(0.2);
    expect(front).toBeLessThan(0.05);
    expect(GARAGE.spec('funke').frontDrive).toBe(1);
    expect(skids('funke')[1]).toBeLessThan(0.05);
  });
});
