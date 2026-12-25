import { noise } from '../city/canvas.ts';
import { hillLight } from '../city/hills.ts';
import { HOUSE, type CityIndex, type GroundPatch, type House, type Rings, type Tile } from '../city/tile.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { RoadPath } from '../map/road-path.ts';
import type { GameMap } from '../map/types.ts';
import { LAYERS, type Atlas, type Feature, type Layer, type Relief } from './atlas.ts';

export type Pen = OffscreenCanvasRenderingContext2D;

/** Warm paper, soft greens, one blue; streets in the light colours of an old road atlas. */
export const PAPER = '#efe8d8';
const FILL: Partial<Record<Layer, string>> = {
  town: '#e8dcc6', works: '#ddd5cb', field: '#eadfb9', wheat: '#f0e3b0', crop: '#d9dfae', meadow: '#dbe4b8', park: '#c2dba0', garden: '#cbd99b', sport: '#a9d19a',
  graves: '#b9cfa3', sand: '#f1e0a8', plaza: '#f3ead9', forest: '#98bf84', water: '#8ec5dc', block: '#cfb497', hall: '#bfb3ac',
};
const WATER = { edge: '#5e9fbd', shore: '#b5dcea' };
/** Fill, casing, width in metres, least width in pixels, and the coarsest scale that shows it. */
const ROADS: [Layer, string, string, number, number, number][] = [
  ['track', '#c5b48c', '', 3, 0.7, 4],
  ['minor', '#fbf7ee', '#cdbd9f', 6, 1, 4],
  ['street', '#ffffff', '#cbbb9e', 8, 0.8, 16],
  ['collector', '#fff1bd', '#c9a95c', 11, 1.3, 64],
  ['main', '#fbd277', '#bd8c33', 14, 1.6, 64],
  ['trunk', '#f8b65c', '#b06f22', 14, 2, 64],
  ['motorway', '#ee8d45', '#a14d1c', 15, 2.4, 64],
];

function trace(pen: Pen, rings: readonly Int32Array[], closed: boolean): void {
  for (const ring of rings) {
    pen.moveTo(ring[0], ring[1]);
    for (let i = 2; i < ring.length; i += 2) pen.lineTo(ring[i], ring[i + 1]);
    if (closed) pen.closePath();
  }
}

const patterns = new Map<string, OffscreenCanvas>();

/** Small signs that repeat: crowns, furrows, beds, crosses. Its edge divides 512, so that pieces of the map fit together. */
function pattern(pen: Pen, name: string, size: number, draw: (pen: Pen) => void): CanvasPattern {
  let canvas = patterns.get(name);
  if (!canvas) {
    patterns.set(name, canvas = new OffscreenCanvas(size, size));
    draw(canvas.getContext('2d') as Pen);
  }
  return pen.createPattern(canvas, 'repeat') as CanvasPattern;
}

function crowns(pen: Pen, size: number, count: number, radius: number): void {
  for (let i = 0; i < count; i++) {
    const [x, y] = [noise(i, 3) * size, noise(i, 7) * size];
    const r = radius * (0.7 + noise(i, 11) * 0.6);
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        pen.fillStyle = '#6f9c62';
        pen.beginPath();
        pen.arc(x + dx + r * 0.25, y + dy + r * 0.35, r, 0, 7);
        pen.fill();
        pen.fillStyle = noise(i, 13) < 0.5 ? '#86b374' : '#91bd7d';
        pen.beginPath();
        pen.arc(x + dx, y + dy, r, 0, 7);
        pen.fill();
      }
    }
  }
}

