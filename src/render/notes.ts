import { Container, Graphics } from 'pixi.js';
import { distance } from '../chart/distance.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import type { Point } from '../physics/polygon.ts';
import { PixelText } from './pixel-text.ts';
import type { SpriteLibrary } from './sprites.ts';
import { HUD_HEIGHT } from './hud.ts';
import { hasTouch, insetsOf, type Box, type View } from './view.ts';

const SHOWN_SECONDS = 2.2;

/** Short messages, whether the driver is invincible, and the arrow that points to the marker from the map. Top middle. */
export class Notes {
  readonly root = new Container();
  /** The arrow with the distance below it. */
  readonly pointer = { root: new Container(), box: { left: 0, top: 0, right: 0, bottom: 0 } as Box };
  private readonly message: PixelText;
  private readonly god: PixelText;
  private readonly arrow = new Graphics();
  private readonly far: PixelText;
  private readonly travelling: PixelText;
  private left = 0;

  constructor(sprites: SpriteLibrary) {
    this.message = new PixelText(sprites, { size: 2, align: 'centre', colour: '#ffd23e' });
    this.god = new PixelText(sprites, { align: 'right', colour: '#9be38a' }).set('god mode');
    this.far = new PixelText(sprites, { align: 'centre', colour: '#ffd23e' });
    this.travelling = new PixelText(sprites, { size: 2, align: 'centre' }).set('on the way');
    this.arrow.poly([9, 0, -6, 7, -2, 0, -6, -7]).fill('#ffd23e').stroke({ color: '#15151b', width: 1.5 });
    this.pointer.root.addChild(this.arrow, this.far);
    this.root.addChild(this.message, this.god, this.pointer.root, this.travelling);
  }

  place(view: View): void {
    const { top, right, bottom } = insetsOf(view);
    const middle = Math.round(view.width / 2);
    this.arrow.position.set(middle, top + 16);
    this.far.position.set(middle, top + 28);
    Object.assign(this.pointer.box, { left: middle - 14, top: top + 6, right: middle + 14, bottom: top + 36 });
    this.message.position.set(middle, Math.round(view.height * 0.3));
    this.travelling.position.set(middle, Math.round(view.height * 0.42));
    // Above the speed, or below speed and stars where those are at the top.
    this.god.position.set(view.width - 8 - right, hasTouch() ? top + HUD_HEIGHT + 48 : view.height - 72 - bottom);
  }

  say(text: string): void {
    this.message.set(text);
    this.left = SHOWN_SECONDS;
  }

  /** The arrow points at `aim`, `left` is the way that is left in px. */
  update(player: Body, aim: Point | null, left: number, god: boolean, travelling: boolean, dt: number): void {
    this.left = Math.max(this.left - dt, 0);
    this.message.visible = this.left > 0;
    this.message.alpha = Math.min(this.left / 0.5, 1);
    this.god.visible = god;
    this.travelling.visible = travelling;
    this.arrow.visible = this.far.visible = aim !== null;
    if (!aim) return;
    const [dx, dy] = [aim.x - player.x, aim.y - player.y];
    this.arrow.rotation = Math.atan2(dy, dx);
    this.far.set(distance(left / M));
  }
}
