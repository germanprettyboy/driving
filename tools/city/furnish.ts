// Puts the props from docs/art/props into the city: themed places around it, furniture and gardens within.
import { readFileSync } from 'node:fs';
import { createRng } from '../../src/core/rng.ts';
import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import type { GameMap } from '../../src/map/types.ts';
import { ROOT } from '../project.ts';
import type { DistrictName } from './districts.ts';
import type { Block, Box, Site } from './site.ts';
import { RIVER_HALF, riverAt } from './streets.ts';

interface Info {
  group: string;
  kind: 'fixed' | 'loose' | 'flat' | 'tree' | 'water';
  size: [number, number];
}

const read = (set: string): Record<string, Info> => JSON.parse(readFileSync(`${ROOT}docs/art/props/${set}/info.json`, 'utf8'));
const INFO: Readonly<Record<string, Info>> = { ...read('v3'), ...read('v4') };

// A random generator of its own, so that houses stay where they are when props change.
const random = createRng(2671);
const used = new Set<string>();

const sizeOf = (name: string): [number, number] => {
  const { size, kind } = INFO[name];
  // Crowns may touch a little.
  const share = kind === 'tree' ? 0.85 : 1;
  return [(size[0] / M) * share, (size[1] / M) * share];
};

function shuffle<T>(list: readonly T[]): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [result[i], result[k]] = [result[k], result[i]];
  }
  return result;
}

/** Names of one or more groups, optionally only those that match. */
function pick(groups: string, like?: RegExp, unlike?: RegExp): string[] {
  const wanted = groups.split(' ');
  return Object.keys(INFO).filter((name) => wanted.includes(INFO[name].group) && (!like || like.test(name)) && !unlike?.test(name));
}

/** Hands out names in random order and starts again when all had their turn. */
class Deck {
  private readonly names: readonly string[];
  private rest: string[] = [];

  constructor(names: readonly string[]) {
    this.names = names;
  }

  next(): string {
    if (this.rest.length === 0) this.rest = shuffle(this.names);
    return this.rest.pop() as string;
  }
}

function put(site: Site, name: string, x: number, y: number, rotation = 0): void {
  used.add(name);
  site.point('props', name, x, y, rotation);
}

interface Spot {
  name: string;
  x: number;
  y: number;
}

/** Lays things out in rows no wider than `width`; positions are middles, measured from the top left corner. */
function rows(names: readonly string[], width: number, gap: number): { spots: Spot[]; w: number; h: number } {
  const spots: Spot[] = [];
  let [x, y, high, w] = [0, 0, 0, 0];
  let line: Spot[] = [];
  const close = (): void => {
    for (const spot of line) spot.y = y + high / 2;
    y += high + gap;
    [x, high, line] = [0, 0, []];
  };
  for (const name of names) {
    const [length, depth] = sizeOf(name);
    if (x > 0 && x + length > width) close();
    const spot = { name, x: x + length / 2, y: 0 };
    spots.push(spot);
    line.push(spot);
    x += length + gap;
    high = Math.max(high, depth);
    w = Math.max(w, x - gap);
  }
  close();
  return { spots, w, h: y - gap };
}

const open = (what: string): boolean => what === '' || what === 'yard';

function fits(site: Site, { x0, y0, x1, y1 }: Box, free: (what: string) => boolean): boolean {
  if (x0 < 1 || y0 < 1 || x1 > site.width - 1 || y1 > site.height - 1) return false;
  for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (!free(site.at(x + 0.5, y + 0.5))) return false;
  return true;
}

const claim = (site: Site, { x0, y0, x1, y1 }: Box, what: string): void =>
  site.take({ x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) }, what);

/** Tries to set down a small arrangement somewhere in one of the boxes. */
function drop(site: Site, names: readonly string[], boxes: readonly Box[], options: { width?: number; gap?: number; room?: number; tries?: number; free?: (what: string) => boolean } = {}): boolean {
  const { width = 6, gap = 0.5, room = 0.4, tries = 120, free = open } = options;
  const { spots, w, h } = rows(names, width, gap);
  for (let i = 0; i < tries; i++) {
    const box = boxes[Math.floor(random() * boxes.length)];
    const x = box.x0 + room + random() * (box.x1 - box.x0 - w - room * 2);
    const y = box.y0 + room + random() * (box.y1 - box.y0 - h - room * 2);
    if (x < box.x0 || y < box.y0) continue;
    const ground = { x0: x - room, y0: y - room, x1: x + w + room, y1: y + h + room };
    if (!fits(site, ground, free)) continue;
    for (const spot of spots) put(site, spot.name, x + spot.x, y + spot.y);
    claim(site, ground, 'prop');
    return true;
  }
  return false;
}

