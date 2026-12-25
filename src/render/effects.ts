import { Particle, ParticleContainer, type Container, type Texture } from 'pixi.js';
import { shiftAt } from '../physics/damage.ts';
import type { Axle, Vehicle } from '../physics/vehicle.ts';
import type { CrashEvent, PunctureEvent, World } from '../sim/world.ts';
import type { SpriteLibrary } from './sprites.ts';

const MARK_LIMIT = 6000;
/** Tyre marks stay for two minutes and fade all the while. */
const MARK_LIFE = 120;
const MARK_STRENGTH = 0.85;
/** Each frame refreshes only every so many-th mark. */
const MARK_TURNS = 40;
const FLECK_LIMIT = 500;
/** Smoke of abandoned wrecks ends after this many seconds. */
const FUMES_SECONDS = 45;
const HIDDEN = -1e6;
const DYNAMIC = { position: true, rotation: true, vertex: true, uvs: true, color: true };

interface Fleck {
  particle: Particle;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  /** Size gained over the whole life. */
  growth: number;
  drag: number;
}

interface FleckLook {
  texture: Texture;
  tint: string;
  alpha?: number;
  life: number;
  size: number;
  growth?: number;
  drag?: number;
  /** Direction in which the picture lies. */
  angle?: number;
}

type WheelPair = [number, number, number, number];

/** Tyre marks, smoke, dust, sparks and splinters. Looks only, never touches the simulation. */
export class Effects {
  private readonly marks: Particle[] = [];
  private readonly markBirths = new Float64Array(MARK_LIMIT).fill(-MARK_LIFE);
  private nextMark = 0;
  private markTurn = 0;
  private clock = 0;
  private readonly flecks: Fleck[] = [];
  private nextFleck = 0;
  private readonly wheels = new WeakMap<Axle, WheelPair>();
  private readonly dot: Texture;
  private readonly puff: Texture;
  private readonly shred: Texture;
  /** Where the bare rims of a car were in the last frame. */
  private readonly rims = new WeakMap<Vehicle, readonly { x: number; y: number }[]>();
  private smokeDue = 0;
  private steamDue = 0;
  /** Seconds since bodywork last changed, for cars with a damaged engine. */
  private readonly fuming = new WeakMap<Vehicle, { version: number; seconds: number }>();

  constructor(ground: Container, actors: Container, sprites: SpriteLibrary) {
    this.dot = sprites.get('effects/dot');
    this.puff = sprites.get('effects/puff');
    this.shred = sprites.get('effects/shred');
    const markLayer = new ParticleContainer({ texture: this.dot, dynamicProperties: DYNAMIC });
    const fleckLayer = new ParticleContainer({ texture: this.dot, dynamicProperties: DYNAMIC });
    for (let i = 0; i < MARK_LIMIT; i++) this.marks.push(this.spare(markLayer));
    for (let i = 0; i < FLECK_LIMIT; i++) {
      this.flecks.push({
        particle: this.spare(fleckLayer), vx: 0, vy: 0, age: 1, life: 0, size: 1, growth: 0, drag: 0,
      });
    }
    ground.addChild(markLayer);
    actors.addChild(fleckLayer);
  }

  /** `wet` is 1 on streets full of water. */
  update(world: World, dt: number, wet = 0): void {
    this.clock += dt;
    this.fadeMarks();
    this.smokeDue += dt;
    const puffNow = this.smokeDue > 0.035;
    if (puffNow) this.smokeDue = 0;
    this.steamDue += dt;
    const steamNow = this.steamDue > 0.08;
    for (const vehicle of world.vehicles) {
      if (vehicle.damage.wear.power < 1) this.fume(vehicle, steamNow ? this.steamDue : 0);
      if (vehicle.damage.flats.includes(1)) this.grind(vehicle, world, puffNow);
      this.trackTyres(vehicle, vehicle.rear, -0.62, world, puffNow);
      this.trackTyres(vehicle, vehicle.front, 0.62, world, puffNow);
      if (puffNow && wet > 0.25) this.spray(vehicle, world, wet);
    }
    if (steamNow) this.steamDue = 0;
    for (const fleck of this.flecks) this.moveFleck(fleck, dt);
  }

