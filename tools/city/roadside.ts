import { PIXELS_PER_METRE as M } from '../../src/core/units.ts';
import type { GameMap, Road } from '../../src/map/types.ts';
import { fromRiver, districtOf, type DistrictName } from './districts.ts';
import { kinds, pick } from './kinds.ts';
import { parkedCar } from './landmarks.ts';
import type { Site } from './site.ts';

/** Things that stand at the outer edge of a pavement, one of a list about every so many metres. */
interface Row {
  words: string;
  every: number;
  /** Only in these parts of the city; everywhere when left out. */
  where?: readonly DistrictName[];
  /** 0: at the kerb, 1: at the houses. */
  across?: number;
  /** Turned away from the street by so many degrees. */
  turn?: number;
}

const BUSY: readonly DistrictName[] = ['old', 'centre', 'inner', 'towers', 'resort'];
const HOMES: readonly DistrictName[] = ['garden', 'suburb', 'terraces', 'village', 'villas', 'estates'];
const ROWS: readonly Row[] = [
  { words: 'lamp', every: 34, across: 0.1 },
  { words: 'bench_wood bench_green bench_red bench_blue bench_stone bench_white bench_black bench_long bench_double', every: 95, across: 0.75 },
  { words: 'litter_bin litter_bin_round litter_bin_square bin bin_round', every: 85, across: 0.2 },
  { words: 'bicycle bike_rack scooter_electric scooter', every: 120, where: [...BUSY, 'estates'], turn: 90, across: 0.65 },
  { words: 'planter', every: 60, where: BUSY, across: 0.8 },
  { words: 'bollard', every: 70, where: BUSY, across: 0.05 },
  { words: 'parking_meter charging_station hydrant', every: 110, across: 0.1 },
  { words: 'phone_box phone_booth post_box post_box_square newspaper_boxes vending info_pillar drinking_fountain', every: 150, across: 0.75 },
  { words: 'advert_column advert_board subway_stairs elevator_glass defibrillator_post kiosk flower_kiosk toilet_cabin book_exchange parcel_lockers', every: 260, where: BUSY, across: 0.8 },
  { words: 'power_cabinet traffic_cabinet dog_waste_station', every: 210, across: 0.85 },
  { words: 'wheelie_bin', every: 55, where: HOMES, across: 0.9 },
  { words: 'bottle_bank bottle_bank_igloo clothes_bank dumpster rubbish_bags', every: 260, across: 0.9 },
  { words: 'suitcases pram wheelchair guitar_case pigeons shopping_trolley', every: 300, where: BUSY, across: 0.6 },
  { words: 'cat dog -dog_house -dog_waste_station fox', every: 420, where: HOMES, across: 0.8 },
  { words: 'fire_engine police_van', every: 9000, across: 0.9 },
];

/** Lies on the road. */
const LYING: readonly { words: string; every: number; where?: readonly DistrictName[] }[] = [
  { words: 'manhole_grid manhole_rings manhole_star manhole_studs', every: 95 },
  { words: 'drain_grate drain_long', every: 140 },
  { words: 'asphalt_patch crack crack_long', every: 190 },
  { words: 'puddle oil', every: 420 },
  { words: 'leaves petals', every: 330, where: ['garden', 'suburb', 'village', 'villas', 'terraces', 'inner'] },
  { words: 'litter newspapers glass_shards', every: 480, where: ['old', 'centre', 'inner', 'industry', 'estates'] },
  { words: 'chalk', every: 700, where: ['suburb', 'terraces', 'garden'] },
  { words: 'paint tyre_marks', every: 900, where: ['industry', 'estates', 'towers'] },
];

export function furnishStreets(site: Site, map: GameMap): void {
  for (const road of map.roads) {
    if (road.kind === 'autobahn' || map.ramps.some((ramp) => ramp.road === road.id)) continue;
    const length = road.path.length / M;
    const at = (s: number): DistrictName | null => {
      const { x, y } = road.path.at(s * M);
      return districtOf(x / M, y / M);
    };
    if (road.pavement > 0) {
      for (const { words, every, where, across = 0.5, turn = 0 } of ROWS) {
        const list = kinds(words);
        for (const side of [1, -1]) {
          for (let s = 7 + site.random() * every; s < length - 7; s += every * (0.7 + site.random() * 0.6)) {
            const name = at(s);
            if (where && (!name || !where.includes(name))) continue;
            const inner = road.section.half + road.section.bay;
            // Never closer to the kerb than a car that turns can swing.
            const { x, y } = road.path.beside(s * M, side * (inner + 9 + (road.pavement - 18) * across));
            const { dx, dy } = road.path.at(s * M);
            const angle = (Math.atan2(dy, dx) * 180) / Math.PI + turn + (side > 0 ? 180 : 0);
            if (fromRiver(x / M, y / M) < 1 && fromRiver(x / M, y / M) > -6) continue;
            if (words === 'lamp') {
              if (map.junctions.some((junction) => Math.abs(junction.x - x) < 14 * M && Math.abs(junction.y - y) < 14 * M)) continue;
            }
            standOnPavement(site, map, pick(site, list), x / M, y / M, Math.round(angle));
          }
        }
      }
    }
    for (const { words, every, where } of LYING) {
      const list = kinds(words);
      for (let s = 12 + site.random() * every; s < length - 12; s += every * (0.6 + site.random() * 0.8)) {
        const name = at(s);
        if (where ? !name || !where.includes(name) : !name && site.random() < 0.6) continue;
        const { x, y } = road.path.beside(s * M, (site.random() * 2 - 1) * Math.max(road.section.half - 22, 6));
        const { dx, dy } = road.path.at(s * M);
        site.put(pick(site, list), x / M, y / M, Math.round((Math.atan2(dy, dx) * 180) / Math.PI), { on: ['road'], gap: 0 });
      }
    }
  }
}

const WALKED = new Set(['pavement', 'setts', 'kerb']);

/** Only where all of its ground is pavement or free, never on a carriageway or a bridge. */
function standOnPavement(site: Site, map: GameMap, kind: string, x: number, y: number, angle: number): void {
  const paved = new Set(['road', '', 'yard']);
  const reach = 0.6;
  for (const [dx, dy] of [[0, 0], [reach, reach], [-reach, reach], [reach, -reach], [-reach, -reach]]) {
    if (!paved.has(site.at(x + dx, y + dy))) return;
    if (site.at(x + dx, y + dy) === 'road' && !WALKED.has(map.surfaces.at((x + dx) * M, (y + dy) * M))) return;
  }
  site.put(kind, x, y, angle, { on: ['road', '', 'yard'], gap: 0.5 });
}

/** Cars in a share of the parking bays along the streets. */
export function parkCars(site: Site, map: GameMap, share: number): void {
  const byId = new Map(map.roads.map((road) => [road.id, road]));
  for (const { road: id, side, from, to, count } of map.bays) {
    const road = byId.get(id) as Road;
    for (let i = 0; i < count; i++) {
      if (site.random() >= share) continue;
      const s = from + ((i + 0.5) * (to - from)) / count;
      const { x, y } = road.path.beside(s, side * (road.section.half + road.section.bay / 2));
      const { dx, dy } = road.path.at(s);
      const angle = (Math.atan2(dy * side, dx * side) * 180) / Math.PI;
      site.point('spawns', 'vehicle', x / M, y / M, Math.round(angle), parkedCar(site));
    }
  }
}
