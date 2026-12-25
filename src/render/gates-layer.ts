import { Container, Sprite, Texture } from 'pixi.js';
import type { Crossing, Gate, Gates } from '../city/gates.ts';
import type { Light } from '../city/signals.ts';
import type { LitSigns } from './lights-layer.ts';
import { pixelTexture } from './pixel-texture.ts';

/** The arm: px across, px of a stripe, and how far the counterweight reaches back behind the post. */
const THICK = 5;
const STRIPE = 12;
const BACK = 15;
/** Radians from lying to standing upright. */
const UPRIGHT = 1.5;
/** Shadows fall to the lower right, shorter than things are high. So many px high is the arm when it is down. */
const SHADE = { x: 0.7, y: 1, length: 0.3, low: 9 };
/** The sign with its lamps lies on its back like the traffic lights: a cross, and below it red above amber. */
const WIDTH = 25;
const HEIGHT = 47;
const LAMPS: Readonly<Record<'red' | 'yellow', readonly [y: number, off: number, on: number]>> = { red: [31, 0x4a1512, 0xff3b2e], yellow: [40, 0x4a3a10, 0xffc02a] };
/** Px from the post to its sign, away from the street. */
const ASIDE = 9;

type State = 'off' | 'yellow' | 'red';

function picture(width: number, height: number, draw: (put: (x: number, y: number, colour: number) => void) => void): Texture {
  const rgba = new Uint8ClampedArray(width * height * 4);
  draw((x, y, colour) => {
    if (x >= 0 && y >= 0 && x < width && y < height) rgba.set([colour >> 16, (colour >> 8) & 255, colour & 255, 255], (Math.round(y) * width + Math.round(x)) * 4);
  });
  return pixelTexture({ width, height, rgba });
}

/** Red and white from the tip on, lit from above. */
function drawArm(length: number): Texture {
  return picture(BACK + length, THICK, (put) => {
    for (let x = 0; x < BACK + length; x++) {
      const isRed = Math.floor((BACK + length - 1 - x) / STRIPE) % 2 === 0;
      const tones = x < BACK ? [0x7d848a, 0x646b71, 0x565c62, 0x4a5056, 0x33383d] : isRed ? [0xe2564a, 0xd5382d, 0xc92f25, 0xb7281f, 0x8c1c16] : [0xffffff, 0xf4f4f0, 0xeaeae6, 0xd9d9d5, 0xa9aaa8];
      for (let y = 0; y < THICK; y++) put(x, y, tones[y]);
    }
  });
}

function drawBox(): Texture {
  return picture(14, 14, (put) => {
    for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) {
      if ((x === 0 || x === 13) && (y === 0 || y === 13)) continue;
      put(x, y, x === 0 || y === 0 ? 0xdfe2e2 : x === 13 || y === 13 ? 0x5a6064 : x > 3 && x < 10 && y > 3 && y < 10 ? 0x8b9296 : 0xb9bfc1);
    }
  });
}

function drawSign(state: State): Texture {
  return picture(WIDTH, HEIGHT, (put) => {
    // The cross, white with red ends.
    const middle = 12;
    for (let t = -12; t <= 12; t += 0.25) {
      for (const way of [-1, 1]) {
        for (let w = -2; w <= 2; w++) {
          const [x, y] = [middle + t + w * 0.7, middle + way * t - way * w * 0.7];
          put(x, y, Math.abs(w) === 2 ? 0x8f9496 : Math.abs(t) > 6.5 ? 0xd0342a : 0xf2f2ee);
        }
      }
    }
    for (let y = 25; y < HEIGHT; y++) {
      for (let x = 6; x <= 18; x++) put(x, y, x === 6 || y === 25 ? 0x4b4f57 : x === 18 || y === HEIGHT - 1 ? 0x121317 : 0x24262c);
    }
    for (const [name, [at, off, on]] of Object.entries(LAMPS)) {
      const isLit = name === state;
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
        const away = x * x + y * y;
        if (away <= 14) put(middle + x, at + y, isLit ? (away < 4 ? 0xffffff : on) : off);
      }
    }
  });
}

interface View {
  gate: Gate;
  arm: Sprite | null;
  line: Sprite | null;
  box: Sprite;
  sign: Sprite | null;
  parts: Sprite[];
}