const TEXTURE: Partial<Record<Layer, (pen: Pen) => CanvasPattern>> = {
  forest: (pen) => pattern(pen, 'forest', 64, (small) => crowns(small, 64, 46, 3.2)),
  garden: (pen) => pattern(pen, 'garden', 16, (small) => {
    small.fillStyle = '#a9bf78';
    small.fillRect(1, 2, 10, 1.5);
    small.fillRect(4, 10, 10, 1.5);
  }),
  graves: (pen) => pattern(pen, 'graves', 16, (small) => {
    small.fillStyle = '#7f9a72';
    for (const [x, y] of [[4, 3], [12, 11]]) {
      small.fillRect(x, y - 2, 1, 5);
      small.fillRect(x - 1.5, y - 1, 4, 1);
    }
  }),
  field: (pen) => pattern(pen, 'field', 8, (small) => {
    small.fillStyle = '#dccf9f';
    small.fillRect(0, 3, 8, 1);
  }),
};

/** Light and shade as something to lay over a map. */
function veil(light: Float32Array, columns: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(columns, light.length / columns);
  const pixels = new ImageData(canvas.width, canvas.height);
  light.forEach((value, i) => pixels.data.set(value > 1 ? [255, 252, 236, (value - 1) * 400] : [74, 62, 74, (1 - value) * 300], i * 4));
  (canvas.getContext('2d') as Pen).putImageData(pixels, 0, 0);
  return canvas;
}

const veils = new WeakMap<Relief, OffscreenCanvas>();

function shaded(relief: Relief): OffscreenCanvas {
  let canvas = veils.get(relief);
  if (!canvas) veils.set(relief, canvas = veil(relief.light, relief.columns));
  return canvas;
}

