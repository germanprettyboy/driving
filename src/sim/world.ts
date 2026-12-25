import { Police } from '../ai/police.ts';
import type { PoliceRules } from '../ai/rules.ts';
import { clamp } from '../core/math.ts';
import { createRng, type Rng } from '../core/rng.ts';
import type { Catalog, GameMap, PropSpec, SurfaceSpec } from '../map/types.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import { createBody, placeBody, updateShape, type Body } from '../physics/body.ts';
import { crumple, puncture, repair, shiftAt, stiffnessAgainst, toughness } from '../physics/damage.ts';
import type { Point } from '../physics/polygon.ts';
import { applyGroundDrag, Physics, type Impact } from '../physics/solver.ts';
import { createTrailer, holdTrailer, pullTrailer } from '../physics/trailer.ts';
import type { VehicleSpec } from '../physics/vehicle-spec.ts';
import { createVehicle, driveVehicle, NO_INPUT, settleVehicle, type DriveInput, type Ground, type Vehicle } from '../physics/vehicle.ts';
import { Traffic } from '../city/traffic.ts';
import type { OnRails } from '../city/on-rails.ts';
import { Gates } from '../city/gates.ts';
import { Trains } from '../city/trains.ts';
import { Trams } from '../city/trams.ts';
import { Driver } from './driver.ts';
import { EdgeLines } from './edge-lines.ts';
import { BridgeLevels, type Levels } from './levels.ts';

export interface Prop {
  body: Body;
  kind: string;
  spec: PropSpec;
}

/** Things that happened during a step. Picture and sound react to them. */
export interface CrashEvent {
  type: 'crash';
  x: number;
  y: number;
  nx: number;
  ny: number;
  /** Closing speed in px/s. */
  speed: number;
  /** Sudden change of speed for the heavier hit side, 0 for a nudge, 1 for a full-speed wall. */
  force: number;
  involvesPlayer: boolean;
}

/** The driver was injured. */
export interface HurtEvent {
  type: 'hurt';
  /** Health lost, out of 100. */
  harm: number;
}

export interface DeathEvent {
  type: 'death';
}

/** A tyre burst. */
export interface PunctureEvent {
  type: 'puncture';
  x: number;
  y: number;
  /** Speed of the car in px/s. */
  vx: number;
  vy: number;
  involvesPlayer: boolean;
}

/** Somebody in traffic uses the horn. `voice` tells one horn from another. */
export interface HornEvent {
  type: 'horn';
  x: number;
  y: number;
  vx: number;
  vy: number;
  voice: number;
}

/** A tram rings. */
export interface BellEvent {
  type: 'bell';
  x: number;
  y: number;
}

/** The driver of a train warns somebody on the rails. */
export interface WhistleEvent {
  type: 'whistle';
  x: number;
  y: number;
}

export type SimEvent = CrashEvent | HurtEvent | DeathEvent | PunctureEvent | HornEvent | BellEvent | WhistleEvent;

/** Softest hit worth a sound, in px/s. */
const CRASH_THRESHOLD = 55;
/** A hit that changes speed by this much counts as full force. */
const FULL_FORCE = 575;
/** Share of the energy that a car takes when it hits something loose; the rest bends or breaks the thing. */
const AGAINST_PROPS = 0.75;
/** A bursting tyre jerks the car to its side with so many radians per second, and the wheels lose hold for a moment. */
const BURST_SPIN = 0.5;
const BURST_SHOCK = 0.35;
/** Where the driver sits, as share of half the length and half the width. */
const SEAT = { x: -0.05, y: -0.42 };

export class World {
  readonly map: GameMap;
  readonly physics: Physics;
  readonly levels: Levels;
  readonly bodies: Body[] = [];
  readonly vehicles: Vehicle[] = [];
  readonly props: Prop[] = [];
  player: Vehicle;
  readonly driver = new Driver();
  /** Null where a world has none, such as in most tests. */
  readonly police: Police | null;
  /** Everyday cars, trams and trains; null on maps without them. */
  readonly traffic: Traffic | null = null;
  readonly trams: Trams | null = null;
  readonly trains: Trains | null = null;
  readonly gates: Gates | null = null;
  /** Goes up whenever a vehicle or a loose thing appears or disappears. */
  fleetVersion = 0;
  readonly random: Rng;
  /** Filled during steps, emptied by whoever presents them. */
  readonly events: SimEvent[] = [];
  /** Whether a wheel of the player's car runs on the edge line of an Autobahn. */
  rumble = false;
  time = 0;

