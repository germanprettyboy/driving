/**
 * Builds the game as a page that runs from any folder, with controls for a phone: `npm run page`, result in dist/page.
 * It holds the cities from map data only, and of the thousands of pictures only those that are not in munich/art.bin.
 */
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, runnerImport } from 'vite';
import { CITIES } from '../src/config.ts';
import type { Garage } from '../src/physics/garage.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}dist/page`;
const ABOUT = 'A retro top-down driving game in pixel art, playable on a phone with on-screen controls or on a computer with the keyboard. Drive a hundred cars through the '
  + `whole of ${Object.values(CITIES).map(({ name }) => name).join(' or ')} at true scale, made from open map data and measured on aerial photos, with a map to zoom and to pick a start on, `
  + 'trams, trains and buses after their real timetable, everyday traffic, night and weather. Crash, drift and flee from the police.';

const { module } = await runnerImport<{ GARAGE: Garage }>(`${root}src/data.ts`);
const driving = new Set(module.GARAGE.fleet.flatMap(({ sprite }) => (sprite?.startsWith('props/') ? `/assets/${sprite}.png` : [])));
const isNeeded = (file: string): boolean => !file.includes('/assets/props/') || [...driving].some((name) => file.endsWith(name));

// The few pictures that are needed go into the program, so that the page has fewer files.
await build({ root, base: './', logLevel: 'error', build: { outDir: out, emptyOutDir: true, chunkSizeWarningLimit: 20000, assetsInlineLimit: isNeeded } });
for (const file of readdirSync(`${out}/assets`)) if (/^map-.*\.js$/.test(file) || file.endsWith('.png')) rmSync(`${out}/assets/${file}`);
for (const city of Object.keys(CITIES)) rmSync(`${out}/${city}/README.md`);

const part = (name: string): string => readFileSync(`${root}tools/page/${name}`, 'utf8');
let page = readFileSync(`${out}/index.html`, 'utf8');
const swap = (from: string, to: string): void => {
  if (!page.includes(from)) throw new Error(`index.html has no ${from}`);
  page = page.replace(from, () => to);
};
swap('initial-scale=1"', 'initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"');
swap('<title>Loading</title>', `<title>Fahrerflucht</title>\n    <meta name="claude:search" content="${ABOUT}">`);
swap('</style>', `${part('extra.css')}</style>`);
swap('</body>', `${part('pad.html').replace('/* retro.js */', () => part('retro.js').trim())}  </body>`);
writeFileSync(`${out}/index.html`, page);

const files = readdirSync(out, { recursive: true, encoding: 'utf8' }).map((name) => statSync(`${out}/${name}`)).filter((entry) => entry.isFile());
console.log(`${files.length} files, ${(files.reduce((sum, { size }) => sum + size, 0) / 1e6).toFixed(1)} MB in dist/page`);