/** Splits a list into small arrangements. */
function bunches(names: readonly string[], least: number, most: number): string[][] {
  const rest = shuffle(names);
  const result: string[][] = [];
  while (rest.length > 0) result.push(rest.splice(0, least + Math.floor(random() * (most - least + 1))));
  return result;
}

type DropOptions = Parameters<typeof drop>[3];

/** Drops every arrangement, big ones first, and those without room one by one. Returns what is left. */
function dropAll(site: Site, sets: readonly string[][], boxes: readonly Box[], options?: DropOptions): string[] {
  const area = (names: readonly string[]): number => names.reduce((sum, name) => sum + sizeOf(name)[0] * sizeOf(name)[1], 0);
  const left: string[] = [];
  for (const names of [...sets].sort((a, b) => area(b) - area(a))) {
    if (drop(site, names, boxes, options)) continue;
    for (const name of names) if (!drop(site, [name], boxes, { ...options, room: 0.1, tries: 500 })) left.push(name);
  }
  return left;
}

/** Reserves a place of its own and gives it a ground. Returns a function that fills it in rows from the top. */
function place(site: Site, box: Box, ground: string | null): Box {
  if (ground) site.rectangle('areas', ground, box);
  site.takeFree(box, 'scene');
  return box;
}

const scene = (what: string): boolean => what === 'scene';

/** Fills a box in neat rows; things may be shifted a little. Returns what found no room. */
function line(site: Site, names: readonly string[], box: Box, gap: number, along = gap, shift = 0): string[] {
  let [x, y] = [box.x0, box.y0];
  let high = 0;
  const rest = [...names];
  while (rest.length > 0) {
    const [w, h] = sizeOf(rest[0]);
    if (x + w > box.x1) {
      if (x === box.x0) return rest;
      [x, y, high] = [box.x0, y + high + gap, 0];
      continue;
    }
    if (y + h > box.y1) return rest;
    const ground = { x0: x, y0: y, x1: x + w, y1: y + h };
    if (!fits(site, ground, scene)) {
      x += 1;
      continue;
    }
    const wobble = (): number => (random() - 0.5) * shift;
    put(site, rest.shift() as string, x + w / 2 + wobble(), y + h / 2 + wobble());
    claim(site, ground, 'prop');
    x += w + along;
    high = Math.max(high, h);
  }
  return rest;
}

const byHeight = (names: readonly string[]): string[] => [...names].sort((a, b) => sizeOf(b)[1] - sizeOf(a)[1] || (a < b ? -1 : 1));

/** Fence styles with a horizontal and an upright piece of four metres. */
const FENCES = pick('fences', /_v$/, /half|double|gate/).map((name) => name.replace(/_v$/, '')).filter((name) => INFO[name]?.size[0] === 80);

/** A fence around a box whose sides are multiples of four metres, with a gap in the middle of the bottom side. */
function fence(site: Site, style: string, { x0, y0, x1, y1 }: Box): void {
  const [double, half] = [`${style}_double`, `${style}_half`];
  const columns = Math.round((x1 - x0) / 4);
  const lines = Math.round((y1 - y0) / 4);
  const gate = Math.floor(columns / 2);
  for (let i = 0; i < columns; i++) {
    const x = x0 + i * 4;
    if (INFO[double] && i === 0 && columns > 3) {
      put(site, double, x + 4, y0);
      i++;
    } else if (INFO[half] && i === columns - 1) for (const dx of [1, 3]) put(site, half, x + dx, y0);
    else put(site, style, x + 2, y0);
  }
  for (let i = 0; i < columns; i++) if (i !== gate) put(site, style, x0 + i * 4 + 2, y1);
  for (const x of [x0, x1]) {
    for (let i = 0; i < lines; i++) {
      const y = y0 + i * 4;
      if (INFO[`${double}_v`] && i === 0 && lines > 3) {
        put(site, `${double}_v`, x, y + 4);
        i++;
      } else if (INFO[`${half}_v`] && i === lines - 1) for (const dy of [1, 3]) put(site, `${half}_v`, x, y + dy);
      else put(site, `${style}_v`, x, y + 2);
    }
  }
}

const inside = ({ x0, y0, x1, y1 }: Box, by: number): Box => ({ x0: x0 + by, y0: y0 + by, x1: x1 - by, y1: y1 - by });

/** Things that found no room in their own place, by name of the place. */
export type Leftovers = Record<string, string[]>;

