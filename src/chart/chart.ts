import './chart.css';
import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import { piecesIn, scaleFor, spanOf, type Label } from './atlas.ts';
import { distance } from './distance.ts';
import type { PieceSource } from './pieces.ts';
import type { RouteLine } from './route-line.ts';
import { drawWay } from './way.ts';

/** Metres per CSS pixel at the closest look, and where a look at the car begins. */
const CLOSEST = 0.12;
const FIRST = 2.4;
/** A press that moves less far, in CSS px, picks a place. */
const STILL = 7;
/** Share of the speed that a thrown map keeps after a second. */
const GLIDE = 0.03;
const STEP = 1.8;

export interface ChartHost {
  world: World;
  /** Whose data the map shows. */
  credit: string;
  name: string;
  labels: readonly Label[];
  close: () => void;
  /** Starts at a place in px of the world. */
  start: (place: Point) => void;
  /** Sets or takes away the marker that the arrow on the screen points to. */
  mark: (place: Point | null) => void;
  marker: () => Point | null;
  /** The way to the marker. */
  route: () => RouteLine | null;
  random: () => boolean;
  setRandom: (on: boolean) => void;
  /** Other real cities to go to. */
  elsewhere: readonly { name: string; go: () => void }[];
}

type Purpose = 'look' | 'pick';

/** The map of the whole area: drag it, pinch or scroll to zoom, press on a place to drive from there. Lies over the game as part of the page. */
export class Chart {
  readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly pen: CanvasRenderingContext2D;
  private readonly host: ChartHost;
  private readonly source: PieceSource;
  private readonly card = document.createElement('div');
  private readonly about = document.createElement('span');
  private readonly unmark: HTMLButtonElement;
  private readonly markHere: HTMLButtonElement;
  private readonly title = document.createElement('span');
  private readonly randomly: HTMLButtonElement;
  private readonly bar = document.createElement('div');
  /** Middle of the picture in metres and metres per CSS pixel. */
  x = 0;
  y = 0;
  metres = FIRST;
  /** Where the zoom is heading, and the point on the screen that stays where it is. */
  private goal = FIRST;
  private anchor: Point = { x: 0, y: 0 };
  private readonly glide = { x: 0, y: 0 };
  private readonly fingers = new Map<number, Point>();
  private pressed: { at: Point; moved: number } | null = null;
  private pinch = 0;
  private picked: Point | null = null;
  private purpose: Purpose = 'look';
  private seen = false;
  private width = 1;
  private height = 1;

