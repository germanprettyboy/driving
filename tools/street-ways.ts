/** Packs the streets of the cities into public/<city>/ways.bin, for the way to the marker: `npm run ways`. Run it after new packs were made. */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { packStreets, StreetNet } from '../src/chart/street-net.ts';
import { readPack, type CityIndex, type LaneEdge } from '../src/city/tile.ts';
import { CITIES } from '../src/config.ts';
import { PIXELS_PER_METRE as M } from '../src/core/units.ts';

for (const city of Object.keys(CITIES)) {
  const folder = fileURLToPath(new URL(`../public/${city}/`, import.meta.url));
  const index = JSON.parse(readFileSync(`${folder}index.json`, 'utf8')) as CityIndex;
  const across = index.pack / index.tile;
  const edges: LaneEdge[] = [];
  const names = readdirSync(folder).flatMap((name) => /^(-?\d+)_(-?\d+)\.bin$/.exec(name) ?? []).filter((_, i) => i % 3 === 0).sort();
  for (const name of names) {
    const [column, row] = name.replace('.bin', '').split('_').map(Number);
    const tiles = readPack(gunzipSync(readFileSync(folder + name)), index, (column - index.left / index.pack) * across, (row - index.top / index.pack) * across, index.tile * M);
    for (const tile of tiles) edges.push(...tile.edges);
  }
  const bytes = packStreets(edges);
  const packed = gzipSync(bytes, { level: 9 });
  writeFileSync(`${folder}ways.bin`, packed);
  console.log(`${city}: ${new StreetNet(bytes).count} streets, ${Math.round(packed.length / 1000)} kB`);
}
