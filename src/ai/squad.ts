import { angleDelta, clamp, lerp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Rng } from '../core/rng.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import { LEAVE } from './capture.ts';
import { Pilot, WAIT, type Corner, type Errand } from './pilot.ts';
import type { Quarry } from './quarry.ts';
import type { LevelRules } from './rules.ts';
import { roomTo } from './senses.ts';
import type { Gate, StreetPoint, StreetGuide } from './streets.ts';
import type { Terrain } from './terrain.ts';
import type { TravelMap } from './travel-map.ts';

/**
 * patrol: drives around and watches. search: looks for somebody out of sight. follow: chases, rams from behind, spins the
 * player around. meet: comes from the front or a side street. front, rear, left, right: places around a moving player who is
 * to be boxed in. pit: turns the player's car around by its tail. hold: closes one side of a player who stands. charge:
 * takes a run-up and rams.
 * ring: waits around a caught player until it is needed. block: stands across the road.
 * wreck: out of action.
 */
export type Role = 'patrol' | 'search' | 'follow' | 'meet' | Slot | 'pit' | 'hold' | 'charge' | 'ring' | 'block' | 'wreck';
type Slot = 'front' | 'rear' | 'left' | 'right';

export interface Unit {
  readonly vehicle: Vehicle;
  readonly pilot: Pilot;
  role: Role;
  errand: Errand;
  /** Steps until the driver thinks again. */
  pause: number;
  /** Seconds in the current role, or in the current part of a charge. */
  since: number;
  charge: 'place' | 'run' | 'back';
  /** Side of the player's car on which it turns it around: -1 left, 1 right. */
  side: -1 | 1;
  /** Which side of a standing player it closes, see `SIDES`. */
  closes: number;
  /** Way along the streets for patrols. */
  route: StreetPoint[];
  sees: boolean;
  /** Seconds since it touched the player. */
  touched: number;
  /** From 0, careful, to 1: how fast it goes through junctions with the siren on. */
  readonly nerve: number;
  /** Seconds spent at the line in front of a junction. */
  waited: number;
}

const SLOTS: readonly Slot[] = ['front', 'left', 'right', 'rear'];
/** Steps between two thoughts, and seconds between two orders for the whole squad. */
const THINK = 6;
const ORDERS = 0.25;
/** Cars this close in m work together to box the player in, at speeds between these in m/s. */
const NEAR = 30;
const BOX_SPEEDS = [5, 42] as const;
/** Seconds without a sighting after which the squad searches. */
const LOST = 4;
/** A car on the other level of a tunnel counts as this many m further away. */
const DETOUR = 60;
/** Run-up of a ramming car in m, and the least of it. */
const RUN_UP = 21;
const LEAST_RUN = 8;
/** How far away in m cars wait that are not needed for the moment. */
const RING = 27;
/** Sides of a standing car as angles beside its nose: nose, tail, right door, driver's door. Without both ends closed the rest is no use. */
const SIDES = [0, Math.PI, Math.PI / 2, -Math.PI / 2] as const;
/** Speeds in m/s at which a push at the tail turns a car around, and how close in m one must be to try. */
const PIT_SPEEDS = [9, 48] as const;
const PIT_REACH = 26;
/** Seconds: lining up at most, turning in, dropping back. */
const PIT_ALIGN = 5;
const PIT_TURN = 0.95;
const PIT_CLEAR = 1.5;
/**
 * In m: how far the nose reaches past the player's tail, room between the cars, and how sharply it turns in. Tried out against a
 * driver who countersteers after a quarter of a second: a car at 28 to 38 m/s swings around by 66 to 124 degrees, at 18 m/s by
 * about 40. Further forward it only slides aside.
 */
const PIT_LAP = 1.1;
const PIT_GAP = 0.8;
const PIT_CUT = 6;
/** Room in m that a car which closes an end leaves at most. Less than `Capture` allows, so that a small push does not open it. */
const COVER = 2.1;
/** Distance in m that they keep while they only follow. */
const BEHIND = 10;
/** Slower than this in m/s the player makes no attempt to get out. */
const STILL = 2.2;
const REACH = 170 * M;
/** Usual speed on the way in m/s, for guessing arrival times. */
const CRUISE = 22;
/** Speed in m/s with siren into a junction where others have right of way: careful and bold drivers. */
const CAREFUL = 11;
const BOLD = 26;
/** Whoever comes to a junction with one of these has to let others go first. */
const YIELD: ReadonlySet<Gate['control']> = new Set(['stop', 'give_way', 'none', 'signals']);
/** Without siren: slow enough to look, and how many seconds away others must be. Nobody waits forever. */
const GLANCE = 5.5;
const GAP_SECONDS = 5;
const MOST_PATIENT = 12;
/** Cost of a metre of asphalt on a travel map. */
const METRE = 40;

