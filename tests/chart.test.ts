import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { LAYERS, piecesIn, readAtlas, scaleFor, SCALES, spanOf, type Gazetteer } from '../src/chart/atlas.ts';
import { distance } from '../src/chart/distance.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';
import { isIntact } from '../src/physics/damage.ts';
import { Driver, FULL_HEALTH } from '../src/sim/driver.ts';
import { crash } from './crash-lab.ts';
import { CityLab, INDEX } from './city-lab.ts';

const { unit, layers, labels, starts } = JSON.parse(readFileSync('public/munich/map.json', 'utf8')) as Gazetteer;
const [WIDTH, HEIGHT] = [INDEX.right - INDEX.left, INDEX.bottom - INDEX.top];

describe('the map of the city', () => {
  const { layers: shapes, relief } = readAtlas(gunzipSync(readFileSync('public/munich/map.bin')));

  it('holds every layer, all of it inside the area', () => {
    expect(layers).toEqual([...LAYERS]);
    expect(shapes.length).toBe(LAYERS.length);
    shapes.forEach((features, i) => {
      expect(features.length, LAYERS[i]).toBeGreaterThan(20);
      expect(features.every(({ minX, minY, maxX, maxY }) => minX >= 0 && minY >= 0 && maxX * unit <= WIDTH && maxY * unit <= HEIGHT), LAYERS[i]).toBe(true);
    });
  });

  it('knows the hills of the whole area', () => {
    const { columns, rows, cell, light } = relief;
    expect([columns * cell, rows * cell]).toEqual([WIDTH, HEIGHT]);
    const steep = light.filter((value) => Math.abs(value - 1) > 0.05).length / light.length;
    // Most of Munich is flat, but not the banks of its river and the hills around.
    expect(steep).toBeGreaterThan(0.01);
    expect(steep).toBeLessThan(0.3);
  });

  it('names towns and districts, but neither streets nor squares', () => {
    expect(labels.length).toBeGreaterThan(100);
    expect(labels.filter(([name]) => /stra(ß|ss)e|platz|allee/i.test(name))).toEqual([]);
    expect(labels.every(([, , x, y]) => x >= 0 && y >= 0 && x <= WIDTH * M && y <= HEIGHT * M)).toBe(true);
  });

  it('covers a view with pieces of a fitting size', () => {
    for (const scale of SCALES) expect(scaleFor(scale)).toBe(scale);
    expect(scaleFor(0.01)).toBe(0.25);
    expect(scaleFor(1000)).toBe(64);
    const pieces = piecesIn(4, 10000, 10000, 15000, 13000, WIDTH, HEIGHT);
    const span = spanOf(4);
    for (const [x, y] of [[10000, 10000], [14999, 12999], [12500, 11500]]) {
      expect(pieces.some(({ column, row }) => column === Math.floor(x / span) && row === Math.floor(y / span))).toBe(true);
    }
    expect(piecesIn(64, -5000, -5000, 90000, 90000, WIDTH, HEIGHT)).toHaveLength(Math.ceil(WIDTH / spanOf(64)) * Math.ceil(HEIGHT / spanOf(64)));
  });

  it('writes distances for people', () => {
    expect([347, 1240, 2000, 14300].map(distance)).toEqual(['350 m', '1.2 km', '2 km', '14 km']);
  });
});

describe('starting somewhere else', () => {
  it('offers many spots all over the area', () => {
    expect(starts.length).toBeGreaterThan(300);
    const quarters = new Set(starts.map(([x, y]) => `${Math.floor((x / M / WIDTH) * 4)} ${Math.floor((y / M / HEIGHT) * 4)}`));
    expect(quarters.size).toBe(16);
  });

  it.each([0, 1, 2, 3, 4, 5])('has room for a car on the street, sample %i', (sample) => {
    const [x, y, angle] = starts[Math.floor(((sample + 0.5) / 6) * starts.length)];
    const lab = new CityLab(x, y, angle);
    const { world, city } = lab;
    world.movePlayer({ x, y, angle });
    city.enter(world);
    expect(['asphalt', 'setts', 'cobble', 'paving']).toContain(world.map.surfaces.at(x, y));
    for (let i = 0; i < 30; i++) lab.step();
    expect(Math.hypot(world.player.body.x - x, world.player.body.y - y)).toBeLessThan(0.5 * M);
  });

  it('sets a picked place onto the nearest street', () => {
    const [x, y, angle] = starts[Math.floor(starts.length / 2)];
    const { city } = new CityLab(x, y, angle);
    const place = city.streetNear(x + 30 * M, y + 20 * M);
    expect(place).not.toBeNull();
    if (!place) return;
    expect(Math.hypot(place.x - x, place.y - y)).toBeLessThan(80 * M);
    expect(['asphalt', 'setts', 'cobble', 'paving', 'gravel']).toContain(city.ground.at(place.x, place.y));
  });
});

describe('god mode', () => {
  it('keeps the driver unhurt', () => {
    const driver = new Driver();
    driver.invincible = true;
    expect(driver.jolt(-60, 30, 1, 1)).toBe(0);
    expect(driver.health).toBe(FULL_HEALTH);
    driver.invincible = false;
    driver.jolt(-60, 30, 1, 1);
    expect(driver.dead).toBe(true);
  });
  it('keeps the car whole, while the other one takes the whole blow', () => {
    for (const into of ['wall', 'tree'] as const) {
      const { player, driver } = crash(200, { into, god: true });
      expect(isIntact(player.damage)).toBe(true);
      expect(player.damage.wear.power).toBe(1);
      expect(driver.health).toBe(FULL_HEALTH);
    }
    const deepest = (god: boolean): number => Math.max(...crash(90, { into: 'side', god }).vehicles[1].damage.depths);
    expect(isIntact(crash(90, { into: 'side', god: true }).player.damage)).toBe(true);
    expect(deepest(true)).toBeGreaterThan(deepest(false));
  });

  it('keeps the air in the tyres', () => {
    const world = crash(0, { god: true });
    world.puncture(world.player, 0);
    expect(world.player.damage.flats[0]).toBe(0);
    world.driver.invincible = false;
    world.puncture(world.player, 0);
    expect(world.player.damage.flats[0]).toBe(1);
  });
});
