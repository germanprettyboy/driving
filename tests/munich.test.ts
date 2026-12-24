import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickCar } from '../src/city/fleet.ts';
import { Motorist } from '../src/city/motorist.ts';
import { likes, Route } from '../src/city/route.ts';
import { readPack } from '../src/city/tile.ts';
import type { CityWay } from '../src/city/ways.ts';
import { CITIES, creditsOf, START_MAP } from '../src/config.ts';
import { createRng } from '../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { CATALOG, GARAGE, POLICE, trafficOf } from '../src/data.ts';
import type { Impact } from '../src/physics/solver.ts';
import { NO_INPUT } from '../src/physics/vehicle.ts';
import { CityLab, INDEX, packOf } from './city-lab.ts';

const SIZE = INDEX.tile * M;
const CITY_START = CITIES.munich.start;

function* packs(): Generator<{ name: string; column: number; row: number }> {
  for (let y = INDEX.top; y < INDEX.bottom; y += INDEX.pack) {
    for (let x = INDEX.left; x < INDEX.right; x += INDEX.pack) {
      yield { name: `${x / INDEX.pack}_${y / INDEX.pack}`, column: (x - INDEX.left) / INDEX.tile, row: (y - INDEX.top) / INDEX.tile };
    }
  }
}

/** Lets a driver of the traffic steer the player along a road. */
function ride(lab: CityLab, road: CityWay, seconds: number, watch: () => boolean): boolean {
  const { player } = lab.world;
  const route = new Route(lab.city.ways, () => 0, { road, s: 0, direction: 1 }, 0, 1);
  route.grow(60 * M);
  const [a, b] = route.points;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  Object.assign(player.body, { x: a.x, y: a.y, previousX: a.x, previousY: a.y, angle, vx: 0, vy: 0 });
  const driver = new Motorist(player, route, createRng(1), 0);
  for (let i = 0; i < seconds * 60; i++) {
    route.grow(driver.s + 150 * M);
    driver.index -= route.prune(driver.index);
    lab.step(driver.drive(1 / 60));
    lab.world.events.length = 0;
    if (watch()) return true;
  }
  return false;
}

describe('the city from map data', () => {
  it('is where the game starts and names its source', () => {
    expect(Object.keys(CITIES)).toContain(START_MAP);
    for (const [id, survey] of [['munich', 'Bayerische Vermessungsverwaltung'], ['heidelberg', 'LGL-BW']]) {
      const credits = creditsOf(id).join(' ');
      for (const name of ['OpenStreetMap contributors', 'Overture', survey, 'GTFS.de']) expect(credits).toContain(name);
      expect(readFileSync(`public/${id}/README.md`, 'utf8')).toContain(survey);
    }
    for (const file of ['README.md', 'public/munich/README.md', 'public/heidelberg/README.md']) {
      const text = readFileSync(file, 'utf8');
      expect(text).toContain('OpenStreetMap');
      expect(text).toContain('ODbL');
    }
  });

  it('covers 34 x 30 km without a gap', () => {
    expect([INDEX.right - INDEX.left, INDEX.bottom - INDEX.top]).toEqual([34000, 30000]);
    for (const { name } of packs()) expect(existsSync(`public/munich/${name}.bin`), name).toBe(true);
  });

  it('has a place for every kind of thing there is a picture of', { timeout: 240_000 }, () => {
    const used = new Set<number>(INDEX.trees.flat().map(([kind]) => kind));
    let [streets, tracks, houses] = [0, 0, 0];
    for (const { name, column, row } of packs()) {
      for (const tile of readPack(packOf(name) as Uint8Array, INDEX, column, row, SIZE)) {
        for (const { kind } of tile.props) used.add(kind);
        streets += tile.edges.length;
        tracks += tile.tracks.length;
        houses += tile.houses.length;
      }
    }
    const rolling = new Set(trafficOf().map(({ id }) => id.replace('traffic_', '')));
    const missing = Object.keys(CATALOG.props).filter((kind) => !used.has(INDEX.props.indexOf(kind)) && !rolling.has(kind));
    expect(missing).toEqual([]);
    expect(streets).toBeGreaterThan(50_000);
    expect(tracks).toBeGreaterThan(1000);
    expect(houses).toBeGreaterThan(300_000);
  });

  it('keeps only what is near', { timeout: 60_000 }, () => {
    const lab = new CityLab(CITY_START.x, CITY_START.y, CITY_START.angle);
    lab.step();
    const before = lab.world.bodies.length;
    expect(before).toBeGreaterThan(200);
    Object.assign(lab.world.player.body, { x: CITY_START.x - 60_000, y: CITY_START.y });
    for (let i = 0; i < 240; i++) lab.step();
    expect(lab.city.ground.tiles.size).toBeLessThan(20);
    expect(lab.world.bodies.length).toBeLessThan(3000);
    const { x, y } = lab.world.player.body;
    for (const { body } of lab.world.props) expect(Math.hypot(body.x - x, body.y - y)).toBeLessThan(700 * M);
  });

  it('has tunnels one drives into and bridges one drives over', { timeout: 60_000 }, () => {
    for (const [x, y, level] of [[368065, 302930, -1], [377455, 332338, 1]]) {
      const lab = new CityLab(x, y, 0);
      if (lab.world.traffic) lab.world.traffic.enabled = false;
      if (lab.world.trams) lab.world.trams.enabled = false;
      const { nodes } = lab.city.ways;
      // A road on the ground that leads there.
      const leads = [...nodes.values()].flatMap(({ arms }) => {
        const there = arms.find(({ way, end }) => Math.sign(way.edge.level) === level && way.edge.lanes[0] > 1 && (end === 0 || !way.oneway));
        return there ? arms.filter(({ way, end }) => way.edge.level === 0 && end === 1 && way.path.length > 15 * M && likes(way.edge.kind) >= 3) : [];
      });
      expect(leads.length).toBeGreaterThan(0);
      const { body } = lab.world.player;
      const isThere = (): boolean => (level < 0 ? body.under : body.up);
      expect(leads.some(({ way }) => ride(lab, way, 40, isThere)), `level ${level}`).toBe(true);
    }
  });
});