export function createUnit(vehicle: Vehicle, role: Role, random: Rng, skill = 0.8): Unit {
  return {
    vehicle, role, pilot: new Pilot(random, skill), errand: WAIT, pause: Math.floor(random() * THINK), since: 0,
    charge: 'place', side: 1, closes: 0, route: [], sees: false, touched: Infinity, nerve: random(), waited: 0,
  };
}

/** Gives every car its part and tells drivers where to go. */
export class Squad {
  readonly units: Unit[] = [];
  private readonly terrain: Terrain;
  private readonly streets: StreetGuide;
  private readonly chase: TravelMap;
  private readonly ambush: TravelMap;
  private readonly quarry: Quarry;
  private readonly random: Rng;
  private due = 0;
  /** Seconds until somebody may try to turn the player around again. */
  private pitIn = 0;
  private player: Vehicle | null = null;

  constructor(terrain: Terrain, streets: StreetGuide, chase: TravelMap, ambush: TravelMap, quarry: Quarry, random: Rng) {
    this.terrain = terrain;
    this.streets = streets;
    this.chase = chase;
    this.ambush = ambush;
    this.quarry = quarry;
    this.random = random;
  }

  /** `rules` is null while nobody is wanted. `ambushIn` is when the player reaches the goal of the second map, in seconds. */
  update(player: Vehicle, rules: LevelRules | null, ambushIn: number, dt: number): void {
    this.player = player;
    const prey = player.body;
    this.due -= dt;
    this.pitIn -= dt;
    if (this.due <= 0) {
      this.due = ORDERS;
      this.order(rules, ambushIn);
    }
    for (const unit of this.units) {
      unit.since += dt;
      unit.touched += dt;
      if (unit.role === 'wreck' || --unit.pause > 0) continue;
      unit.pause = THINK;
      unit.errand = this.think(unit, prey, rules);
    }
  }

  private assign(unit: Unit, role: Role): void {
    if (unit.role === role) return;
    unit.role = role;
    unit.since = 0;
    unit.charge = 'place';
    unit.route = [];
    unit.pause = 0;
  }

  private order(rules: LevelRules | null, ambushIn: number): void {
    const { quarry } = this;
    const free = this.units.filter(({ role }) => role !== 'wreck' && role !== 'block');
    if (!rules) {
      for (const unit of this.units) if (unit.role !== 'wreck') this.assign(unit, 'patrol');
      return;
    }
    for (const unit of this.units) if (unit.role === 'block' && this.isBypassed(unit)) this.assign(unit, 'follow');
    if (quarry.age > LOST) {
      for (const unit of free) this.assign(unit, 'search');
      return;
    }
    const sorted = free.map((unit) => ({ unit, away: this.away(unit.vehicle.body) })).sort((a, b) => a.away - b.away);
    if (quarry.caught) {
      this.pin(sorted, rules);
      return;
    }
    const spinning = this.spinner(sorted, rules);
    const near = sorted.filter(({ away }) => away < NEAR).map(({ unit }) => unit);
    const boxing = !spinning && near.length >= 2 && quarry.speed > BOX_SPEEDS[0] && quarry.speed < BOX_SPEEDS[1] ? this.box(near) : [];
    for (const { unit, away } of sorted) {
      if (unit === spinning || boxing.includes(unit)) continue;
      this.assign(unit, this.canMeet(unit, away, ambushIn) ? 'meet' : 'follow');
    }
  }

  /** Closes both ends of a player who stands, then the doors. Some take turns at ramming if the rules say so, the rest wait around them. */
  private pin(all: readonly { unit: Unit; away: number }[], { rammers }: LevelRules): void {
    const { quarry, terrain } = this;
    // Whoever is above a tunnel or below a street has to find the way in first.
    const sorted = all.filter(({ unit }) => unit.vehicle.body.under === quarry.under);
    for (const { unit } of all) if (unit.vehicle.body.under !== quarry.under) this.assign(unit, 'follow');
    // The driver's door stays open for those who ram.
    const most = rammers === 0 ? 4 : rammers === 1 ? 3 : 2;
    const holders = Math.min(most, sorted.length - (rammers > 0 && sorted.length > 2 ? 1 : 0));
    const spotAt = (side: number, distance: number): Point => {
      const angle = quarry.angle + SIDES[side];
      return { x: quarry.x + Math.cos(angle) * distance * M, y: quarry.y + Math.sin(angle) * distance * M };
    };
    // A wall closes a side as well as a car does.
    const open = SIDES.map((_, side) => side).filter((side) => {
      const { x, y } = spotAt(side, 5);
      return terrain.straight(quarry.x, quarry.y, x, y) < Infinity;
    }).slice(0, holders);
    const pairs = open.flatMap((side) => sorted.map(({ unit }) => {
      const { x, y } = spotAt(side, 7);
      const { body } = unit.vehicle;
      // Whoever closes a side already goes on with it, otherwise they would swap all the time.
      return { side, unit, cost: Math.hypot(x - body.x, y - body.y) / M - (unit.role === 'hold' && unit.closes === side ? 9 : 0) };
    })).sort((a, b) => a.cost - b.cost);
    const holding = new Set<Unit>();
    const closed = new Set<number>();
    for (const { side, unit } of pairs) {
      if (holding.has(unit) || closed.has(side)) continue;
      holding.add(unit);
      closed.add(side);
      if (unit.closes !== side) unit.pause = 0;
      unit.closes = side;
      this.assign(unit, 'hold');
    }
    // Whoever does not get to ram for a while makes room for another one.
    const tired = ({ role, charge, since }: Unit): boolean => role === 'charge' && charge === 'place' && since > 6;
    const rest = sorted.filter(({ unit }) => !holding.has(unit)).map(({ unit, away }) => ({ unit, cost: away + (tired(unit) ? 40 : unit.role === 'charge' ? -30 : 0) }));
    rest.sort((a, b) => a.cost - b.cost).forEach(({ unit }, i) => this.assign(unit, i < rammers ? 'charge' : 'ring'));
  }

