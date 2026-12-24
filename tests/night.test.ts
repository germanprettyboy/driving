import { describe, expect, it } from 'vitest';
import { lightsOfTile, LIGHT, LIGHT_CELL, LIGHT_SIZE } from '../src/city/lights.ts';
import { HOUSE } from '../src/city/tile.ts';
import { CATALOG } from '../src/data.ts';
import { isSkylight, lampOf } from '../src/map/lamps.ts';
import { Beam } from '../src/render/beam.ts';
import { Day, lightsOn, skyAt, TIMES, weatherAt, windowsLit } from '../src/sim/daylight.ts';
import { INDEX, placeOf, tileAt } from './city-lab.ts';

const sum = (tone: readonly number[]): number => tone.reduce((a, b) => a + b, 0);

describe('the hours of the day', () => {
  it('leaves noon as it was painted', () => {
    expect(skyAt(13)).toMatchObject({ ground: [1, 1, 1], roofs: [1, 1, 1], shade: 0.34, dark: 0, mist: 0, rain: 0, wet: 0 });
  });

  it('is dark and blue at night, golden in the evening, and never jumps', () => {
    const { ground, dark } = skyAt(TIMES.night);
    expect(sum(ground)).toBeLessThan(0.9);
    expect(ground[2]).toBeGreaterThan(ground[0]);
    expect(dark).toBe(1);
    const evening = skyAt(TIMES.evening).ground;
    expect(evening[0]).toBeGreaterThan(evening[2] * 1.2);
    for (let hour = 0; hour < 24; hour += 0.05) {
      const [a, b] = [skyAt(hour), skyAt(hour + 0.05)];
      expect(Math.abs(sum(a.ground) - sum(b.ground)), `at ${hour}`).toBeLessThan(0.12);
      expect(Math.abs(a.dark - b.dark), `at ${hour}`).toBeLessThan(0.12);
    }
  });

  it('switches headlights on at dusk and in the rain, not all at once', () => {
    const on = (hour: number, rain = 0): number => Array.from({ length: 20 }, (_, i) => lightsOn(skyAt(hour, { rain, wet: rain }), i / 20)).filter(Boolean).length;
    expect(on(13)).toBe(0);
    expect(on(23)).toBe(20);
    expect(on(13, 1)).toBe(20);
    expect(on(20.4)).toBeGreaterThan(0);
    expect(on(20.4)).toBeLessThan(20);
  });

  it('puts people to bed', () => {
    expect(windowsLit(13)).toBe(0);
    expect(windowsLit(21.5)).toBeGreaterThan(0.7);
    expect(windowsLit(3)).toBeLessThan(0.1);
    for (let hour = 0; hour < 24; hour += 0.05) expect(Math.abs(windowsLit(hour) - windowsLit(hour + 0.05))).toBeLessThan(0.08);
  });

  it('lets the clock run or brings the chosen time soon', () => {
    const day = new Day();
    const { hour } = day;
    for (let i = 0; i < 600; i++) day.update(0.1);
    expect(day.hour).toBeCloseTo(hour + 1, 3);
    day.time = 'morning';
    for (let i = 0; i < 60; i++) day.update(0.1);
    expect(day.hour).toBe(TIMES.morning);
    expect(day.clock).toBe('06:54');
  });

  it('has showers now and then, and the streets dry slowly', () => {
    const minutes = Array.from({ length: 360 }, (_, i) => weatherAt(i * 10, 'changing'));
    const rainy = minutes.filter(({ rain }) => rain > 0.2).length / minutes.length;
    expect(rainy).toBeGreaterThan(0.03);
    expect(rainy).toBeLessThan(0.35);
    expect(minutes[0]).toEqual({ rain: 0, wet: 0 });
    expect(minutes.some(({ rain, wet }) => rain === 0 && wet > 0.2)).toBe(true);
    expect(minutes.every(({ rain, wet }) => wet >= rain)).toBe(true);
  });
});

describe('headlights', () => {
  const wall = { xs: [100, 110, 110, 100], ys: [-20, -20, 20, 20] };

  it('end where something stands', () => {
    const beam = new Beam(61, 0.6);
    beam.begin(500);
    beam.block(wall, 0, 0, 1, 0);
    expect(beam.lengths[30]).toBeCloseTo(100);
    expect(beam.lengths[0]).toBe(500);
    expect(beam.lengths[60]).toBe(500);
    // 20 px aside at 100 px is 0.197 rad, the rays are 0.02 apart.
    expect([...beam.lengths].filter((length) => length < 500).length).toBe(19);
  });

  it('pass what is behind the car, and turn with it', () => {
    const beam = new Beam(61, 0.6);
    beam.begin(500);
    beam.block(wall, 200, 0, 1, 0);
    expect(Math.min(...beam.lengths)).toBe(500);
    beam.block(wall, 200, 0, -1, 0);
    expect(beam.lengths[30]).toBeCloseTo(90);
  });
});

describe('lights of the city', () => {
  const { x, y } = placeOf(0, 0);
  const size = INDEX.tile * 20;
  const tile = tileAt(Math.floor(x / size), Math.floor(y / size));
  const { lights, lightStarts } = lightsOfTile(tile, INDEX, CATALOG.props, size);
  const all = Array.from({ length: lights.length / LIGHT_SIZE }, (_, i) => [...lights.subarray(i * LIGHT_SIZE, (i + 1) * LIGHT_SIZE)]);

  it('has lamps along the streets and windows in the walls', () => {
    const count = (what: number): number => all.filter(([kind]) => kind === what).length;
    expect(count(LIGHT.street)).toBeGreaterThan(10);
    expect(count(LIGHT.window)).toBeGreaterThan(200);
    expect(count(LIGHT.window)).toBeLessThan(4000);
  });

  it('keeps them in order of their squares', () => {
    const across = size / LIGHT_CELL;
    expect(lightStarts.length).toBe(across * across + 1);
    expect(lightStarts.at(-1)).toBe(all.length);
    for (let cell = 0; cell < across * across; cell++) {
      for (const [, lx, ly] of all.slice(lightStarts[cell], lightStarts[cell + 1])) {
        // A few lie just outside the tile and belong to its edge.
        if (lx < 0 || ly < 0 || lx >= size || ly >= size) continue;
        expect(Math.floor(ly / LIGHT_CELL) * across + Math.floor(lx / LIGHT_CELL)).toBe(cell);
      }
    }
  });

  it('leaves the countryside dark', () => {
    const wood = { ...tile, houses: [], props: [] };
    expect(lightsOfTile(wood, INDEX, CATALOG.props, size).lights.length % LIGHT_SIZE).toBe(0);
    const left = lightsOfTile(wood, INDEX, CATALOG.props, size).lights;
    for (let i = 0; i < left.length; i += LIGHT_SIZE) expect(left[i]).toBe(LIGHT.tunnel);
    expect(tile.houses.some(({ kind }) => kind !== HOUSE.canopy)).toBe(true);
  });

  it('knows what shines', () => {
    expect(lampOf('lamp')).not.toBeNull();
    expect(lampOf('campfire')?.fire).toBe(true);
    expect(lampOf('bench')).toBeNull();
    expect(isSkylight('skylight_dome')).toBe(true);
    // Every rule fits at least one thing, or it is a typing error.
    const names = Object.keys(CATALOG.props);
    for (const name of ['campfire', 'light_tower', 'xmas_stall', 'carousel', 'kiosk', 'petrol_pump', 'vending', 'info_pillar', 'advert_column']) {
      expect(names.some((kind) => kind.startsWith(name)), name).toBe(true);
    }
  });
});