  react(event: CrashEvent): void {
    if (event.force < 0.06) return;
    const sparks = Math.round(4 + event.force * 16);
    for (let i = 0; i < sparks; i++) {
      const spread = (Math.random() - 0.5) * 2.6;
      const speed = 100 + Math.random() * 475 * (0.4 + event.force);
      const angle = Math.atan2(-event.ny, -event.nx) + spread;
      this.spawn(event.x, event.y, Math.cos(angle) * speed, Math.sin(angle) * speed, {
        texture: this.dot,
        tint: ['#ffe27a', '#ffb13d', '#fff6d0'][i % 3],
        life: 0.12 + Math.random() * 0.25,
        size: 1,
        drag: 3,
      });
    }
    if (event.force < 0.35) return;
    for (let i = 0; i < Math.round(4 + event.force * 18); i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 75 + Math.random() * 200;
      this.spawn(event.x, event.y, Math.cos(angle) * speed, Math.sin(angle) * speed, {
        texture: this.dot,
        tint: ['#26262c', '#8f9299', '#bcd3e0'][i % 3],
        life: 0.5 + Math.random() * 0.5,
        size: 2,
        drag: 5,
      });
    }
  }

  /** A tyre bursts: air rushes out, rubber flies. */
  burst({ x, y, vx, vy }: PunctureEvent): void {
    this.spawn(x, y, vx * 0.4, vy * 0.4, { texture: this.puff, tint: '#ffffff', alpha: 0.85, life: 0.22, size: 0.5, growth: 2.4 });
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      const speed = 130 + Math.random() * 170;
      this.spawn(x, y, vx * 0.35 + Math.cos(angle) * speed, vy * 0.35 + Math.sin(angle) * speed, {
        texture: this.puff, tint: '#e8eaee', alpha: 0.6, life: 0.3 + Math.random() * 0.3, size: 0.35, growth: 0.8, drag: 5,
      });
    }
    for (let i = 0; i < 12; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 260;
      this.spawn(x, y, vx * 0.55 + Math.cos(angle) * speed, vy * 0.55 + Math.sin(angle) * speed, {
        texture: i % 3 === 0 ? this.dot : this.shred, tint: i % 3 === 0 ? '#1b1d24' : '#ffffff', life: 0.6 + Math.random() * 0.9, size: i % 3 === 0 ? 2 : 0.7 + Math.random() * 0.6,
        drag: 3.2, angle: Math.random() * Math.PI,
      });
    }
  }

  /** Bare rims scratch the road, throw sparks and lose the rest of the rubber. */
  private grind(vehicle: Vehicle, world: World, sparksNow: boolean): void {
    const { body, damage } = vehicle;
    if (body.span && !body.up) {
      this.rims.delete(vehicle);
      return;
    }
    const speed = Math.hypot(body.vx, body.vy);
    const hard = world.surfaceAt(body.x, body.y).dust === null;
    const before = this.rims.get(vehicle);
    const now = world.wheelsOf(body);
    this.rims.set(vehicle, now);
    if (!before || speed < 60) return;
    now.forEach(({ x, y }, i) => {
      if (damage.flats[i] === 0) return;
      if (hard) this.addMark(before[i].x, before[i].y, x, y, '#a3a7b0', 1);
      if (!sparksNow) return;
      if (hard && Math.random() < speed / 500) {
        const angle = Math.atan2(-body.vy, -body.vx) + (Math.random() - 0.5) * 1.5;
        const fast = speed * (0.2 + Math.random() * 0.4);
        this.spawn(x, y, body.vx * 0.5 + Math.cos(angle) * fast, body.vy * 0.5 + Math.sin(angle) * fast, {
          texture: this.dot, tint: ['#ffe27a', '#ffb13d', '#fff6d0'][i % 3], life: 0.15 + Math.random() * 0.25, size: 1, drag: 2,
        });
      }
      if (Math.random() < 0.04) {
        this.spawn(x, y, body.vx * 0.3 + (Math.random() - 0.5) * 90, body.vy * 0.3 + (Math.random() - 0.5) * 90, {
          texture: this.shred, tint: '#ffffff', life: 0.9 + Math.random() * 0.6, size: 0.8, drag: 2.5, angle: Math.random() * Math.PI,
        });
      }
    });
  }

  /** A hurt engine steams, a dying one gives off dark smoke. Cars that nobody drives stop after a while. */
  private fume(vehicle: Vehicle, dt: number): void {
    if (dt === 0) return;
    const { body, damage, spec, driven } = vehicle;
    let state = this.fuming.get(vehicle);
    if (!state || state.version !== damage.version) this.fuming.set(vehicle, (state = { version: damage.version, seconds: 0 }));
    state.seconds += dt;
    if (!driven && state.seconds > FUMES_SECONDS) return;
    const { power } = damage.wear;
    const from = { x: body.halfLength * (spec.engineBehind ? -0.55 : 0.5), y: (Math.random() - 0.5) * body.halfWidth };
    const shift = shiftAt(damage, from.x, from.y, { x: 0, y: 0 });
    const [x, y] = [from.x + shift.x, from.y + shift.y];
    const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
    this.spawn(body.x + cos * x - sin * y, body.y + sin * x + cos * y, body.vx * 0.3 + 14 + Math.random() * 26, body.vy * 0.3 - 20 - Math.random() * 30, {
      texture: this.puff,
      tint: power > 0.7 ? '#dfe3e8' : power > 0.3 ? '#8b8d95' : '#33333a',
      alpha: 0.25 + (1 - power) * 0.35,
      life: 0.8 + Math.random() * 0.8 * (1.5 - power),
      size: 0.4,
      growth: 0.9 + (1 - power),
      drag: 0.8,
    });
  }

  private spare(layer: ParticleContainer): Particle {
    const particle = new Particle({ texture: this.dot, x: HIDDEN, y: HIDDEN, anchorX: 0.5, anchorY: 0.5 });
    layer.addParticle(particle);
    return particle;
  }

  /** `place` is where the axle sits, as share of half the length. */
  private trackTyres(vehicle: Vehicle, axle: Axle, place: number, world: World, puffNow: boolean): void {
    const { body } = vehicle;
    // Nothing shows through a bridge.
    if (body.span && !body.up) {
      this.wheels.delete(axle);
      return;
    }
    const { skid } = axle;
    const dust = world.surfaceAt(body.x, body.y).dust;
    const speed = Math.hypot(body.vx, body.vy);
    if (skid < 0.08 && !(dust && speed > 100)) {
      this.wheels.delete(axle);
      return;
    }
    const cos = Math.cos(body.angle);
    const sin = Math.sin(body.angle);
    const middleX = body.x + cos * body.halfLength * place;
    const middleY = body.y + sin * body.halfLength * place;
    const outX = -sin * (body.halfWidth - 6);
    const outY = cos * (body.halfWidth - 6);
    const now: WheelPair = [middleX + outX, middleY + outY, middleX - outX, middleY - outY];
    const before = this.wheels.get(axle);
    if (before && skid >= 0.08) {
      const tint = dust ? '#5b4a2c' : '#212227';
      this.addMark(before[0], before[1], now[0], now[1], tint);
      this.addMark(before[2], before[3], now[2], now[3], tint);
    }
    this.wheels.set(axle, now);
    if (!puffNow || (!dust && skid < 0.3)) return;
    const side = Math.random() < 0.5 ? 0 : 2;
    this.spawn(now[side], now[side + 1], body.vx * 0.15 + (Math.random() - 0.5) * 60, body.vy * 0.15 + (Math.random() - 0.5) * 60, {
      texture: this.puff,
      tint: dust ?? '#d5d6db',
      alpha: dust ? 0.55 : 0.2 + skid * 0.35,
      life: 0.45 + Math.random() * 0.35,
      size: 0.45,
      growth: 0.9,
      drag: 2,
    });
  }

  /** Tyres throw up water behind a fast car. */
  private spray({ body }: Vehicle, world: World, wet: number): void {
    const speed = Math.hypot(body.vx, body.vy);
    const amount = Math.min((speed - 160) / 500, 1) * wet;
    if (amount <= 0 || Math.random() > amount * 1.6 || (body.span && !body.up) || body.under || world.surfaceAt(body.x, body.y).dust) return;
    const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
    const side = (Math.random() < 0.5 ? -1 : 1) * (body.halfWidth - 5);
    const [x, y] = [body.x - cos * body.halfLength * 0.8 - sin * side, body.y - sin * body.halfLength * 0.8 + cos * side];
    this.spawn(x, y, body.vx * 0.35 + (Math.random() - 0.5) * 70, body.vy * 0.35 + (Math.random() - 0.5) * 70, {
      texture: this.puff, tint: '#c9d3df', alpha: 0.12 + amount * 0.2, life: 0.35 + Math.random() * 0.3, size: 0.5, growth: 1.1, drag: 2.5,
    });
  }

  private fadeMarks(): void {
    this.markTurn = (this.markTurn + 1) % MARK_TURNS;
    for (let i = this.markTurn; i < MARK_LIMIT; i += MARK_TURNS) {
      this.marks[i].alpha = Math.max(1 - (this.clock - this.markBirths[i]) / MARK_LIFE, 0) * MARK_STRENGTH;
    }
  }

  private addMark(x0: number, y0: number, x1: number, y1: number, tint: string, width = 2): void {
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length > 100 || length < 0.12) return;
    const mark = this.marks[this.nextMark];
    this.markBirths[this.nextMark] = this.clock;
    this.nextMark = (this.nextMark + 1) % MARK_LIMIT;
    mark.alpha = MARK_STRENGTH;
    mark.x = (x0 + x1) / 2;
    mark.y = (y0 + y1) / 2;
    mark.rotation = Math.atan2(y1 - y0, x1 - x0);
    mark.scaleX = (length + 1) / 2;
    mark.scaleY = width;
    mark.tint = tint;
  }

  private spawn(x: number, y: number, vx: number, vy: number, look: FleckLook): void {
    const fleck = this.flecks[this.nextFleck];
    this.nextFleck = (this.nextFleck + 1) % FLECK_LIMIT;
    const { particle } = fleck;
    fleck.vx = vx;
    fleck.vy = vy;
    fleck.age = 0;
    fleck.life = look.life;
    fleck.size = look.size;
    fleck.growth = look.growth ?? 0;
    fleck.drag = look.drag ?? 0;
    particle.texture = look.texture;
    particle.tint = look.tint;
    particle.alpha = look.alpha ?? 1;
    particle.x = x;
    particle.y = y;
    particle.rotation = look.angle ?? 0;
  }

  private moveFleck(fleck: Fleck, dt: number): void {
    const { particle } = fleck;
    if (fleck.age >= fleck.life) {
      particle.x = particle.y = HIDDEN;
      return;
    }
    fleck.age += dt;
    const slow = Math.exp(-fleck.drag * dt);
    fleck.vx *= slow;
    fleck.vy *= slow;
    particle.x += fleck.vx * dt;
    particle.y += fleck.vy * dt;
    const share = Math.min(fleck.age / fleck.life, 1);
    // Puffs swell, then collapse in their last third.
    const collapse = fleck.growth > 0 && share > 0.66 ? (1 - share) / 0.34 : 1;
    particle.scaleX = particle.scaleY = (fleck.size + fleck.growth * share) * collapse;
  }
}