const TREES = pick('trees');
const SNOW = TREES.filter((name) => /snow/.test(name));
const AUTUMN = TREES.filter((name) => /autumn/.test(name) && !SNOW.includes(name));
const BLOSSOM = TREES.filter((name) => /cherry|magnolia|almond|peach|jacaranda|hawthorn|laburnum|crape|flame|plum|apple|chestnut_/.test(name) && !SNOW.includes(name));
const PALMS = TREES.filter((name) => /palm|lemon|olive|eucalyptus/.test(name));
const CONIFERS = TREES.filter((name) => /spruce|fir|larch|pine|cedar|douglas|juniper|thuja|yew/.test(name) && ![...SNOW, ...AUTUMN].includes(name));
const BARE = TREES.filter((name) => /bare|dead/.test(name) && !SNOW.includes(name));
const GREEN = TREES.filter((name) => ![SNOW, AUTUMN, BLOSSOM, PALMS, CONIFERS, BARE].flat().includes(name));
const decks = {
  snow: new Deck([...SNOW, ...CONIFERS]), autumn: new Deck([...AUTUMN, ...AUTUMN, ...GREEN]), conifers: new Deck([...CONIFERS, ...CONIFERS, ...BARE]),
  garden: new Deck([...GREEN, ...BLOSSOM]), green: new Deck(GREEN), park: new Deck([...GREEN, ...GREEN, ...BLOSSOM, ...PALMS]),
};

/** Which tree grows where: conifers in the west, autumn woods in the north, snow in the far east, blossom in gardens. */
export function treeAt(x: number, y: number): string {
  const kind = ((): keyof typeof decks => {
    if (x > 2806 && y < 340) return 'snow';
    if (x < 195 || y > 690) return 'conifers';
    if (y < 165) return 'autumn';
    if (x < 600 || x > 2400) return 'garden';
    if (x > 2205 && y < 285) return 'park';
    return 'green';
  })();
  const name = decks[kind].next();
  used.add(name);
  return name;
}

