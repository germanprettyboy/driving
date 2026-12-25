import { clamp } from '../core/math.ts';
import { createRng, type Rng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { World } from '../sim/world.ts';
import { FLAG } from './build.ts';
import type { BusPlan, Itinerary } from './bus-plan.ts';
import { noise } from './canvas.ts';
import type { City } from './city.ts';
import type { Motorist } from './motorist.ts';
import { lanesOf, Route } from './route.ts';
import type { Traffic } from './traffic.ts';

/** A bus turns up where the timetable has it as soon as that is between these two distances from the player, in m. */
const OUT_OF_VIEW = 118;
const FARTHEST = 285;
/** Whoever drives away from the player is not worth the trouble beyond this distance, in m. */
const LEAVING = 190;
const MOST = 14;
/** Steps in which every bus of the city is looked at once. */
const ROUND = 40;
/** Seconds until a bus that has driven out of sight may turn up again: its timetable is slower than the road is at times. */
const AWAY = 60;
/** Nobody minds if a bus turns up this many seconds too early or too late, which gives it several places to choose from. */
const SLACK = 15;
/** Seconds at a stop: at least, and how much longer it takes with many people. */
const DWELL = 9;
const CROWD = 9;
/** Seconds that doors take to open. */
const DOORS = 1.1;
/** Whoever is early waits for the time to leave, but not longer than this at one stop. */
const PATIENCE = 28;
/** Nobody of the same line and direction turns up closer than this behind or in front of another one, in m. */
const APART = 240;
/** Streets that a driver knows by heart: with fewer left the next trip is looked up. */
const AHEAD = 40;

/** The timetable of a city, and which bus serves a line, by a number between 0 and 1. */
export interface BusService {
  plan: BusPlan;
  choose: (line: string, roll: number) => string;
}

/** One bus of a line on its trip. */
export interface Bus {
  motorist: Motorist;
  plan: Itinerary;
  line: string;
  /** The trip that its clock counts from, and the last one that its itinerary knows. */
  first: number;
  last: number;
  /** Seconds since the start of `first`. */
  clock: number;
  /** Seconds that it has stood at the stop where it is, and how long people take there. */
  stood: number;
  dwell: number;
}

/** Sends the buses of the timetable through the streets around the player. They are ordinary drivers with a way to follow and stops to serve. */
export class Buses {
  readonly buses: Bus[] = [];
  private readonly plan: BusPlan;
  private readonly choose: BusService['choose'];
  private readonly world: World;
  private readonly city: City;
  private readonly traffic: Traffic;
  private readonly random: Rng;
  /** How far into the hour the game began, in seconds. */
  private readonly offset: number;
  private due: { trip: number; start: number }[] = [];
  /** When buses were seen last, by the first trip of their day. */
  private readonly left = new Map<number, number>();
  private turn = 0;

  constructor(world: World, city: City, traffic: Traffic, { plan, choose }: BusService, seed: number) {
    this.world = world;
    this.city = city;
    this.traffic = traffic;
    this.plan = plan;
    this.choose = choose;
    this.random = createRng(seed);
    this.offset = Math.floor(this.random() * 3600);
  }

  /** Second of the day. As with trams, only the hours fly by, not the minutes. */
  get second(): number {
    return Math.floor(this.traffic.hour) * 3600 + ((this.offset + this.world.time) % 3600);
  }

  update(dt: number): void {
    const gone = this.buses.filter(({ motorist }) => !this.traffic.motorists.includes(motorist));
    for (const bus of gone) {
      this.buses.splice(this.buses.indexOf(bus), 1);
      this.left.set(this.plan.rootOf(bus.first), this.world.time);
    }
    for (const bus of this.buses) this.serve(bus, dt);
    const { second } = this;
    if (this.turn === 0) this.due = this.plan.underway(second).map(({ trip, clock }) => ({ trip, start: second - clock }));
    const { due } = this;
    for (let i = Math.floor((due.length * this.turn) / ROUND); i < Math.floor((due.length * (this.turn + 1)) / ROUND) && this.buses.length < MOST; i++) this.send(due[i].trip, second - due[i].start + (this.random() * 2 - 1) * SLACK);
    this.turn = (this.turn + 1) % ROUND;
  }

  /** Whether a driver has a line to serve. Those who are done with it may go. */
  isDone(motorist: Motorist): boolean {
    return motorist.route.plan === null && this.buses.some((bus) => bus.motorist === motorist);
  }

  private serve(bus: Bus, dt: number): void {
    const { motorist, plan } = bus;
    const { route } = motorist;
    bus.clock += dt;
    if (route.plan && plan.streets.length - route.step < AHEAD && bus.last >= 0) bus.last = this.plan.prolong(plan, bus.last, bus.first);
    const halt = route.halts.find(({ stop }) => !stop.served);
    motorist.stop = halt && motorist.to(halt.s) < 140 ? halt.s : null;
    const { vehicle } = motorist;
    if (!halt) {
      vehicle.doors = 0;
      return;
    }
    if (motorist.serves) {
      bus.stood += dt;
      const left = Math.max(bus.dwell - bus.stood, Math.min(halt.stop.leaves - bus.clock, PATIENCE - bus.stood));
      vehicle.doors = clamp(Math.min(bus.stood - 0.8, left - 1.2) / DOORS, 0, 1);
      if (left > 0) return;
      motorist.pullsOut = 3;
    } else {
      vehicle.doors = 0;
      if (motorist.to(halt.s) > -6) return;
    }
    // Served, or pushed past it.
    halt.stop.served = true;
    motorist.stop = null;
    bus.stood = 0;
    bus.dwell = DWELL + this.random() * CROWD;
  }

  /** Lets the bus of a trip turn up where it should be, if that is a good moment and a good place. */
  private send(trip: number, clock: number): void {
    const { plan, city, world } = this;
    const { step, at, next } = plan.place(trip, clock);
    const { id, direction } = plan.streetAt(trip, step);
    const road = city.ways.ways.get(id);
    if (!road || road.edge.level < 0) return;
    const { path, edge } = road;
    const line = plan.lineOf(trip);
    const root = plan.rootOf(trip);
    if (world.time - (this.left.get(root) ?? -AWAY) < AWAY) return;
    const spec = world.specOf(this.choose(line, noise(root, 4711)));
    // The timetable speaks of the nose.
    const half = spec.length / 2;
    const middle = Math.min(at, path.length) - half;
    if (middle < 1 * M) return;
    const s = direction > 0 ? middle : path.length - middle;
    const { x, y, dx, dy } = path.at(s);
    const { body } = world.player;
    const away = Math.hypot(x - body.x, y - body.y) / M;
    const leaves = ((x - body.x) * dx + (y - body.y) * dy) * direction > 0;
    if (away < OUT_OF_VIEW || away > (leaves ? LEAVING : FARTHEST) || lanesOf(edge, direction) === 0) return;
    if (((city.ground.flagsAt(x, y) & FLAG.deck) !== 0) !== edge.level > 0 || city.ways.toJunction(road, s) < half + 3 * M) return;
    for (const bus of this.buses) {
      if (plan.rootOf(bus.first) === root) return;
      const other = bus.motorist.vehicle.body;
      if (bus.line === line && Math.hypot(other.x - x, other.y - y) < APART * M && (Math.cos(other.angle) * dx + Math.sin(other.angle) * dy) * direction > 0) return;
    }
    const itinerary = plan.itinerary(trip);
    itinerary.stops.forEach((stop, i) => {
      if (i < next) stop.served = true;
    });
    const route = new Route(city.ways, this.random, { road, s, direction }, lanesOf(edge, direction) - 1, 0.9 + this.random() * 0.12, { main: true, plan: itinerary, step });
    const motorist = this.traffic.launch(spec, route, 0);
    if (!motorist) return;
    const bus: Bus = { motorist, plan: itinerary, line, first: trip, last: trip, clock, stood: 0, dwell: DWELL + this.random() * CROWD };
    this.buses.push(bus);
    this.serve(bus, 0);
    // Nobody turns up at full speed in front of a stop.
    if (motorist.stop !== null) motorist.slowTo(Math.sqrt(3.2 * Math.max(motorist.to(motorist.stop) - 1, 0)));
  }
}