  private nextId = 1;
  private readonly catalog: Catalog;
  private readonly specs: ReadonlyMap<string, VehicleSpec>;
  private readonly byBody = new Map<Body, Vehicle>();
  private readonly edgeLines: EdgeLines;

  constructor(map: GameMap, catalog: Catalog, specs: ReadonlyMap<string, VehicleSpec>, police: PoliceRules | null = null, seed = 1) {
    this.map = map;
    this.catalog = catalog;
    this.specs = specs;
    this.random = createRng(seed);
    this.physics = new Physics(map.colliders);
    this.levels = map.city?.levels ?? new BridgeLevels(map.bridges);
    this.edgeLines = new EdgeLines(map);
    const add = (spawn: { vehicle: string; x: number; y: number; angle: number }): Vehicle => {
      return this.addVehicle(this.specOf(spawn.vehicle), spawn.x, spawn.y, spawn.angle);
    };
    this.player = add(map.playerSpawn);
    this.player.driven = true;
    for (const spawn of map.vehicleSpawns) add(spawn);
    for (const { kind, x, y, angle, raised } of map.props) {
      const spec = catalog.props[kind];
      if (!raised && !spec.fixed && !spec.flat) this.addProp(kind, spec, x, y, angle);
    }
    map.city?.enter(this);
    this.police = police ? new Police(this, catalog, police, specs) : null;
    if (map.city) {
      this.traffic = new Traffic(this, map.city, seed * 5);
      if (map.city.timetable) this.trams = new Trams(this, map.city, map.city.timetable, seed * 11);
      if (map.city.trains) {
        this.trains = new Trains(this, map.city, map.city.trains, seed * 13);
        this.gates = new Gates(this, map.city.trains.gates);
      }
    }
  }

  /** Everything on rails that is part of the world. */
  get onRails(): readonly OnRails[] {
    return [...(this.trams?.trams ?? []), ...(this.trains?.trains ?? [])];
  }

  addVehicle(spec: VehicleSpec, x: number, y: number, angle: number): Vehicle {
    const vehicle = createVehicle(this.nextId++, spec, x, y, angle);
    this.levels.update(vehicle.body, true);
    this.vehicles.push(vehicle);
    this.bodies.push(vehicle.body);
    this.byBody.set(vehicle.body, vehicle);
    if (spec.trailer) this.bodies.push(createTrailer(this.nextId++, vehicle, spec.trailer));
    this.fleetVersion++;
    return vehicle;
  }

  removeVehicle(vehicle: Vehicle): void {
    if (!this.byBody.has(vehicle.body)) return;
    this.vehicles.splice(this.vehicles.indexOf(vehicle), 1);
    this.bodies.splice(this.bodies.indexOf(vehicle.body), 1);
    if (vehicle.trailer) this.bodies.splice(this.bodies.indexOf(vehicle.trailer), 1);
    this.byBody.delete(vehicle.body);
    this.fleetVersion++;
  }

  /** Takes away many things at once. */
  removeBodies(gone: ReadonlySet<Body>): void {
    const keep = <T>(list: T[], bodyOf: (item: T) => Body): void => {
      let count = 0;
      for (const item of list) if (!gone.has(bodyOf(item))) list[count++] = item;
      list.length = count;
    };
    keep(this.bodies, (body) => body);
    keep(this.props, ({ body }) => body);
    keep(this.vehicles, ({ body }) => body);
    for (const body of gone) this.byBody.delete(body);
    this.fleetVersion++;
  }

  specOf(id: string): VehicleSpec {
    const spec = this.specs.get(id);
    if (!spec) throw new Error(`Unknown vehicle "${id}"`);
    return spec;
  }

  /** Swaps the player's car for another one that carries on at the same place and speed. */
  changeCar(spec: VehicleSpec): void {
    const { x, y, angle, vx, vy, spin, up, span } = this.player.body;
    this.removeVehicle(this.player);
    this.player = this.addVehicle(spec, x, y, angle);
    this.player.driven = true;
    Object.assign(this.player.body, { vx, vy, spin, up, span });
    settleVehicle(this.player);
  }

  surfaceAt(x: number, y: number): SurfaceSpec {
    return this.catalog.surfaces[this.map.surfaces.at(x, y)];
  }

  /** Makes car and driver as good as new. */
  repairPlayer(): void {
    repair(this.player.damage, this.player.body);
    this.driver.heal();
  }

  /** Puts the player back where everything started, car and driver as good as new, and nobody after them. */
  resetPlayer(): void {
    this.movePlayer(this.map.playerSpawn);
  }

