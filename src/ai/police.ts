import { angleDelta, clamp, lerp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Rng } from '../core/rng.ts';
import type { Catalog, GameMap } from '../map/types.ts';
import type { Body } from '../physics/body.ts';
import type { Impact, Physics } from '../physics/solver.ts';
import type { VehicleSpec } from '../physics/vehicle-spec.ts';
import type { Point } from '../physics/polygon.ts';
import { settleVehicle, type DriveInput, type Vehicle } from '../physics/vehicle.ts';
import { Capture } from './capture.ts';
import { Helicopter } from './helicopter.ts';
import { Quarry } from './quarry.ts';
import type { LevelRules, PoliceRules } from './rules.ts';
import { Senses } from './senses.ts';
import { createUnit, Squad, type Role, type Unit } from './squad.ts';
import { Streets, type StreetGuide } from './streets.ts';
import { MapTerrain, type Terrain } from './terrain.ts';
import { TravelMap } from './travel-map.ts';
import { Wanted } from './wanted.ts';

/** What the police need from the world. */
export interface Town {
  readonly map: GameMap;
  readonly physics: Physics;
  readonly vehicles: readonly Vehicle[];
  readonly player: Vehicle;
  readonly random: Rng;
  addVehicle(spec: VehicleSpec, x: number, y: number, angle: number): Vehicle;
  removeVehicle(vehicle: Vehicle): void;
  /** Places of the wheels, in the same order as `Damage.flats`. */
  wheelsOf(body: Body): readonly Point[];
  puncture(vehicle: Vehicle, wheel: number): void;
}

/** A band of spikes across the road. */
export interface Spikes {
  x: number;
  y: number;
  /** Direction of the band. */
  angle: number;
  half: number;
  /** Seconds since a tyre burst on it; the crew then pulls it off the road, so that nobody else runs over it. */
  since: number;
}

/** Seconds until the crew pulls, and how long that takes. */
const PULL_AFTER = 0.35;
const PULL_SECONDS = 0.6;

/** Share of a band that still lies on the road, counted from its start. */
export function restOf({ since }: Spikes): number {
  return clamp(1 - (since - PULL_AFTER) / PULL_SECONDS, 0, 1);
}

/** Nobody appears or disappears closer to the player than this, in m: the picture reaches about 85 m ahead at speed. */
const OUT_OF_VIEW = 108;
const ARRIVE_WITHIN = 230;
/** Cars that fall back further than this are replaced by others that are closer. */
const TOO_FAR = 330;
/** How far a crew sees, in m; ahead of the car, and all around it. */
const SIGHT = 120;
const SIGHT_AROUND = 40;
const LOOKS = 12;
/** Cells of a travel map worked out per step, and how far it reaches: a cost of 40 is a metre of asphalt. */
const CELLS_PER_STEP = 5000;
const MAP_REACH = 26000;
/** Seconds ahead at which others wait for the player. */
const AMBUSH_SECONDS = 6;
/** Speeding by more than this many km/h for this many seconds in sight of a patrol starts a pursuit. */
const TOLERANCE = 40;
const PATIENCE = 0.7;
/** Points for crimes; the first star takes 10. */
const SPEEDING = 10;
const RUNNING = 0.2;
const HIT_CAR = [4, 13] as const;
const HIT_THING = 2.5;
const HIT_POLICE = [5, 14] as const;
const WRECKED_POLICE = 14;
/** Hits slower than this in px/s are nobody's business. */
const NUDGE = 2.4 * M;
/** Seconds until a call reaches the police while nobody saw the crime. */
const CALL_SECONDS = 3.5;
/** For so many seconds people on the phone tell the police where the player goes, until the first cars are there. */
const REPORTED = 12;
/** The same victim counts once in so many seconds. */
const AGAIN = 3;
const MOST_WRECKS = 8;
const SPIKE_WIDTH = 9;
/** Buildings whose name begins like this belong to the police. */
const STATION = 'police_';

