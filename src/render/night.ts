import { Container, Mesh, MeshGeometry, Sprite, type Texture } from 'pixi.js';
import type { City } from '../city/city.ts';
import type { OnRails } from '../city/on-rails.ts';
import { LIGHT, LIGHT_CELL, LIGHT_SIZE } from '../city/lights.ts';
import { noise } from '../city/canvas.ts';
import { lerp, lerpAngle } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import { lampOf, isSkylight, SKYLIGHT, type Lamp } from '../map/lamps.ts';
import type { Catalog, GameMap } from '../map/types.ts';
import { onOtherLevel, passes, type Body } from '../physics/body.ts';
import { depthOf } from '../physics/damage.ts';
import type { Polygon } from '../physics/polygon.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import { lightsOn, type Sky } from '../sim/daylight.ts';
import type { World } from '../sim/world.ts';
import { beaconSide, blinks } from './actors.ts';
import { Beam } from './beam.ts';
import { BEAM_WIDE, drawLights, type LightArt } from './light-art.ts';
import type { LitSigns } from './lights-layer.ts';

/** Colours of light. */
const HEADLIGHT = 0xfff0d2;
const TAIL = 0xff2a1c;
const AMBER = 0xffa42a;
const BLUE = 0x3a6cff;
const SEARCH = 0xe4edff;
const TRAM = 0xffe0ae;
const SIGNALS = { red: 0xff4030, yellow: 0xffb020, amber: 0xffa020, green: 0x38ff90 } as const;
/** Street lamps: new ones and those that are still from the last century. */
const STREET = 0xffd7a4;
const OLD_STREET = 0xffa85a;
/** People like it warm, some watch television. */
const WINDOWS = [0xffc677, 0xffb35c, 0xffd9a0, 0xffe8c4, 0x9fc4ff] as const;

/** Reach of headlights in px at a standstill and on a fast road, for the player and for others. */
const REACH = 700;
const FAR_REACH = 1050;
const OTHERS_REACH = 520;
/** Light goes this far into what it hits, so that one sees what it is. */
const SOAK = 26;
/** A lamp behind a dent of this many metres is broken. */
const BROKEN = 0.24;
/** Lights beyond the picture whose shine still reaches into it. */
const MARGIN = 330;
/** Frames between two looks at which lamps and windows are lit. */
const REFRESH = 12;
/** Seconds that sparks of a crash light up the street. */
const FLASH = 0.16;

interface Fixed {
  view: Sprite;
  /** Strength when lit, and the number that decides when that is. */
  power: number;
  roll: number;
  kind: 'lamp' | 'window' | 'shop' | 'tunnel' | 'fire';
}

interface Cell {
  root: Container;
  lights: Fixed[];
  used: number;
}

/** Sprites that are taken anew in every frame. */
class Pool {
  private readonly parent: Container;
  private readonly views: Sprite[] = [];
  private used = 0;

  constructor(parent: Container) {
    this.parent = parent;
  }

  begin(): void {
    this.used = 0;
  }

  /** `reach` is half the size of the picture in px of the world. */
  add(texture: Texture, x: number, y: number, reach: number, colour: number, power: number): Sprite {
    let view = this.views[this.used++];
    if (!view) {
      view = new Sprite({ texture, anchor: 0.5, blendMode: 'add' });
      this.views.push(view);
    }
    if (!view.parent) this.parent.addChild(view);
    view.texture = texture;
    view.position.set(x, y);
    view.rotation = 0;
    view.scale.set((reach * 2) / texture.width);
    view.tint = colour;
    view.alpha = power / 2;
    return view;
  }

  end(): void {
    for (let i = this.used; i < this.views.length && this.views[i].parent; i++) this.views[i].removeFromParent();
  }
}

/** The light that one lamp throws ahead, cut off by whatever stands in the way. */
class Cone {
  readonly mesh: Mesh;
  private readonly beam: Beam;
  private readonly geometry: MeshGeometry;

