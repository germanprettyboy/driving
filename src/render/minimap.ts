import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { piecesIn, scaleFor, spanOf } from '../chart/atlas.ts';
import type { Guide } from '../chart/guide.ts';
import type { PieceSource } from '../chart/pieces.ts';
import { drawWay } from '../chart/way.ts';
import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';
import type { World } from '../sim/world.ts';
import { insetsOf, type Box, type View } from './view.ts';

const EDGE = 8;
const WIDTH = 104;
const HEIGHT = 78;
/** Metres per pixel of the HUD, standing and at top speed. */
const NEAR = 3.1;
const FAR = 9.5;
/** At this speed, in m/s, the map shows most. */
const FAST = 60;
/** Only the coarse pieces, which need no pack to be read while driving. */
const FINEST = 2;
const PAPER = '#efe8d8';
const INK = '#15151b';

/** A folded piece of the map in the upper left corner. North is up, as in the picture of the game; it shows more at speed. */
export class Minimap {
  readonly root = new Container();
  readonly box: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  private readonly canvas = document.createElement('canvas');
  private readonly pen: CanvasRenderingContext2D;
  private readonly picture: Sprite;
  private readonly source: PieceSource;
  private readonly guide: Guide | null;
  private metres = NEAR;
  /** How far the middle of the map runs ahead of the car, in metres. */
  private readonly ahead = { x: 0, y: 0 };
  /** Pixels of the canvas per pixel of the HUD. */
  private sharpness = 1;

  constructor(source: PieceSource, guide: Guide | null) {
    this.source = source;
    this.guide = guide;
    this.pen = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.picture = new Sprite(Texture.from(this.canvas));
    const frame = new Graphics();
    frame.rect(-3, -3, WIDTH + 6, HEIGHT + 6).fill({ color: INK, alpha: 0.85 });
    frame.rect(-2, -2, WIDTH + 4, HEIGHT + 4).fill(PAPER);
    // The corner is dog-eared.
    frame.poly([WIDTH + 3, HEIGHT - 5, WIDTH + 3, HEIGHT + 3, WIDTH - 5, HEIGHT + 3]).fill(INK);
    const ear = new Graphics().poly([WIDTH + 2, HEIGHT - 5, WIDTH - 5, HEIGHT + 2, WIDTH - 5, HEIGHT - 5]).fill('#cfc3a8');
    this.root.addChild(frame, this.picture, ear);
  }

  place(view: View): void {
    const insets = insetsOf(view);
    const [left, top] = [EDGE + 3 + insets.left, EDGE + 3 + insets.top + insets.row];
    this.root.position.set(left, top);
    Object.assign(this.box, { left, top, right: left + WIDTH, bottom: top + HEIGHT });
    if (this.sharpness === view.scale) return;
    this.sharpness = view.scale;
    this.canvas.width = WIDTH * view.scale;
    this.canvas.height = HEIGHT * view.scale;
    this.picture.texture.source.resize(this.canvas.width, this.canvas.height);
    this.picture.setSize(WIDTH, HEIGHT);
  }

  /** `dark` is 1 at night, when the paper gets no light. */
  update(world: World, marker: Point | null, dark: number, seconds: number, dt: number): void {
    const { body } = world.player;
    const [vx, vy] = [body.vx / M, body.vy / M];
    const speed = Math.hypot(vx, vy);
    const share = 1 - Math.exp(-dt * 0.9);
    this.metres += (NEAR + (FAR - NEAR) * Math.min(speed / FAST, 1) - this.metres) * share;
    // The way ahead gets more room than the way behind.
    const lead = (HEIGHT * 0.24 * this.metres) / Math.max(speed, 14);
    this.ahead.x += (vx * lead - this.ahead.x) * share;
    this.ahead.y += (vy * lead - this.ahead.y) * share;
    const shade = Math.round(255 - 95 * dark);
    this.picture.tint = (shade << 16) | (shade << 8) | Math.min(shade + 26, 255);
    this.draw(world, marker, body.x / M + this.ahead.x, body.y / M + this.ahead.y, seconds);
    this.picture.texture.source.update();
  }

  private draw(world: World, marker: Point | null, x: number, y: number, seconds: number): void {
    const { pen, metres, sharpness, source } = this;
    const [halfWidth, halfHeight] = [(WIDTH / 2) * metres, (HEIGHT / 2) * metres];
    const [minX, minY, maxX, maxY] = [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight];
    const scale = Math.max(scaleFor(metres / sharpness), FINEST);
    // A little more than is seen, so that the next piece is there in time.
    const margin = 60 * metres;
    source.want(piecesIn(scale, minX - margin, minY - margin, maxX + margin, maxY + margin, source.width, source.height));
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.fillStyle = '#d8cfbc';
    pen.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const zoom = sharpness / metres;
    pen.setTransform(zoom, 0, 0, zoom, -minX * zoom, -minY * zoom);
    for (const { piece, picture } of source.ready()) {
      if (piece.scale > 0 && piece.scale < scale) continue;
      const span = spanOf(piece.scale);
      const [left, top, width, height] = piece.scale === 0 ? [0, 0, source.width, source.height] : [piece.column * span, piece.row * span, span, span];
      if (left + width > minX && left < maxX && top + height > minY && top < maxY) pen.drawImage(picture, left, top, width + 0.6 / zoom, height + 0.6 / zoom);
    }
    pen.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    const spot = (at: Point): Point => ({ x: (at.x / M - minX) / metres, y: (at.y / M - minY) / metres });
    const route = this.guide?.route;
    if (route) drawWay(pen, route, spot, 2.6, { x: 0, y: 0, width: WIDTH, height: HEIGHT });
    const dot = ({ x, y }: Point, radius: number, fill: string): void => {
      if (x < -4 || y < -4 || x > WIDTH + 4 || y > HEIGHT + 4) return;
      pen.beginPath();
      pen.arc(x, y, radius, 0, 7);
      pen.fillStyle = fill;
      pen.fill();
      pen.strokeStyle = INK;
      pen.lineWidth = 0.6;
      pen.stroke();
    };
    for (const train of world.trains?.known ?? []) if (train.isAbove) dot(spot(train), 2, '#c4383f');
    for (const { bodies } of world.trams?.trams ?? []) dot(spot(bodies[0]), 1.6, '#e8b23a');
    const { police } = world;
    if (police && police.level > 0) for (const { vehicle } of police.squad.units) dot(spot(vehicle.body), 2.2, (seconds + vehicle.body.x) % 0.7 < 0.35 ? '#2f6fe0' : '#e0402f');
    if (marker) {
      const at = spot(marker);
      // A marker beyond the edge waits there.
      dot({ x: clamp(at.x, 4, WIDTH - 4), y: clamp(at.y, 4, HEIGHT - 4) }, 3.2, '#ffd23e');
    }
    const { body } = world.player;
    const me = spot(body);
    pen.translate(me.x, me.y);
    pen.rotate(body.angle);
    pen.beginPath();
    pen.moveTo(5.6, 0);
    pen.lineTo(-4, 3.8);
    pen.lineTo(-2.2, 0);
    pen.lineTo(-4, -3.8);
    pen.closePath();
    pen.lineJoin = 'round';
    pen.strokeStyle = '#fff';
    pen.lineWidth = 2.2;
    pen.stroke();
    pen.fillStyle = '#c8313a';
    pen.fill();
  }
}
