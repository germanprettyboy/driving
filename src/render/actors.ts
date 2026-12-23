import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { lerp, lerpAngle } from '../core/math.ts';
import { spanOf, type Bridge } from '../map/bridges.ts';
import type { Body } from '../physics/body.ts';
import { isIntact, shiftAt } from '../physics/damage.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import type { Prop, World } from '../sim/world.ts';
import { pixelTexture, repaint } from './pixel-texture.ts';
import type { SpriteLibrary } from './sprites.ts';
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
  private readonly sprites: SpriteLibrary;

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
      view.rotation = angle;
      shadow.position.set(x + shadowOffset * 0.7, y + shadowOffset);
      shadow.rotation = angle;
      if (brake && vehicle) brake.visible = vehicle.braking;
      if (actor.beacon && vehicle) this.flash(actor.beacon, vehicle, world.time);
    }
  }

  /** Whatever is out of sight leaves the picture, so that a full city costs no more than an empty one. */
  private show(actor: Actor, visible: boolean, below: boolean): void {
    actor.shown = visible;
    actor.below = below;
    if (visible) {
      (below ? this.below : this.shadows).addChild(actor.shadow);
      (below ? this.below : actor.vehicle ? this.vehicles : this.props).addChild(actor.view);
    } else {
      actor.shadow.removeFromParent();
      actor.view.removeFromParent();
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
  private bend(actor: Actor, { spec, damage }: Vehicle): void {
    const { car, brake, shadow, flames } = actor;
    if (!car || !brake) return;
    actor.version = damage.version;
    this.showFlats(actor, damage);
    if (isIntact(damage)) {
      car.texture = shadow.texture = this.sprites.get(spec.sprite);
      brake.texture = this.sprites.get(`${spec.sprite}_brake`);
    } else {
      const bent = bendCar(this.sprites.carPixels(spec.sprite), damage);
      const lights = bendLights(this.sprites.lightPixels(spec.sprite), damage);
      if (actor.own) {
        repaint(actor.own[0], bent);
        repaint(actor.own[1], lights);
      } else actor.own = [pixelTexture(bent), pixelTexture(lights)];
      car.texture = shadow.texture = actor.own[0];
      brake.texture = actor.own[1];
    }
    this.sprites.exhausts(spec.sprite).forEach(({ x, y }, i) => {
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

  private flash({ left, right, shine }: NonNullable<Actor['beacon']>, { alarm, body }: Vehicle, time: number): void {
    // Every car has its own rhythm.
    const round = (time * BEACON_RATE + body.id * 0.37) % 1;
    const half = (round * 2) % 1;
    const lit = alarm && (half < 0.26 || (half > 0.4 && half < 0.66));
    left.visible = lit && round < 0.5;
    right.visible = lit && round >= 0.5;
    shine.visible = lit;
    shine.y = round < 0.5 ? -BEACON_SIDE : BEACON_SIDE;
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
  private sync({ vehicles, props, fleetVersion }: World): void {
    this.fleetVersion = fleetVersion;
    const things = new Map(props.map((prop) => [prop.body, prop]));
    const present = new Set(vehicles);
    this.actors = this.actors.filter(({ body, vehicle, view, shadow, own }) => {
      if (vehicle ? present.delete(vehicle) : things.delete(body)) return true;
      view.destroy({ children: true });
      shadow.destroy();
      own?.forEach((texture) => texture.destroy(true));
      return false;
    });
    for (const prop of things.values()) this.addProp(prop);
    for (const vehicle of present) this.addVehicle(vehicle);
  }

  private addProp({ body, spec }: Prop): void {
    const view = new Sprite({ texture: Texture.EMPTY, anchor: 0.5 });
    const actor = this.actor(body, view, null, 5);
    this.sprites.lend(spec.sprite, (texture) => {
      if (!view.destroyed) view.texture = actor.shadow.texture = texture;
    });
    this.actors.push(actor);
  }

  private addVehicle(vehicle: Vehicle): void {
    const { spec, body } = vehicle;
    const view = new Container();
    const brake = this.part(`${spec.sprite}_brake`);
    // Behind the car: a flame starts under the bumper or right at the tailpipe.
    const flames = this.sprites.exhausts(spec.sprite).map(({ x, y }) => {
      const flame = new Sprite({ texture: this.sprites.get('effects/flame_small'), anchor: { x: 1, y: 0.5 }, visible: false });
      flame.position.set(x + 1, y);
      return flame;
    });
    const car = this.part(spec.sprite);
    let beacon: Actor['beacon'] = null;
    if (spec.beacon !== null) {
      beacon = { left: this.part('police/lamp'), right: this.part('police/lamp'), shine: this.part('police/glow') };
      beacon.left.position.set(spec.beacon, -BEACON_SIDE);
      beacon.right.position.set(spec.beacon, BEACON_SIDE);
      beacon.shine.x = spec.beacon;
      view.addChild(beacon.shine);
    }
    view.addChild(...flames, car, brake);
    if (beacon) view.addChild(beacon.left, beacon.right);
    this.actors.push({ ...this.actor(body, view, spec.sprite, 7), car, brake, vehicle, flames, beacon, shifts: vehicle.shifts });
  }

  private part(name: string): Sprite {
    return new Sprite({ texture: this.sprites.get(name), anchor: 0.5 });
  }

  private actor(body: Body, view: Container, silhouette: string | null, shadowOffset: number): Actor {
    const shadow = silhouette ? this.part(silhouette) : new Sprite({ texture: Texture.EMPTY, anchor: 0.5 });
    shadow.tint = 0x000000;
    shadow.alpha = SHADOW_ALPHA;
    return { body, shadow, shadowOffset, view, shown: false, below: false, car: null, brake: null, vehicle: null, flames: [], burning: Infinity, shifts: 0, version: 0, own: null, beacon: null, flats: [] };
  }
}