  /** The car that turns the player around, if one does or could begin now. */
  private spinner(sorted: readonly { unit: Unit; away: number }[], { pit }: LevelRules): Unit | null {
    const busy = sorted.find(({ unit }) => unit.role === 'pit');
    if (busy) return busy.unit;
    const { quarry } = this;
    if (pit === 0 || this.pitIn > 0 || quarry.speed < PIT_SPEEDS[0] || quarry.speed > PIT_SPEEDS[1]) return null;
    for (const { unit, away } of sorted) {
      const { body } = unit.vehicle;
      if (away > PIT_REACH) return null;
      const { along, across } = this.seenFrom(body);
      if (along > -1 || Math.abs(across) > 9 || !this.isDirect(body, quarry, PIT_REACH + 4)) continue;
      const side = this.roomBeside(across >= 0 ? 1 : -1);
      if (side === null) return null;
      unit.side = side;
      this.assign(unit, 'pit');
      return unit;
    }
    return null;
  }

  /** The side of the moving player where another car fits, preferably this one. */
  private roomBeside(preferred: -1 | 1): -1 | 1 | null {
    const { quarry, terrain } = this;
    const [fx, fy] = this.forward();
    const other = preferred > 0 ? -1 : 1;
    for (const side of [preferred, other] as const) {
      const [x, y] = [quarry.x - fy * side * 3 * M, quarry.y + fx * side * 3 * M];
      if (terrain.straight(x, y, x + quarry.vx * 1.2, y + quarry.vy * 1.2) < Infinity) return side;
    }
    return null;
  }

  /** Fills the places around a moving player with the cars that are nearest to them. */
  private box(near: readonly Unit[]): Unit[] {
    const left = new Set(near);
    const taken: Unit[] = [];
    const wanted = near.length === 2 ? (['front', 'rear'] as const) : near.length === 3 ? (['front', 'left', 'rear'] as const) : SLOTS;
    const pairs = wanted.flatMap((slot) => near.map((unit) => {
      const { along, across } = this.toSlot(unit.vehicle, slot);
      // Getting in front takes speed: a car that is already ahead does it best.
      return { slot, unit, cost: Math.hypot(along, across) + (slot === 'front' && along > 0 ? along * 0.5 : 0) - (unit.role === slot ? 5 : 0) };
    })).sort((a, b) => a.cost - b.cost);
    const open = new Set<Slot>(wanted);
    for (const { slot, unit } of pairs) {
      if (!open.has(slot) || !left.has(unit)) continue;
      open.delete(slot);
      left.delete(unit);
      taken.push(unit);
      this.assign(unit, slot);
    }
    return taken;
  }

  /** Whether a car gets to where the player is heading before the player does. */
  private canMeet({ vehicle: { body }, role }: Unit, away: number, ambushIn: number): boolean {
    const { quarry } = this;
    if (quarry.speed < 6 || !this.ambush.goal) return false;
    const [dx, dy] = [body.x - quarry.x, body.y - quarry.y];
    const ahead = (dx * quarry.vx + dy * quarry.vy) / (quarry.speed * M) / M;
    if (ahead < 4) return false;
    const place = this.terrain.standing(body);
    const eta = this.ambush.from(place.x, place.y) / METRE / CRUISE;
    return eta < ambushIn + (role === 'meet' ? 2 : 0) || (ahead > 12 && away < 70);
  }

