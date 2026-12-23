import { describe, expect, it } from 'vitest';
import { CATALOG } from '../src/data.ts';
import type { GameMap } from '../src/map/types.ts';
import { load, road } from './helpers.ts';

const M = 20;
const spawns = [{ type: 'player', x: 30, y: 30, point: true }];
const main = road('city', [[0, 1000], [2000, 1000]]);
const signs = (map: GameMap): string[] => map.props.map(({ kind }) => kind).filter((kind) => kind.startsWith('sign_')).sort();
const find = (map: GameMap, kind: string): GameMap['props'] => map.props.filter((prop) => prop.kind === `sign_${kind}`);

describe('traffic signs', () => {
  it('tell the side road to give way and start its 30 zone', () => {
    const map = load({ roads: [main, road('residential', [[1000, 1000], [1000, 2000]])], spawns });
    expect(signs(map)).toEqual(['sign_give_way', 'sign_priority_road', 'sign_priority_road', 'sign_zone_30']);
    const [giveWay] = find(map, 'give_way');
    // On the right of somebody who drives up, half a metre behind the kerb, readable in their direction.
    expect(giveWay.x).toBeCloseTo(1000 + 55 + 0.5 * M + 9);
    expect(giveWay.y).toBeGreaterThan(1065);
    expect(Math.cos(giveWay.angle)).toBeCloseTo(1);
    expect(find(map, 'zone_30')[0].x).toBeLessThan(1000);
  });

  it('leave out what right before left already says', () => {
    const map = load({ roads: [road('residential', [[0, 1000], [2000, 1000]]), road('residential', [[1000, 0], [1000, 2000]])], spawns });
    expect(signs(map)).toEqual([]);
  });

  it('close one-way streets at their end', () => {
    const map = load({ roads: [main, road('residential', [[1000, 2000], [1000, 1000]], { oneway: true })], spawns });
    expect(signs(map)).toEqual(['sign_give_way', 'sign_no_entry', 'sign_no_entry', 'sign_priority_road', 'sign_priority_road']);
    const entering = load({ roads: [main, road('residential', [[1000, 1000], [1000, 2000]], { oneway: true })], spawns });
    expect(signs(entering)).toEqual(['sign_one_way', 'sign_priority_road', 'sign_priority_road', 'sign_zone_30']);
  });

  it('announce a zebra from both sides', () => {
    const map = load({ roads: [main], markings: [{ type: 'zebra', x: 1000, y: 1000, point: true }], spawns });
    const [a, b] = find(map, 'zebra');
    expect(Math.sign(a.y - 1000)).toBe(-Math.sign(b.y - 1000));
    expect(find(map, 'zebra')).toHaveLength(2);
  });

  it('make room for a lamp that already stands there', () => {
    const roads = [main, road('residential', [[1000, 1000], [1000, 2000]])];
    const [first] = find(load({ roads, spawns }), 'give_way');
    const [moved] = find(load({ roads, props: [{ type: 'lamp', x: first.x, y: first.y, point: true }], spawns }), 'give_way');
    expect(moved.y - first.y).toBeCloseTo(1.5 * M);
  });

  it('all have an entry in data/props.json that a car can knock over', () => {
    const kinds = Object.entries(CATALOG.props).filter(([kind]) => kind.startsWith('sign_'));
    expect(kinds.length).toBeGreaterThan(15);
    for (const [, { anchor, fixed }] of kinds) expect(anchor !== undefined && !fixed).toBe(true);
  });
});