/** Themed places on the open land around the city, before woods grow there. */
export function buildPlaces(site: Site): Leftovers {
  const left: Leftovers = {};
  const keep = (name: string, names: string[]): void => {
    if (names.length > 0) left[name] = names;
  };
  const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });

  // ---- Farm in the south-west: fields, paddocks and a yard.
  place(site, box(80, 700, 588, 796), null);
  pick('farm', /^field_/).forEach((field, i) => {
    const [x, y] = [84 + (i % 11) * 18, 702 + Math.floor(i / 11) * 16];
    for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) put(site, field, x + a * 4 + 2, y + b * 4 + 2);
    site.take(box(x, y, x + 16, y + 12), 'prop');
  });
  const herds: [RegExp, string][] = [[/cow|bull|calf/, 'fence_ranch'], [/horse|donkey/, 'fence_picket'], [/sheep|goat/, 'wall_dry_stone'], [/pig(?!eon)/, 'fence_planks'], [/chicken|rooster|geese|turkey/, 'fence_mesh']];
  herds.forEach(([like, style], i) => {
    const plot = box(292 + i * 34, 704, 320 + i * 34, 732);
    fence(site, style, plot);
    const animals = pick('animals', like);
    dropAll(site, [...animals, ...animals].map((name) => [name]), [inside(plot, 1)], { free: scene });
    keep(`paddock ${i}`, dropAll(site, [['water_trough'], ['feed_trough']], [inside(plot, 1)], { free: scene }));
    site.takeFree(plot, 'prop');
  });
  const yard = box(292, 738, 584, 794);
  site.rectangle('areas', 'dirt', yard);
  keep('farm', dropAll(site, [
    ...bunches(pick('farm', undefined, /^field_|dog_house|jump_fence|trough/), 1, 1), ...bunches(pick('vehicles', /tractor_(farm|old|green|red)|combine|plough|farm_trailer|horse_trailer|bulldozer_green/), 1, 2),
    ...bunches(pick('nature', /heap_/), 1, 2), ['jump_fence', 'jump_fence', 'jump_fence'], ['horse_carriage'], ['log_pile'],
  ], [yard], { free: scene, gap: 1.2, room: 1, width: 14 }));

  // ---- Airfield in the south-east.
  place(site, box(2416, 696, 2930, 797), null);
  site.rectangle('areas', 'asphalt', box(2420, 774, 2926, 794));
  site.rectangle('areas', 'concrete', box(2420, 698, 2926, 766));
  for (let x = 2426; x < 2920; x += 7) for (const y of [774.6, 793.4]) put(site, 'runway_lights', x, y);
  site.take(box(2420, 772, 2926, 796), 'prop');
  keep('jets', line(site, pick('airport', /^jet_(?!bridge)/), box(2424, 700, 2560, 720), 2, 4));
  const small = pick('airport', undefined, /^jet_(?!bridge)|runway/);
  keep('airfield', line(site, byHeight([...pick('air'), ...small]), box(2424, 723, 2780, 765), 2, 3));
  keep('airfield cars', dropAll(site, bunches(pick('vehicles', /fire_engine|coach_|minibus|golf_cart/), 1, 3), [box(2566, 700, 2922, 720), box(2784, 722, 2922, 764)], { free: scene, gap: 1, width: 30 }));

  // ---- Rail yard in the north: four tracks with trains on them.
  place(site, box(792, 112, 1040, 157), 'concrete');
  const trains = shuffle(pick('rail', /^wagon_/));
  for (let track = 0; track < 5; track++) {
    const y = 117 + track * 5;
    let x = 796;
    for (let at = 795; at < 1036; at += 10) if (fits(site, box(at, y - 1, at + 10, y + 1), scene)) put(site, 'rail_track_tram', at + 5, y);
    put(site, 'buffer_stop', 794, y);
    while (trains.length > 0) {
      const [w] = sizeOf(trains[0]);
      if (x + w > 1036 || !fits(site, box(x, y - 1.5, x + w, y + 1.5), scene)) break;
      put(site, trains.shift() as string, x + w / 2, y);
      x += w + (random() < 0.15 ? 8 : 0.4);
    }
    site.takeFree(box(792, y - 1.6, 1040, y + 1.6), 'prop');
  }
  keep('trains', trains);
  keep('rail yard', line(site, [...pick('rail', /platform_shelter/), ...pick('rail', undefined, /^wagon_|platform_shelter|buffer/)], box(796, 141, 1036, 156), 1, 3));

  // ---- Fair with circus tents.
  const fair = place(site, box(1122, 80, 1316, 157), 'dirt');
  keep('fair', dropAll(site, [
    ...pick('festival', /circus|carousel|tent_round/).map((name) => [name]), ...pick('party').map((name) => [name]), ...bunches(pick('festival', /bumper/), 5, 5),
    ...bunches(pick('vehicles', /food_truck|ice_van/), 1, 2), ...bunches(pick('play', /bouncy/), 1, 1), ['log_seats'],
  ], [fair], { free: scene, room: 0.8, gap: 0.6, width: 12, tries: 900 }));

  // ---- Sports ground.
  const sports = place(site, box(1688, 80, 1890, 157), null);
  keep('sports', dropAll(site, [
    ...pick('courts').map((name) => [name]), ...pick('sport').map((name) => [name]), ...bunches(pick('vehicles', /racing|go_kart/), 4, 5), ...pick('play', /net$|skate|football|basket|umpire|table_tennis/).map((name) => [name]),
  ], [sports], { free: scene, room: 0.6, gap: 0.8, width: 25, tries: 1500 }));

  // ---- Campsite.
  const camp = place(site, box(1978, 114, 2222, 157), null);
  const tents = pick('festival', /^tent_(?!round|party)/);
  keep('campsite', dropAll(site, [
    ...bunches(pick('vehicles', /caravan|camper/), 1, 2), ...bunches(tents, 1, 2), ...pick('festival', /tent_party/).map((name) => [name]), ['campfire', 'log'], ['campfire', 'log_birch'],
    ...bunches(pick('garden', /hammock|grill|clothes|firewood|chopping/), 1, 1), ...bunches(pick('beach', /blanket|cooler/), 2, 2),
    ...bunches(pick('vehicles', /motorcycle|quad/), 3, 5),
  ], [camp], { free: scene, room: 0.8, gap: 0.8, width: 12, tries: 600 }));

  // ---- Arboretum: blossom, palms and flower beds.
  const garden = place(site, box(2580, 112, 2800, 157), null);
  keep('arboretum', dropAll(site, [
    ...shuffle([...BLOSSOM, ...PALMS]).map((name) => [name]), ...pick('bushes', /^flowerbed/).map((name) => [name]), ...pick('garden', /pavilion/).map((name) => [name]), ...pick('paths', /path_round/).map((name) => [name]),
  ], [garden], { free: scene, room: 0.3, tries: 500 }));

  // ---- Allotments: every plot has its own fence, a shed and what people like to have.
  const sheds = shuffle(pick('garden', /^shed|greenhouse|polytunnel/));
  const treats = shuffle([...pick('garden', undefined, /^shed|greenhouse|polytunnel|pavilion|hammock|grill|clothes|firewood|chopping|^bed_|gazebo|pond|pergola/)]);
  const beds = shuffle(pick('garden', /^bed_/));
  const shade = shuffle(pick('garden', /gazebo|pond|pergola/));
  const styles = shuffle(FENCES.filter((name) => !/razor|ranch$/.test(name)));
  place(site, box(112, 112, 420, 158), null);
  for (let i = 0; i < 34; i++) {
    const [x, y] = [114 + (i % 17) * 18, 113.5 + Math.floor(i / 17) * 22];
    const plot = box(x, y, x + 16, y + 20);
    if (!fits(site, plot, scene)) continue;
    fence(site, styles[i % styles.length], plot);
    const wanted = [sheds.pop(), beds.pop(), shade.pop(), sheds.length > 24 - i ? sheds.pop() : undefined, treats.pop(), treats.pop()].filter((name) => name !== undefined);
    keep(`plot ${i}`, dropAll(site, wanted.map((name) => [name]), [inside(plot, 0.8)], { free: scene, room: 0.2, tries: 400 }));
    site.takeFree(plot, 'prop');
  }
  keep('allotments', [...sheds, ...beds, ...shade, ...treats]);

  // ---- Business park in the west: plain halls with everything that stands on roofs.
  const park = place(site, box(102, 182, 188, 312), 'asphalt');
  const kit = byHeight(pick('roofkit'));
  for (let i = 0; i < 8; i++) {
    const [x, y] = [105 + (i % 2) * 42, 185 + Math.floor(i / 2) * 32];
    const hall = box(x, y, x + 38, y + 23);
    site.rectangle('buildings', i % 3 === 1 ? 'gravel' : 'flat', hall);
    const share = Math.ceil(kit.length / (8 - i));
    const mine = kit.filter((_, k) => k % (8 - i) === 0).slice(0, share);
    const rest = line(site, mine, inside(hall, 1.6), 1.2, 1.6);
    for (const name of mine) if (!rest.includes(name)) kit.splice(kit.indexOf(name), 1);
    site.take(hall, 'building');
  }
  keep('roofs', kit);
  keep('business park', dropAll(site, bunches(pick('vehicles', /^van_|delivery|post_van|cherry_picker/), 2, 4), [park], { free: scene, gap: 0.8, room: 0.5, width: 26, tries: 600 }));

  // ---- Lorry and bus depot.
  const depot = place(site, box(114, 342, 188, 458), 'asphalt');
  const heavy = pick('vehicles', /bus|double|coach|trailer_(curtain|flat)|truck|flatbed|tractor_unit|sweeper|plough|transporter|tow_|tipper|tank_|snow/, /food_truck|snow_plough_x|minibus|coach_|log_truck_red|ice_/);
  keep('depot', line(site, byHeight([...heavy].filter((name) => !used.has(name))), inside(depot, 1.5), 1.1, 2));

  // ---- Building site.
  const works = place(site, box(102, 490, 188, 640), 'dirt');
  const machines = pick('vehicles', /excavator|digger|loader|roller|bulldozer|crane|cement|tipper/).filter((name) => !used.has(name));
  keep('building site', dropAll(site, [
    ...bunches(machines, 1, 2), ...bunches(pick('site', /crane_base|scaffold|light_tower|site_office/), 1, 1), ...bunches(pick('site', /^skip_/), 2, 3),
    ...bunches(pick('site', /^pallet|cement|pipes|beams|rebar|planks|cable|generator|toilet|ladder|wheelbarrow|tool|paint|barrier|beacon|cones|manhole/), 3, 6),
  ], [works], { free: scene, gap: 0.6, room: 0.7, width: 11, tries: 900 }));

  // ---- Winter park in the north-east.
  const winter = place(site, box(2812, 186, 2900, 312), null);
  keep('winter park', dropAll(site, [
    ['ice_rink'], ['igloo'], ...bunches(pick('winter', /snowman|sledge|grit/), 1, 2), ...pick('ground', /snow|ice|hail/).map((name) => [name]), ['heap_snow'], ['rock_snowy'], ['bush_snowy'], ['bush_snowy'],
    ...SNOW.map((name) => [name]), ['cabin' in INFO ? 'cabin' : 'heap_snow'],
  ], [winter], { free: scene, room: 0.4, tries: 600 }));

  // ---- Barracks.
  place(site, box(2814, 344, 2886, 456), 'dirt');
  const wall = box(2816, 346, 2884, 454);
  fence(site, 'fence_razor', wall);
  keep('barracks', dropAll(site, [...bunches(pick('guard', /crates|jerry|concrete|tank_trap/), 2, 3), ...pick('guard', undefined, /crates|jerry|concrete|tank_trap|spike|police/).map((name) => [name]), ['spike_strip']],
    [inside(wall, 1.5)], { free: scene, room: 0.7, gap: 0.6, tries: 900 }));

  // ---- Cemetery in rows, ruins behind it.
  place(site, box(2814, 490, 2900, 648), null);
  const yardWall = box(2816, 492, 2872, 548);
  fence(site, 'wall_capped', yardWall);
  for (let y = 500.5; y < 548; y += 9) for (let x = 2821; x < 2870; x += 6) put(site, 'path_slabs_grey', x, y);
  keep('graves', line(site, shuffle(pick('cemetery', /^grave/)), box(2820, 493.5, 2870, 536), 5.9, 3.2));
  keep('cemetery', line(site, ['mausoleum', 'angel_statue', 'bench_stone'], box(2820, 538, 2870, 547), 1, 5));
  site.takeFree(yardWall, 'prop');
  keep('ruins', dropAll(site, [...pick('ruins').map((name) => [name]), ...pick('ground', /rubble|scorch/).map((name) => [name]), ...bunches(pick('nature', /^rock/), 2, 4), ['tree_fallen'], ['stump']],
    [box(2814, 552, 2900, 648)], { free: scene, room: 1, gap: 0.8, tries: 600 }));
  return left;
}

