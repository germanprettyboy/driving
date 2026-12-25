import { Container, Graphics, Sprite } from 'pixi.js';
import type { Police } from '../ai/police.ts';
import { MOST_STARS } from '../ai/wanted.ts';
import { PixelText } from './pixel-text.ts';
import type { SpriteLibrary } from './sprites.ts';
import { HUD_HEIGHT } from './hud.ts';
import { hasTouch, insetsOf, type Box, type View } from './view.ts';

const EDGE = 8;
const SPACING = 15;
const REACHED = '#ffd23e';
const FRESH = '#ffffff';
const GREY = '#565a66';
/** A new star flashes for so many seconds. */
const FLASH_SECONDS = 1.2;
/** Blinks per second while nobody sees the player. */
const BLINKS = 1.6;
/** The bar below fills while the police have the player surrounded. */
const BAR = { width: MOST_STARS * SPACING - 3, height: 3 };

/** Wanted level in the upper right corner: five stars, the ones not reached are grey. Only there during a pursuit. */
export class Stars {
  readonly root = new Container();
  readonly box: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  private readonly stars: Sprite[];
  private readonly trap = new Container();
  private readonly bar = new Graphics();
  private level = 0;
  private sinceNew = Infinity;
  private clock = 0;

  constructor(sprites: SpriteLibrary) {
    this.stars = Array.from({ length: MOST_STARS }, () => new Sprite(sprites.get('ui/star')));
    const note = new PixelText(sprites, { align: 'right', colour: '#9dbcff' }).set('surrounded');
    note.position.set(BAR.width, 6);
    this.trap.addChild(this.bar, note);
    this.trap.visible = false;
    this.root.addChild(...this.stars, this.trap);
    this.root.visible = false;
  }

  place(view: View): void {
    const insets = insetsOf(view);
    // Below the speed, if that is up here as well.
    const [right, top] = [view.width - EDGE - insets.right, EDGE + insets.top + (hasTouch() ? HUD_HEIGHT + EDGE : 0)];
    Object.assign(this.box, { left: right - BAR.width, top, right, bottom: top + 28 });
    this.trap.position.set(right - BAR.width, top + 15);
    this.stars.forEach((star, i) => star.position.set(right - 12 - (MOST_STARS - 1 - i) * SPACING, top));
  }

  update(police: Police | null, dt: number): void {
    const level = police?.level ?? 0;
    this.clock += dt;
    this.sinceNew = level > this.level ? 0 : this.sinceNew + dt;
    this.level = level;
    this.root.visible = level > 0;
    if (level === 0) return;
    const grip = police?.grip ?? 0;
    this.trap.visible = grip > 0.04;
    if (this.trap.visible) {
      this.bar.clear().rect(0, 0, BAR.width, BAR.height).fill({ color: '#0d0e14', alpha: 0.6 });
      this.bar.rect(0, 0, Math.round(BAR.width * grip), BAR.height).fill(grip > 0.7 ? '#ff4a3a' : '#5f9dff');
    }
    const hidden = police?.inSight === false && this.sinceNew > FLASH_SECONDS;
    this.stars.forEach((star, i) => {
      const reached = i < level;
      star.tint = !reached ? GREY : i === level - 1 && this.sinceNew < FLASH_SECONDS && (this.sinceNew * 8) % 1 < 0.5 ? FRESH : REACHED;
      // Out of sight the last star is about to go out.
      star.alpha = !reached ? 0.55 : hidden && i === level - 1 && (this.clock * BLINKS) % 1 > 0.5 ? 0.25 : 1;
    });
  }
}