  private isBypassed({ vehicle: { body }, since }: Unit): boolean {
    const { quarry } = this;
    const [dx, dy] = [body.x - quarry.x, body.y - quarry.y];
    const away = Math.hypot(dx, dy) / M;
    if (quarry.age > 8) return true;
    if (quarry.slow > 2) return away < 90;
    return since > 2 && dx * quarry.vx + dy * quarry.vy < 0 && away > 18;
  }

  private think(unit: Unit, prey: Body, rules: LevelRules | null): Errand {
    if (!rules || unit.role === 'patrol') return this.roam(unit, 1);
    switch (unit.role) {
      case 'search': return this.search(unit, rules);
      case 'follow': return this.follow(unit, prey, rules);
      case 'meet': return this.meet(unit, prey, rules);
      case 'pit': return this.spin(unit, prey, rules);
      case 'hold': return this.hold(unit, prey, rules);
      case 'charge': return this.ram(unit, prey, rules);
      case 'ring': return this.wait(unit, prey, rules);
      case 'front': case 'rear': case 'left': case 'right': return this.escort(unit, unit.role, prey, rules);
      default: return WAIT;
    }
  }

  private away({ x, y, under }: Body): number {
    return Math.hypot(x - this.quarry.x, y - this.quarry.y) / M + (under === this.quarry.under ? 0 : DETOUR);
  }

  /** Whether driving straight at a place is as good as any other way. */
  private isDirect({ x, y, under }: Body, to: Point, reach: number): boolean {
    if (under !== this.quarry.under || Math.hypot(to.x - x, to.y - y) > reach * M) return false;
    // The map shows what lies above a tunnel, and in a tunnel nothing stands in between.
    if (under) return true;
    return this.chase.straight({ x, y }, to) <= this.chase.from(x, y) * 1.25 + 600;
  }

  /** Drives to a goal the way people do: along the streets, in the right lane, with care at junctions. */
  private approach(unit: Unit, pace: number, arrive: number, prey: Body | null, map = this.chase): Errand {
    const { body } = unit.vehicle;
    const place = this.terrain.standing(body);
    const way = map.way(place.x, place.y, REACH);
    if (way.length === 0) return { ...WAIT, way: [{ x: this.quarry.x, y: this.quarry.y }], pace: 8 };
    const lane = this.streets.inLane(body, way, lerp(CAREFUL, BOLD, unit.nerve));
    return { way: lane.length > 0 ? lane : way, pace, arrive, prey, press: false };
  }

  /** A place beside the moving player: metres ahead and to the right, `seconds` from now. */
  private around(forward: number, right: number, seconds = 0): Point {
    const { quarry } = this;
    const [fx, fy] = this.forward();
    return {
      x: quarry.x + (fx * forward - fy * right) * M + quarry.vx * seconds,
      y: quarry.y + (fy * forward + fx * right) * M + quarry.vy * seconds,
    };
  }

  private follow(unit: Unit, prey: Body, rules: LevelRules): Errand {
    const { quarry } = this;
    const { body } = unit.vehicle;
    const away = this.away(body);
    const pace = rules.pace;
    if (!this.isDirect(body, quarry, 50)) return this.approach(unit, pace, quarry.speed + rules.closing, prey);
    const seconds = clamp(away / Math.max(Math.hypot(body.vx, body.vy) / M, 9), 0, 1);
    // With few stars they stay behind, and everybody does while one of them is about to turn the player around.
    const patient = rules.rammers === 0 || this.units.some(({ role }) => role === 'pit');
    const speed = quarry.speed + (patient ? clamp((away - BEHIND) * 0.8, -10, rules.closing + 7) : rules.closing * clamp((away - 3) / 10, 0.35, 1) + 4);
    return { way: [this.around(0, 0, seconds)], pace: clamp(speed, 0, pace), arrive: Math.max(speed - 4, 0), prey, press: false };
  }