describe('everyday traffic', () => {
  it('fills the streets, moves on, stays on the right and rarely bumps', { timeout: 120_000 }, () => {
    let bumps = 0;
    for (const [x, y] of [[360000, 326000], [438000, 317000]]) {
      const lab = new CityLab(x, y, 0);
      const { world, city } = lab;
      const { motorists } = world.traffic as NonNullable<typeof world.traffic>;
      let [right, seen, speed] = [0, 0, 0];
      for (let i = 0; i < 60 * 60; i++) {
        lab.step();
        bumps += world.events.filter(({ type }) => type === 'crash').length;
        world.events.length = 0;
        if (i % 120 !== 0 || i < 600) continue;
        for (const { vehicle: { body }, speed: pace } of motorists) {
          speed += pace;
          seen++;
          const spot = city.ways.at(body.x, body.y, Math.cos(body.angle) * 100, Math.sin(body.angle) * 100);
          if (!spot || spot.road.oneway || spot.offset * spot.direction > -0.4 * M) right++;
        }
      }
      expect(motorists.length).toBeGreaterThan(20);
      expect(speed / seen).toBeGreaterThan(2.5);
      expect(right / seen).toBeGreaterThan(0.9);
    }
    expect(bumps).toBeLessThan(8);
  });

  it('stops at red lights', { timeout: 60_000 }, () => {
    const lab = new CityLab(343571, 259174, 0);
    const { world, city } = lab;
    const { motorists } = world.traffic as NonNullable<typeof world.traffic>;
    let [ran, waited] = [0, 0];
    const before = new Map<Motorist, { line: number; room: number; red: boolean }>();
    for (let i = 0; i < 70 * 60; i++) {
      lab.step();
      for (const motorist of motorists) {
        const { next } = motorist;
        const last = before.get(motorist);
        if (!next || next.control !== 'signals') {
          before.delete(motorist);
          continue;
        }
        const room = motorist.to(next.line);
        const red = city.ways.light(next.way, next.end) === 'red';
        if (red && motorist.held === next && motorist.speed < 0.3) waited++;
        if (last && last.line === next.line && last.red && red && last.room > -1 && room <= -1) ran++;
        before.set(motorist, { line: next.line, room, red });
      }
    }
    expect(waited).toBeGreaterThan(60);
    expect(ran).toBe(0);
  });

  it('is a mix of all cars with a picture, vans, trucks and buses', () => {
    const fleet = trafficOf();
    const random = createRng(3);
    const drawn = Array.from({ length: 4000 }, () => pickCar(fleet, random(), ({ share }) => share).id);
    expect(new Set(drawn).size).toBeGreaterThan(120);
    const service = drawn.filter((id) => id.startsWith('traffic_')).length / drawn.length;
    expect(service).toBeGreaterThan(0.2);
    expect(service).toBeLessThan(0.42);
    // Whatever drives has a data sheet that works.
    for (const { id } of fleet) expect(GARAGE.spec(id).drivetrain.gearSpeeds.length).toBeGreaterThan(0);
  });
});