  constructor(host: ChartHost, source: PieceSource) {
    this.host = host;
    this.source = source;
    this.root.id = 'chart';
    this.pen = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    const button = (label: string, run: () => void, about = ''): HTMLButtonElement => {
      const made = document.createElement('button');
      made.type = 'button';
      made.textContent = label;
      if (about) made.title = about;
      if (about) made.setAttribute('aria-label', about);
      made.addEventListener('click', () => {
        run();
        // Otherwise the space bar would press it again while driving.
        made.blur();
      });
      return made;
    };
    const box = (name: string, ...parts: HTMLElement[]): HTMLElement => {
      const made = document.createElement('div');
      made.className = name;
      made.append(...parts);
      return made;
    };
    this.randomly = button('', () => {
      host.setRandom(!host.random());
      this.label();
    });
    this.unmark = button('Remove marker', () => {
      host.mark(null);
      this.pick(null);
    });
    this.markHere = button('Set marker', () => {
      host.mark(this.picked);
      this.pick(null);
    });
    this.card.className = 'card';
    this.card.append(this.about, button('Drive from here', () => this.go()), this.markHere, this.unmark);
    this.card.querySelector('button')?.classList.add('strong');
    this.bar.className = 'bar';
    const credit = document.createElement('span');
    credit.textContent = host.credit;
    this.root.append(
      this.canvas,
      box('head', this.title, this.randomly, ...host.elsewhere.map(({ name, go }) => button(`Go to ${name}`, go))),
      box('side', button('×', () => host.close(), 'Close the map'), button('+', () => this.zoomBy(1 / STEP), 'Closer'), button('−', () => this.zoomBy(STEP), 'Farther away'), button('◎', () => this.centre(), 'Show my car')),
      this.card,
      box('foot', this.bar, credit),
    );
    document.body.append(this.root);
    this.listen();
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  open(purpose: Purpose): void {
    this.purpose = purpose;
    this.root.classList.add('open');
    this.source.hurry = true;
    this.fit();
    this.fingers.clear();
    this.pressed = null;
    this.glide.x = this.glide.y = 0;
    this.pick(null);
    const { body } = this.host.world.player;
    [this.x, this.y] = [body.x / M, body.y / M];
    if (purpose === 'pick') this.metres = this.goal = this.farthest();
    else if (!this.seen) this.metres = this.goal = Math.min(FIRST, this.farthest());
    this.seen = purpose === 'look';
    this.label();
    this.clampView();
  }

  close(): void {
    this.root.classList.remove('open');
    this.source.hurry = false;
  }

  /** Closer (below 1) or farther away around the middle, or around a point on the screen. */
  zoomBy(factor: number, at: Point = { x: this.width / 2, y: this.height / 2 }): void {
    this.anchor = at;
    this.goal = clamp(this.goal * factor, CLOSEST, this.farthest());
  }

  centre(): void {
    const { body } = this.host.world.player;
    [this.x, this.y] = [body.x / M, body.y / M];
    this.goal = this.metres = Math.min(this.goal, FIRST);
    this.glide.x = this.glide.y = 0;
  }

  /** Starts at the picked place, or in the middle of the picture. */
  go(): void {
    this.host.start(this.picked ?? { x: this.x * M, y: this.y * M });
  }

  /** `steer` and `lift` push the map along, -1 to 1, as the keys or a stick do. */
  update(dt: number, steer: number, lift: number, seconds: number): void {
    const push = 900 * this.metres * dt;
    this.x += steer * push;
    this.y -= lift * push;
    if (this.fingers.size === 0 && (this.glide.x !== 0 || this.glide.y !== 0)) {
      this.x -= this.glide.x * this.metres * dt;
      this.y -= this.glide.y * this.metres * dt;
      const keep = GLIDE ** dt;
      this.glide.x *= keep;
      this.glide.y *= keep;
      if (Math.hypot(this.glide.x, this.glide.y) < 8) this.glide.x = this.glide.y = 0;
    }
    if (this.metres !== this.goal) {
      const next = Math.abs(Math.log(this.goal / this.metres)) < 0.002 ? this.goal : this.metres * (this.goal / this.metres) ** (1 - 0.0001 ** Math.min(dt * 1.4, 1));
      this.rescale(next, this.anchor);
    }
    this.clampView();
    this.draw(seconds);
  }

  private farthest(): number {
    return Math.max(this.source.width / this.width, this.source.height / this.height) * 1.04;
  }

  private rescale(metres: number, at: Point): void {
    const [dx, dy] = [at.x - this.width / 2, at.y - this.height / 2];
    this.x += dx * (this.metres - metres);
    this.y += dy * (this.metres - metres);
    this.metres = metres;
  }

  private clampView(): void {
    this.x = clamp(this.x, 0, this.source.width);
    this.y = clamp(this.y, 0, this.source.height);
  }

  private fit(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    [this.width, this.height] = [this.root.clientWidth || 1, this.root.clientHeight || 1];
    const [width, height] = [Math.round(this.width * ratio), Math.round(this.height * ratio)];
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height });
  }

  private label(): void {
    this.title.textContent = this.purpose === 'pick' ? 'Where do you want to start?' : this.host.name;
    this.randomly.textContent = `Random start: ${this.host.random() ? 'on' : 'off'}`;
    this.randomly.setAttribute('aria-pressed', String(this.host.random()));
  }

  private pick(place: Point | null): void {
    const { width, height } = this.host.world.map;
    if (place && (place.x < 0 || place.y < 0 || place.x > width || place.y > height)) return;
    this.picked = place;
    const marked = this.host.marker() !== null;
    this.card.hidden = !place && !marked;
    this.card.querySelectorAll('button').forEach((button) => {
      button.hidden = button === this.unmark ? !marked || place !== null : !place || (button === this.markHere && this.purpose === 'pick');
      button.style.display = button.hidden ? 'none' : '';
    });
    if (!place) {
      this.about.textContent = 'Marker set';
      return;
    }
    const near = this.host.labels.filter(([, rank]) => rank > 1).map(([name, , x, y]) => ({ name, off: Math.hypot(x - place.x, y - place.y) })).sort((a, b) => a.off - b.off)[0];
    const { body } = this.host.world.player;
    const away = Math.hypot(body.x - place.x, body.y - place.y) / M;
    this.about.textContent = `${near && near.off < 3000 * M ? near.name : this.host.name}${this.purpose === 'look' ? `, ${distance(away)}` : ''}`;
  }

  private place({ x, y }: Point): Point {
    return { x: (this.x + (x - this.width / 2) * this.metres) * M, y: (this.y + (y - this.height / 2) * this.metres) * M };
  }

  private listen(): void {
    const { canvas, fingers } = this;
    const at = (event: { clientX: number; clientY: number }): Point => {
      const { left, top } = this.root.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const middle = (): Point => {
      const list = [...fingers.values()];
      return { x: list.reduce((sum, { x }) => sum + x, 0) / list.length, y: list.reduce((sum, { y }) => sum + y, 0) / list.length };
    };
    const spread = (): number => {
      const [a, b] = [...fingers.values()];
      return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    let lastMove = 0;
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, at(event));
      this.glide.x = this.glide.y = 0;
      this.goal = this.metres;
      this.pressed = fingers.size === 1 ? { at: at(event), moved: 0 } : null;
      this.pinch = spread();
      canvas.classList.add('held');
    });
    canvas.addEventListener('pointermove', (event) => {
      const before = fingers.get(event.pointerId);
      if (!before) return;
      const from = middle();
      const now = at(event);
      fingers.set(event.pointerId, now);
      const to = middle();
      if (this.pressed) this.pressed.moved = Math.max(this.pressed.moved, Math.hypot(now.x - this.pressed.at.x, now.y - this.pressed.at.y));
      if (this.pressed && this.pressed.moved < STILL) return;
      this.x -= (to.x - from.x) * this.metres;
      this.y -= (to.y - from.y) * this.metres;
      const seconds = Math.max((event.timeStamp - lastMove) / 1000, 0.004);
      lastMove = event.timeStamp;
      const share = Math.min(seconds * 18, 1);
      this.glide.x += ((to.x - from.x) / seconds - this.glide.x) * share;
      this.glide.y += ((to.y - from.y) / seconds - this.glide.y) * share;
      if (fingers.size > 1 && this.pinch > 0) {
        const wide = spread();
        this.rescale(clamp((this.metres * this.pinch) / Math.max(wide, 1), CLOSEST, this.farthest()), to);
        this.goal = this.metres;
        this.pinch = wide;
      }
    });
    const lift = (event: PointerEvent): void => {
      if (!fingers.delete(event.pointerId)) return;
      this.pinch = spread();
      if (fingers.size > 0) return;
      canvas.classList.remove('held');
      // A map that was held still before it was let go does not fly on.
      if (event.timeStamp - lastMove > 70) this.glide.x = this.glide.y = 0;
      if (event.type === 'pointerup' && this.pressed && this.pressed.moved < STILL) this.pick(this.place(this.pressed.at));
      this.pressed = null;
    };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('dblclick', (event) => this.zoomBy(1 / STEP, at(event)));
    // Two fingers on a trackpad pinch as a wheel with Ctrl in Chrome and Firefox, and as gestures in Safari.
    this.root.addEventListener('wheel', (event) => {
      event.preventDefault();
      const lines = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? 300 : 1;
      const turn = clamp(event.deltaY * lines, -160, 160);
      this.zoomBy(Math.exp(turn * (event.ctrlKey ? 0.012 : 0.0028)), at(event));
    }, { passive: false });
    let begun = 1;
    this.root.addEventListener('gesturestart', (event) => {
      event.preventDefault();
      begun = this.metres;
    });
    this.root.addEventListener('gesturechange', (event) => {
      event.preventDefault();
      if (fingers.size > 1) return;
      const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
      this.rescale(clamp(begun / Math.max(scale, 0.01), CLOSEST, this.farthest()), at({ clientX, clientY }));
      this.goal = this.metres;
    });
    window.addEventListener('resize', () => this.isOpen && this.fit());
  }

  private draw(seconds: number): void {
    const { pen, canvas, metres, width, height } = this;
    const ratio = canvas.width / width;
    const [halfWidth, halfHeight] = [(width / 2) * metres, (height / 2) * metres];
    const [minX, minY, maxX, maxY] = [this.x - halfWidth, this.y - halfHeight, this.x + halfWidth, this.y + halfHeight];
    const scale = scaleFor(metres / ratio);
    const wide = { width: this.source.width, height: this.source.height };
    const pieces = piecesIn(scale, minX, minY, maxX, maxY, wide.width, wide.height);
    // Something coarse below keeps the paper from showing through while one moves.
    const rough = scale < 16 ? piecesIn(scale < 2 ? 4 : 32, minX, minY, maxX, maxY, wide.width, wide.height) : [];
    this.source.want([...rough, ...pieces]);

    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.fillStyle = '#d8cfbc';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    const left = (x: number): number => Math.round(((x - minX) / metres) * ratio);
    const top = (y: number): number => Math.round(((y - minY) / metres) * ratio);
    for (const { piece, picture } of this.source.ready()) {
      if (piece.scale > 0 && piece.scale < scale) continue;
      const span = spanOf(piece.scale);
      const [x0, y0] = piece.scale === 0 ? [0, 0] : [piece.column * span, piece.row * span];
      const [x1, y1] = piece.scale === 0 ? [wide.width, wide.height] : [x0 + span, y0 + span];
      if (x1 < minX || x0 > maxX || y1 < minY || y0 > maxY) continue;
      pen.drawImage(picture, left(x0), top(y0), left(x1) - left(x0), top(y1) - top(y0));
    }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Beyond the edge of the area nothing is mapped.
    pen.strokeStyle = '#6d5846';
    pen.lineWidth = 3;
    pen.strokeRect(-minX / metres, -minY / metres, wide.width / metres, wide.height / metres);
    pen.fillStyle = '#d8cfbc';
    pen.beginPath();
    pen.rect(-10, -10, width + 20, height + 20);
    pen.rect(-minX / metres, -minY / metres, wide.width / metres, wide.height / metres);
    pen.fill('evenodd');
    const route = this.host.route();
    if (route && this.purpose === 'look') drawWay(pen, route, (at) => this.spot(at), 5, { x: 0, y: 0, width, height });
    this.names();
    this.marks(seconds);
    this.measure();
  }

  private spot({ x, y }: Point): Point {
    return { x: (x / M - this.x) / this.metres + this.width / 2, y: (y / M - this.y) / this.metres + this.height / 2 };
  }

  /** Names of places, the greater ones first; those that would lie on another are left out. */
  private names(): void {
    const { pen, metres } = this;
    const taken: [number, number, number, number][] = [];
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    for (const [name, rank, x, y] of this.host.labels) {
      if ((rank === 1 && metres < 12) || (rank === 3 && metres > 26) || (rank === 4 && metres > 9) || (rank > 1 && metres < 0.8)) continue;
      const at = this.spot({ x, y });
      if (at.x < -100 || at.y < -30 || at.x > this.width + 100 || at.y > this.height + 30) continue;
      const size = [0, 25, 17, 14, 12][rank];
      pen.font = `${rank === 1 ? 'bold' : rank === 4 ? 'italic' : '600'} ${size}px Georgia, 'Times New Roman', serif`;
      const half = pen.measureText(name).width / 2 + 6;
      const box: [number, number, number, number] = [at.x - half, at.y - size * 0.7, at.x + half, at.y + size * 0.7];
      if (taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
      taken.push(box);
      pen.strokeStyle = '#fbf6eadd';
      pen.lineWidth = 4;
      pen.strokeText(name, at.x, at.y);
      pen.fillStyle = rank === 4 ? '#6d5846' : '#33271d';
      pen.fillText(name, at.x, at.y);
    }
  }

  private marks(seconds: number): void {
    const { pen, host } = this;
    const { world } = host;
    const dot = (at: Point, radius: number, fill: string): void => {
      pen.beginPath();
      pen.arc(at.x, at.y, radius, 0, 7);
      pen.fillStyle = fill;
      pen.fill();
      pen.strokeStyle = '#fff';
      pen.lineWidth = 1.5;
      pen.stroke();
    };
    if (this.purpose === 'look') {
      if (this.metres < 8) {
        for (const train of world.trains?.known ?? []) if (train.isAbove) dot(this.spot(train), 5, '#c4383f');
        for (const { bodies } of world.trams?.trams ?? []) dot(this.spot(bodies[0]), 4, '#e8b23a');
      }
      if (world.police && world.police.level > 0) {
        for (const { vehicle } of world.police.squad.units) dot(this.spot(vehicle.body), 5, seconds % 0.7 < 0.35 ? '#2f6fe0' : '#e0402f');
      }
    }
    const pin = (at: Point, fill: string): void => {
      pen.beginPath();
      pen.moveTo(at.x, at.y);
      pen.bezierCurveTo(at.x - 4, at.y - 12, at.x - 13, at.y - 16, at.x - 13, at.y - 25);
      pen.arc(at.x, at.y - 25, 13, Math.PI, 0);
      pen.bezierCurveTo(at.x + 13, at.y - 16, at.x + 4, at.y - 12, at.x, at.y);
      pen.fillStyle = fill;
      pen.fill();
      pen.strokeStyle = '#3b2f24';
      pen.lineWidth = 2;
      pen.stroke();
      pen.beginPath();
      pen.arc(at.x, at.y - 25, 4.5, 0, 7);
      pen.fillStyle = '#fbf6ea';
      pen.fill();
    };
    const { body } = world.player;
    const me = this.spot(body);
    pen.save();
    pen.translate(me.x, me.y);
    const pulse = (seconds % 1.8) / 1.8;
    pen.beginPath();
    pen.arc(0, 0, 14 + pulse * 22, 0, 7);
    pen.fillStyle = `rgba(200, 49, 58, ${0.32 * (1 - pulse)})`;
    pen.fill();
    pen.rotate(body.angle);
    pen.beginPath();
    pen.moveTo(16, 0);
    pen.lineTo(-11, 10);
    pen.lineTo(-6, 0);
    pen.lineTo(-11, -10);
    pen.closePath();
    pen.lineJoin = 'round';
    pen.strokeStyle = '#fff';
    pen.lineWidth = 5;
    pen.stroke();
    pen.fillStyle = '#c8313a';
    pen.fill();
    pen.restore();
    const marker = host.marker();
    if (marker) pin(this.spot(marker), '#ffd23e');
    if (this.picked) pin(this.spot(this.picked), '#c8313a');
  }

  private measure(): void {
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    const length = steps.findLast((step) => step / this.metres < 150) ?? 10;
    const width = `${Math.round(length / this.metres)}px`;
    if (this.bar.style.width === width) return;
    this.bar.style.width = width;
    this.bar.innerHTML = `<b>${distance(length)}</b>`;
  }
}