/** Furniture for the districts, once the houses stand. */
export function furnish(site: Site, blocks: readonly { block: Block; name: DistrictName | null }[], squares: readonly Box[]): Leftovers {
  const left: Leftovers = {};
  const keep = (name: string, names: string[]): void => {
    if (names.length > 0) left[name] = names;
  };
  const of = (...names: DistrictName[]): Box[] => blocks.filter(({ name }) => name && names.includes(name)).map(({ block }) => block);
  const [market, , park, playground] = squares;
  const square = (what: string): boolean => what === 'square';
  const ahead = { free: square, room: 0.5, gap: 0.6, tries: 900 };

  // Christmas market around the big tree, with weekly market stalls in lanes.
  const middle = { x: (market.x0 + market.x1) / 2, y: (market.y0 + market.y1) / 2 };
  keep('christmas', dropAll(site, [['tree_christmas']], [{ x0: middle.x - 3, y0: middle.y - 3, x1: middle.x + 3, y1: middle.y + 3 }], { ...ahead, room: 0 }));
  const stalls = shuffle(pick('market', /^stall_/));
  const xmas = shuffle(pick('winter', /xmas/));
  for (let lane = 0; lane < 7; lane++) {
    for (let x = market.x0 + 4; x < market.x1 - 5; x += 5.2) {
      const y = market.y0 + 4 + lane * 8.4;
      const name = lane === 3 || lane === 4 ? xmas.pop() ?? stalls.pop() : stalls.pop();
      if (!name) continue;
      const [w, h] = sizeOf(name);
      const ground = { x0: x, y0: y, x1: x + w, y1: y + h };
      if (!fits(site, ground, square)) (name.startsWith('xmas') ? xmas : stalls).push(name);
      else {
        put(site, name, x + w / 2, y + h / 2);
        claim(site, ground, 'prop');
      }
    }
  }
  keep('market', dropAll(site, [...pick('winter', /present|wreath/).reduce<string[][]>((sets, name, i) => (i % 5 === 0 ? sets.push([name]) : sets[sets.length - 1].push(name), sets), []), ...bunches(pick('market', /^crate_/), 2, 4)], [market], ahead));
  keep('stalls', [...stalls, ...xmas]);

  // The big park and the playground.
  keep('park', dropAll(site, [
    ...pick('market', /fountain|obelisk|monument|stage/).map((name) => [name]), ...pick('ground', /mosaic.*large/).map((name) => [name]), ...pick('bushes', /patch_|topiary|hedge/).map((name) => [name]),
    ...pick('street', /sculpture|sundial|wind_chime|book_ex/).map((name) => [name]), ...pick('paths', /terrace_slabs|gravel|stepping/).map((name) => [name]), ...pick('cemetery', /chess/).map((name) => [name]), ['ducks' in INFO ? 'pond' : 'pond'],
  ], [park], ahead));
  keep('playground', dropAll(site, [...pick('play', /swing|slide|climbing|seesaw|merry|trampoline|balance|train|sandpit/).map((name) => [name]), ...pick('ground', /chalk/).map((name) => [name])], [playground, park], ahead));

  // Inner city: cafes, benches with planters, bins, kiosks.
  const paved = of('inner', 'old', 'towers');
  const cafes = shuffle(pick('market', /cafe|dining|restaurant|beer_table|standing|barrel_table/));
  const shades = shuffle(pick('market', /parasol/));
  keep('cafes', dropAll(site, shades.map((name, i) => [name, cafes[i % cafes.length], ...(i % 3 === 0 ? [cafes[(i * 7) % cafes.length]] : [])]), paved, { width: 8, gap: 0.4, tries: 300 }));
  keep('cafes 2', dropAll(site, cafes.filter((name) => !used.has(name)).map((name) => [name]), paved));
  const planters = shuffle(pick('street', /planter/));
  const benches = shuffle(pick('street', /bench|picnic/));
  const bins = shuffle(pick('street', /bin_|bollard|hydrant|meter|post_box|vending|newspaper|drinking|info/, /wheelie/));
  keep('street', dropAll(site, Array.from({ length: Math.max(planters.length, benches.length, bins.length) * 2 }, (_, i) =>
    [planters[i % planters.length], benches[i % benches.length], bins[i % bins.length]]), paved, { width: 9, gap: 0.5, tries: 300 }));
  keep('street 2', dropAll(site, [
    ...pick('street', undefined, /planter|bench|picnic|bin_|bollard|hydrant|meter|post_box|vending|newspaper|drinking|info|sculpture|sundial|wind_chime|book_ex|subway/).map((name) => [name]),
    ...pick('street', /wheelie|wind_chime_x/).map((name) => [name]), ['subway_stairs'], ...bunches(pick('market', /cart/), 1, 1), ...bunches(pick('animals', /dog|cat|pigeons/), 1, 1),
    ...bunches(pick('vehicles', /scooter|motorbike|rickshaw/), 2, 4), ...pick('ground', /mosaic.*small/).map((name) => [name]), ...bunches(pick('waste'), 2, 4),
    ...['ambulance', 'police_van', 'school_bus'].filter((name) => !used.has(name)).map((name) => [name]),
  ], paved, { width: 8, tries: 400 }));

  // Gardens behind the houses.
  const green = of('suburb', 'terraces');
  const inGardens = [
    ...pick('play', /pool/), ...pick('paths', /deck/), ...pick('farm', /dog_house/), ...pick('beach', /lounger/), ...pick('play', /lounger/), ...pick('garden', /set|gazebo|pavilion|shed|grill|mower|bed_|hammock|pots/),
    ...pick('bushes', /^bush|cactus|agave|fern|topiary|hedge/), ...pick('play', /slide|swing|trampoline/), ...pick('vehicles', /car_covered|boat_trailer|trailer_small/), 'garden_hose',
  ];
  keep('gardens', dropAll(site, [...inGardens, ...inGardens, ...pick('bushes', /^bush|patch|hedge/), ...pick('bushes', /^bush/)].map((name) => [name]), green, { room: 0.3, tries: 160 }));

  // Yards of the factories.
  const yards = of('industry');
  const stock = { width: 14, gap: 0.6, room: 0.8, tries: 500 };
  keep('industry', dropAll(site, [
    ...pick('site', /containers_stack/).map((name) => [name]), ...bunches(pick('site', /^container_/), 1, 3), ...pick('industry', undefined, /drum|gas_bottles|ibc|cubes/).map((name) => [name]),
    ...bunches(pick('industry', /drum|gas_bottles|ibc|cubes/), 2, 5), ...pick('fuel').map((name) => [name]), ...bunches(pick('vehicles', /forklift|wreck/), 1, 2), ...bunches(pick('site', /tyre/), 1, 2),
    ...bunches(pick('fences', /gate_boom|gate_booth/), 1, 1),
  ], yards, stock));

  // Everything else that belongs to woods and meadows.
  return left;
}