/** Gates and lights of the level crossings around the player. */
export class GatesLayer implements LitSigns {
  readonly root = new Container();
  private readonly gates: Gates;
  private readonly arms = new Map<number, Texture>();
  private readonly box = drawBox();
  private readonly signs: Record<State, Texture> = { off: drawSign('off'), yellow: drawSign('yellow'), red: drawSign('red') };
  private readonly views = new Map<Crossing, View[]>();

  constructor(parent: Container, gates: Gates) {
    this.gates = gates;
    parent.addChild(this.root);
  }

  update(inside: boolean, minX: number, minY: number, maxX: number, maxY: number): void {
    this.root.visible = !inside;
    const { near } = this.gates;
    for (const [crossing, views] of this.views) {
      if (near.includes(crossing)) continue;
      for (const { parts } of views) for (const part of parts) part.destroy();
      this.views.delete(crossing);
    }
    for (const crossing of near) {
      if (crossing.x < minX - 700 || crossing.x > maxX + 700 || crossing.y < minY - 700 || crossing.y > maxY + 700) continue;
      let views = this.views.get(crossing);
      if (!views) this.views.set(crossing, views = crossing.gates.map((gate) => this.build(crossing, gate)));
      const { alarm } = crossing;
      for (const { gate, arm, line, sign } of views) {
        if (sign) sign.texture = this.signs[alarm === null ? 'off' : alarm < 3 ? 'yellow' : 'red'];
        if (!arm || !line) continue;
        const up = (1 - gate.down) * UPRIGHT;
        const [flat, high] = [Math.cos(up), Math.sin(up)];
        arm.rotation = gate.angle + gate.bent;
        arm.scale.x = Math.max(flat, 0.07);
        const reach = gate.width - 3;
        const [dx, dy] = [Math.cos(arm.rotation) * reach * flat + SHADE.x * SHADE.length * reach * high, Math.sin(arm.rotation) * reach * flat + SHADE.y * SHADE.length * reach * high];
        line.rotation = Math.atan2(dy, dx);
        line.scale.x = Math.hypot(dx, dy) / line.texture.width;
      }
    }
  }

  /** Tells where which light shines, for its glow at night. */
  eachLit(visit: (x: number, y: number, light: Light) => void): void {
    if (!this.root.visible) return;
    for (const [{ alarm }, views] of this.views) {
      if (alarm === null) continue;
      for (const { sign } of views) if (sign) visit(sign.x, sign.y, alarm < 3 ? 'yellow' : 'red');
    }
  }

  private build(crossing: Crossing, gate: Gate): View {
    const { x, y, angle, width, kind } = gate;
    const parts: Sprite[] = [];
    const add = (texture: Texture, anchorX: number, anchorY: number, more: object = {}): Sprite => {
      const sprite = new Sprite({ texture, ...more });
      sprite.anchor.set(anchorX, anchorY);
      sprite.position.set(x, y);
      parts.push(sprite);
      this.root.addChild(sprite);
      return sprite;
    };
    let [arm, line, sign]: (Sprite | null)[] = [null, null, null];
    if (kind !== 'light') {
      line = add(Texture.WHITE, 0, 0.5, { tint: 0x000000, alpha: 0.3 });
      line.scale.y = (THICK - 1) / line.texture.height;
      line.position.set(x + SHADE.x * SHADE.low, y + SHADE.y * SHADE.low);
    }
    if (kind !== 'exit') {
      // It faces those who come: they drive towards the rails.
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      const inside = Math.sign((crossing.x - x) * -dy + (crossing.y - y) * dx) || 1;
      const turn = Math.atan2(dx * inside, -dy * inside) + Math.PI / 2;
      const at = { x: x - dx * ASIDE, y: y - dy * ASIDE };
      const shadow = add(this.signs.off, 0.5, 0.75, { tint: 0x000000, alpha: 0.3 });
      shadow.position.set(at.x + 4, at.y + 6);
      sign = add(this.signs.off, 0.5, 0.75);
      sign.position.set(at.x, at.y);
      shadow.rotation = sign.rotation = turn;
    }
    const box = add(this.box, 0.5, 0.5);
    if (kind !== 'light') {
      const length = Math.round((width - 3) / 4) * 4;
      let texture = this.arms.get(length);
      if (!texture) this.arms.set(length, texture = drawArm(length));
      arm = add(texture, BACK / (BACK + length), 0.5);
    } else box.visible = false;
    return { gate, arm, line, box, sign, parts };
  }
}
