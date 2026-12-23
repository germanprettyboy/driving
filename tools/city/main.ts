// Builds the large city from its plan and writes it as a Tiled map. Usage: npm run city [-- --force]
// Changes made in Tiled would be lost, so a file that was edited stays as it is unless --force is given.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { readMap } from '../../src/map/load.ts';
import type { GameMap, MapInfo } from '../../src/map/types.ts';
import { CATALOG, ROOT } from '../project.ts';
import { litter, parkCars, placeLamps, plantIslands, plantTrees, plantWoods } from './details.ts';
import { buildBlock, type District, DISTRICTS, districtOf } from './districts.ts';
import { buildPlaces, dressRiver, furnish, kindsUsed, type Leftovers, scatterRest, undergrowth, unused, weather } from './furnish.ts';
import { placeCarPark, placeLandmarks, SQUARES } from './landmarks.ts';
import { digRiver, fenceRiver } from './river.ts';
import { type Block, LAYERS, Site } from './site.ts';
import { BOULEVARD, EAST_BANK, HARBOUR, HEIGHT, NORTH, STREETS, WEST_BANK, WIDTH } from './streets.ts';

const FOLDER = `${ROOT}maps/hopfenstadt/`;
const INFO: MapInfo = { name: 'Hopfenstadt', baseSurface: 'grass', region: 'munich' };
const COLOURS = { areas: '#7a7a7a', roads: '#ffcc33', markings: '#ffffff', buildings: '#cc5544', barriers: '#8888ff', props: '#55cc55', spawns: '#33ccff' };

const site = new Site(WIDTH, HEIGHT, 1972);

function tiled(): object {
  return {
    type: 'map', version: '1.10', tiledversion: '1.11.0', orientation: 'orthogonal', renderorder: 'right-down', infinite: false,
    width: WIDTH, height: HEIGHT, tilewidth: M, tileheight: M, compressionlevel: -1,
    nextlayerid: LAYERS.length + 1, nextobjectid: site.objectCount, tilesets: [],
    layers: LAYERS.map((name, i) => ({
      id: i + 1, name, type: 'objectgroup', draworder: 'index', color: COLOURS[name], opacity: 1, visible: true, x: 0, y: 0, objects: site.layers.get(name),
    })),
  };
}

function load(): GameMap {
  const { map, problems } = readMap('hopfenstadt', INFO, tiled(), CATALOG);
  if (!map || problems.length > 0) throw new Error(`The city has ${problems.length} problem(s):\n${problems.slice(0, 40).join('\n')}`);
  return map;
}

function placeMarkings(): void {
  for (const x of [880, 1310, 1770, 2320]) {
    site.point('markings', 'bus_stop', x, BOULEVARD + 16, 0, { length: 30 });
    site.point('markings', 'bus_stop', x - 60, BOULEVARD - 16, 0, { length: 30 });
  }
  site.point('markings', 'taxi_rank', 1450, BOULEVARD + 16, 0, { length: 24 });
  for (const x of [1190, 1310]) site.point('markings', 'dashed_crossing', x, BOULEVARD);
  for (const [x, y] of [[350, 285], [2550, 285], [720, 600], [2560, 612]]) site.point('markings', 'zebra', x, y);
}

function outskirts(block: Block): void {
  const isBank = block.x0 > WEST_BANK && block.x1 < EAST_BANK && block.y1 > NORTH;
  if (isBank) plantTrees(site, block, 45);
  else plantWoods(site, block, 60);
}

function fillBlock(block: Block, district: District): void {
  // A car park first, houses around it.
  if (site.random() < district.parking && block.x1 - block.x0 > 60 && block.y1 - block.y0 > 44) {
    const bays = Math.min(12 + Math.floor(site.random() * 10), Math.floor((block.x1 - block.x0 - 44) / 2.5));
    const [x, y] = [(block.x0 + block.x1 - bays * 2.5) / 2, (block.y0 + block.y1) / 2 - 9];
    placeCarPark(site, { x0: Math.round(x), y0: Math.round(y), bays, rows: block.y1 - block.y0 > 80 ? 2 : 1, full: 0.45 });
  }
  buildBlock(site, block, district);
}