  /** Puts the player somewhere else, car and driver as good as new, and nobody after them. */
  movePlayer({ x, y, angle }: Point & { angle: number }): void {
    this.police?.standDown();
    this.repairPlayer();
    placeBody(this.player.body, x, y, angle);
    this.levels.update(this.player.body, true);
    settleVehicle(this.player);
  }

  /** After a capture: on the street in front of the nearest police building, in the car that everything started with. The other one is gone. */
  releasePlayer(): void {
    const { playerSpawn } = this.map;
    const { x, y } = this.player.body;
    this.police?.standDown();
    const place = this.police?.station(x, y) ?? playerSpawn;
    const spec = this.specs.get(playerSpawn.vehicle);
    if (spec && spec !== this.player.spec) this.changeCar(spec);
    this.repairPlayer();
    placeBody(this.player.body, place.x, place.y, place.angle);
    settleVehicle(this.player);
  }

  /** Whoever cannot be hurt sits in a car that cannot be dented either. What it hits takes the whole blow. */
  private isUnbreakable(vehicle: Vehicle): boolean {
    return vehicle === this.player && this.driver.invincible;
  }

  /** Bursts a tyre: 0 front left, 1 front right, 2 rear left, 3 rear right. */
  puncture(vehicle: Vehicle, wheel: number): void {
    const { body, damage, spec } = vehicle;
    if (damage.flats[wheel] === 1 || this.isUnbreakable(vehicle)) return;
    puncture(damage, wheel, spec.engineBehind);
    const { x, y } = this.wheelsOf(body)[wheel];
    const { vx, vy } = body;
    body.spin += (wheel % 2 === 0 ? -1 : 1) * BURST_SPIN * clamp(Math.hypot(vx, vy) / (20 * PIXELS_PER_METRE), 0, 1);
    vehicle.shock = Math.max(vehicle.shock, BURST_SHOCK);
    this.events.push({ type: 'puncture', x, y, vx, vy, involvesPlayer: body === this.player.body });
  }

  step(input: DriveInput, dt: number): void {
    this.time += dt;
    this.driver.update(dt);
    this.map.city?.update(this);
    this.police?.update(dt);
    this.gates?.update(dt);
    this.traffic?.update(dt);
    this.trams?.update(dt);
    this.trains?.update(dt);
    const own = this.driver.dead ? NO_INPUT : input;
    for (const vehicle of this.vehicles) {
      const controls = vehicle === this.player ? own : this.police?.controls.get(vehicle) ?? this.traffic?.controls.get(vehicle);
      if (controls) driveVehicle(vehicle, controls, this.groundUnder(vehicle.body, dt), dt);
      else this.coast(vehicle, dt);
    }
    for (const { body } of this.props) applyGroundDrag(body, dt);
    for (const body of this.bodies) if (!body.resting && !body.railed) this.levels.update(body);
    const pulling = this.vehicles.filter(({ trailer }) => trailer);
    for (const vehicle of pulling) pullTrailer(vehicle, dt);
    const before = pulling.map(({ trailer }) => ({ vx: trailer?.vx ?? 0, vy: trailer?.vy ?? 0 }));
    const impacts = this.physics.step(this.bodies, dt);
    pulling.forEach((vehicle, i) => holdTrailer(vehicle, dt, before[i]));
    for (const impact of impacts) {
      const { a, b, speed } = impact;
      const jolt = Math.max(impact.impulse * a.inverseMass, b ? impact.impulse * b.inverseMass : 0);
      this.shake(a, impact.impulse);
      if (b) this.shake(b, impact.impulse);
      this.bend(impact);
      this.police?.notice(impact);
      this.traffic?.notice(impact);
      if (speed < CRASH_THRESHOLD) continue;
      const hitsPlayer = a === this.player.body || b === this.player.body;
      const felt = hitsPlayer ? impact.impulse * this.player.body.inverseMass : jolt;
      this.events.push({
        type: 'crash',
        x: impact.x,
        y: impact.y,
        nx: impact.nx,
        ny: impact.ny,
        speed,
        force: clamp(felt / FULL_FORCE, 0, 1),
        involvesPlayer: hitsPlayer,
      });
    }
    this.trams?.after(dt);
    this.trains?.after();
    this.rumble = this.wheelsOf(this.player.body).some(({ x, y }) => this.edgeLines.touches(x, y));
  }

  /** Each axle feels the ground under both of its wheels. */
  private groundUnder(body: Body, dt: number): Ground {
    const below = this.levels.below(body);
    const [frontLeft, frontRight, rearLeft, rearRight] = this.wheelsOf(body).map(({ x, y }) => (below ? this.catalog.surfaces[below] : this.surfaceAt(x, y)));
    const mean = (a: SurfaceSpec, b: SurfaceSpec): Ground['front'] => ({ grip: (a.grip + b.grip) / 2, soft: (a.soft + b.soft) / 2 });
    return { front: mean(frontRight, frontLeft), rear: mean(rearRight, rearLeft), slope: this.map.city?.slopes.under(body, dt) };
  }