/** Draws a piece of the whole area. The pen has been moved so that (0, 0) is the corner of the area and one step a unit of the atlas. */
export function paintFar(pen: Pen, { layers, relief }: Atlas, unit: number, scale: number, left: number, top: number, size: number): void {
  const step = scale / unit;
  const [x0, y0] = [left / unit, top / unit];
  const margin = 26 * step;
  const [minX, minY, maxX, maxY] = [x0 - margin, y0 - margin, x0 + size * step + margin, y0 + size * step + margin];
  const seen = (layer: Layer, least: number): Feature[] => layers[LAYERS.indexOf(layer)].filter((feature) =>
    feature.maxX > minX && feature.minX < maxX && feature.maxY > minY && feature.minY < maxY && Math.max(feature.maxX - feature.minX, feature.maxY - feature.minY) > least * step);
  const plain = (): void => pen.setTransform(1, 0, 0, 1, 0, 0);
  const world = (): void => pen.setTransform(1 / step, 0, 0, 1 / step, -x0 / step, -y0 / step);
  const path = (features: readonly Feature[], closed: boolean): void => {
    world();
    pen.beginPath();
    for (const { rings } of features) trace(pen, rings, closed);
    plain();
  };
  pen.lineJoin = pen.lineCap = 'round';
  pen.fillStyle = PAPER;
  pen.fillRect(0, 0, size, size);
  for (const layer of LAYERS) {
    const colour = FILL[layer];
    if (!colour || layer === 'block' || layer === 'hall') continue;
    const features = seen(layer, 1);
    if (features.length === 0) continue;
    path(features, true);
    pen.fillStyle = colour;
    pen.fill('evenodd');
    const texture = scale <= 8 ? TEXTURE[layer]?.(pen) : undefined;
    if (texture) {
      pen.fillStyle = texture;
      pen.globalAlpha = scale > 4 ? 0.5 : 1;
      pen.fill('evenodd');
      pen.globalAlpha = 1;
    }
    if (layer === 'forest' && scale <= 16) {
      pen.strokeStyle = '#7ea96d';
      pen.lineWidth = 1;
      pen.stroke();
    }
    if (layer === 'water') {
      // A light rim inside the bank.
      pen.save();
      pen.clip('evenodd');
      pen.strokeStyle = WATER.shore;
      pen.lineWidth = scale <= 4 ? 7 : 3;
      pen.stroke();
      pen.restore();
      pen.strokeStyle = WATER.edge;
      pen.lineWidth = scale <= 8 ? 1.2 : 0.8;
      pen.stroke();
    }
  }
  const [across, down] = [(relief.columns * relief.cell) / scale, (relief.rows * relief.cell) / scale];
  pen.drawImage(shaded(relief), -left / scale, -top / scale, across, down);
  if (scale <= 16) {
    path(seen('stream', 0), false);
    pen.strokeStyle = '#7bb7d1';
    pen.lineWidth = Math.max(3 / scale, 0.9);
    pen.stroke();
  }
  if (scale <= 32) {
    for (const layer of ['block', 'hall'] as const) {
      const features = seen(layer, scale > 8 ? 1.2 : 0.7);
      if (scale <= 4) {
        path(features, true);
        pen.setTransform(1 / step, 0, 0, 1 / step, -x0 / step + 4 / scale, -y0 / step + 5 / scale);
        pen.beginPath();
        for (const { rings } of features) trace(pen, rings, true);
        plain();
        pen.fillStyle = '#6b563f55';
        pen.fill('evenodd');
      }
      path(features, true);
      pen.fillStyle = FILL[layer] as string;
      pen.globalAlpha = scale > 8 ? 0.75 : 1;
      pen.fill('evenodd');
      pen.globalAlpha = 1;
      if (scale > 4) continue;
      pen.strokeStyle = layer === 'block' ? '#a98a69' : '#978b85';
      pen.lineWidth = 0.7;
      pen.stroke();
    }
  }
  const roads = ROADS.filter(([, , , , , coarsest]) => scale <= coarsest).map(([layer, fill, casing, width, least]) => ({
    features: seen(layer, layer === 'street' && scale > 8 ? 4 : 0), fill, casing, width: Math.max(width / scale, least),
  }));
  for (const { features, casing, width } of roads) {
    if (!casing || width < 1.2) continue;
    path(features, false);
    pen.strokeStyle = casing;
    pen.lineWidth = width + (scale > 8 ? 1.2 : 1.8);
    pen.stroke();
  }
  for (const { features, fill, casing, width } of roads) {
    path(features, false);
    pen.strokeStyle = fill;
    pen.lineWidth = width;
    if (!casing) pen.setLineDash([4, 2]);
    pen.globalAlpha = width < 1 ? 0.8 : 1;
    pen.stroke();
    pen.globalAlpha = 1;
    pen.setLineDash([]);
  }
  if (scale <= 32) {
    path(seen('rail', 0), false);
    pen.strokeStyle = scale <= 8 ? '#6f665f' : '#968b81';
    pen.lineWidth = scale <= 8 ? 2 : 1;
    pen.stroke();
    if (scale <= 8) {
      pen.strokeStyle = '#f5efe3';
      pen.lineWidth = 0.9;
      pen.setLineDash([5, 5]);
      pen.lineCap = 'butt';
      pen.stroke();
      pen.setLineDash([]);
    }
    if (scale <= 16) {
      path(seen('tram', 0), false);
      pen.strokeStyle = '#c4383f';
      pen.lineWidth = scale <= 4 ? 1.5 : 1;
      pen.stroke();
    }
  }
}

const GROUND: Record<string, string> = {
  grass: '#cfe0ae', meadow: '#d9e4b6', wheat: '#f0e2ab', field: '#e6d8ae', greens: '#b9d08c', gravel: '#ddd3bf', dirt: '#dccba6', sand: '#f1e0a8', concrete: '#e0dad0',
  paving: '#f1e8d8', setts: '#eadfcd', cobble: '#e8dcc9', asphalt: '#ffffff', pavement: '#e9dfce', water: '#8ec5dc', shallows: '#a9d5e4', cycle: '#ecc9b6', pitch: '#9fcb8f',
  forest: '#a9c993', track: '#cf8f70', court: '#d99c78', deck: '#cdb38f', foam: '#d8eef3',
};
const PLAIN = '#e4dccb';
const TINTS: Record<string, string> = {
  motorway: '#f3a566', motorway_link: '#f3a566', trunk: '#fac27a', primary: '#fcdb93', secondary: '#fff1bd', tertiary: '#fff7d8',
};
const ROOFS: Record<number, string> = {
  [HOUSE.home]: '#cf9d80', [HOUSE.office]: '#c9bcab', [HOUSE.hall]: '#bdb7b4', [HOUSE.shed]: '#bfa284', [HOUSE.church]: '#a86b5c', [HOUSE.glasshouse]: '#b9dbe0', [HOUSE.canopy]: '#e6e1d8',
  [HOUSE.garage]: '#c4b8a8',
};
const STROKES: Record<string, [colour: string, metres: number]> = {
  rail: ['#857b73', 1.5], rail_metre: ['#857b73', 1.1], tram: ['#c4383f', 0.6], tram_metre: ['#c4383f', 0.5], noise_wall: ['#8f9a86', 0.4], wall: ['#a39684', 0.4], hedge: ['#7fa565', 1], vines: ['#a9bf7c', 0.8], fence: ['#b8ab95', 0.25], rail_fence: ['#b8ab95', 0.25], guard: ['#9d958c', 0.4], parapet: ['#8c8175', 0.6],
};