  constructor(texture: Texture, rays: number) {
    this.beam = new Beam(rays, 0.62);
    const indices = new Uint32Array((rays - 1) * 3);
    for (let i = 0; i + 1 < rays; i++) indices.set([0, i + 1, i + 2], i * 3);
    this.geometry = new MeshGeometry({ positions: new Float32Array((rays + 1) * 2), uvs: new Float32Array((rays + 1) * 2), indices });
    this.mesh = new Mesh({ geometry: this.geometry, texture, blendMode: 'add', tint: HEADLIGHT });
  }

  shine(x: number, y: number, angle: number, reach: number, power: number, shapes: readonly Polygon[]): void {
    const { beam, mesh, geometry } = this;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    beam.begin(reach);
    for (const shape of shapes) beam.block(shape, x, y, cos, sin);
    const { positions, uvs } = geometry;
    uvs[0] = 0;
    uvs[1] = 0.5;
    for (let i = 0; i < beam.rays; i++) {
      const length = Math.min(beam.lengths[i] + SOAK, reach);
      const [ahead, aside] = [beam.cos[i] * length, beam.sin[i] * length];
      const at = (i + 1) * 2;
      positions[at] = ahead;
      positions[at + 1] = aside;
      uvs[at] = ahead / reach;
      uvs[at + 1] = 0.5 + aside / reach / BEAM_WIDE / 2;
    }
    geometry.getBuffer('aPosition').update();
    geometry.getBuffer('aUV').update();
    mesh.position.set(x, y);
    mesh.rotation = angle;
    mesh.alpha = power / 2;
  }
}

/** Everything that gives light: street lamps, windows, cars, trams, police. Fills the light picture of the stage. */
export class NightLights {
  private readonly art: LightArt = drawLights();
  private readonly fixed = new Container();
  private readonly cones = new Container();
  private readonly pool: Pool;
  private readonly cells = new Map<string, Cell>();
  /** Lights of a small map, which are all known from the start. */
  private readonly own: Map<string, number[]> | null;
  private readonly spare: Record<'own' | 'other', Cone[]> = { own: [], other: [] };
  private readonly taken = { own: 0, other: 0 };
  private loose: { body: Body; lamp: Lamp; anchored: boolean }[] = [];
  private fleetVersion = -1;
  private flashes: { x: number; y: number; force: number; age: number }[] = [];
  private frame = 0;
  private readonly kinds: readonly string[];

  constructor(parent: Container, { map }: World, catalog: Catalog) {
    parent.addChild(this.fixed, this.cones);
    this.pool = new Pool(parent);
    this.kinds = map.city ? map.city.index.props : [...new Set(map.props.map(({ kind }) => kind))];
    this.own = map.city ? null : lightsOfMap(map, catalog, this.kinds);
  }

  update(world: World, sky: Sky, inside: boolean, signals: readonly (LitSigns | null)[], blend: number, dt: number, minX: number, minY: number, maxX: number, maxY: number): void {
    const dark = inside ? 1 : sky.dark;
    const isOn = dark > 0 || sky.rain > 0 || sky.mist > 0;
    this.fixed.visible = isOn;
    this.pool.begin();
    this.taken.own = this.taken.other = 0;
    if (isOn) {
      const glow = Math.max(dark, sky.rain * 0.45, sky.mist * 0.5);
      const isNear = (x: number, y: number, margin = MARGIN): boolean => x > minX - margin && y > minY - margin && x < maxX + margin && y < maxY + margin;
      this.frame++;
      this.place(world.map.city ?? null, inside, sky, minX, minY, maxX, maxY);
      if (!inside) this.things(world, dark, isNear);
      for (const vehicle of world.vehicles) if (isNear(vehicle.body.x, vehicle.body.y, vehicle === world.player ? Infinity : OTHERS_REACH)) this.vehicle(world, vehicle, sky, inside, glow, blend);
      for (const one of world.onRails) this.rails(world, one, inside, glow, blend, isNear);
      for (const signs of signals) signs?.eachLit((x, y, light) => this.pool.add(this.art.spot, x, y, 78, SIGNALS[light], 0.85 * glow));
      this.helicopter(world, dark, blend);
      this.flash(world, dt, glow);
    }
    this.pool.end();
    for (const kind of ['own', 'other'] as const) this.spare[kind].forEach(({ mesh }, i) => {
      if (i >= this.taken[kind]) mesh.removeFromParent();
    });
  }

