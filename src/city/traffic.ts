import { angleDelta, clamp } from '../core/math.ts';
import { createRng, type Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import type { Impact } from '../physics/solver.ts';
import { settleVehicle, type DriveInput, type Vehicle } from '../physics/vehicle.ts';
import type { VehicleSpec } from '../physics/vehicle-spec.ts';
import type { World } from '../sim/world.ts';
import { FLAG } from './build.ts';
import { Buses } from './buses.ts';
import { pickCar, pickPaint } from './fleet.ts';
import type { City } from './city.ts';
import { Motorist } from './motorist.ts';
import { waitForTram } from './rail-sense.ts';
import { freight, rush } from './rush.ts';
import { lanesOf, likes, Route, type Crossing, type Join } from './route.ts';
import type { Outlook } from './on-rails.ts';
import type { CityWay } from './ways.ts';

/** Nobody appears or vanishes closer to the player than this, in m, and nobody is kept further away than the second number. */
const OUT_OF_VIEW = 112;
const KEPT = 300;
/** Those who are stuck may vanish closer by, still beyond the picture. */
const OUT_OF_SIGHT = 75;
const MOST = 44;
/** At rush hour there may be so many times as many. */
const CROWDED = 1.3;
/** Metres of street per car on a street that everybody likes, on an ordinary afternoon. */
const SPACING = 62;
/** From this speed limit on a street belongs to the edge of town and beyond, in km/h. */
const FAST = 80;
/** Steps between two looks of the same driver. */
const LOOK_EVERY = 6;
/** Things lighter than this are no reason to stop. */
const LIGHT = 45;
/** Seconds between two cars in a junction. */
const MARGIN = 1.6;
/** After so many seconds at a line people go anyway, bit by bit. */
const PATIENCE = 14;
/** m/s² with which people get going. */
const AWAY = 2;

/** Somebody else on the road, as a driver sees it: where they will be, and whether they have right of way. */
export interface RoadUser {
  body: Body;
  speed: number;
  /** Where the middle will be, with distances in px from now. */
  path: readonly { x: number; y: number; s: number; level: number }[];
  /** How far in front of and behind the middle it reaches along the path. */
  half: number;
  width: number;
  /** Null for those who follow no rules. */
  motorist: Motorist | null;
}

/** Everyday traffic around the player. */
export class Traffic {
  readonly motorists: Motorist[] = [];
  readonly controls = new Map<Vehicle, DriveInput>();
  /** Switched off in tests and by the debug keys. */
  enabled = true;
  /** The hour of the day: at night the streets are empty. */
  hour = 13;
  /** Those of the timetable; null in a city without one. */
  readonly buses: Buses | null;
  private readonly city: City;
  private readonly world: World;
  private readonly random: Rng;
  private readonly byBody = new Map<Body, Motorist>();
  private readonly known = new Map<Body, RoadUser>();
  private step = 0;
  private count = 0;
  private supply = 0;
  private outlooks: Outlook[] = [];

  constructor(world: World, city: City, seed = 5) {
    this.world = world;
    this.city = city;
    this.random = createRng(seed);
    this.buses = city.buses ? new Buses(world, city, this, city.buses, seed * 7) : null;
  }

  update(dt: number): void {
    this.step++;
    this.controls.clear();
    this.known.clear();
    this.clearOut();
    if (this.enabled) {
      if (this.step % 30 === 1) this.supply = this.measure();
      // A place that was just reached fills quickly.
      const cars = (): number => this.motorists.length - (this.buses?.buses.length ?? 0);
      const tries = this.supply - cars() > 10 ? 8 : 2;
      for (let i = 0; i < tries && cars() < this.supply; i++) this.send();
      this.buses?.update(dt);
    }
    for (const motorist of this.motorists) {
      const { route } = motorist;
      if (!motorist.gone) {
        route.grow(motorist.s + clamp(motorist.speed * motorist.speed / 3 + 60, 80, 240) * M);
        motorist.index -= route.prune(motorist.index);
      }
    }
    // Trains that are too far away to be real close the level crossings already.
    const { trams, trains } = this.world;
    this.outlooks = [...(trams?.trams ?? []), ...(trains?.known ?? [])].flatMap((one) => one.outlook() ?? []);
    for (const motorist of this.motorists) {
      if (!motorist.gone && motorist.shock === 0) {
        this.follow(motorist);
        if ((this.step + motorist.turn) % LOOK_EVERY === 0) {
          this.look(motorist);
          this.zip(motorist);
        }
        if ((this.step + motorist.turn) % 3 === 0) motorist.rail = this.railLine(motorist);
      }
      this.controls.set(motorist.vehicle, motorist.drive(dt));
    }
  }

  /** Whether somebody sits in a car and will drive on by themselves. */
  willMove(body: Body): boolean {
    let motorist = this.byBody.get(body);
    if (!motorist || motorist.gone) return false;
    // A queue takes as long as its first car.
    for (let i = 0; i < 20; i++) {
      if (motorist.held || motorist.rail !== null || motorist.speed > 0.5) return true;
      const next: Motorist | undefined = motorist.leader ? this.byBody.get(motorist.leader.body) : undefined;
      if (!next || next.gone) break;
      motorist = next;
    }
    return motorist.stuck < 40;
  }

  /** Whether somebody is about to stop at a line. */
  waits(body: Body): boolean {
    const motorist = this.byBody.get(body);
    return motorist !== undefined && (motorist.held !== null || motorist.rail !== null);
  }

  /** People stop after a crash and look what happened. */
  notice({ a, b, speed }: Impact): void {
    // A bin or a cone is not worth stopping for.
    if (b && Math.min(a.mass, b.mass) < 250) return;
    for (const body of [a, b]) {
      const motorist = body && this.byBody.get(body);
      if (!motorist || speed < 1.6 * M) continue;
      if (motorist.shock === 0 && motorist.quiet > 2) this.honk(motorist);
      motorist.shock = Math.max(motorist.shock, clamp(speed / M, 2, 9) * (0.7 + this.random() * 0.6));
      const { damage } = motorist.vehicle;
      if (damage.wear.power < 0.25 || damage.flats.includes(1)) motorist.gone = true;
    }
  }

  /** Where to wait for something on rails: in front of its way, or in front of a gate. */
  private railLine(motorist: Motorist): number | null {
    const [way, gate] = [waitForTram(motorist, this.outlooks), this.world.gates?.holds(motorist) ?? null];
    return way === null || gate === null ? way ?? gate : Math.min(way, gate);
  }

  private honk(motorist: Motorist): void {
    motorist.quiet = 0;
    const { x, y, vx, vy } = motorist.vehicle.body;
    this.world.events.push({ type: 'horn', x, y, vx, vy, voice: motorist.vehicle.body.id });
  }

  /** How many cars fit the streets around. */
  private measure(): number {
    const [town, fast] = [rush(this.hour), rush(this.hour, true)];
    let sum = 0;
    for (const { road: { edge } } of this.city.ways.spots) sum += Math.min(likes(edge) / 5, 1) * Math.min((edge.lanes[0] + edge.lanes[1]) / 2, 3) * (edge.speed >= FAST ? fast : town);
    return Math.round(Math.min((sum * 8 * 2) / SPACING, MOST * clamp(town, 1, CROWDED)));
  }

  private distance({ x, y }: Point): number {
    const { body } = this.world.player;
    return Math.hypot(x - body.x, y - body.y) / M;
  }

  /** Lets a car turn up on a street out of sight, driving. */
  private send(): void {
    const { world, random, city } = this;
    const { spots } = city.ways;
    if (spots.length === 0) return;
    const { body } = world.player;
    const pace = Math.hypot(body.vx, body.vy) / M;
    const farthest = clamp(170 + pace * 4, 210, KEPT - 20);
    for (let i = 0; i < 8; i++) {
      const spot = spots[Math.floor(random() * spots.length)];
      const { road, s } = spot;
      const away = this.distance(spot);
      if (away < OUT_OF_VIEW || away > farthest || random() > likes(road.edge) / 6) continue;
      // Fast players find their traffic in front of them.
      if (pace > 15 && (spot.x - body.x) * body.vx + (spot.y - body.y) * body.vy < 0 && random() < 0.8) continue;
      const deck = (city.ground.flagsAt(spot.x, spot.y) & FLAG.deck) !== 0;
      if (deck !== road.edge.level > 0) continue;
      if (city.ways.toJunction(road, s) < 9 * M) continue;
      const { blind } = road.edge;
      const direction: 1 | -1 = road.oneway || (blind[0] === blind[1] ? random() < 0.5 : blind[1]) ? 1 : -1;
      if (blind[direction > 0 ? 0 : 1]) continue;
      const count = lanesOf(road.edge, direction);
      if (count === 0) continue;
      const main = likes(road.edge) >= 2;
      const fast = road.edge.speed >= FAST;
      const heavy = main ? (fast ? 2 : 1) * freight(this.hour) : 0;
      const car = pickCar(city.fleet, random(), (each) => (each.scheduled && this.buses ? 0 : each.share * (each.main ? heavy : 1)));
      // Trucks keep to the right.
      const lane = car.main && fast ? count - 1 : Math.min(count - 1, Math.floor((1 - random() * (fast ? 1 : random())) * count));
      const haste = fast ? 0.93 + random() * 0.14 : 0.88 + random() * 0.25;
      const route = new Route(city.ways, random, { road, s, direction }, lane, haste, { main: car.main });
      if (this.launch(world.specOf(car.id), route, pickPaint(random()))) return;
    }
  }

  /** Puts somebody who is on the move onto the start of a route, if there is room. */
  launch(spec: VehicleSpec, route: Route, paint: number): Motorist | null {
    const { world } = this;
    const { limit } = route;
    route.grow(90 * M);
    const [first, second] = route.points;
    const { trailer } = spec;
    const rear = trailer ? spec.length / 2 + trailer.reach + trailer.gap + trailer.length + 3 * M : 0;
    if (!second || !this.isFree(first, Math.max(limit * 0.72 * M, (route.main ? 14 : 9) * M, rear))) return null;
    const angle = Math.atan2(second.y - first.y, second.x - first.x);
    const vehicle = world.addVehicle(spec, first.x, first.y, angle);
    const speed = Math.min(first.pace * 0.85, limit) * M;
    Object.assign(vehicle.body, { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
    settleVehicle(vehicle);
    vehicle.driven = true;
    vehicle.paint = paint;
    const motorist = new Motorist(vehicle, route, this.random, this.count++);
    this.motorists.push(motorist);
    this.byBody.set(vehicle.body, motorist);
    if (vehicle.trailer) this.byBody.set(vehicle.trailer, motorist);
    this.follow(motorist);
    this.look(motorist);
    motorist.rail = this.railLine(motorist);
    // Nobody turns up at full speed behind a queue.
    const room = Math.min(motorist.leader ? motorist.leader.gap - 4 : Infinity, motorist.held ? motorist.to(motorist.held.line) - 1 : Infinity, motorist.rail !== null ? motorist.to(motorist.rail) - 1 : Infinity);
    motorist.slowTo(Math.sqrt(4 * Math.max(room, 0)) + (motorist.leader?.speed ?? 0));
    return motorist;
  }

  private isFree({ x, y }: Point, reach: number): boolean {
    let free = !this.motorists.some(({ tail, vehicle: { body } }) => Math.hypot(body.x - x, body.y - y) < reach + tail);
    const near = 3 * M;
    this.world.physics.queryBodies(x - near, y - near, x + near, y + near, ({ mass }) => {
      if (mass > LIGHT) free = false;
    });
    return free;
  }

  private clearOut(): void {
    const { vx, vy } = this.world.player.body;
    const slow = Math.hypot(vx, vy) < 12 * M;
    for (let i = this.motorists.length - 1; i >= 0; i--) {
      const motorist = this.motorists[i];
      const away = this.distance(motorist.vehicle.body);
      const useless = motorist.gone || motorist.stuck > 14 || motorist.waited > 40 || (motorist.route.ended && motorist.to(motorist.route.length) < 6) || this.buses?.isDone(motorist);
      if (this.enabled && away < KEPT && !(useless && away > (slow ? OUT_OF_SIGHT : OUT_OF_VIEW))) continue;
      this.motorists.splice(i, 1);
      this.byBody.delete(motorist.vehicle.body);
      if (motorist.vehicle.trailer) this.byBody.delete(motorist.vehicle.trailer);
      this.world.removeVehicle(motorist.vehicle);
    }
  }

  /** Everybody who moves near a place, except trams: see `waitForTram`. */
  private *users(x: number, y: number, reach: number): Iterable<RoadUser> {
    const isNear = (body: Body): boolean => Math.hypot(body.x - x, body.y - y) < reach;
    for (const motorist of this.motorists) {
      const { body, trailer } = motorist.vehicle;
      if (isNear(body)) yield this.user(body, motorist);
      if (trailer && isNear(trailer)) yield this.user(trailer, null);
    }
    const { player, police } = this.world;
    if (isNear(player.body)) yield this.user(player.body, null);
    for (const { vehicle } of police?.squad.units ?? []) if (isNear(vehicle.body)) yield this.user(vehicle.body, null);
  }

  private user(body: Body, motorist: Motorist | null): RoadUser {
    let user = this.known.get(body);
    if (!user) {
      const speed = Math.hypot(body.vx, body.vy) / M;
      let path: RoadUser['path'];
      if (motorist) {
        const { s } = motorist;
        path = motorist.ahead(clamp(speed * 5, 14, 60)).map((point) => ({ x: point.x, y: point.y, s: point.s - s, level: point.level }));
      } else {
        const count = speed < 0.8 ? 1 : 12;
        path = Array.from({ length: count }, (_, i) => {
          const [x, y] = [body.x + body.vx * i * 0.25, body.y + body.vy * i * 0.25];
          return { x, y, s: speed * M * i * 0.25, level: body.under ? -1 : body.up && (this.city.ground.flagsAt(x, y) & FLAG.deck) !== 0 ? 1 : 0 };
        });
      }
      this.known.set(body, user = { body, speed, path, half: body.halfLength, width: body.halfWidth, motorist });
    }
    return user;
  }

  /** Decides whether a driver may enter the next junction. */
  private follow(motorist: Motorist): void {
    const { next } = motorist;
    if (!next || next.passed) {
      motorist.held = null;
      return;
    }
    const { speed } = motorist;
    const room = motorist.to(next.line);
    const stop = (speed * speed) / (2 * 2.1);
    if (room < -1.5) {
      next.passed = true;
      motorist.held = null;
      return;
    }
    if (room > stop + 14) {
      motorist.held = null;
      return;
    }
    if (next.control === 'signals') {
      const light = this.city.ways.light(next.way, next.end);
      if (light !== 'green') {
        // Too late to stop for somebody who already is at the line.
        const late = light === 'yellow' && room < (speed * speed) / (2 * 4.5);
        motorist.held = late ? null : next;
        if (late) next.passed = true;
        return;
      }
    }
    if ((this.step + motorist.turn) % 4 !== 0) return;
    if (next.control === 'stop' && motorist.held !== next && !(speed < 0.6 && room < 2)) {
      motorist.held = next;
      return;
    }
    const wait = this.mustWait(motorist, next);
    motorist.held = wait ? next : null;
    // Close to the line and on the move there is no way back.
    if (!wait && room < stop + 0.5) next.passed = room < 1;
  }

  /** Right of way: whether anybody comes whose line crosses that of the driver at the wrong moment. */
  private mustWait(motorist: Motorist, crossing: Crossing): boolean {
    const { body } = motorist.vehicle;
    const start = motorist.s;
    const ownWay = motorist.route.points.filter(({ s }) => s > crossing.line - 1 * M && s < crossing.leave + 4 * M);
    if (ownWay.length === 0) return false;
    const middle = ownWay[ownWay.length >> 1];
    const speed = Math.max(motorist.speed, 0);
    const patience = motorist.waited > PATIENCE;
    // Nobody stops in the middle of a junction because of the queue behind it.
    const { leader } = motorist;
    if (leader && leader.speed < 1.5 && !patience) {
      const space = leader.gap - motorist.to(crossing.leave);
      if (motorist.to(crossing.leave) < leader.gap + 3 && space < (body.halfLength + motorist.tail) / M + 1.5 && crossing.control !== 'through') return true;
    }
    const seconds = (px: number): number => {
      const metres = Math.max(px / M, 0);
      return (Math.sqrt(speed * speed + 2 * AWAY * metres) - speed) / AWAY;
    };
    for (const other of this.users(middle.x, middle.y, 62 * M)) {
      if (other.body === body || other.body.tow === body) continue;
      const them = other.motorist?.next ?? null;
      const inside = other.motorist ? !them || them.passed || other.motorist.to(them.line) < -0.5 : true;
      if (!inside && them && !this.yields(crossing, them, other.motorist as Motorist)) continue;
      if (inside && patience && other.speed < 1) continue;
      const meeting = meet(ownWay, other.path, body.halfWidth + other.width + 0.35 * M);
      if (!meeting) continue;
      const [own, their] = meeting;
      // Same direction: that is for keeping distance.
      if (Math.abs(angleDelta(own.angle, their.angle)) < 0.4) continue;
      const [first, last] = [seconds(own.s - start - body.halfLength * 2), seconds(own.s - start + motorist.tail + other.width * 2 + M)];
      const pace = Math.max(other.speed, other.motorist && !inside ? 3 : 0.5) * M;
      const [from, to] = [(their.s - other.half) / pace, (their.s + other.half + body.halfWidth) / pace];
      if (their.s < 0 && to < 0) continue;
      const margin = patience ? 0.3 : MARGIN;
      if (last + margin > from && first < to + 0.4) return true;
    }
    return false;
  }

  /** Whether the first of two drivers who both arrive has to let the other one go. */
  private yields(own: Crossing, their: Crossing, other: Motorist): boolean {
    const rank = { through: 3, priority: 2, signals: 2, none: 1, minor: 0, give_way: 0, stop: 0 } as const;
    if (their.control === 'signals' && this.city.ways.light(their.way, their.end) !== 'green' && other.held) return false;
    if (rank[own.control] !== rank[their.control]) return rank[own.control] < rank[their.control];
    const from = angleDelta(own.heading, their.heading);
    // From the front: whoever turns left waits.
    if (Math.abs(from) > 2.35) return own.turn < -0.5 && their.turn > -0.5;
    if (own.control === 'signals' || own.control === 'priority' || own.control === 'through') return false;
    return from < -0.5 && from > -2.35;
  }

  /** Looks for the car in front, or whatever else is on the line. */
  private look(motorist: Motorist): void {
    const { vehicle: { body }, speed } = motorist;
    const { physics } = this.world;
    const line = motorist.ahead(clamp((speed * speed) / 6 + speed * 1.6 + 10, 14, 130));
    motorist.leader = null;
    const last = line[line.length - 1];
    if (!last) return;
    this.repair(motorist);
    const start = motorist.s;
    const [minX, maxX] = [Math.min(body.x, last.x, line[line.length >> 1].x) - 6 * M, Math.max(body.x, last.x, line[line.length >> 1].x) + 6 * M];
    const [minY, maxY] = [Math.min(body.y, last.y, line[line.length >> 1].y) - 6 * M, Math.max(body.y, last.y, line[line.length >> 1].y) + 6 * M];
    let siren = false;
    physics.queryBodies(minX, minY, maxX, maxY, (other) => {
      if (other === body || other.tow === body || other.mass < LIGHT) return;
      const [dx, dy] = [other.x - body.x, other.y - body.y];
      const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
      if (dx * cos + dy * sin < 0) return;
      const turned = angleDelta(body.angle, Math.atan2(other.vy, other.vx));
      const theirs = Math.hypot(other.vx, other.vy) / M;
      const similar = theirs > 1 && Math.abs(turned) < 0.9;
      // Whoever comes to a bridge need not mind what crosses below it, but what crosses behind it.
      const [below, level, above] = crosses(body, other) ? [-1, 0, 1].map((each) => this.city.ground.blocks(other, each)) : [true, true, true];
      for (let i = 0; i < line.length; i++) {
        const { x, y, s } = line[i];
        if (!(line[i].level < 0 ? below : line[i].level > 0 ? above : level)) continue;
        const gone = s - start;
        // The leader's gap can only get shorter along the line.
        if (motorist.leader && gone / M - body.halfLength / M > motorist.leader.gap + other.halfLength / M + 2) return;
        const next = line[Math.min(i + 1, line.length - 1)];
        const angle = next === line[i] ? body.angle : Math.atan2(next.y - y, next.x - x);
        const across = this.widthAcross(other, angle);
        // Where the other one will be by then, if it drives along.
        const t = similar ? Math.min(gone / M / Math.max(speed, 3), 1.2) : 0;
        const hits = (px: number, py: number): boolean => {
          const [ox, oy] = [px - x, py - y];
          return Math.abs(oy * Math.cos(angle) - ox * Math.sin(angle)) < body.halfWidth + across + 0.22 * M && Math.abs(ox * Math.cos(angle) + oy * Math.sin(angle)) < 1.3 * M;
        };
        if (!hits(other.x, other.y) && !(t > 0 && hits(other.x + other.vx * t, other.y + other.vy * t))) continue;
        const along = (other.vx * Math.cos(angle) + other.vy * Math.sin(angle)) / M;
        const deep = this.widthAcross(other, angle + Math.PI / 2);
        const now = dx * cos + dy * sin;
        const gap = ((t > 0 ? Math.min(gone, now) : gone) - body.halfLength - deep) / M;
        if (!motorist.leader || gap < motorist.leader.gap) motorist.leader = { gap, speed: Math.max(along, 0), body: other };
        return;
      }
    });
    for (const { vehicle } of this.world.police?.squad.units ?? []) {
      if (!vehicle.alarm) continue;
      const [dx, dy] = [vehicle.body.x - body.x, vehicle.body.y - body.y];
      const along = dx * Math.cos(body.angle) + dy * Math.sin(body.angle);
      if (along < 0 && along > -55 * M && Math.abs(dy * Math.cos(body.angle) - dx * Math.sin(body.angle)) < 9 * M && Math.hypot(vehicle.body.vx, vehicle.body.vy) > speed * M) siren = true;
    }
    motorist.aside = siren ? 1.1 * M : 0;
    this.lose(motorist);
  }

  /** Where two lines become one, at the end of a ramp or where somebody changes lanes, cars fit in like the teeth of a zip: whoever is closer goes first. */
  private zip(motorist: Motorist): void {
    motorist.mate = null;
    const { body } = motorist.vehicle;
    const reach = clamp(motorist.speed * 4.5, 30, 140) * M;
    const { s } = motorist;
    const consider = (own: number, their: number, speed: number, other: Body): void => {
      const gap = (own - their - body.halfLength - other.halfLength) / M;
      if (gap < 45 && (!motorist.mate || gap < motorist.mate.gap)) motorist.mate = { gap, speed, body: other };
    };
    for (const owner of this.motorists) {
      if (owner.gone || owner.shock > 0 || owner.route.joins.length === 0) continue;
      const isOwn = owner === motorist;
      for (const join of owner.route.joins) {
        const rest = join.end - owner.s;
        if (rest < 0 || rest > reach * 1.3 || owner.s < join.start || Math.hypot(join.x - body.x, join.y - body.y) > reach) continue;
        const own = isOwn ? rest : this.wayTo(motorist, s, join);
        if (own === null || own < 0) continue;
        if (!isOwn) {
          if (rest < own || (rest === own && owner.turn < motorist.turn)) consider(own, rest, owner.speed, owner.vehicle.body);
          continue;
        }
        for (const other of this.motorists) {
          if (other === motorist || other.gone || Math.hypot(join.x - other.vehicle.body.x, join.y - other.vehicle.body.y) > own + 30 * M) continue;
          const their = this.wayTo(other, other.s, join);
          if (their !== null && (their < own || (their === own && other.turn < motorist.turn))) consider(own, their, other.speed, other.vehicle.body);
        }
        // Whoever follows no rules is let in as well.
        const { player, police } = this.world;
        for (const { body: other } of [player, ...(police?.squad.units ?? []).map(({ vehicle }) => vehicle)]) {
          const along = Math.cos(join.angle) * (join.x - other.x) + Math.sin(join.angle) * (join.y - other.y);
          const aside = Math.cos(join.angle) * (join.y - other.y) - Math.sin(join.angle) * (join.x - other.x);
          if (Math.abs(aside) < 2.2 * M && along > -other.halfLength && along < own) consider(own, along, Math.hypot(other.vx, other.vy) / M, other);
        }
      }
    }
  }

  /** How far a driver still has to go to a place where somebody joins, in px, null if their line does not lead there. */
  private wayTo({ route: { points }, index }: Motorist, s: number, { x, y, angle }: Join): number | null {
    let [best, least] = [-1, 1.4 * M];
    for (let i = index; i < points.length; i++) {
      const away = Math.hypot(points[i].x - x, points[i].y - y);
      if (away < least) [best, least] = [i, away];
      else if (best >= 0) break;
      // Two points are never further apart than two metres and a bit.
      else if (away > 12 * M) i += Math.floor((away - 6 * M) / (2.4 * M));
    }
    if (best < 0) return null;
    const [a, b] = [points[Math.max(best - 1, 0)], points[Math.min(best + 1, points.length - 1)]];
    return Math.abs(angleDelta(angle, Math.atan2(b.y - a.y, b.x - a.x))) < 0.5 ? points[best].s - s : null;
  }

  private widthAcross({ angle, halfLength, halfWidth }: Body, along: number): number {
    const turned = angle - along;
    return Math.abs(Math.sin(turned)) * halfLength + Math.abs(Math.cos(turned)) * halfWidth;
  }

  /** Patience ends: around the thing, or a word from the horn. */
  private lose(motorist: Motorist): void {
    const { leader, stuck } = motorist;
    if (!leader || leader.speed > 0.5 || stuck < 2.2 || motorist.held || motorist.rail !== null) return;
    const own = this.byBody.get(leader.body);
    const waits = own && !own.gone && own.shock === 0;
    if (motorist.quiet > 7 && stuck > 3.5 && !waits && this.random() < 0.3) this.honk(motorist);
    // A queue is no obstacle, but two who face each other have to sort it out.
    const facing = Math.cos(motorist.vehicle.body.angle - leader.body.angle) < -0.6;
    // Whoever is patient waits behind a bus at its stop, others pass it.
    if (waits && stuck < (facing ? 4 + (motorist.turn % 5) : own.serves ? 4 + (motorist.turn % 9) : 25)) return;
    if (leader.gap > 12 || (leader.body.railed && !own)) return;
    const { body } = motorist.vehicle;
    const long = own ? own.vehicle.body.halfLength + own.tail : this.widthAcross(leader.body, body.angle + Math.PI / 2) * 2;
    const length = leader.gap + long / M + body.halfLength / M + 1.5;
    const need = body.halfWidth + this.widthAcross(leader.body, body.angle) + 0.35 * M;
    const beside = (leader.body.y - body.y) * Math.cos(body.angle) - (leader.body.x - body.x) * Math.sin(body.angle);
    for (const shift of facing ? [beside + need, beside - need] : [beside - need, beside + need]) {
      if (Math.abs(shift) > 5 * M || !this.isOpen(motorist, shift, length)) continue;
      motorist.evade(shift, length);
      motorist.leader = null;
      motorist.stuck = 0;
      return;
    }
  }

  private isOpen(motorist: Motorist, shift: number, metres: number): boolean {
    const { body } = motorist.vehicle;
    const { physics } = this.world;
    const wide = body.halfWidth + 0.2 * M;
    const passed = motorist.leader && this.byBody.get(motorist.leader.body);
    let open = true;
    const line = motorist.ahead(metres + 4);
    for (let i = 2; i < line.length - 1 && open; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const [x, y] = [a.x - ((b.y - a.y) / length) * shift, a.y + ((b.x - a.x) / length) * shift];
      const isIn = ({ minX, minY, maxX, maxY }: { minX: number; minY: number; maxX: number; maxY: number }): boolean => minX < x + wide && maxX > x - wide && minY < y + wide && maxY > y - wide;
      physics.queryFixed(x - wide, y - wide, x + wide, y + wide, (shape) => {
        if (shape.level === undefined && isIn(shape)) open = false;
      });
      physics.queryBodies(x - wide, y - wide, x + wide, y + wide, (other) => {
        if (other !== body && other.tow !== body && other.mass > LIGHT && other !== motorist.leader?.body && this.byBody.get(other) !== passed && isIn(other.shape)) open = false;
      });
    }
    const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
    for (const { body: other, speed } of this.users(body.x, body.y, 55 * M)) {
      if (other === body || other.tow === body || speed < 1.5) continue;
      if ((other.x - body.x) * cos + (other.y - body.y) * sin > 0 && other.vx * cos + other.vy * sin < 0) return false;
    }
    return open;
  }

  /** Finds a new way for somebody who was pushed off the old one. */
  private repair(motorist: Motorist): void {
    const { body } = motorist.vehicle;
    const point = motorist.route.points[Math.min(motorist.index + 1, motorist.route.points.length - 1)];
    const before = motorist.route.points[motorist.index];
    const turned = Math.abs(angleDelta(body.angle, Math.atan2(point.y - before.y, point.x - before.x)));
    if (motorist.astray < 3.5 * M && (turned < 1.3 || motorist.speed > 3)) return;
    const { ways } = this.city;
    const [vx, vy] = [Math.cos(body.angle) * 100, Math.sin(body.angle) * 100];
    const spot = ways.at(body.x, body.y, vx, vy, 8 * M);
    if (!spot || body.up || body.under) {
      motorist.gone = true;
      return;
    }
    const road = spot.road as CityWay;
    const { dx, dy } = road.path.at(spot.s);
    if ((dx * vx + dy * vy) * spot.direction < 60) {
      motorist.gone = true;
      return;
    }
    const s = clamp(spot.s + spot.direction * 7 * M, 0, road.path.length);
    motorist.route = new Route(ways, this.random, { road, s, direction: spot.direction }, 9, 0.95, { main: motorist.route.main, from: { x: body.x, y: body.y } });
    motorist.index = 0;
    motorist.route.grow(80 * M);
    motorist.held = motorist.rail = null;
  }
}

/** Whether two cars stand across each other. On the way up to a bridge others on the same road may already be on it, but they are still in the way. */
function crosses(a: Body, b: Body): boolean {
  return Math.abs(Math.sin(a.angle - b.angle)) > 0.5;
}

/** Where two lines first come closer than `close` to each other on the same level, with the directions there. */
function meet(own: RoadUser['path'], their: RoadUser['path'], close: number): [{ s: number; angle: number }, { s: number; angle: number }] | null {
  const near = close * close;
  const angleAt = (line: readonly Point[], i: number): number => {
    const [a, b] = [line[Math.max(i - 1, 0)], line[Math.min(i + 1, line.length - 1)]];
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  for (let i = 0; i < own.length; i++) {
    for (let j = 0; j < their.length; j++) {
      if (own[i].level === their[j].level && (own[i].x - their[j].x) ** 2 + (own[i].y - their[j].y) ** 2 < near) return [{ s: own[i].s, angle: angleAt(own, i) }, { s: their[j].s, angle: angleAt(their, j) }];
    }
  }
  return null;
}
