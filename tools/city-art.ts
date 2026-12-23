import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import type { BundleEntry } from '../src/city/bundle.ts';
import { decodePng } from './png.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Packs the ground, all props and all trams into the file that `ArtBundle` reads. */
export function packCityArt(): Uint8Array {
  const props = JSON.parse(readFileSync(`${root}data/props.json`, 'utf8')) as Record<string, { sprite: string; canopy?: string }>;
  const names = new Set([
    ...readdirSync(`${root}assets/sprites/ground`).map((file) => `ground/${file.replace('.png', '')}`),
    ...readdirSync(`${root}assets/trams`).filter((file) => file.endsWith('.png')).map((file) => `trams/${file.replace('.png', '')}`),
    ...Object.values(props).flatMap(({ sprite, canopy }) => (canopy ? [sprite, canopy] : [sprite])),
  ]);
  const entries: BundleEntry[] = [];
  const parts: Uint8Array[] = [];
  let start = 0;
  for (const name of names) {
    const file = [`${root}assets/${name}.png`, `${root}assets/sprites/${name}.png`].find((path) => existsSync(path));
    if (!file) throw new Error(`${name}.png is missing in assets`);
    const { width, height, rgba } = decodePng(readFileSync(file));
    const bytes = deflateSync(rgba);
    entries.push([name, width, height, start, bytes.length]);
    parts.push(bytes);
    start += bytes.length;
  }
  const head = Buffer.from(JSON.stringify(entries));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(head.length);
  return Buffer.concat([length, head, ...parts]);
}
