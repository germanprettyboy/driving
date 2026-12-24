import { Container, Sprite } from 'pixi.js';
import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import { PixelText } from './pixel-text.ts';
import type { SpriteLibrary } from './sprites.ts';
import { hasTouch, insetsOf, type Box, type View } from './view.ts';

const EDGE = 8;
/** The rev counter is a flight of steps that rises to the right. */
const STEPS = 16;
const STEP_WIDTH = 4;
const FIRST_RED = 14;
const FIRST_YELLOW = 10;
const OFF = '#3b3e4c';
/** From the name down to the speed. */
export const HUD_HEIGHT = 52;

/** Speed, gear, revs and vehicle name in the lower right corner, or in the upper one if thumbs lie on the lower. */
export class Hud {
  readonly root = new Container();
  readonly box: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  private readonly speed: PixelText;
  private readonly unit: PixelText;
  private readonly name: PixelText;
  private readonly gear: PixelText;
  private readonly steps: Sprite[];
  private readonly notice: PixelText;
  private shown = 0;

  constructor(sprites: SpriteLibrary) {
    this.speed = new PixelText(sprites, { size: 3, align: 'right' });
    this.unit = new PixelText(sprites, { colour: '#ffd23e' }).set('km/h');
    this.name = new PixelText(sprites, { align: 'right', colour: '#d5d6db' });
    this.gear = new PixelText(sprites, { size: 2, align: 'right', colour: '#ffd23e' });
    this.steps = Array.from({ length: STEPS }, () => new Sprite(sprites.get('effects/dot')));
    this.notice = new PixelText(sprites, { align: 'centre', colour: '#ff6a55' });
    this.notice.visible = false;
    this.root.addChild(this.notice, this.speed, this.unit, this.name, this.gear, ...this.steps);
  }

  place(view: View): void {
    const insets = insetsOf(view);
    const right = view.width - EDGE - insets.right;
    const bottom = hasTouch() ? EDGE + insets.top + HUD_HEIGHT : view.height - EDGE - insets.bottom;
    Object.assign(this.box, { left: right - STEPS * STEP_WIDTH, top: bottom - HUD_HEIGHT, right, bottom });
    this.notice.set(hasTouch() ? 'Engine dead - the menu has repairs' : 'Engine dead - R starts over, C takes another car');
    this.notice.position.set(Math.round(view.width / 2), Math.round(view.height * 0.2));
    this.unit.position.set(right - 24, bottom - 10);
    this.speed.position.set(right - 28, bottom - 23);
    this.gear.position.set(right, bottom - 26);
    this.steps.forEach((step, i) => {
      const height = 3 + Math.floor(i / 2);
      step.setSize(STEP_WIDTH - 1, height);
      step.position.set(right - (STEPS - i) * STEP_WIDTH + 1, bottom - 29 - height);
    });
    this.name.position.set(right, bottom - HUD_HEIGHT);
  }

  update(vehicle: Vehicle): void {
    const { spec, body, gear, revs } = vehicle;
    this.notice.visible = vehicle.damage.wear.power === 0;
    const speed = (Math.hypot(body.vx, body.vy) / PIXELS_PER_METRE) * 3.6;
    // A little inertia keeps the last digit from flickering.
    if (Math.abs(speed - this.shown) > 0.7) this.shown = speed;
    this.speed.set(String(Math.round(speed < 1 ? 0 : this.shown)));
    this.gear.set(gear < 0 ? 'R' : spec.gears === 1 ? 'D' : String(gear + 1));
    this.name.set(spec.name);
    const lit = Math.round(clamp(revs, 0, 1) * STEPS);
    this.steps.forEach((step, i) => {
      step.tint = i >= lit ? OFF : i >= FIRST_RED ? '#ff4b3a' : i >= FIRST_YELLOW ? '#ffd23e' : '#ffffff';
    });
  }
}