/** Boats at the banks and in the stream, beaches beside it. */
export function dressRiver(site: Site): Leftovers {
  const left: Leftovers = {};
  const wet = (what: string): boolean => what === 'water';
  const stretches: Box[] = [];
  for (let y = 4; y < 790; y += 6) stretches.push({ x0: riverAt(y) - RIVER_HALF, y0: y - 6, x1: riverAt(y) + RIVER_HALF, y1: y + 14 });
  const banks = (side: 1 | -1): Box[] => stretches.map(({ y0, y1 }) => {
    const x = riverAt((y0 + y1) / 2) + side * RIVER_HALF;
    return side < 0 ? { x0: x, y0, x1: x + 15, y1 } : { x0: x - 15, y0, x1: x, y1 };
  });
  const options = { free: wet, room: 0.8, tries: 1200 };
  const boats = shuffle(pick('harbour', /^boat|buoy/));
  const floating = [...pick('water', undefined, /water_wheel|wooden_bridge|diving/), ...pick('animals', /ducks|swans/), ...pick('harbour', /jetty|pontoon/)];
  const rest = [
    ...dropAll(site, [...floating, ...boats.filter((_, i) => i % 3 !== 0)].map((name) => [name]), [...banks(-1), ...banks(1)], options),
    ...dropAll(site, boats.filter((_, i) => i % 3 === 0).map((name) => [name]), stretches, options),
  ];
  if (rest.length > 0) left.river = rest;
  // Beaches between the embankment streets and the water.
  const shore: Box[] = [];
  for (const [y0, y1] of [[186, 274], [296, 380]]) {
    const beach = { x0: 1872, y0, x1: 1896, y1 };
    site.rectangle('areas', 'sand', beach);
    shore.push(beach);
  }
  const quay = { x0: 1966, y0: 420, x1: 1992, y1: 516 };
  site.rectangle('areas', 'concrete', quay);
  const sand = [
    ...pick('beach'), ...pick('market', /parasol_.*(plain|small)/), ...pick('ground', /sand/), ...PALMS.filter((name) => /palm/.test(name)), 'diving_tower',
  ];
  const missing = [
    ...dropAll(site, sand.filter((name) => INFO[name] && (!used.has(name) || random() < 0.5)).map((name) => [name]), shore, { room: 0.2, tries: 900 }),
    ...dropAll(site, [...pick('harbour', /crane|lighthouse|bollard|life|lobster|nets|rope|anchor/), 'water_wheel', 'wooden_bridge'].map((name) => [name]), [quay, { x0: 1966, y0: 540, x1: 1992, y1: 650 }], { room: 0.4, tries: 900 }),
  ];
  if (missing.length > 0) left.shore = missing;
  return left;
}