  /**
   * Turns the player's car around: comes up beside its tail, front wheels level with its rear wheels, steers into it and
   * drops back. The tail loses its grip and swings away.
   */
  private spin(unit: Unit, prey: Body, rules: LevelRules): Errand {
    const { quarry } = this;
    const { body } = unit.vehicle;
    const { side } = unit;
    const own = this.seenFrom(body);
    const next = (part: Unit['charge']): void => {
      unit.charge = part;
      unit.since = 0;
      unit.touched = Infinity;
    };
    const stop = (rest: number): Errand => {
      this.pitIn = rest;
      this.assign(unit, 'follow');
      return this.follow(unit, prey, rules);
    };
    const along = PIT_LAP - (prey.halfLength + body.halfLength) / M - own.along;
    const beside = side * ((prey.halfWidth + body.halfWidth) / M + PIT_GAP);
    const across = beside - own.across;
    if (unit.charge === 'place') {
      if (unit.since > PIT_ALIGN || quarry.speed < PIT_SPEEDS[0] * 0.6 || quarry.speed > PIT_SPEEDS[1] || this.away(body) > PIT_REACH + 8) return stop(rules.pit * 0.4);
      if (Math.abs(along) < 1.1 && Math.abs(across) < 0.75) next('run');
    }
    if (unit.charge === 'run' && unit.since > PIT_TURN) next('back');
    if (unit.charge === 'back' && unit.since > PIT_CLEAR) return stop(rules.pit);
    const lead = Math.max(quarry.speed * 0.45, 7);
    switch (unit.charge) {
      case 'place': {
        // First to the side, then up: straight on would only bump into the tail.
        const lined = Math.abs(across) < 1.2;
        const pace = quarry.speed + clamp((lined ? along : Math.min(along - 2.5, 4)) * 1.7, -9, rules.closing + 8);
        return { way: [this.around(own.along + lead, beside)], pace: Math.min(pace, rules.pace), arrive: pace, prey, press: false };
      }
      case 'run': {
        const pace = quarry.speed + 4;
        return { way: [this.around(own.along + lead, own.across - side * PIT_CUT)], pace, arrive: pace, prey, press: false };
      }
      default: {
        const pace = Math.max(quarry.speed - 9, 0);
        return { way: [this.around(own.along + lead, own.across + side * 1.5)], pace, arrive: pace, prey: null, press: false };
      }
    }
  }

  private meet(unit: Unit, prey: Body, rules: LevelRules): Errand {
    const { quarry, ambush } = this;
    const { body } = unit.vehicle;
    const speed = Math.max(Math.hypot(body.vx, body.vy) / M, 8);
    const seconds = this.meeting(body, speed);
    const point = quarry.ahead(seconds);
    if (seconds < 2.4 && this.terrain.straight(body.x, body.y, point.x, point.y) < Infinity) {
      // Below the third star they stop in the way, above they come straight at the player.
      if (!rules.headOn && this.away(body) < 24) return { way: [point], pace: 4, arrive: 0, prey, press: false };
      return { way: [point], pace: rules.headOn ? quarry.speed * 0.5 + rules.closing + 6 : 12, arrive: rules.closing, prey, press: false };
    }
    const { goal } = ambush;
    if (!goal || Math.hypot(goal.x - body.x, goal.y - body.y) < 12 * M) return { ...WAIT, pace: 0 };
    const place = this.terrain.standing(body);
    return this.approach(unit, rules.pace, rules.headOn ? 10 : 2, prey, ambush.from(place.x, place.y) < Infinity ? ambush : this.chase);
  }

  /** Seconds until a car of this speed could touch the player, who goes on as before. */
  private meeting(body: Body, speed: number): number {
    const { quarry } = this;
    const [dx, dy] = [(quarry.x - body.x) / M, (quarry.y - body.y) / M];
    const [vx, vy] = [quarry.vx / M, quarry.vy / M];
    const a = vx * vx + vy * vy - speed * speed;
    const b = dx * vx + dy * vy;
    const c = dx * dx + dy * dy;
    if (Math.abs(a) < 1e-3) return b < 0 ? -c / (2 * b) : Infinity;
    const root = b * b - a * c;
    if (root < 0) return Infinity;
    const times = [(-b - Math.sqrt(root)) / a, (-b + Math.sqrt(root)) / a].filter((t) => t > 0);
    return times.length > 0 ? Math.min(...times) : Infinity;
  }

  /** Keeps a place beside, in front of or behind the moving player. The car in front brakes once it is there. */
  private escort(unit: Unit, slot: Slot, prey: Body, rules: LevelRules): Errand {
    const { quarry } = this;
    const { vehicle } = unit;
    const { body } = vehicle;
    const { along, across } = this.toSlot(vehicle, slot);
    const own = this.seenFrom(body);
    const [fx, fy] = this.forward();
    const place = this.slotOf(vehicle, slot);
    let { right } = place;
    let pace = quarry.speed + clamp(along * 1.3, -9, rules.closing + 7);
    const passing = slot === 'front' && own.along < place.along * 0.75;
    if (passing) right = (own.across >= 0 ? 1 : -1) * (prey.halfWidth + body.halfWidth + 0.9 * M);
    else if (slot === 'front' && Math.abs(along) < 4 && Math.abs(across) < 2) pace = Math.max(quarry.speed - 6, 0);
    const ahead = Math.max(quarry.speed * 0.5, 7) * M;
    const forward = (passing ? own.along + 4 : place.along) * M + ahead;
    const aim = { x: quarry.x + fx * forward - fy * right, y: quarry.y + fy * forward + fx * right };
    if (this.terrain.straight(body.x, body.y, aim.x, aim.y) === Infinity) return this.follow(unit, prey, rules);
    return { way: [aim], pace: Math.min(pace, rules.pace), arrive: pace, prey, press: false };
  }

