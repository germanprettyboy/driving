// Draws a whole map as one picture, a few pixels per metre. Usage: npm run map:picture -- <map> [pixels per metre] [x y width height in metres] [file]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PIXELS_PER_METRE } from '../src/core/units.ts';
import type { SurfaceGrid } from '../src/map/surface-grid.ts';
import type { GameMap } from '../src/map/types.ts';
import { insidePolygon } from '../src/map/shape.ts';
import { CATALOG, loadProjectMap } from './project.ts';
import { decodePng, encodePng } from './png.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

interface Picture {
  width: number;
  height: number;
  rgba: Uint8Array;
}

const pictures = new Map<string, Picture>();
function picture(path: string): Picture {
  let known = pictures.get(path);
  if (!known) {
    // Props and roofs lie in folders of their own, everything drawn by this project in `sprites`.
    const file = [`${root}assets/${path}.png`, `${root}assets/sprites/${path}.png`].find((name) => existsSync(name)) as string;
    pictures.set(path, (known = decodePng(readFileSync(file)) as Picture));
  }
  return known;
}

/** Mean colour of a picture, or null where it is clear. */
function mean({ width, height, rgba }: Picture, x0: number, y0: number, x1: number, y1: number): number[] | null {
  const sum = [0, 0, 0];
  let count = 0;
  let all = 0;
  for (let y = Math.max(Math.floor(y0), 0); y < Math.min(Math.max(y1, y0 + 1), height); y++) {
    for (let x = Math.max(Math.floor(x0), 0); x < Math.min(Math.max(x1, x0 + 1), width); x++) {
      const i = (y * width + x) * 4;
      all++;
      if (rgba[i + 3] < 128) continue;
      count++;
      for (let c = 0; c < 3; c++) sum[c] += rgba[i + c];
    }
  }
  return count * 2 > all ? sum.map((value) => value / count) : null;
}

/** Colours, buildings, trees and cars of one part of the map. `left`, `top`, `wide` and `high` are metres. */
export function drawMap(map: GameMap, scale: number, [left, top, wide, high]: readonly number[]): Picture {
  const [width, height] = [Math.round(wide * scale), Math.round(high * scale)];
  const rgba = new Uint8Array(width * height * 4).fill(255);
  const step = PIXELS_PER_METRE / scale;
  const put = (x: number, y: number, colour: readonly number[]): void => {
    if (x >= 0 && y >= 0 && x < width && y < height) rgba.set(colour, (y * width + x) * 4);
  };
  const colours = new Map((map.surfaces as SurfaceGrid).names.map((name) => {
    const texture = picture(`sprites/ground/${name}`);
    return [name, mean(texture, 0, 0, texture.width, texture.height) ?? [0, 0, 0]];
  }));
  const [offsetX, offsetY] = [left * PIXELS_PER_METRE, top * PIXELS_PER_METRE];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) put(x, y, colours.get(map.surfaces.at(offsetX + (x + 0.5) * step, offsetY + (y + 0.5) * step)) ?? [0, 0, 0]);
  }
  const stamp = (path: string, x: number, y: number, flipX = 1, flipY = 1): void => {
    const source = picture(path);
    const [x0, y0] = [x - source.width / 2 - offsetX, y - source.height / 2 - offsetY];
    for (let py = Math.floor(y0 / step); py < (y0 + source.height) / step; py++) {
      for (let px = Math.floor(x0 / step); px < (x0 + source.width) / step; px++) {
        let [u, v] = [px * step - x0, py * step - y0];
        if (flipX < 0) u = source.width - u - step;
        if (flipY < 0) v = source.height - v - step;
        const colour = mean(source, u, v, u + step, v + step);
        if (colour) put(px, py, colour);
      }
    }
  };
  for (const { points } of map.barriers) {
    for (let i = 0; i + 1 < points.length; i++) {
      const count = Math.ceil(Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y) / step);
      for (let k = 0; k <= count; k++) {
        const share = k / count;
        put(
          Math.floor((points[i].x + (points[i + 1].x - points[i].x) * share - offsetX) / step),
          Math.floor((points[i].y + (points[i + 1].y - points[i].y) * share - offsetY) / step), [201, 206, 214],
        );
      }
    }
  }
  const inView = (x: number, y: number, by: number): boolean => x > offsetX - by && y > offsetY - by && x < offsetX + width * step + by && y < offsetY + height * step + by;
  const known = new Map<string, number[]>();
  /** Things smaller than a few pixels are a dot in their mean colour. */
  const thing = (path: string, x: number, y: number): void => {
    if (!inView(x, y, 400)) return;
    const source = picture(path);
    if (Math.max(source.width, source.height) > step * 2.5) {
      stamp(path, x, y);
      return;
    }
    let colour = known.get(path);
    if (!colour) known.set(path, (colour = mean(source, source.width * 0.2, source.height * 0.2, source.width * 0.8, source.height * 0.8) ?? [90, 90, 90]));
    put(Math.floor((x - offsetX) / step), Math.floor((y - offsetY) / step), colour);
  };
  for (const { kind, x, y } of map.props) if (!CATALOG.props[kind].canopy) thing(CATALOG.props[kind].sprite, x, y);
  const fills: Record<string, number[]> = { tiles: [163, 74, 51], flat: [104, 109, 119], gravel: [156, 147, 127] };
  for (const { style, parts: [points], picture: place } of map.buildings) {
    if (place || !inView(points[0].x, points[0].y, 1200)) continue;
    const [xs, ys] = [points.map((p) => (p.x - offsetX) / step), points.map((p) => (p.y - offsetY) / step)];
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) if (insidePolygon(offsetX + (x + 0.5) * step, offsetY + (y + 0.5) * step, points)) put(x, y, fills[style]);
    }
  }
  for (const { style, picture: place } of map.buildings) {
    if (place && inView(place.x, place.y, 800)) stamp(`roofs/${style}`, place.x, place.y, place.turned !== place.mirrored ? -1 : 1, place.turned ? -1 : 1);
  }
  for (const { kind, x, y } of map.props) {
    const { canopy } = CATALOG.props[kind];
    if (canopy) thing(canopy, x, y);
  }
  // Lamps and signs are too small to matter here; crowns come last.
  const drawn = map.props.map(({ kind, x, y }) => ({ spec: CATALOG.props[kind], x, y }));
  for (const { spec, x, y } of drawn) if (!spec.canopy && existsSync(`${root}assets/${spec.sprite}.png`)) stamp(spec.sprite, x, y);
  for (const { spec, x, y } of drawn) if (spec.canopy) stamp(spec.canopy, x, y);
  for (const { x, y } of [map.playerSpawn, ...map.vehicleSpawns]) {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(Math.floor((x - offsetX) / step) + dx, Math.floor((y - offsetY) / step) + dy, [210, 40, 60]);
  }
  return { width, height, rgba };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [id, scale = '1', x = '0', y = '0', wide, high, file] = process.argv.slice(2);
  const { map, problems } = loadProjectMap(id);
  if (!map) throw new Error(problems.join('\n'));
  const { width, height, rgba } = drawMap(map, Number(scale), [
    Number(x), Number(y), Number(wide ?? map.width / PIXELS_PER_METRE), Number(high ?? map.height / PIXELS_PER_METRE),
  ]);
  const target = file ?? `${root}test-results/${id}.png`;
  mkdirSync(target.slice(0, target.lastIndexOf('/')), { recursive: true });
  writeFileSync(target, encodePng(width, height, rgba));
  console.log(`${target}, ${width}x${height}`);
}