digRiver(site);
for (const { kind, points, more } of STREETS) site.path('roads', kind, points, false, more);
placeMarkings();
// The car starts on the boulevard, in the middle lane, looking at the towers.
site.point('spawns', 'player', 880, BOULEVARD + 7.25, 0, { vehicle: 'aal' });

const streets = load();
site.takeGround(streets);
const blocks = site.blocks(60).map((block) => ({ block, name: districtOf(block) }));
// Beyond the harbour street the land is open; factories take a strip of it.
for (const [x0, x1] of [[612, 1220], [1232, 1880], [2000, 2390]]) {
  blocks.unshift({ block: { x0, y0: HARBOUR + 7, x1, y1: HEIGHT - 4, area: (x1 - x0) * 44 }, name: 'industry' });
}
for (const { block, name } of blocks) {
  if (!name) continue;
  const { ground } = DISTRICTS[name];
  // Under the pavement, which is drawn over it.
  if (ground !== INFO.baseSurface) site.rectangle('areas', ground, { x0: block.x0 - 2.5, y0: block.y0 - 2.5, x1: block.x1 + 2.5, y1: block.y1 + 2.5 });
}
const misfits = placeLandmarks(site);
if (misfits.length > 0) throw new Error(misfits.join('\n'));
for (const { block, name } of blocks) if (name) fillBlock(block, DISTRICTS[name]);
const leftovers: Leftovers = { ...buildPlaces(site), ...furnish(site, blocks, SQUARES), ...dressRiver(site) };
const bridges = fenceRiver(site, streets);
for (const { block, name } of blocks) {
  if (name === 'industry') litter(site, block, 9);
  if (name) plantTrees(site, block, DISTRICTS[name].trees);
  else outskirts(block);
}
for (const square of SQUARES) plantTrees(site, square, square.trees, (what) => what === 'square');
undergrowth(site, blocks);
plantIslands(site, streets);
placeLamps(site, streets);
parkCars(site, streets, 0.32);
weather(site, streets);
if (process.argv.includes('--verbose')) console.log(leftovers);
const missing = scatterRest(site, blocks, unused());

const city = load();
const hash = (layers: unknown): string => createHash('sha256').update(JSON.stringify(layers)).digest('hex').slice(0, 16);
const file = `${FOLDER}map.tmj`;
if (existsSync(file) && !process.argv.includes('--force')) {
  const old = JSON.parse(readFileSync(file, 'utf8')) as { layers: unknown; properties?: { value: string }[] };
  if (old.properties?.[0]?.value !== hash(old.layers)) throw new Error('map.tmj was changed by hand. Use --force to replace it.');
}
const { layers, ...head } = tiled() as { layers: { objects: object[] }[] };
const listed = layers.map(({ objects, ...layer }) => {
  const start = JSON.stringify(layer).slice(0, -1);
  return `  ${start},"objects":[\n${objects.map((object) => `   ${JSON.stringify(object)}`).join(',\n')}\n  ]}`;
});
const properties = [{ name: 'generated', type: 'string', value: hash(JSON.parse(JSON.stringify(layers))) }];
mkdirSync(FOLDER, { recursive: true });
writeFileSync(`${FOLDER}map.json`, `${JSON.stringify(INFO, null, 2)}\n`);
writeFileSync(file, `${JSON.stringify({ ...head, properties }).slice(0, -1)},"layers":[\n${listed.join(',\n')}\n ]}\n`);

const count = (kind: string): number => city.props.filter((prop) => prop.kind === kind).length;
const kilometres = city.roads.reduce((sum, road) => sum + road.path.length, 0) / M / 1000;
console.log(`${WIDTH} x ${HEIGHT} m, ${kilometres.toFixed(1)} km of road, ${city.junctions.length} junctions, ${bridges} bridges`);
console.log(`${city.buildings.length} buildings (${new Set(city.buildings.map(({ style }) => style)).size} kinds), ${city.props.length} props of ${kindsUsed()} kinds, ${count('lamp')} lamps, ${city.vehicleSpawns.length} parked cars`);
if (missing.length > 0) console.log(`No room for ${missing.length}: ${missing.join(' ')}`);
