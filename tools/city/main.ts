// Builds the large city from its plan and writes it as a Tiled map. Usage: npm run city [-- --force]
// Changes made in Tiled would be lost, so a file that was edited stays as it is unless --force is given.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import { readMap } from '../../src/map/load.ts';
import type { GameMap, MapInfo } from '../../src/map/types.ts';
import { CATALOG, ROOT } from '../project.ts';
import { decorate, placeRest } from './decor.ts';
import { buildHouses, ringShape } from './districts.ts';
import { placeLandmarks } from './landmarks.ts';
import { fenceWater, layGround, planFields, plantIslands, plantLand, raiseMountains, spanBay } from './nature.ts';
import { PLACES } from './places.ts';
import { LAYERS, Site } from './site.ts';
import { HEIGHT, MIDDLE_RING, OLD_RING, STREETS, WIDTH } from './streets.ts';
import { furnishStreets, parkCars } from './roadside.ts';
import { furnishPlaces } from './themes.ts';
import { ISLAND_SHAPE, PROMENADE, SHALLOWS, WATERS } from './water.ts';

const FOLDER = `${ROOT}maps/hopfenstadt/`;
const INFO: MapInfo = { name: 'Hopfenstadt', baseSurface: 'grass' };
const COLOURS = {
  areas: '#7a7a7a', relief: '#776655', roads: '#ffcc33', markings: '#ffffff', buildings: '#cc5544', barriers: '#8888ff', props: '#55cc55', spawns: '#33ccff',
};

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

// The land.
const fields = planFields(site);
site.path('areas', 'paving', [{ x: 2500, y: 1850 }, { x: 1700, y: 1204 }, { x: 1880, y: 1135 }, { x: 3120, y: 1135 }, { x: 3300, y: 1204 }], true);
site.path('areas', 'cobble', ringShape(OLD_RING), true);
site.rectangle('areas', 'concrete', { x0: 2505, y0: 645, x1: 3380, y1: 1000 });
site.rectangle('areas', 'concrete', { x0: 2505, y0: 1000, x1: 3300, y1: 1128 });
site.rectangle('areas', 'concrete', { x0: 3384, y0: 1000, x1: 4150, y1: 2200 });
site.rectangle('areas', 'concrete', { x0: 3500, y0: 2400, x1: 3696, y1: 2800 });
site.rectangle('areas', 'paving', { x0: PROMENADE, y0: 0, x1: 5456, y1: 2560 });
layGround(site);
for (const water of WATERS) {
  site.path('areas', 'water', water, true);
  site.takePolygon(water, 'water');
}
site.path('areas', 'grass', ISLAND_SHAPE, true);
site.takePolygon(ISLAND_SHAPE, '');
site.path('areas', 'shallows', SHALLOWS, true);
raiseMountains(site);
for (const { kind, points, closed, more } of STREETS) site.path('roads', kind, points, closed, more);
// The car starts on the northern avenue, looking at the old town.
site.point('spawns', 'player', 2491, 1240, 90, { vehicle: 'aal' });

// Everything the game derives from the streets is taken now: kerbs, bays, signs.
const streets = load();
site.takeGround(streets);
for (const { x, y } of streets.props) site.occupy({ x0: x / M - 0.5, y0: y / M - 0.5, x1: x / M + 0.5, y1: y / M + 0.5 });
fenceWater(site, streets);
spanBay(site);
for (const [name, box] of Object.entries(PLACES)) site.takeFree(box, name);
const misfits = placeLandmarks(site);
if (misfits.length > 0) throw new Error(misfits.join('\n'));
for (const field of fields) site.takeFree(field, field.crop);
buildHouses(site, streets);
furnishPlaces(site);
furnishStreets(site, streets);
decorate(site, fields);
plantIslands(site, streets);
plantLand(site);
parkCars(site, streets, 0.3);

const rest = placeRest(site);
if (rest.length > 0) console.log(`No place for: ${rest.join(' ')}`);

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

const kilometres = city.roads.reduce((sum, road) => sum + road.path.length, 0) / M / 1000;
const unused = Object.keys(CATALOG.props).filter((kind) => !kind.startsWith('sign_') && !site.used.has(kind));
const roofs = new Set(city.buildings.map(({ style }) => style));
console.log(`${WIDTH} x ${HEIGHT} m, ${kilometres.toFixed(1)} km of road, ${city.junctions.length} junctions, ${city.bridges.length} overpasses, ring of ${MIDDLE_RING.x * 2} m`);
console.log(`${city.buildings.length} buildings (${roofs.size} kinds), ${city.props.length} props (${site.used.size} kinds), ${city.vehicleSpawns.length} parked cars`);
const missing = [...CATALOG.roofs.keys()].filter((id) => !roofs.has(id));
if (unused.length + missing.length > 0) console.log(`Not used: ${[...missing, ...unused].join(' ')}`);