  /** Lamps and windows, square by square. */
  private place(city: City | null, inside: boolean, sky: Sky, minX: number, minY: number, maxX: number, maxY: number): void {
    const refresh = this.frame % REFRESH === 0;
    for (let row = Math.floor((minY - MARGIN) / LIGHT_CELL); row <= Math.floor((maxY + MARGIN) / LIGHT_CELL); row++) {
      for (let column = Math.floor((minX - MARGIN) / LIGHT_CELL); column <= Math.floor((maxX + MARGIN) / LIGHT_CELL); column++) {
        const key = `${column} ${row} ${inside}`;
        let cell = this.cells.get(key);
        if (!cell) {
          const lights = this.lightsIn(city, column, row, inside);
          if (!lights) continue;
          cell = { root: new Container({ children: lights.map(({ view }) => view) }), lights, used: this.frame };
          this.cells.set(key, cell);
          this.kindle(cell, sky, inside);
        }
        cell.used = this.frame;
        if (refresh) this.kindle(cell, sky, inside);
        if (!cell.root.parent && cell.lights.length > 0) this.fixed.addChild(cell.root);
      }
    }
    for (const [key, cell] of this.cells) {
      if (cell.used === this.frame) continue;
      cell.root.removeFromParent();
      if (this.frame - cell.used < 600) continue;
      cell.root.destroy({ children: true });
      this.cells.delete(key);
    }
  }

  private kindle({ lights }: Cell, { dark, rain, windows: lit }: Sky, inside: boolean): void {
    for (const { view, power, roll, kind } of lights) {
      const on = kind === 'tunnel' ? inside
        : kind === 'window' ? roll < lit * (0.3 + dark * 0.7) + rain * 0.1
        : kind === 'shop' ? dark > 0.1 && roll < 0.35 + lit
        : dark + rain * 0.25 > 0.12 + roll * 0.5;
      view.visible = on;
      view.alpha = (power / 2) * (kind === 'fire' ? 0.8 + Math.random() * 0.3 : 1);
    }
  }

  /** Null while nobody knows yet what is there. */
  private lightsIn(city: City | null, column: number, row: number, inside: boolean): Fixed[] | null {
    const found: Fixed[] = [];
    let [list, from, to, left, top]: [ArrayLike<number>, number, number, number, number] = [[], 0, 0, 0, 0];
    if (city) {
      const across = city.size / LIGHT_CELL;
      const tile = city.ground.find(Math.floor(column / across), Math.floor(row / across));
      if (!tile) return column < 0 || row < 0 ? found : null;
      const at = (row - tile.row * across) * across + column - tile.column * across;
      [list, from, to, left, top] = [tile.lights, tile.lightStarts[at] * LIGHT_SIZE, tile.lightStarts[at + 1] * LIGHT_SIZE, tile.column * city.size, tile.row * city.size];
    } else {
      list = this.own?.get(`${column} ${row}`) ?? [];
      to = list.length;
    }
    for (let i = from; i < to; i += LIGHT_SIZE) {
      const [what, x, y, angle] = [list[i], list[i + 1] + left, list[i + 2] + top, list[i + 3]];
      if ((what === LIGHT.tunnel) !== inside) continue;
      const light = this.light(what, x, y, angle);
      if (light) found.push(light);
    }
    return found;
  }

