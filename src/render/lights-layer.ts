import { Container, Sprite, type Texture } from 'pixi.js';
import type { Light } from '../city/signals.ts';
import type { CityWay, CityWays } from '../city/ways.ts';
import { pixelTexture } from './pixel-texture.ts';

/** Traffic lights lie on their backs like everything else that is seen from above: a dark box with three lamps, red furthest away. */
const WIDTH = 13;
const HEIGHT = 30;
const LAMPS: readonly [x: number, y: number, off: number, on: number][] = [[6, 6, 0x4a1512, 0xff3b2e], [6, 15, 0x4a3a10, 0xffc02a], [6, 24, 0x103f22, 0x3dff86]];
const LIT: Record<Light, readonly boolean[]> = { red: [true, false, false], amber: [true, true, false], green: [false, false, true], yellow: [false, true, false] };
/** Beside the kerb, in px. */
const BESIDE = 15;
const REFRESH = 20;

function paint(light: Light): Texture {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  const dot = (x: number, y: number, colour: number, alpha = 255): void => {
    if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
    rgba.set([colour >> 16, (colour >> 8) & 255, colour & 255, alpha], (y * WIDTH + x) * 4);
  };
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const corner = (x === 0 || x === WIDTH - 1) && (y === 0 || y === HEIGHT - 1);
      if (!corner) dot(x, y, x === 0 || y === 0 ? 0x4b4f57 : x === WIDTH - 1 || y === HEIGHT - 1 ? 0x121317 : 0x24262c);
    }
  }
  LAMPS.forEach(([cx, cy, off, on], i) => {
    const lit = LIT[light][i];
    for (let y = -4; y <= 4; y++) {
      for (let x = -4; x <= 4; x++) {
        const away = x * x + y * y;
        if (away <= 14) dot(cx + x, cy + y, lit ? (away < 4 ? 0xffffff : on) : off);
        else if (away <= 20) dot(cx + x, cy + y, 0x0d0e11);
      }
    }
  });
  return pixelTexture({ width: WIDTH, height: HEIGHT, rgba });
}

/** Whoever knows where signals shine in which colour. */
export interface LitSigns {
  eachLit(visit: (x: number, y: number, light: Light) => void): void;
}

interface Lamp {
  way: CityWay;
  end: 0 | 1;
  view: Sprite;
  shadow: Sprite;
  state: Light;
}

/** The lamps at the junctions around the player. They show what traffic obeys. */
export class LightsLayer implements LitSigns {
  readonly root = new Container();
  private readonly ways: CityWays;
  private readonly pictures: Record<Light, Texture> = { red: paint('red'), amber: paint('amber'), green: paint('green'), yellow: paint('yellow') };
  private lamps = new Map<string, Lamp>();
  private frame = 0;

  constructor(parent: Container, ways: CityWays) {
    this.ways = ways;
    parent.addChild(this.root);
  }

  update(inside: boolean, minX: number, minY: number, maxX: number, maxY: number): void {
    this.root.visible = !inside;
    if (this.frame++ % REFRESH === 0) this.collect(minX - 600, minY - 600, maxX + 600, maxY + 600);
    for (const lamp of this.lamps.values()) {
      const { view, shadow, way, end } = lamp;
      view.visible = shadow.visible = view.x > minX - 30 && view.x < maxX + 30 && view.y > minY - 30 && view.y < maxY + 30;
      if (!view.visible) continue;
      const state = this.ways.light(way, end) ?? 'red';
      if (state !== lamp.state) view.texture = this.pictures[lamp.state = state];
    }
  }

  /** Tells where which light shines, for its glow at night. */
  eachLit(visit: (x: number, y: number, light: Light) => void): void {
    if (!this.root.visible) return;
    for (const { view, state } of this.lamps.values()) {
      if (!view.visible) continue;
      const along = LAMPS[state === 'red' ? 0 : state === 'green' ? 2 : 1][1] - HEIGHT / 2;
      visit(view.x - Math.sin(view.rotation) * along, view.y + Math.cos(view.rotation) * along, state);
    }
  }

  private collect(minX: number, minY: number, maxX: number, maxY: number): void {
    const old = this.lamps;
    this.lamps = new Map();
    for (const way of new Set(this.ways.spots.map(({ road }) => road))) {
      if (way.edge.level < 0) continue;
      for (const end of [0, 1] as const) {
        if (this.ways.control(way, end) !== 'signals' || (end === 0 && way.oneway)) continue;
        const { path, section, edge } = way;
        const s = end === 1 ? path.length - edge.stop[1] : edge.stop[0];
        const direction = end === 1 ? 1 : -1;
        const sides = way.oneway && edge.lanes[0] > 1 ? [1, -1] : [1];
        for (const side of sides) {
          const { x, y } = path.beside(s, edge.off + direction * side * (section.half + BESIDE));
          if (x < minX || y < minY || x > maxX || y > maxY) continue;
          const key = `${way.id} ${end} ${side}`;
          const known = old.get(key);
          if (known) {
            this.lamps.set(key, known);
            old.delete(key);
            continue;
          }
          const { dx, dy } = path.at(s);
          const view = new Sprite({ texture: this.pictures.red, anchor: 0.5 });
          const shadow = new Sprite({ texture: this.pictures.red, anchor: 0.5, tint: 0x000000, alpha: 0.32 });
          view.position.set(x, y);
          shadow.position.set(x + 4, y + 6);
          view.rotation = shadow.rotation = Math.atan2(dy * direction, dx * direction) + Math.PI / 2;
          this.root.addChild(shadow, view);
          this.lamps.set(key, { way, end, view, shadow, state: 'red' });
        }
      }
    }
    for (const { view, shadow } of old.values()) {
      view.destroy();
      shadow.destroy();
    }
  }
}