  /** Drives around a standing player to the side it is to close, comes close and stays there. */
  private hold(unit: Unit, prey: Body, rules: LevelRules): Errand {
    const { quarry, terrain } = this;
    const { body } = unit.vehicle;
    const away = this.away(body);
    if (!this.isDirect(body, quarry, 40)) return this.approach(unit, Math.min(rules.pace, 26), 6, prey);
    const bearing = quarry.angle + SIDES[unit.closes];
    const own = Math.atan2(body.y - quarry.y, body.x - quarry.x);
    const off = angleDelta(own, bearing);
    const at = (angle: number, distance: number): Point => ({ x: quarry.x + Math.cos(angle) * distance, y: quarry.y + Math.sin(angle) * distance });
    const edge = unit.closes < 2 ? prey.halfLength : prey.halfWidth;
    const touch = (edge + body.halfLength) / M;
    if (this.covers(body, prey, unit.closes)) {
      // Stands in the way with the handbrake on, and pushes only if the player does.
      if (quarry.speed < STILL) return WAIT;
      return { way: [at(own, prey.halfLength * 0.5)], pace: 5, arrive: 2, prey, press: true };
    }
    if (Math.abs(off) < 0.5) {
      // Right up to the bumper. Whoever gets stuck beside it backs up and tries again.
      return { way: [at(bearing, edge)], pace: clamp((away - touch) * 1.1, 2.2, 13), arrive: 2.2, prey, press: false };
    }
    // Around the car in an arc, the other way around if a wall is in between.
    const round = prey.halfLength + body.halfLength + 2.6 * M;
    for (const turn of [off, off - Math.sign(off) * Math.PI * 2]) {
      const parts = Math.ceil(Math.abs(turn) / 0.7);
      // The arc ends close to the bumper, so that the car comes to stand across it.
      const arc = Array.from({ length: parts }, (_, i) => at(own + (turn * (i + 1)) / parts, i + 1 < parts ? round : edge + body.halfWidth + 0.8 * M));
      if (arc.every((point, i) => terrain.straight(point.x, point.y, (arc[i - 1] ?? point).x, (arc[i - 1] ?? point).y) < Infinity)) {
        return { way: arc, pace: clamp(away - 3, 5, 14), arrive: 5, prey: null, press: false };
      }
    }
    return this.approach(unit, 10, 3, prey);
  }

  /** Whether a car stands on this side of the player so that there is no way past it. */
  private covers(body: Body, prey: Body, side: number): boolean {
    const angle = prey.angle + SIDES[side];
    if (side < 2) return LEAVE.every((lean) => roomTo(body.shape, prey, angle + lean, COVER * M) < COVER * M);
    // A door only needs something close to it.
    const off = angleDelta(Math.atan2(body.y - prey.y, body.x - prey.x), angle);
    return Math.abs(off) < 0.75 && this.away(body) * M < prey.halfWidth + body.halfLength + 0.7 * M;
  }

  /** Keeps its distance and faces the player. */
  private wait(unit: Unit, prey: Body, rules: LevelRules): Errand {
    const { body } = unit.vehicle;
    const away = this.away(body);
    if (away > RING + 5) return this.approach(unit, Math.min(rules.pace, clamp((away - RING) * 1.2, 5, 28)), 3, prey);
    const bearing = Math.atan2(body.y - this.quarry.y, body.x - this.quarry.x);
    if (away > RING - 9) return WAIT;
    // In the way of the others: out, straight back if the player is in front.
    if (Math.abs(angleDelta(body.angle, bearing)) > 2.2) {
      if (!unit.pilot.backingUp) unit.pilot.backUp(1.4);
      return WAIT;
    }
    const out = { x: this.quarry.x + Math.cos(bearing) * RING * M, y: this.quarry.y + Math.sin(bearing) * RING * M };
    return this.terrain.straight(body.x, body.y, out.x, out.y) < Infinity ? { way: [out], pace: 9, arrive: 0, prey: null, press: false } : WAIT;
  }