  private light(what: number, x: number, y: number, angle: number): Fixed | null {
    const { art } = this;
    const [column, row] = [Math.round(x), Math.round(y)];
    const roll = noise(column + 31, row + 77);
    const make = (texture: Texture, colour: number, long: number, wide: number, power: number, kind: Fixed['kind'], anchorX = 0.5): Fixed => {
      const view = new Sprite({ texture, anchor: { x: anchorX, y: 0.5 }, tint: colour, blendMode: 'add', rotation: angle });
      view.position.set(x, y);
      view.scale.set(long / texture.width, wide / texture.height);
      return { view, power, roll, kind };
    };
    switch (what) {
      case LIGHT.street: {
        // One street, one kind of lamp.
        const old = noise(column >> 13, row >> 13) < 0.4;
        return make(art.pool, old ? OLD_STREET : STREET, 620, 460, 0.9 + roll * 0.15, 'lamp');
      }
      case LIGHT.tunnel: return make(art.spot, OLD_STREET, 400, 340, 0.8, 'tunnel');
      case LIGHT.window: return make(art.window, WINDOWS[Math.floor(noise(row, column) * WINDOWS.length)], 64 + roll * 90, 84, 0.25 + noise(row + 5, column) * 0.4, 'window', 0);
      case LIGHT.shop: return make(art.window, noise(row, column) < 0.8 ? 0xfff0d6 : [0xff7ad0, 0x6fd0ff, 0x8dff9e][column % 3], 130, 130, 1, 'shop', 0);
      default: {
        const kind = this.kinds[(what - LIGHT.thing) >> 1];
        if ((what - LIGHT.thing) % 2 === 1) return make(art.roof, 0, SKYLIGHT.reach * 2, SKYLIGHT.reach * 2, SKYLIGHT.power, 'window');
        const lamp = lampOf(kind);
        return lamp && make(art.pool, lamp.colour, lamp.reach * 2, lamp.reach * 2, lamp.power, lamp.fire ? 'fire' : 'lamp');
      }
    }
  }

  /** Lamps that one can run over, fires, stalls. */
  private things(world: World, dark: number, isNear: (x: number, y: number) => boolean): void {
    if (world.fleetVersion !== this.fleetVersion) {
      this.fleetVersion = world.fleetVersion;
      this.loose = world.props.flatMap(({ body, kind, spec }) => {
        const lamp = lampOf(kind);
        return lamp ? [{ body, lamp, anchored: (spec.anchor ?? 0) > 0 }] : [];
      });
    }
    for (const { body, lamp, anchored } of this.loose) {
      // Whoever knocks a lamp over tears its cable.
      if (!isNear(body.x, body.y) || (anchored && body.anchor === 0) || dark < 0.12 + noise(body.id, 3) * 0.5) continue;
      const power = lamp.fire ? lamp.power * (0.82 + 0.1 * Math.sin(world.time * 23 + body.id) + 0.08 * Math.sin(world.time * 37)) : lamp.power;
      this.pool.add(this.art.pool, body.x, body.y, lamp.reach, lamp.colour, power);
    }
  }