export class Police {
  readonly wanted = new Wanted();
  readonly quarry = new Quarry();
  readonly helicopter: Helicopter;
  readonly squad: Squad;
  readonly spikes: Spikes[] = [];
  readonly capture: Capture;
  /** Pedals and steering wheel of every police car on duty. */
  readonly controls = new Map<Vehicle, DriveInput>();
  /** Seconds of the running pursuit, 0 without one. */
  pursuit = 0;

  private readonly town: Town;
  private readonly rules: PoliceRules;
  private readonly specs: ReadonlyMap<string, VehicleSpec>;
  private readonly streets: StreetGuide;
  private readonly terrain: Terrain;
  private readonly chase: TravelMap;
  private readonly ambush: TravelMap;
  private readonly senses: Senses;
  private readonly calls: { points: number; seconds: number }[] = [];
  private readonly victims = new Map<Body, number>();
  private on = true;
  private step = 0;
  private arrival = 0;
  private blockIn = 0;
  private speeding = 0;
  private seen = false;
  private ambushIn = AMBUSH_SECONDS;

  constructor(town: Town, catalog: Catalog, rules: PoliceRules, specs: ReadonlyMap<string, VehicleSpec>) {
    this.town = town;
    this.rules = rules;
    this.specs = specs;
    this.streets = town.map.city?.ways ?? new Streets(town.map);
    this.terrain = town.map.city?.terrain ?? new MapTerrain(town.map, catalog, town.vehicles.filter((vehicle) => vehicle !== town.player).map(({ body }) => body.shape));
    this.chase = new TravelMap(this.terrain);
    this.ambush = new TravelMap(this.terrain);
    this.senses = new Senses(town.physics);
    this.capture = new Capture(town.physics);
    this.helicopter = new Helicopter(town.random);
    this.squad = new Squad(this.terrain, this.streets, this.chase, this.ambush, this.quarry, town.random);
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(value: boolean) {
    this.on = value;
    if (!value) this.standDown();
  }

  /** Whether anybody sees the player right now. */
  get inSight(): boolean {
    return this.seen;
  }

  get level(): number {
    return this.wanted.level;
  }

  /** How close the player is to being captured, from 0 to 1. */
  get grip(): number {
    return this.wanted.level === 0 ? 0 : clamp(this.capture.seconds / this.rules.levels[this.wanted.level - 1].capture, 0, 1);
  }

  /** Whether the player was surrounded for too long. */
  get captured(): boolean {
    return this.grip >= 1;
  }

  /** A free place on the street in front of the police building nearest to a place, null if the map has none. */
  station(x: number, y: number): { x: number; y: number; angle: number } | null {
    const { city } = this.town.map;
    if (city) return city.station(x, y, (place) => this.isFree(place.x, place.y, 3 * M));
    const houses = this.town.map.buildings.filter(({ style }) => style.startsWith(STATION)).map(({ parts }) => {
      const points = parts.flat();
      const middle = (values: number[]): number => (Math.min(...values) + Math.max(...values)) / 2;
      return { x: middle(points.map((point) => point.x)), y: middle(points.map((point) => point.y)) };
    });
    if (houses.length === 0) return null;
    const nearest = houses.reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
    const spots = [...this.streets.spots].sort((a, b) => Math.hypot(a.x - nearest.x, a.y - nearest.y) - Math.hypot(b.x - nearest.x, b.y - nearest.y));
    for (const { road, s } of spots.slice(0, 40)) {
      // On the side of the road where the building is.
      const { dx, dy, ...at } = road.path.at(s);
      const direction = road.oneway || (nearest.y - at.y) * dx - (nearest.x - at.x) * dy > 0 ? 1 : -1;
      const place = road.path.beside(s, this.streets.lane({ road, s, direction }));
      if (this.isFree(place.x, place.y, 3 * M)) return { ...place, angle: Math.atan2(dy * direction, dx * direction) };
    }
    return null;
  }

  /** One star more or less, for trying things out. Asking for one also brings police that were switched off back on duty. */
  adjust(change: 1 | -1): void {
    const { wanted, quarry } = this;
    const before = wanted.level;
    if (change > 0) this.on = true;
    if (!this.on) return;
    wanted.set(before + change);
    // They know where to begin, as after a call.
    if (before === 0 && wanted.level > 0) quarry.update(this.town.player.body, true, 0, this.streets, 1 / 60);
    if (wanted.level > 0) return;
    // Nobody on the phone starts it again a moment later.
    this.calls.length = 0;
    this.callOff();
  }

  /** Ends everything at once: no cars, no stars. For a new start. */
  standDown(): void {
    for (const unit of [...this.squad.units]) this.dismiss(unit);
    this.wanted.clear();
    this.quarry.forget();
    this.chase.forget();
    this.ambush.forget();
    this.helicopter.ground();
    this.capture.clear();
    this.calls.length = this.spikes.length = 0;
    this.victims.clear();
    this.pursuit = this.arrival = this.blockIn = this.speeding = 0;
    this.seen = false;
  }

  /** Watches, decides and drives. Runs before the cars move. */
  update(dt: number): void {
    if (!this.on) return;
    this.step++;
    const { wanted, quarry, squad, helicopter } = this;
    const { player } = this.town;
    this.watch(player.body);
    this.answerCalls(dt);
    if (wanted.level === 0) this.checkSpeed(player.body, dt);
    const rules = wanted.level > 0 ? this.rules.levels[wanted.level - 1] : null;
    if (rules) {
      this.pursuit += dt;
      if (this.seen && quarry.speed > 14) this.accuse(RUNNING * dt);
      quarry.update(player.body, this.seen || this.pursuit < REPORTED, rules.reaction, this.streets, dt);
      this.surveil();
      wanted.update(this.seen || this.pursuit < REPORTED, rules.patience, dt);
      if (wanted.level === 0) this.callOff();
    } else {
      this.wanted.points = Math.max(this.wanted.points - 0.12 * dt, 0);
    }
    helicopter.update(rules?.helicopter === true && quarry.age < 20, quarry.age < 1 ? player.body : { ...quarry, vx: 0, vy: 0 }, dt);
    this.staff(rules, dt);
    squad.update(player, wanted.level > 0 ? rules : null, this.ambushIn, dt);
    this.controls.clear();
    for (const { vehicle, pilot, errand, role } of squad.units) {
      if (role === 'wreck') continue;
      vehicle.alarm = wanted.level > 0;
      this.controls.set(vehicle, pilot.drive(vehicle, errand, this.senses, dt));
    }
    if (wanted.level > 0) this.capture.update(player, squad.units.filter(({ role }) => role !== 'wreck').map(({ vehicle }) => vehicle.body), dt);
    this.checkSpikes(player, dt);
  }

  /** Tells the police about a hit. They judge by who drove into whom. */
  notice({ a, b, nx, ny, speed }: Impact): void {
    if (!this.on || !b) return;
    const { player } = this.town;
    if (a !== player.body && b !== player.body) return;
    const other = a === player.body ? b : a;
    const unit = this.squad.units.find(({ vehicle }) => vehicle.body === other);
    if (unit) unit.touched = 0;
    if (speed < NUDGE || (this.victims.get(other) ?? -Infinity) > this.step - AGAIN * 60) return;
    this.victims.set(other, this.step);
    const share = clamp(speed / (18 * M), 0, 1);
    if (!unit) {
      const isCar = this.town.vehicles.some(({ body }) => body === other);
      if (isCar) this.accuse(HIT_CAR[0] + HIT_CAR[1] * share);
      else if (other.mass > 45) this.accuse(HIT_THING);
      return;
    }
    // Speeds before the hit, along the line between both cars.
    const towards = a === player.body ? 1 : -1;
    const before = ({ body, forward, side }: Vehicle): number => {
      const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
      return ((forward * cos - side * sin) * nx + (forward * sin + side * cos) * ny) * towards;
    };
    if (before(player) > -before(unit.vehicle) * 0.9) this.accuse(HIT_POLICE[0] + HIT_POLICE[1] * share, true);
  }

  private accuse(points: number, witnessed = this.seen): void {
    if (witnessed || this.wanted.level > 0) this.wanted.add(points);
    else this.calls.push({ points, seconds: CALL_SECONDS });
  }

  private answerCalls(dt: number): void {
    for (const call of [...this.calls]) {
      call.seconds -= dt;
      if (call.seconds > 0) continue;
      this.calls.splice(this.calls.indexOf(call), 1);
      // The caller tells where it was, so the police know where to begin.
      if (this.wanted.add(call.points)) this.quarry.update(this.town.player.body, true, 0, this.streets, 1 / 60);
    }
  }

  /** Each crew looks for the player a few times per second. */
  private watch(prey: Body): void {
    const { x, y } = prey;
    // Nobody looks through the roof of a tunnel.
    const inTube = this.town.map.city?.ground.isInTube(prey) ?? false;
    if (this.step % LOOKS === 0) {
      for (const unit of this.squad.units) {
        const { body } = unit.vehicle;
        const away = Math.hypot(x - body.x, y - body.y) / M;
        const turned = Math.abs(angleDelta(body.angle, Math.atan2(y - body.y, x - body.x)));
        const clear = inTube ? body.under : this.terrain.sees(body.x, body.y, x, y);
        unit.sees = unit.role !== 'wreck' && clear && away < (turned < 1.2 ? SIGHT : SIGHT_AROUND);
      }
    }
    this.seen = (!inTube && this.helicopter.sees(x, y)) || this.squad.units.some(({ sees }) => sees);
  }

  private checkSpeed({ x, y, vx, vy }: Body, dt: number): void {
    const kmh = (Math.hypot(vx, vy) / M) * 3.6;
    if (!this.seen || kmh < 30 + TOLERANCE) {
      this.speeding = 0;
      return;
    }
    const spot = this.step % 6 === 0 || this.speeding > 0 ? this.streets.at(x, y, vx, vy) : null;
    if (kmh < (spot?.road.speed ?? 50) + TOLERANCE) return;
    this.speeding += dt;
    if (this.speeding < PATIENCE) return;
    this.speeding = 0;
    this.wanted.add(SPEEDING);
  }

  /** Keeps both travel maps up to date: one leads to the player, one to where the player is heading. */
  private surveil(): void {
    const { quarry, chase, ambush } = this;
    if (!chase.working && !ambush.working) {
      const moved = (map: TravelMap, to: { x: number; y: number }): number => (map.goal ? Math.hypot(map.goal.x - to.x, map.goal.y - to.y) : Infinity);
      const seconds = clamp(70 / Math.max(quarry.speed, 1), AMBUSH_SECONDS, 9);
      const point = quarry.ahead(seconds);
      const place = this.terrain.standing(quarry);
      if (moved(chase, place) > 1.5 * M && (this.step % 2 === 0 || moved(ambush, point) < 6 * M)) chase.begin(place, MAP_REACH, quarry.offStreet > 1);
      else if (quarry.speed > 6 && moved(ambush, point) > 6 * M) {
        this.ambushIn = seconds;
        ambush.begin(point, MAP_REACH, quarry.offStreet > 1);
      }
    }
    chase.advance(CELLS_PER_STEP);
    ambush.advance(CELLS_PER_STEP);
  }

  private callOff(): void {
    this.pursuit = 0;
    this.capture.clear();
    this.quarry.forget();
    this.chase.forget();
    this.ambush.forget();
  }

  /** Sends cars, takes away those that are no longer needed, and sets up road blocks. All of it out of sight. */
  private staff(rules: LevelRules | null, dt: number): void {
    const { units } = this.squad;
    const { body } = this.town.player;
    this.arrival -= dt;
    this.blockIn -= dt;
    let active = 0;
    let wrecks = 0;
    for (const unit of [...units]) {
      const { vehicle } = unit;
      const away = Math.hypot(vehicle.body.x - body.x, vehicle.body.y - body.y) / M;
      if (unit.role !== 'wreck' && vehicle.damage.wear.power === 0) this.retire(unit);
      if (unit.role === 'wreck') {
        wrecks++;
        if (away > OUT_OF_VIEW && (unit.since > 25 || wrecks > MOST_WRECKS)) this.dismiss(unit);
        continue;
      }
      const spare = rules ? 0 : active >= this.rules.patrols ? 1 : 0;
      if (away > TOO_FAR || (away > OUT_OF_VIEW && (spare > 0 || unit.pilot.trouble > 4))) {
        this.dismiss(unit);
        this.arrival = Math.min(this.arrival, 1);
        continue;
      }
      if (unit.role !== 'block') active++;
    }
    const wanted = rules ? rules.units : this.rules.patrols;
    if (active < wanted && this.arrival <= 0) {
      const mix = rules?.mix ?? this.rules.levels[0].mix;
      this.arrival = this.send(this.pick(mix), rules !== null) ? (rules?.arrival ?? 4) : 0.25;
    }
    if (rules && rules.roadBlocks > 0 && this.blockIn <= 0) this.blockIn = this.block(rules) ? rules.roadBlocks : 1;
    if (this.spikes.length > 0 && (!rules || this.spikes.every(({ x, y }) => Math.hypot(x - body.x, y - body.y) > OUT_OF_VIEW * M))
      && !units.some(({ role }) => role === 'block')) this.spikes.length = 0;
  }

  private pick(mix: Readonly<Record<string, number>>): VehicleSpec {
    const entries = Object.entries(mix);
    let left = this.town.random() * entries.reduce((sum, [, share]) => sum + share, 0);
    const [id] = entries.find(([, share]) => (left -= share) < 0) ?? entries[0];
    return this.specs.get(id) as VehicleSpec;
  }

  /** Lets a car turn up on a street nearby, driving. */
  private send(spec: VehicleSpec, hunting: boolean): boolean {
    const { town, streets, quarry, chase } = this;
    const { body } = town.player;
    if (hunting && !chase.goal) return false;
    const centre = hunting ? quarry : body;
    // Half of them come from where the player is heading.
    const ahead = hunting && quarry.speed > 8 && town.random() < 0.55;
    for (let i = 0; i < 40 && streets.spots.length > 0; i++) {
      const { road, s, x, y } = streets.spots[Math.floor(town.random() * streets.spots.length)];
      const away = Math.hypot(x - centre.x, y - centre.y) / M;
      if (away > ARRIVE_WITHIN || Math.hypot(x - body.x, y - body.y) < OUT_OF_VIEW * M) continue;
      if (ahead && (x - quarry.x) * quarry.vx + (y - quarry.y) * quarry.vy < 0.35 * away * quarry.speed * M * M && i < 25) continue;
      const { dx, dy } = road.path.at(s);
      let direction: 1 | -1 = road.oneway || town.random() < 0.5 ? 1 : -1;
      if (hunting) {
        const cost = chase.from(x, y);
        if (cost > MAP_REACH) continue;
        const step = 12 * M;
        const [forth, back] = [chase.from(x + dx * step, y + dy * step), chase.from(x - dx * step, y - dy * step)];
        direction = forth <= back ? 1 : -1;
      }
      const place = road.path.beside(s, streets.lane({ road, s, direction }));
      if (!this.isFree(place.x, place.y, 4 * M)) continue;
      const vehicle = town.addVehicle(spec, place.x, place.y, Math.atan2(dy * direction, dx * direction));
      const speed = Math.min(road.speed / 3.6, hunting ? 20 : 12) * M;
      vehicle.body.vx = dx * direction * speed;
      vehicle.body.vy = dy * direction * speed;
      this.enlist(vehicle, hunting ? 'follow' : 'patrol');
      return true;
    }
    return false;
  }

  /** Puts cars across the street that the player will come along. */
  private block(rules: LevelRules): boolean {
    const { quarry, streets, town } = this;
    if (!this.seen || quarry.speed < 12 || this.squad.units.filter(({ role }) => role === 'block').length > 3) return false;
    const distance = clamp(quarry.speed * 5.5, 150, 380) * M;
    const point = quarry.path.find(({ gone, spot }) => gone > distance && streets.toJunction(spot.road, spot.s) > 16 * M);
    if (!point || Math.hypot(point.x - town.player.body.x, point.y - town.player.body.y) < OUT_OF_VIEW * M) return false;
    const { road, s, direction } = point.spot;
    const { half, medianHalf } = road.section;
    // On a road with a median only the side that the player comes along.
    const [from, to] = medianHalf > 0 ? [direction * medianHalf, direction * half].sort((a, b) => a - b) : [-half, half];
    const { dx, dy } = road.path.at(s);
    const along = Math.atan2(dy, dx);
    const specs: VehicleSpec[] = [];
    let used = 0;
    const gap = 1.5 * M;
    while (specs.length < 5) {
      const spec = this.pick(rules.mix);
      if (used + spec.length > to - from + 1.2 * M) break;
      specs.push(spec);
      used += spec.length + gap;
    }
    if (specs.length === 0) return false;
    let offset = (from + to) / 2 - (used - gap) / 2;
    const places = specs.map((spec, i) => {
      const place = road.path.beside(s + (i % 2) * 1.4 * M * direction, offset + spec.length / 2);
      offset += spec.length + gap;
      return { spec, ...place, angle: along + (Math.PI / 2) * (i % 2 === 0 ? 1 : -1) + (town.random() - 0.5) * 0.3 };
    });
    if (places.some(({ x, y }) => !this.isFree(x, y, 2.6 * M))) return false;
    for (const { spec, x, y, angle } of places) this.enlist(town.addVehicle(spec, x, y, angle), 'block');
    if (rules.spikes) {
      const band = road.path.beside(s - direction * 11 * M, (from + to) / 2);
      this.spikes.push({ ...band, angle: along + Math.PI / 2, half: (to - from) / 2, since: 0 });
    }
    return true;
  }

  private enlist(vehicle: Vehicle, role: Role): void {
    settleVehicle(vehicle);
    vehicle.driven = true;
    this.squad.units.push(createUnit(vehicle, role, this.town.random, lerp(...(this.rules.levels[Math.max(this.wanted.level - 1, 0)].skill), this.town.random())));
  }

  /** A wrecked car stays where it is. */
  private retire(unit: Unit): void {
    unit.role = 'wreck';
    unit.since = 0;
    unit.sees = false;
    unit.vehicle.driven = unit.vehicle.alarm = unit.vehicle.braking = false;
    unit.vehicle.throttle = 0;
    this.controls.delete(unit.vehicle);
    if (unit.touched < 6) this.accuse(WRECKED_POLICE, true);
  }

  private dismiss(unit: Unit): void {
    const { units } = this.squad;
    units.splice(units.indexOf(unit), 1);
    this.controls.delete(unit.vehicle);
    this.town.removeVehicle(unit.vehicle);
  }

  private isFree(x: number, y: number, reach: number): boolean {
    let free = true;
    const block = (): void => {
      free = false;
    };
    this.town.physics.queryFixed(x - reach, y - reach, x + reach, y + reach, block);
    this.town.physics.queryBodies(x - reach, y - reach, x + reach, y + reach, block);
    // Cars that were put there a moment ago are not in the grids yet.
    return free && !this.squad.units.some(({ vehicle: { body } }) => Math.hypot(body.x - x, body.y - y) < reach + body.halfLength);
  }

  private checkSpikes(player: Vehicle, dt: number): void {
    if (this.spikes.length === 0) return;
    const { body, damage } = player;
    const moved = Math.hypot(body.x - body.previousX, body.y - body.previousY);
    const wheels = this.town.wheelsOf(body);
    for (const band of [...this.spikes]) {
      const { x, y, angle, half } = band;
      const [ax, ay] = [Math.cos(angle), Math.sin(angle)];
      const end = half * (2 * restOf(band) - 1);
      wheels.forEach((wheel, i) => {
        const [wx, wy] = [wheel.x - x, wheel.y - y];
        const along = wx * ax + wy * ay;
        if (damage.flats[i] === 1 || Math.abs(wy * ax - wx * ay) > (SPIKE_WIDTH + moved) / 2 || along < -half || along > end) return;
        this.town.puncture(player, i);
        band.since = Math.max(band.since, dt);
      });
      if (band.since > 0) band.since += dt;
      if (restOf(band) === 0) this.spikes.splice(this.spikes.indexOf(band), 1);
    }
  }
}