  /** Front left, front right, rear left, rear right. */
  wheelsOf({ x, y, angle, halfLength, halfWidth }: Body): Point[] {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return [[0.62, -0.8], [0.62, 0.8], [-0.62, -0.8], [-0.62, 0.8]].map(([along, across]) => ({
      x: x + cos * along * halfLength - sin * across * halfWidth,
      y: y + sin * along * halfLength + cos * across * halfWidth,
    }));
  }

  addProp(kind: string, spec: PropSpec, x: number, y: number, angle: number): Body {
    const { length, width, mass, anchor } = spec;
    const body = createBody({ id: this.nextId++, x, y, angle, length, width, mass, anchor });
    body.resting = true;
    this.levels.update(body, true);
    this.bodies.push(body);
    this.props.push({ body, kind, spec });
    this.fleetVersion++;
    return body;
  }

  /** Parked cars resist sideways pushes more than pushes along their wheels. */
  private coast(vehicle: Vehicle, dt: number): void {
    const { body } = vehicle;
    if (body.resting) {
      vehicle.skid = vehicle.front.skid = vehicle.rear.skid = 0;
      return;
    }
    applyGroundDrag(body, dt);
    vehicle.skid = vehicle.front.skid = vehicle.rear.skid = clamp((Math.hypot(body.vx, body.vy) - 62.5) / 225, 0, 1);
  }

  /** Turns the energy of a hit into dents and injuries. */
  private bend({ a, b, x, y, nx, ny, energy, width, impulse }: Impact): void {
    const sides = [{ body: a, other: b, sign: -1 }, ...(b ? [{ body: b, other: a, sign: 1 }] : [])].map((side) => {
      const { body, sign } = side;
      const vehicle = this.byBody.get(body);
      const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
      // The push as the car feels it, x forward and y to the right.
      const [dx, dy] = [sign * (nx * cos + ny * sin), sign * (ny * cos - nx * sin)];
      const tough = vehicle ? toughness(body.mass, vehicle.spec.durability) : 1;
      return { ...side, vehicle, cos, sin, dx, dy, tough, stiffness: vehicle ? stiffnessAgainst(dx, dy, tough) : 0 };
    });
    const joules = energy / PIXELS_PER_METRE ** 2;
    const both = sides.length === 2 && sides.every(({ vehicle }) => vehicle);
    sides.forEach(({ body, vehicle, sign, cos, sin, dx, dy, tough }, i) => {
      if (!vehicle || this.isUnbreakable(vehicle)) return;
      const other = sides[1 - i]?.vehicle;
      const share = other && this.isUnbreakable(other) ? 1 : both ? sides[1 - i].stiffness / (sides[0].stiffness + sides[1].stiffness) : b && !b.railed && !a.railed ? AGAINST_PROPS : 1;
      const [px, py] = [x - body.x, y - body.y];
      const blow = { x: px * cos + py * sin, y: py * cos - px * sin, dx, dy, width: width / PIXELS_PER_METRE, energy: joules * share };
      const gap = crumple(vehicle.damage, body, blow, tough, vehicle.spec.engineBehind, this.random);
      if (gap > 0) {
        body.x -= sign * nx * gap;
        body.y -= sign * ny * gap;
        updateShape(body);
      }
      if (vehicle === this.player) this.hurt(vehicle, (dx * impulse * body.inverseMass) / PIXELS_PER_METRE, (dy * impulse * body.inverseMass) / PIXELS_PER_METRE);
    });
  }

  private hurt({ damage, spec }: Vehicle, forward: number, side: number): void {
    const { x, y } = shiftAt(damage, SEAT.x * damage.halfLength, SEAT.y * damage.halfWidth, { x: 0, y: 0 });
    const harm = this.driver.jolt(forward, side, 0.84 + 0.03 * spec.durability, Math.hypot(x, y) / PIXELS_PER_METRE);
    if (harm > 0) this.events.push({ type: 'hurt', harm });
    if (harm > 0 && this.driver.dead) this.events.push({ type: 'death' });
  }

  private shake(body: Body, impulse: number): void {
    const vehicle = this.byBody.get(body);
    if (!vehicle) return;
    vehicle.shock = Math.max(vehicle.shock, clamp((impulse * body.inverseMass - 75) / 300, 0, 1));
  }
}