  /** Takes a run-up beside the driver's door, rams, backs up and rams again. */
  private ram(unit: Unit, prey: Body, rules: LevelRules): Errand {
    const { quarry } = this;
    const { vehicle, pilot } = unit;
    const { body } = vehicle;
    const next = (part: Unit['charge']): void => {
      unit.charge = part;
      unit.since = 0;
    };
    const away = this.away(body);
    const facing = Math.abs(angleDelta(body.angle, Math.atan2(quarry.y - body.y, quarry.x - body.x)));
    const clear = this.terrain.straight(body.x, body.y, quarry.x, quarry.y) < Infinity;
    if (unit.charge === 'back' && !pilot.backingUp) next(clear && facing < 0.5 && away > LEAST_RUN ? 'run' : 'place');
    if (unit.charge === 'run') {
      const speed = Math.hypot(body.vx, body.vy) / M;
      const arrived = away * M < body.halfLength + prey.halfLength + 0.6 * M && speed < 3;
      if (arrived || unit.touched < 0.25 || unit.since > 4) {
        next('back');
        pilot.backUp(1.6 + this.random() * 0.9);
      }
    }
    if (unit.charge === 'back') return { way: [quarry], pace: 6, arrive: 0, prey, press: false };
    const run: Errand = { way: [{ x: quarry.x, y: quarry.y }], pace: rules.charge, arrive: rules.charge, prey, press: false };
    if (unit.charge === 'run') return run;

    const bearing = Math.atan2(body.y - quarry.y, body.x - quarry.x);
    // Hits into the doors hurt most. Whoever stands at the ends drives around, unless that takes too long.
    const beside = Math.abs(Math.sin(bearing - quarry.angle)) > 0.65 || unit.since > 5;
    const crowded = this.units.some((other) => {
      if (other === unit || other.role !== 'charge' || other.charge !== 'run') return false;
      return Math.abs(angleDelta(bearing, Math.atan2(other.vehicle.body.y - quarry.y, other.vehicle.body.x - quarry.x))) < 0.8;
    });
    if (clear && beside && !crowded && away < RUN_UP * 1.8) {
      if (facing < 0.6 ? away > LEAST_RUN : facing < 2 && away > RUN_UP * 0.7) {
        next('run');
        return run;
      }
      if (facing < 0.6) {
        next('back');
        pilot.backUp(1.2 + this.random() * 0.8);
      }
    }
    const start = this.runUp(body);
    if (!start) return this.approach(unit, 18, 4, prey);
    const there = Math.hypot(start.x - body.x, start.y - body.y);
    if (this.terrain.straight(body.x, body.y, start.x, start.y) === Infinity) return this.approach(unit, 22, 5, prey);
    return { way: [start], pace: clamp(there / M, 6, 20), arrive: 5, prey: null, press: false };
  }

  /** Where to start a run at a door, preferably the driver's on the left; null if walls are on both sides. */
  private runUp(body: Body): Point | null {
    const { quarry, terrain } = this;
    let best: Point | null = null;
    let least = Infinity;
    for (const side of [-1, 1]) {
      for (const lean of [0, 0.5, -0.5]) {
        const angle = quarry.angle + side * (Math.PI / 2 + lean);
        for (const distance of [RUN_UP, RUN_UP * 0.65]) {
          const [x, y] = [quarry.x + Math.cos(angle) * distance * M, quarry.y + Math.sin(angle) * distance * M];
          if (terrain.straight(quarry.x, quarry.y, x, y) === Infinity) continue;
          const cost = Math.hypot(x - body.x, y - body.y) / M + (side > 0 ? 12 : 0) + (distance < RUN_UP ? 8 : 0) + Math.abs(lean) * 6;
          if (cost < least) [best, least] = [{ x, y }, cost];
        }
      }
    }
    return best;
  }

  private search(unit: Unit, rules: LevelRules): Errand {
    const { body } = unit.vehicle;
    const place = this.terrain.standing(body);
    const cost = this.chase.from(place.x, place.y);
    // First to where the player was last seen, then through the streets around it.
    if (unit.route.length === 0 && cost > 25 * METRE && cost < Infinity && unit.since < 14) {
      return this.approach(unit, Math.min(rules.pace, 34), 12, null);
    }
    return this.roam(unit, 1.6);
  }

