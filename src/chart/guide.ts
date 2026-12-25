import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import { RouteLine } from './route-line.ts';
import type { RouteAnswer } from './route-worker.ts';

/** So far from the way, and for so many seconds, one is on another one. */
const OFF = 38 * M;
const PATIENCE = 0.8;
/** Seconds between two questions for a new way. */
const PAUSE = 2.5;

/** Asks a worker for the quickest way to the marker, and again when the player takes another one. */
export class Guide {
  /** Null while there is no marker, or no way to it. */
  route: RouteLine | null = null;
  private readonly file: string;
  private worker: Worker | null = null;
  private goal: Point | null = null;
  private id = 0;
  private asking = false;
  private strayed = 0;
  private sinceAsked = Infinity;

  /** `file` holds the streets of the city. */
  constructor(file: string) {
    this.file = file;
  }

  update(player: Body, marker: Point | null, dt: number): void {
    this.sinceAsked += dt;
    if (marker !== this.goal) {
      this.goal = marker;
      this.route = null;
      this.asking = false;
      this.id++;
      if (marker) this.ask(player, marker);
      return;
    }
    if (!marker || !this.route) return;
    this.strayed = this.route.follow(player.x, player.y) > OFF ? this.strayed + dt : 0;
    if (this.strayed > PATIENCE && this.sinceAsked > PAUSE && !this.asking) this.ask(player, marker);
  }

  private ask(player: Body, to: Point): void {
    if (!this.worker) {
      this.worker = new Worker(new URL('./route-worker.ts', import.meta.url), { type: 'module' });
      this.worker.addEventListener('message', ({ data }: MessageEvent<RouteAnswer>) => this.take(data));
      this.worker.postMessage({ file: this.file });
    }
    this.asking = true;
    this.sinceAsked = 0;
    const { x, y, vx, vy, angle, up, under } = player;
    // Whoever slides or rolls back still looks where the nose points.
    const [dx, dy] = Math.hypot(vx, vy) > 5 * M ? [vx, vy] : [Math.cos(angle), Math.sin(angle)];
    this.worker.postMessage({ id: ++this.id, from: { x, y, dx, dy, level: up ? 1 : under ? -1 : 0 }, to: { x: to.x, y: to.y } });
  }

  private take({ id, line, error }: RouteAnswer): void {
    if (error) console.warn('No way to the marker', error);
    if (id !== this.id) return;
    this.asking = false;
    this.strayed = 0;
    this.route = line && line.length >= 4 ? new RouteLine(line) : null;
  }
}