describe('trams', () => {
  it('run on their rails, slow down for bends, stop and go on', { timeout: 120_000 }, () => {
    const lab = new CityLab(343629, 259000, 0);
    const { world } = lab;
    const { trams } = world.trams as NonNullable<typeof world.trams>;
    let [stops, fastest, off] = [0, 0, 0];
    const standing = new Set<object>();
    for (let i = 0; i < 90 * 60; i++) {
      lab.step();
      world.events.length = 0;
      for (const tram of trams) {
        fastest = Math.max(fastest, tram.speed);
        if (tram.pause > 0 && !standing.has(tram)) stops++;
        if (tram.pause > 0) standing.add(tram);
        else standing.delete(tram);
        // The parts hang together.
        for (let k = 1; k < tram.bodies.length; k++) {
          const gap = Math.hypot(tram.bodies[k].x - tram.bodies[k - 1].x, tram.bodies[k].y - tram.bodies[k - 1].y);
          if (Math.abs(gap - (tram.kind.parts[k].behind - tram.kind.parts[k - 1].behind)) > 14) off++;
        }
      }
    }
    expect(trams.length).toBeGreaterThan(1);
    expect(stops).toBeGreaterThan(1);
    expect(fastest * 3.6).toBeGreaterThan(30);
    expect(fastest * 3.6).toBeLessThan(52);
    expect(off).toBe(0);
  });

  it('are let through by drivers, and rarely touch a car that moves', { timeout: 120_000 }, () => {
    // Places where the tracks run in the street and many cars turn across them.
    const hard = new Set<Motorist>();
    let [blocked, seconds] = [0, 0];
    for (const [x, y] of [[421709, 322694], [400929, 397810], [374613, 244026]]) {
      const lab = new CityLab(x, y, 0, { seed: 3 });
      const { world } = lab;
      const traffic = world.traffic as NonNullable<typeof world.traffic>;
      const notice = traffic.notice.bind(traffic);
      traffic.notice = (impact: Impact) => {
        const { a, b, speed } = impact;
        const hit = b && (a.railed || b.railed) && speed > 2.2 * M && traffic.motorists.find(({ vehicle: { body } }) => body === a || body === b);
        if (hit) hard.add(hit);
        notice(impact);
      };
      for (let i = 0; i < 60 * 60; i++) {
        lab.step();
        world.events.length = 0;
        if (i % 60 !== 0) continue;
        for (const tram of world.trams?.trams ?? []) {
          seconds++;
          if (tram.blocked > 9) blocked++;
        }
      }
    }
    expect(hard.size).toBeLessThan(2);
    expect(blocked / seconds).toBeLessThan(0.15);
  });

  it('push a car off the track and hardly slow down', { timeout: 60_000 }, () => {
    const lab = new CityLab(343629, 259000, 0);
    const { world } = lab;
    const { trams } = world.trams as NonNullable<typeof world.trams>;
    for (let i = 0; i < 60 * 60 && !trams.some(({ speed }) => speed > 9); i++) lab.step();
    const tram = trams.find(({ speed }) => speed > 9);
    if (!tram) throw new Error('No tram came');
    const [front] = tram.bodies;
    const [cos, sin] = [Math.cos(front.angle), Math.sin(front.angle)];
    const { body, damage } = world.player;
    Object.assign(body, { x: front.x + cos * 150, y: front.y + sin * 150, angle: front.angle + Math.PI / 2, vx: 0, vy: 0, resting: false });
    const before = tram.speed;
    const [x, y] = [body.x, body.y];
    let bells = 0;
    for (let i = 0; i < 90; i++) {
      lab.step(NO_INPUT);
      bells += world.events.filter(({ type }) => type === 'bell').length;
      world.events.length = 0;
    }
    expect(Math.hypot(body.x - x, body.y - y)).toBeGreaterThan(2 * M);
    expect(damage.version).toBeGreaterThan(0);
    expect(tram.speed).toBeGreaterThan(before * 0.3);
    expect(bells).toBeGreaterThan(0);
  });
});

describe('police in the city', () => {
  it('come and surround somebody who stands', { timeout: 60_000 }, () => {
    const lab = new CityLab(CITY_START.x, CITY_START.y, CITY_START.angle, { police: POLICE });
    const { police } = lab.world;
    if (!police) throw new Error('No police');
    police.wanted.set(2);
    let grip = 0;
    for (let i = 0; i < 60 * 60 && grip < 0.6; i++) {
      lab.step();
      lab.world.events.length = 0;
      grip = police.grip;
    }
    expect(grip).toBeGreaterThanOrEqual(0.6);
  });

  it('do not look through the roof of a tunnel, nor surround anybody from above', { timeout: 60_000 }, () => {
    const lab = new CityLab(366200, 302300, 1.874, { police: POLICE });
    const { police, player } = lab.world;
    if (!police) throw new Error('No police');
    player.body.under = true;
    expect(lab.city.ground.isInTube(player.body)).toBe(true);
    police.wanted.set(3);
    const { body } = player;
    let above = 0;
    for (let i = 0; i < 20 * 60; i++) {
      // The first crew stands right above the player, bumper to bumper, the others stay away.
      police.squad.units.forEach(({ vehicle }, k) => {
        const away = k === 0 ? 6 * M : 150 * M;
        Object.assign(vehicle.body, { x: body.x - Math.cos(body.angle) * away, y: body.y - Math.sin(body.angle) * away, vx: 0, vy: 0, angle: body.angle, under: false });
      });
      lab.step();
      lab.world.events.length = 0;
      if (police.squad.units.length === 0) continue;
      above++;
      expect(police.inSight).toBe(false);
      expect(police.capture.closed).toBe(false);
    }
    expect(above).toBeGreaterThan(600);
  });
});