  /** Follows the streets in the right lane and turns off now and then. `haste` 1 keeps to the speed limit. */
  private roam(unit: Unit, haste: number): Errand {
    const { body } = unit.vehicle;
    const { route } = unit;
    const away = ({ x, y }: Point): number => Math.hypot(x - body.x, y - body.y) / M;
    const isBehind = ({ x, y }: Point): boolean => (x - body.x) * Math.cos(body.angle) + (y - body.y) * Math.sin(body.angle) < -3.5 * M;
    // A line where others have right of way stays on the driver's mind until it is crossed.
    const isOpen = ({ gate }: StreetPoint): boolean => gate !== undefined && !gate.passed && YIELD.has(gate.control);
    while (route.length > 0 && (isOpen(route[0]) ? isBehind(route[0]) : away(route[0]) < 5 || (route.length > 1 && away(route[0]) >= away(route[1])))) route.shift();
    if (route.length < 14) {
      const spot = route.at(-1)?.spot ?? this.streets.at(body.x, body.y, Math.cos(body.angle), Math.sin(body.angle), 8 * M);
      if (!spot) {
        if (this.streets.spots.length === 0) return WAIT;
        const near = this.streets.spots.reduce((a, b) => (Math.hypot(a.x - body.x, a.y - body.y) < Math.hypot(b.x - body.x, b.y - body.y) ? a : b));
        return { way: [near], pace: 8, arrive: 5, prey: null, press: false };
      }
      const more = this.streets.walk(spot, 160 * M, (options) => {
        const usual = options.filter(({ turn }) => Math.abs(turn) < 2.2);
        const list = usual.length > 0 ? usual : options;
        return list[Math.floor(this.random() * list.length)];
      });
      if (more.length < 3 && route.length === 0) {
        // Dead end: turn around.
        unit.route = this.streets.walk({ ...spot, direction: spot.road.oneway ? spot.direction : spot.direction > 0 ? -1 : 1 }, 160 * M, (options) => options[0]);
      } else route.push(...more);
    }
    const way: Corner[] = unit.route.slice(0, 22).map((point) => ({ ...point }));
    if (way.length === 0) return WAIT;
    const errand: Errand = { way, pace: (unit.route[0].spot.road.speed / 3.6) * lerp(0.86, 1.04, unit.nerve) * haste, arrive: 4, prey: null, press: false, lawful: haste <= 1 };
    const at = unit.route.slice(0, 22).findIndex(isOpen);
    if (at < 0) return errand;
    const gate = unit.route[at].gate as Gate;
    const toLine = away(unit.route[at]);
    if (haste > 1) {
      way[at].pace = lerp(CAREFUL, BOLD, unit.nerve);
      if (toLine < 5) gate.passed = true;
      return errand;
    }
    const standing = toLine < 3.5 && Math.hypot(body.vx, body.vy) < 0.8 * M;
    unit.waited = standing ? unit.waited + THINK / 60 : 0;
    const busy = gate.red ? gate.red() : toLine < 30 && unit.waited < MOST_PATIENT && this.isBusy(unit, gate, unit.route[at + 1]);
    if (busy || (gate.control === 'stop' && unit.waited < 0.9)) return toLine < 1.5 ? WAIT : { ...errand, way: way.slice(0, at + 1), arrive: 0 };
    if (toLine < 2) gate.passed = true;
    // Slow enough to look to both sides, and to stop if somebody comes. Green lights save the trouble.
    if (!gate.red) way[at].pace = GLANCE;
    return errand;
  }

  /** Whether somebody comes who has right of way at the junction ahead. `next` is where the driver wants to go. */
  private isBusy({ vehicle }: Unit, { junction, control }: Gate, next: Point | undefined): boolean {
    const { body } = vehicle;
    const own = Math.atan2(junction.y - body.y, junction.x - body.x);
    const turn = next ? angleDelta(own, Math.atan2(next.y - junction.y, next.x - junction.x)) : 0;
    const others = this.units.filter((unit) => unit.vehicle !== vehicle && unit.role !== 'wreck').map((unit) => unit.vehicle.body);
    if (this.player) others.push(this.player.body);
    return others.some(({ x, y, vx, vy }) => {
      const [dx, dy] = [junction.x - x, junction.y - y];
      const away = Math.hypot(dx, dy);
      const closing = (vx * dx + vy * dy) / Math.max(away, 1);
      if (closing < 2 * M || away / closing > GAP_SECONDS) return false;
      // Below zero from the right, near zero from behind, near half a turn from ahead.
      const from = angleDelta(own, Math.atan2(vy, vx));
      if (Math.abs(from) < 0.7) return false;
      if (Math.abs(from) > 2.4) return turn < -0.5;
      return control !== 'none' || from < 0;
    });
  }

  /** Direction in which the player moves, or points while standing. */
  private forward(): [number, number] {
    const { speed, vx, vy, angle } = this.quarry;
    return speed > 4 ? [vx / speed / M, vy / speed / M] : [Math.cos(angle), Math.sin(angle)];
  }

  /** Place of a car as the player sees it: metres ahead and to the right. */
  private seenFrom({ x, y }: Body): { along: number; across: number } {
    const [fx, fy] = this.forward();
    const [dx, dy] = [(x - this.quarry.x) / M, (y - this.quarry.y) / M];
    return { along: dx * fx + dy * fy, across: dy * fx - dx * fy };
  }

  /** Middle of a place around the player: metres ahead, px to the right. */
  private slotOf({ body }: Vehicle, slot: Slot): { along: number; right: number } {
    const long = (2.4 * M + body.halfLength) / M;
    if (slot === 'front') return { along: long + 1.1, right: 0 };
    if (slot === 'rear') return { along: -long - 0.5, right: 0 };
    return { along: 0.4, right: (slot === 'left' ? -1 : 1) * (0.95 * M + body.halfWidth + 0.15 * M) };
  }

  private toSlot(vehicle: Vehicle, slot: Slot): { along: number; across: number } {
    const own = this.seenFrom(vehicle.body);
    const place = this.slotOf(vehicle, slot);
    return { along: place.along - own.along, across: place.right / M - own.across };
  }
}
