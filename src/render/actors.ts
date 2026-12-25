import { Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { lerp, lerpAngle } from '../core/math.ts';
import { spanOf, type Bridge } from '../map/bridges.ts';
import type { Body } from '../physics/body.ts';
import type { OnRails, Shown } from '../city/on-rails.ts';
import { Train } from '../city/trains.ts';
import { Tram } from '../city/trams.ts';
import type { Texture as Pixels } from '../city/canvas.ts';
import { isIntact, shiftAt } from '../physics/damage.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import type { Prop, World } from '../sim/world.ts';
import { pixelTexture, repaint } from './pixel-texture.ts';
import type { SpriteLibrary } from './sprites.ts';
import { drawBusDoor, drawBusJoint } from './bus-art.ts';
import { drawBellows, drawCoupling } from './roof-pen.ts';
import { doorPlaces, drawCar, drawTrainDoor } from './train-art.ts';
import { doorsOf, drawJoint, drawPart, drawTramDoor } from './tram-art.ts';
import { bendCar, bendLights } from './wreck-art.ts';

const SHADOW_ALPHA = 0.32;
/** Share of a car that a bridge hides. */
const DECK_HIDES = 0.86;
/** Pixels the body of a car leans out for each m/s², seen from above. */
const LEAN = 0.075;

/** Pictures of a flame while a gear changes, and how long each one shows in seconds. */
const FLAMES = ['flame_small', 'flame_large', 'flame_middle', 'flame_small'] as const;
const FLAME_SECONDS = 0.035;

/** Blue lights flash twice on the left, then twice on the right, so many rounds per second. */
const BEACON_RATE = 1.9;
const BEACON_SIDE = 7;

/** Which blue light of a car shines at the moment: -1 left, 1 right, 0 none. Every car has its own rhythm. */
export function beaconSide({ alarm, body }: Vehicle, time: number): -1 | 0 | 1 {
  if (!alarm) return 0;
  const round = (time * BEACON_RATE + body.id * 0.37) % 1;
  const half = (round * 2) % 1;
  return half < 0.26 || (half > 0.4 && half < 0.66) ? (round < 0.5 ? -1 : 1) : 0;
}

/** Whether indicators are lit at the moment. */
export function blinks({ body }: Vehicle, time: number): boolean {
  return (time * 1.45 + body.id * 0.37) % 1 < 0.5;
}

/** People get on and off a bus on the right. */
function doorsOfBus(vehicle: Vehicle): Pick<OnRails, 'doors' | 'side'> {
  return {
    get doors() {
      return vehicle.doors;
    },
    side: 1,
  };
}

interface Actor {
  body: Body;
  shadow: Sprite;
  shadowOffset: number;
  view: Container;
  /** Whether it is part of the picture at the moment. */
  shown: boolean;
  /** Whether a bridge is above it. */
  below: boolean;
  car: Sprite | null;
  brake: Sprite | null;
  vehicle: Vehicle | null;
  /** Part of the car, so that they stay at its tailpipes. */
  flames: Sprite[];
  /** Seconds since the last flame started. */
  burning: number;
  shifts: number;
  /** State of the bodywork in the picture. */
  version: number;
  /** Pictures of car and brake lights made for this one car once it was bent. They stay until the car is gone: PixiJS may still hold on to them after a repair. */
  own: [car: Texture, lights: Texture] | null;
  /** Blue lights on the left and on the right, and their shine on the street; null for cars without. */
  beacon: { left: Sprite; right: Sprite; shine: Sprite } | null;
  /** Indicators, two on the left and two on the right. Made when they are first used. */
  blinkers: [left: Container, right: Container] | null;
  /** Turn of the picture against the body, for those drawn with the front up. */
  tilt: number;
  /** The bellows between this part of a tram or train and the one in front of it. */
  joint: { view: Sprite; front: Body } | null;
  /** Doors of a tram, train or bus, which show while it stands at a stop. */
  doors: { of: Pick<OnRails, 'doors' | 'side'>; view: Container } | null;
  /** What pulls it. */
  puller: Vehicle | null;
  /** What tunnels leave of a car of a train: its place in the train, the whole picture and what is on show of it. */
  cut: { of: OnRails; i: number; whole: Texture; pieces: [Sprite, Sprite]; shown: Shown | null } | null;
  /** What is left of burst tyres, in the order of `Damage.flats`. Made when the first one bursts. */
  flats: Sprite[];
}

/** Shows vehicles and loose objects. */
export class Actors {
  /** What passes below bridges, and the decks that hide it. */
  private readonly below = new Container();
  private readonly decks: Container;
  private readonly shadows = new Container();
  private readonly props = new Container();
  private readonly vehicles = new Container();
  private actors: Actor[] = [];
  private fleetVersion = -1;
  private readonly blinker = pixelTexture({ width: 3, height: 3, rgba: new Uint8ClampedArray(36).map((_, i) => [255, 176, 32, 255][i % 4]) });
  private readonly sprites: SpriteLibrary;
  /** Pictures of trams and trains, one for all of a kind. */
  private readonly railArt = new Map<string, Texture>();

  /** `decks` wipes away what is below bridges; without it the bridges of the map do. */
  constructor(parent: Container, world: World, sprites: SpriteLibrary, decks: Container | null = null) {
    this.sprites = sprites;
    this.decks = decks ?? new Container();
    parent.addChild(this.below, this.decks, this.shadows, this.props, this.vehicles);
    for (const bridge of world.map.bridges) this.addDeck(bridge);
    this.sync(world);
  }

  /** Places sprites between the last two simulation steps. */
  update(world: World, blend: number, dt: number, minX: number, minY: number, maxX: number, maxY: number): void {
    if (world.fleetVersion !== this.fleetVersion) this.sync(world);
    const ground = world.map.city?.ground;
    const inside = ground?.isInTube(world.player.body) ?? false;
    this.decks.visible = this.below.children.length > 0;
    for (const actor of this.actors) {
      const { body, shadow, shadowOffset, view, brake, vehicle } = actor;
      const x = lerp(body.previousX, body.x, blend);
      const y = lerp(body.previousY, body.y, blend);
      const reach = body.halfLength + body.halfWidth + 20;
      let visible = x + reach > minX && x - reach < maxX && y + reach > minY && y - reach < maxY;
      if (visible && ground) visible = ground.isInTube(body) === inside;
      const below = body.span && !body.up;
      if (visible !== actor.shown || (visible && below !== actor.below)) this.show(actor, visible, below);
      if (!visible) continue;
      if (vehicle) {
        if (vehicle.damage.version !== actor.version) this.bend(actor, vehicle);
        this.burn(actor, vehicle, dt);
      }
      const angle = lerpAngle(body.previousAngle, body.angle, blend);
      let [leanX, leanY] = [0, 0];
      if (vehicle) {
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        leanX = Math.round((vehicle.sway * sin - vehicle.surge * cos) * LEAN);
        leanY = Math.round((-vehicle.sway * cos - vehicle.surge * sin) * LEAN);
      }
      view.position.set(x + leanX, y + leanY);
      view.rotation = angle + actor.tilt;
      shadow.position.set(x + shadowOffset * 0.7, y + shadowOffset);
      shadow.rotation = angle + actor.tilt;
      if (actor.joint) this.bridge(actor.joint, body, blend);
      if (actor.cut) this.crop(actor, actor.cut);
      if (actor.doors) {
        const { of, view: doors } = actor.doors;
        doors.visible = of.doors > 0.05 && actor.cut?.shown?.length !== 0;
        // They slide open to both sides, on the side of the platform.
        doors.scale.y = of.side;
        for (const door of doors.children) door.scale.x = 0.35 + 0.65 * of.doors;
      }
      const driver = vehicle ?? actor.puller;
      if (driver && (driver.signal !== 0 || actor.blinkers)) this.blink(actor, driver, world.time);
      if (brake && driver) brake.visible = driver.braking;
      if (actor.beacon && vehicle) this.flash(actor.beacon, vehicle, world.time);
    }
  }

  /** Whatever is out of sight leaves the picture, so that a full city costs no more than an empty one. */
  private show(actor: Actor, visible: boolean, below: boolean): void {
    const { body } = actor;
    actor.shown = visible;
    actor.below = below;
    if (visible) {
      (below ? this.below : this.shadows).addChild(actor.shadow);
      if (actor.joint) (below ? this.below : this.shadows).addChild(actor.joint.view);
      (below ? this.below : actor.vehicle || body.railed ? this.vehicles : this.props).addChild(actor.view);
    } else {
      actor.shadow.removeFromParent();
      actor.view.removeFromParent();
      actor.joint?.view.removeFromParent();
    }
  }

  /** The deck itself is part of the ground. Here it only wipes away what is below it, but for a hint of where the cars are. */
  private addDeck(bridge: Bridge): void {
    const deck = new Graphics();
    for (const quad of spanOf(bridge)) deck.poly(quad);
    deck.fill({ color: 0xffffff, alpha: DECK_HIDES });
    deck.blendMode = 'erase';
    this.decks.addChild(deck);
  }

  /** Redraws a car after a crash or a repair. */
  private bend(actor: Actor, { spec, paint, damage }: Vehicle): void {
    const sprite = this.sprites.painted(spec.sprite, paint);
    const { car, brake, shadow, flames } = actor;
    if (!car || !brake) return;
    actor.version = damage.version;
    this.showFlats(actor, damage);
    if (isIntact(damage)) {
      car.texture = shadow.texture = this.sprites.get(sprite);
      brake.texture = this.sprites.get(`${sprite}_brake`);
    } else {
      const bent = bendCar(this.sprites.carPixels(sprite), damage);
      const lights = bendLights(this.sprites.lightPixels(sprite), damage);
      if (actor.own) {
        repaint(actor.own[0], bent);
        repaint(actor.own[1], lights);
      } else actor.own = [pixelTexture(bent), pixelTexture(lights)];
      car.texture = shadow.texture = actor.own[0];
      brake.texture = actor.own[1];
    }
    this.sprites.exhausts(sprite).forEach(({ x, y }, i) => {
      const shift = shiftAt(damage, x, y, { x: 0, y: 0 });
      flames[i].position.set(x + 1 + shift.x, y + shift.y);
    });
  }

  /** Burst tyres stick out from under the car. */
  private showFlats({ flats, view, body }: Actor, damage: Vehicle['damage']): void {
    if (flats.length === 0) {
      if (!damage.flats.includes(1)) return;
      for (const [along, across] of [[1, -1], [1, 1], [-1, -1], [-1, 1]]) {
        const tyre = this.part('effects/flat');
        tyre.position.set(along * 0.62 * body.halfLength, across * (damage.halfWidth - 0.5));
        flats.push(tyre);
      }
      view.addChildAt(new Container({ children: flats }), 0);
    }
    flats.forEach((tyre, i) => {
      tyre.visible = damage.flats[i] === 1;
    });
  }

  private flash({ left, right, shine }: NonNullable<Actor['beacon']>, vehicle: Vehicle, time: number): void {
    const side = beaconSide(vehicle, time);
    left.visible = side < 0;
    right.visible = side > 0;
    shine.visible = side !== 0;
    shine.y = side * BEACON_SIDE;
  }

  private blink(actor: Actor, vehicle: Vehicle, time: number): void {
    const { signal } = vehicle;
    const { body } = actor;
    if (!actor.blinkers) {
      const side = (across: number): Container => {
        const lamps = (actor.puller ? [-0.96] : [0.86, -0.92]).map((along) => {
          const lamp = new Sprite({ texture: this.blinker, anchor: 0.5 });
          lamp.position.set(Math.round(along * body.halfLength), across * (body.halfWidth - 3));
          return lamp;
        });
        const both = new Container({ children: lamps });
        actor.view.addChild(both);
        return both;
      };
      actor.blinkers = [side(-1), side(1)];
    }
    const lit = blinks(vehicle, time);
    actor.blinkers[0].visible = lit && (signal === -1 || signal === 2);
    actor.blinkers[1].visible = lit && signal > 0;
  }

  /** Puts the bellows between the ends of two parts of a tram. */
  private bridge({ view, front }: NonNullable<Actor['joint']>, rear: Body, blend: number): void {
    const end = (body: Body, side: number): { x: number; y: number; angle: number } => {
      const angle = lerpAngle(body.previousAngle, body.angle, blend);
      const reach = side * (body.halfLength - 2);
      return { x: lerp(body.previousX, body.x, blend) + Math.cos(angle) * reach, y: lerp(body.previousY, body.y, blend) + Math.sin(angle) * reach, angle };
    };
    const [a, b] = [end(front, -1), end(rear, 1)];
    view.position.set((a.x + b.x) / 2, (a.y + b.y) / 2);
    view.rotation = lerpAngle(b.angle, a.angle, 0.5);
  }

  /** Shows what tunnels leave of a car: all of it, one end or both. */
  private crop({ shadow, joint }: Actor, cut: NonNullable<Actor['cut']>): void {
    const shown = cut.of.shown?.[cut.i] ?? [];
    const { whole, pieces, shown: before } = cut;
    if (before && before.length === shown.length && before.every(([from, to], k) => Math.round(from) === Math.round(shown[k][0]) && Math.round(to) === Math.round(shown[k][1]))) return;
    cut.shown = shown;
    pieces.forEach((sprite, k) => {
      const part = shown[k];
      sprite.visible = part !== undefined;
      if (!part) return;
      const [from, to] = [Math.round(part[0]), Math.round(part[1])];
      const isWhole = from <= 0 && to >= whole.width;
      sprite.texture = isWhole ? whole : new Texture({ source: whole.source, frame: new Rectangle(from, 0, Math.max(to - from, 1), whole.height) });
      sprite.position.set((from + to) / 2 - whole.width / 2, 0);
    });
    const isWhole = pieces[0].texture === whole && shown.length === 1;
    shadow.visible = isWhole;
    // The bellows are at the front end.
    if (joint) joint.view.visible = shown.length > 0 && shown[shown.length - 1][1] > whole.width - 6;
  }

  /** Large engines spit flames when they shift up under full power. */
  private burn(actor: Actor, { spec, shifts, gear, throttle }: Vehicle, dt: number): void {
    actor.burning += dt;
    if (shifts !== actor.shifts && gear > 0 && throttle > 0.8 && spec.cylinders >= 8) actor.burning = 0;
    actor.shifts = shifts;
    const picture = FLAMES[Math.floor(actor.burning / FLAME_SECONDS)];
    for (const flame of actor.flames) {
      flame.visible = picture !== undefined;
      if (picture) flame.texture = this.sprites.get(`effects/${picture}`);
    }
  }

  /** Adds what is new and drops what is gone. */
  private sync({ vehicles, props, onRails, fleetVersion }: World): void {
    this.fleetVersion = fleetVersion;
    const rolling = new Map(onRails.flatMap((of) => of.bodies.map((body, i) => [body, { of, i }] as const)));
    const things = new Map(props.map((prop) => [prop.body, prop]));
    const present = new Set(vehicles);
    const towed = new Map(vehicles.flatMap((vehicle) => (vehicle.trailer ? [[vehicle.trailer, vehicle] as const] : [])));
    this.actors = this.actors.filter(({ body, vehicle, view, shadow, own, joint }) => {
      if (vehicle ? present.delete(vehicle) : body.tow ? towed.delete(body) : body.railed ? rolling.delete(body) : things.delete(body)) return true;
      joint?.view.destroy();
      view.destroy({ children: true });
      shadow.destroy();
      own?.forEach((texture) => texture.destroy(true));
      return false;
    });
    for (const prop of things.values()) this.addProp(prop);
    for (const [body, { of, i }] of rolling) {
      if (of instanceof Tram) this.addTram(body, of, i);
      else if (of instanceof Train) this.addCar(body, of, i);
    }
    for (const vehicle of present) this.addVehicle(vehicle);
    for (const [body, vehicle] of towed) this.addTrailer(body, vehicle);
  }

  private addProp({ body, spec }: Prop): void {
    const view = new Sprite({ texture: Texture.EMPTY, anchor: 0.5 });
    const actor = this.actor(body, view, null, 5);
    this.sprites.lend(spec.sprite, (texture) => {
      if (!view.destroyed) view.texture = actor.shadow.texture = texture;
    });
    this.actors.push(actor);
  }

  private railPicture(name: string, draw: () => Pixels): Texture {
    let found = this.railArt.get(name);
    if (!found) {
      const { width, height, pixels } = draw();
      this.railArt.set(name, found = pixelTexture({ width, height, rgba: new Uint8ClampedArray(pixels.buffer) }));
    }
    return found;
  }

  /** Leaves on one side of something on rails; the other side is their reflection. */
  private leaves(places: readonly number[], width: number, texture: Texture): Container {
    const doors = new Container({ visible: false });
    for (const along of places) {
      const door = new Sprite({ texture, anchor: { x: 0.5, y: 0 } });
      door.position.set(along, width / 2 - 1);
      doors.addChild(door);
    }
    return doors;
  }

  private addTram(body: Body, tram: Tram, i: number): void {
    const { kind } = tram;
    const texture = this.railPicture(`${kind.id} ${i}`, () => drawPart(kind, i));
    const doors = this.leaves(doorsOf(kind, i), kind.width, this.railPicture(`${kind.livery} door`, () => drawTramDoor(kind.livery)));
    const actor = this.actor(body, new Container({ children: [doors, new Sprite({ texture, anchor: 0.5 })] }), null, 9);
    actor.shadow.texture = texture;
    actor.doors = { of: tram, view: doors };
    if (i > 0) {
      const isCoupled = kind.parts[i - 1].coupled;
      const joint = isCoupled ? this.railPicture('coupling', drawCoupling) : this.railPicture(`${kind.id} joint`, () => drawJoint(kind));
      actor.joint = { view: new Sprite({ texture: joint, anchor: 0.5 }), front: tram.bodies[i - 1] };
    }
    this.actors.push(actor);
  }

  private addCar(body: Body, train: Train, i: number): void {
    const part = train.kind.parts[i];
    const whole = this.railPicture(`car ${part.look}`, () => drawCar(part));
    const doors = this.leaves(doorPlaces(part), part.width, this.railPicture(`car ${part.livery} door`, () => drawTrainDoor(part.livery)));
    const pieces: [Sprite, Sprite] = [new Sprite({ texture: whole, anchor: 0.5 }), new Sprite({ texture: whole, anchor: 0.5, visible: false })];
    const actor = this.actor(body, new Container({ children: [doors, ...pieces] }), null, 12);
    actor.shadow.texture = whole;
    actor.doors = { of: train, view: doors };
    actor.cut = { of: train, i, whole, pieces, shown: null };
    if (part.joint) {
      const joint = part.joint === 'coupling' ? this.railPicture('coupling', drawCoupling) : this.railPicture(`car joint ${part.width}`, () => drawBellows(part.width - 12));
      actor.joint = { view: new Sprite({ texture: joint, anchor: 0.5 }), front: train.bodies[i - 1] };
    }
    this.actors.push(actor);
  }

  /** The rear part of a bus with the bellows in front of it. */
  private addTrailer(body: Body, vehicle: Vehicle): void {
    const { trailer } = vehicle.spec;
    if (!trailer) return;
    const { sprite, width, reach, gap } = trailer;
    const brake = this.part(`${sprite}_brake`);
    const doors = this.busDoors(trailer.doors, width, sprite);
    const joint = this.railPicture(`${sprite} joint`, () => drawBusJoint(sprite, width, reach + gap));
    this.actors.push({
      ...this.actor(body, new Container({ children: [doors, this.part(sprite), brake] }), sprite, 8),
      brake, puller: vehicle, doors: { of: doorsOfBus(vehicle), view: doors }, joint: { view: new Sprite({ texture: joint, anchor: 0.5 }), front: vehicle.body },
    });
  }

  private busDoors(places: readonly number[], width: number, sprite: string): Container {
    return this.leaves(places, width, this.railPicture(`${sprite} door`, () => drawBusDoor(sprite)));
  }

  private addVehicle(vehicle: Vehicle): void {
    const { spec, body } = vehicle;
    const sprite = this.sprites.painted(spec.sprite, vehicle.paint);
    const view = new Container();
    const brake = this.part(`${sprite}_brake`);
    // Behind the car: a flame starts under the bumper or right at the tailpipe.
    const flames = this.sprites.exhausts(sprite).map(({ x, y }) => {
      const flame = new Sprite({ texture: this.sprites.get('effects/flame_small'), anchor: { x: 1, y: 0.5 }, visible: false });
      flame.position.set(x + 1, y);
      return flame;
    });
    const car = this.part(sprite);
    let beacon: Actor['beacon'] = null;
    if (spec.beacon !== null) {
      beacon = { left: this.part('police/lamp'), right: this.part('police/lamp'), shine: this.part('police/glow') };
      beacon.left.position.set(spec.beacon, -BEACON_SIDE);
      beacon.right.position.set(spec.beacon, BEACON_SIDE);
      beacon.shine.x = spec.beacon;
      view.addChild(beacon.shine);
    }
    const leaves = spec.doors.length > 0 ? this.busDoors(spec.doors, spec.width, sprite) : null;
    if (leaves) view.addChild(leaves);
    view.addChild(...flames, car, brake);
    if (beacon) view.addChild(beacon.left, beacon.right);
    this.actors.push({ ...this.actor(body, view, sprite, spec.lit ? 8 : 7), car, brake, vehicle, flames, beacon, shifts: vehicle.shifts, doors: leaves && { of: doorsOfBus(vehicle), view: leaves } });
  }

  private part(name: string): Sprite {
    return new Sprite({ texture: this.sprites.get(name), anchor: 0.5 });
  }

  private actor(body: Body, view: Container, silhouette: string | null, shadowOffset: number): Actor {
    const shadow = silhouette ? this.part(silhouette) : new Sprite({ texture: Texture.EMPTY, anchor: 0.5 });
    shadow.tint = 0x000000;
    shadow.alpha = SHADOW_ALPHA;
    return { body, shadow, shadowOffset, view, shown: false, below: false, car: null, brake: null, vehicle: null, flames: [], burning: Infinity, shifts: 0, version: 0, own: null, beacon: null, blinkers: null, tilt: 0, joint: null, doors: null, puller: null, cut: null, flats: [] };
  }
}