  private vehicle(world: World, vehicle: Vehicle, sky: Sky, inside: boolean, glow: number, blend: number): void {
    const { body, damage, spec } = vehicle;
    const isPlayer = vehicle === world.player;
    const beacon = beaconSide(vehicle, world.time);
    const driven = isPlayer || world.police?.controls.has(vehicle) || world.traffic?.controls.has(vehicle);
    if ((!driven && beacon === 0) || (world.map.city?.ground.isInTube(body) ?? false) !== inside) return;
    const { x, y, angle } = between(body, blend);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const at = (ahead: number, aside: number): [number, number] => [x + cos * ahead - sin * aside, y + sin * ahead + cos * aside];
    if (beacon !== 0) {
      const [bx, by] = at(spec.beacon ?? 0, beacon * 12);
      this.pool.add(this.art.pool, bx, by, 340, BLUE, 1.5 * glow);
    }
    if (!driven || !(inside || lightsOn(sky, isPlayer ? 0 : noise(body.id, 11)))) return;
    const { halfLength, halfWidth } = body;
    const { spot } = this.art;
    const works = (['front_left', 'front_right'] as const).map((part) => depthOf(damage, part) < BROKEN);
    const speed = Math.hypot(body.vx, body.vy);
    const reach = isPlayer ? lerp(REACH, FAR_REACH, Math.min(speed / (32 * M), 1)) : OTHERS_REACH;
    const power = (isPlayer ? 0.92 : 0.95) * Math.max(glow, 0.35);
    const shapes = works.includes(true) ? this.inTheWay(world, body, x + cos * reach * 0.5, y + sin * reach * 0.5, reach * 0.62) : [];
    works.forEach((isWhole, i) => {
      if (!isWhole) return;
      const [lx, ly] = at(halfLength - 3, (i === 0 ? -0.66 : 0.66) * halfWidth);
      this.pool.add(spot, lx, ly, 30, HEADLIGHT, 1.1 * glow);
      if (isPlayer) this.cone('own').shine(lx, ly, angle + (i === 0 ? -0.02 : 0.02), reach, power, shapes);
    });
    // Two beams of others are hard to tell apart, so one has to do.
    if (!isPlayer && works.includes(true)) this.cone('other').shine(...at(halfLength - 3, 0), angle, reach, power * (works.includes(false) ? 0.6 : 1), shapes);
    const { trailer } = vehicle;
    const end = trailer && { ...between(trailer, blend), half: trailer.halfLength };
    if (spec.lit) for (const part of [body, trailer]) if (part) this.glowOf(part, blend, glow);
    for (const side of [-1, 1]) {
      if (depthOf(damage, side < 0 ? 'rear_left' : 'rear_right') > BROKEN) continue;
      const aside = side * halfWidth * 0.68;
      const [tx, ty] = end ? [end.x - Math.cos(end.angle) * end.half - Math.sin(end.angle) * aside, end.y - Math.sin(end.angle) * end.half + Math.cos(end.angle) * aside] : at(-halfLength + 1, aside);
      this.pool.add(spot, tx, ty, vehicle.braking ? 105 : 48, TAIL, (vehicle.braking ? 1 : 0.62) * glow);
    }
    if (vehicle.gear < 0) this.pool.add(spot, ...at(-halfLength - 26, 0), 90, HEADLIGHT, 0.7 * glow);
    if (vehicle.signal !== 0 && blinks(vehicle, world.time)) {
      for (const side of vehicle.signal === 2 ? [-1, 1] : [vehicle.signal]) {
        for (const end of [0.86, -0.92]) this.pool.add(spot, ...at(end * halfLength, side * halfWidth), 55, AMBER, 0.8 * glow);
      }
    }
  }

  /** Light falls out of the windows of a tram or a train on both sides, one lamp shines ahead, and red ones at the end. */
  private rails(world: World, { bodies, turned, shown }: OnRails, inside: boolean, glow: number, blend: number, isNear: (x: number, y: number, margin: number) => boolean): void {
    const [first, last] = turned ? [bodies.length - 1, 0] : [0, bodies.length - 1];
    bodies.forEach((body, i) => {
      if (!isNear(body.x, body.y, OTHERS_REACH) || shown?.[i].length === 0 || (world.map.city?.ground.isInTube(body) ?? false) !== inside) return;
      const { x, y, angle } = between(body, blend);
      this.glowOf(body, blend, glow);
      const heading = turned ? angle + Math.PI : angle;
      const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
      if (i === last) {
        for (const side of [-0.6, 0.6]) this.pool.add(this.art.spot, x - cos * body.halfLength - sin * side * body.halfWidth, y - sin * body.halfLength + cos * side * body.halfWidth, 48, TAIL, 0.62 * glow);
      }
      if (i !== first) return;
      const [lx, ly] = [x + cos * (body.halfLength - 3), y + sin * (body.halfLength - 3)];
      this.cone('other').shine(lx, ly, heading, OTHERS_REACH, 0.95 * glow, this.inTheWay(world, body, x + cos * 260, y + sin * 260, 320));
    });
  }