/** Stains, cracks, leaves and litter: flat things that nobody bumps into. */
export function weather(site: Site, map: GameMap): void {
  const deck = {
    street: new Deck(pick('ground', /crack|oil_|puddle|tyre_marks|paint_|manhole_(?!open)|asphalt_patch|steel_plate|mud|scorch/)),
    edge: new Deck([...pick('ground', /leaves|litter|newspaper|glass|petals|confetti|sawdust|drain|hail|rubble_1/), ...pick('paths', /path_slabs|path_cobbles|doormat/)].filter((name) => !/path|doormat/.test(name))),
  };
  for (const road of map.roads) {
    const step = (road.spec.profile === 'autobahn' ? 150 : 34) * M;
    for (let s = step * (0.3 + random() * 0.5); s < road.path.length; s += step * (0.6 + random() * 0.8)) {
      const near = map.junctions.some(({ arms }) => arms.some((arm) => arm.road === road.id && Math.abs(arm.s - s) < arm.clear + 8 * M));
      if (near) continue;
      const side = random() < 0.5 ? 1 : -1;
      const { x, y } = road.path.beside(s, side * road.section.half * (0.45 + random() * 0.1));
      const { dx, dy } = road.path.at(s);
      const turn = (Math.atan2(dy, dx) * 180) / Math.PI;
      const surface = map.surfaces.at(x, y);
      if (surface === road.surface && road.kind !== 'pedestrian') put(site, deck.street.next(), x / M, y / M, Math.round(turn));
      if (road.pavement < 30 || random() < 0.45) continue;
      const beside = road.path.beside(s + 8 * M, -side * (road.section.half + road.section.bay + road.pavement * 0.5));
      if (map.surfaces.at(beside.x, beside.y) === 'pavement') put(site, deck.edge.next(), beside.x / M, beside.y / M, Math.floor(random() * 4) * 90);
    }
  }
}