/** Colour of a house on the map: mostly that of its real roof, softened. */
function tint({ kind, corners, faces }: House, x: number, y: number): string {
  const base = ROOFS[kind] ?? ROOFS[HOUSE.home];
  const light = 0.95 + noise(corners[0] + x, corners[1] + y) * 0.1;
  const mean = [16, 8, 0].map((shift) => faces.reduce((sum, { colour }) => sum + ((colour >> shift) & 255), 0) / Math.max(faces.length, 1));
  const parts = [16, 8, 0].map((shift, i) => {
    const own = (parseInt(base.slice(1), 16) >> shift) & 255;
    return Math.min(Math.round((faces.length > 0 ? own * 0.4 + (mean[i] * 0.8 + 50) * 0.6 : own) * light), 255);
  });
  return `rgb(${parts.join(' ')})`;
}

/** For each kind of thing the radius of its crown in metres, 0 if it is not a tree. */
export function crownsOf(kinds: readonly string[]): number[] {
  return kinds.map((kind) => (!/^tree(_|$)/.test(kind) ? 0 : /small|young|dwarf/.test(kind) ? 1.9 : /medium/.test(kind) ? 2.9 : /large/.test(kind) ? 4 : 3.3));
}

/** Draws a tile of the city with every house and tree. The pen maps px of the tile to pixels; `trees` are those of the tile and near it, in px of the tile. */
export function paintNear(pen: Pen, tile: Tile, index: CityIndex, trees: readonly { x: number; y: number; r: number }[]): void {
  const size = index.tile * M;
  const [left, top] = [tile.column * size, tile.row * size];
  const shape = (rings: Rings): void => {
    pen.beginPath();
    trace(pen, rings, true);
  };
  pen.lineJoin = pen.lineCap = 'round';
  pen.fillStyle = PLAIN;
  pen.fillRect(-40, -40, size + 80, size + 80);
  const strokes = (level: number): void => {
    for (const [style, [colour, width]] of Object.entries(STROKES)) {
      pen.beginPath();
      for (const stroke of tile.strokes) if (stroke.style === style && stroke.level === level) trace(pen, [stroke.points], false);
      pen.strokeStyle = colour;
      pen.lineWidth = width * M;
      pen.stroke();
    }
  };
  const level = (deck: 0 | 1): void => {
    const outline = (rings: Rings): void => {
      shape(rings);
      pen.strokeStyle = deck === 1 ? '#a89a86' : '#cfc1a8';
      pen.lineWidth = deck === 1 ? 1.2 * M : 0.8 * M;
      pen.stroke();
    };
    // Outlines come before the streets, so that none runs across them where the next one begins.
    const isLined = ({ level: own, street, kerbed }: GroundPatch): boolean => own === deck && street && (kerbed || deck === 1);
    let begun = false;
    for (const patch of tile.ground) {
      const { surface, kerbed, street, rings, level: own } = patch;
      if (own !== deck) continue;
      if (isLined(patch) && !begun) {
        for (const one of tile.ground) if (isLined(one)) outline(one.rings);
        begun = true;
      } else if (kerbed && !street) outline(rings);
      shape(rings);
      pen.fillStyle = GROUND[surface] ?? PLAIN;
      pen.fill('evenodd');
      if (surface === 'water') {
        pen.strokeStyle = WATER.edge;
        pen.lineWidth = 0.9 * M;
        pen.stroke();
      }
    }
    for (const { kind, half, off, points, level: own } of tile.edges) {
      const colour = TINTS[kind];
      if (!colour || own !== deck) continue;
      pen.beginPath();
      const path = new RoadPath(points, false);
      path.line(0, path.length, off).forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x - left, y - top) : pen.lineTo(x - left, y - top)));
      pen.strokeStyle = colour;
      pen.lineWidth = Math.max(half * 2 - 1.2 * M, 2 * M);
      pen.lineCap = 'butt';
      pen.stroke();
      pen.lineCap = 'round';
    }
    strokes(deck);
  };
  level(0);
  shape(tile.woods);
  pen.fillStyle = '#9dc288';
  pen.fill('evenodd');
  // Shadows first, so that no house darkens its neighbour's roof.
  pen.fillStyle = '#5b4a3a4d';
  pen.beginPath();
  for (const { rings, height, kind } of tile.houses) {
    const reach = Math.min(height, 45) * (kind === HOUSE.canopy ? 0.15 : 0.32) * M;
    for (const ring of rings.slice(0, 1)) {
      pen.moveTo(ring[0] + reach * 0.6, ring[1] + reach * 0.8);
      for (let i = 2; i < ring.length; i += 2) pen.lineTo(ring[i] + reach * 0.6, ring[i + 1] + reach * 0.8);
      pen.closePath();
    }
  }
  pen.fill();
  for (const house of tile.houses) {
    if (house.rings.length === 0) continue;
    shape(house.rings);
    pen.fillStyle = tint(house, left, top);
    pen.fill('evenodd');
    pen.strokeStyle = '#7d6350';
    pen.lineWidth = 0.4 * M;
    pen.globalAlpha = 0.65;
    pen.stroke();
    pen.globalAlpha = 1;
  }
  level(1);
  for (const [fill, dx, dy, share] of [['#4f6b3a55', 0.5, 0.7, 1], ['#7fae69', 0, 0, 1], ['#9cc683', -0.25, -0.3, 0.55]] as const) {
    pen.fillStyle = fill;
    pen.beginPath();
    for (const { x, y, r } of trees) {
      const [cx, cy] = [x + dx * r, y + dy * r * 0.8];
      pen.moveTo(cx + r * share, cy);
      pen.arc(cx, cy, r * share, 0, 7);
    }
    pen.fill();
  }
  const light = hillLight(tile.heights);
  if (!light) return;
  // Its pixels lie around the places that were measured, the first of them in the corner of the tile.
  const nodes = Math.sqrt(light.length);
  const cell = size / (nodes - 1);
  pen.drawImage(veil(light, nodes), -cell / 2, -cell / 2, nodes * cell, nodes * cell);
}

/** Draws a small map from maps/ as a whole. The pen maps px of the world to pixels. */
export function paintSmall(pen: Pen, map: GameMap): void {
  pen.fillStyle = GROUND[map.baseSurface] ?? PAPER;
  pen.fillRect(0, 0, map.width, map.height);
  const outline = (rings: readonly (readonly { x: number; y: number }[])[]): void => {
    pen.beginPath();
    for (const ring of rings) {
      ring.forEach(({ x, y }, i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
      pen.closePath();
    }
  };
  for (const { surface, points } of map.areas) {
    outline([points]);
    pen.fillStyle = GROUND[surface] ?? PLAIN;
    pen.fill();
  }
  for (const { surface, polygons } of map.ground) {
    outline(polygons);
    pen.fillStyle = GROUND[surface] ?? PLAIN;
    pen.fill();
  }
  for (const { parts } of map.buildings) {
    outline(parts);
    pen.fillStyle = '#c99a7c';
    pen.fill();
    pen.strokeStyle = '#7d6350';
    pen.lineWidth = 6;
    pen.stroke();
  }
}