  /** Light from the windows on both sides of something long. */
  private glowOf(body: Body, blend: number, glow: number): void {
    const { x, y, angle } = between(body, blend);
    const view = this.pool.add(this.art.spot, x, y, 1, TRAM, 0.75 * glow);
    view.scale.set((body.halfLength * 2.7) / view.texture.width, (body.halfWidth * 2 + 130) / view.texture.height);
    view.rotation = angle;
  }

  private cone(kind: 'own' | 'other'): Cone {
    const list = this.spare[kind];
    const cone = list[this.taken[kind]++] ?? new Cone(this.art.beam, kind === 'own' ? 180 : 90);
    if (this.taken[kind] > list.length) list.push(cone);
    if (!cone.mesh.parent) this.cones.addChild(cone.mesh);
    return cone;
  }

  /** What headlights cannot pass, around a place. */
  private inTheWay({ physics }: World, own: Body, x: number, y: number, reach: number): Polygon[] {
    const found: Polygon[] = [];
    const box = [x - reach, y - reach, x + reach, y + reach] as const;
    physics.queryFixed(...box, (shape) => {
      if (!passes(own, shape)) found.push(shape);
    });
    physics.queryBodies(...box, (body) => {
      if (body !== own && !onOtherLevel(own, body) && !(own.railed && body.railed)) found.push(body.shape);
    });
    return found;
  }

  private helicopter({ police, player }: World, dark: number, blend: number): void {
    if (!police?.helicopter.flying || dark === 0) return;
    const { helicopter } = police;
    const [x, y] = [lerp(helicopter.previousX, helicopter.x, blend), lerp(helicopter.previousY, helicopter.y, blend)];
    this.pool.add(this.art.roof, x, y, 60, 0, 0.5 * dark);
    if (!helicopter.sees(player.body.x, player.body.y)) return;
    const target = between(player.body, blend);
    this.pool.add(this.art.spot, target.x, target.y, 270, SEARCH, 1.7 * dark);
  }

  private flash({ events }: World, dt: number, glow: number): void {
    for (const event of events) if (event.type === 'crash' && event.force > 0.25) this.flashes.push({ x: event.x, y: event.y, force: event.force, age: 0 });
    this.flashes = this.flashes.filter((flash) => (flash.age += dt) < FLASH);
    for (const { x, y, force, age } of this.flashes) this.pool.add(this.art.spot, x, y, 150 + force * 150, 0xffc080, (1 - age / FLASH) * force * 1.8 * glow);
  }
}

function between({ previousX, previousY, previousAngle, x, y, angle }: Body, blend: number): { x: number; y: number; angle: number } {
  return { x: lerp(previousX, x, blend), y: lerp(previousY, y, blend), angle: lerpAngle(previousAngle, angle, blend) };
}

/** Lights of a map that is loaded as a whole, by their square. */
function lightsOfMap({ props, buildings }: GameMap, catalog: Catalog, kinds: readonly string[]): Map<string, number[]> {
  const cells = new Map<string, number[]>();
  const add = (what: number, x: number, y: number, angle: number): void => {
    const key = `${Math.floor(x / LIGHT_CELL)} ${Math.floor(y / LIGHT_CELL)}`;
    const cell = cells.get(key);
    if (cell) cell.push(what, x, y, angle);
    else cells.set(key, [what, x, y, angle]);
  };
  for (const { kind, x, y, angle, raised } of props) {
    const { fixed, flat } = catalog.props[kind];
    if (raised ? isSkylight(kind) : (fixed || flat) && lampOf(kind)) add(LIGHT.thing + kinds.indexOf(kind) * 2 + (raised ? 1 : 0), x, y, angle);
  }
  for (const { parts } of buildings) {
    for (const points of parts) {
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const count = Math.floor(length / (3.4 * M));
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          const [x, y] = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
          // Polygons run clockwise on the screen, so the open side is on their left.
          if (noise(Math.round(x), Math.round(y)) < 0.34) add(LIGHT.window, x, y, Math.atan2(a.x - b.x, b.y - a.y));
        }
      });
    }
  }
  return cells;
}