/** Finds a place at the edge of the city for whatever has not been used yet. Returns what is still missing. */
export function scatterRest(site: Site, blocks: readonly { block: Block; name: DistrictName | null }[], names: readonly string[]): string[] {
  const outside = blocks.filter(({ name }) => !name).map(({ block }) => block);
  const flats = names.filter((name) => ['nature', 'bushes', 'animals', 'ground', 'paths', 'trees'].includes(INFO[name].group));
  const others = names.filter((name) => !flats.includes(name));
  return [
    ...dropAll(site, flats.map((name) => [name]), outside, { tries: 400 }),
    ...dropAll(site, others.map((name) => [name]), blocks.filter(({ name }) => name === 'industry' || name === 'terraces').map(({ block }) => block), { tries: 1500, room: 0.2 }),
  ];
}

export const unused = (): string[] => Object.keys(INFO).filter((name) => !used.has(name));
export const kindsUsed = (): number => used.size;
/** Nature that grows between the trees of the woods. */
export function undergrowth(site: Site, blocks: readonly { block: Block; name: DistrictName | null }[]): void {
  const outside = blocks.filter(({ name }) => !name).map(({ block }) => block);
  const wild = [...pick('nature', undefined, /heap_|snow/), ...pick('bushes', /^bush|grass|fern|patch|agave_x/), ...pick('animals', /deer|fox/), ...pick('nature', /^rock|branches|stump|log/)];
  dropAll(site, [...wild, ...wild, ...wild, ...wild].map((name) => [name]), outside, { tries: 40 });
}
