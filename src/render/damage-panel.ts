import { Container, Sprite, Texture } from 'pixi.js';
import { clamp } from '../core/math.ts';
import { isIntact } from '../physics/damage.ts';
import type { Vehicle } from '../physics/vehicle.ts';
import type { SimEvent } from '../sim/world.ts';
import { pixelTexture } from './pixel-texture.ts';
import type { SpriteLibrary } from './sprites.ts';
import { insetsOf, type Box, type View } from './view.ts';
import { drawPlan, freshlyHit, PLAN_LENGTH } from './wreck-art.ts';

/** Seconds that the plan stays after the last impact, the last of them fading. */
export const SHOWN_SECONDS = 30;
const FADE_SECONDS = 1.5;
const FLASH_SECONDS = 0.9;
const FLASHES_PER_SECOND = 9;
/** Impacts weaker than this share of a full crash do not call the plan. */
const NOTICED = 0.1;
/** HUD pixels per world pixel. */
const SCALE = 0.8;
const EDGE = 10;

/** Plan of the player's car in the lower left corner, called up by impacts. */
export class DamagePanel {
  readonly root = new Container();
  readonly box: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  /** Seconds until the plan is gone. */
  left = 0;
  private readonly sprites: SpriteLibrary;
  private readonly picture = new Sprite();
  private vehicle: Vehicle | null = null;
  private version = -1;
  private depths: ArrayLike<number> = [];
  private hit = new Set<number>();
  private flashing = 0;
  private lit = false;

  constructor(sprites: SpriteLibrary) {
    this.sprites = sprites;
    this.picture.anchor.set(0, 1);
    this.root.addChild(this.picture);
    this.root.visible = false;
  }

  place(view: View): void {
    const { left, bottom, corner } = insetsOf(view);
    const [x, y] = [EDGE + left, view.height - EDGE - bottom - corner];
    this.root.position.set(x, y);
    Object.assign(this.box, { left: x, top: y - PLAN_LENGTH * SCALE, right: x + PLAN_LENGTH * SCALE * 0.5, bottom: y });
  }

  hide(): void {
    this.left = 0;
    this.root.visible = false;
  }

  update(vehicle: Vehicle, events: readonly SimEvent[], dt: number): void {
    const { damage } = vehicle;
    if (vehicle !== this.vehicle) {
      Object.assign(this, { vehicle, version: damage.version, depths: damage.depths.slice() });
      this.hide();
    }
    if (damage.version !== this.version && isIntact(damage) && !damage.flats.includes(1)) {
      Object.assign(this, { version: damage.version, depths: damage.depths.slice() });
      this.hide();
    }
    const bent = damage.version !== this.version;
    this.left = Math.max(this.left - dt, 0);
    this.flashing = Math.max(this.flashing - dt, 0);
    if (bent || events.some((event) => event.type === 'crash' && event.involvesPlayer && event.force > NOTICED)) this.left = SHOWN_SECONDS;
    if (bent) {
      const hit = freshlyHit(damage, this.depths);
      if (this.flashing === 0) this.hit = hit;
      else for (const part of hit) this.hit.add(part);
      this.flashing = FLASH_SECONDS;
      Object.assign(this, { version: damage.version, depths: damage.depths.slice() });
    }
    const lit = this.flashing > 0 && Math.floor(this.flashing * FLASHES_PER_SECOND) % 2 === 0;
    if (this.left === 0) this.root.visible = false;
    else if (bent || lit !== this.lit || !this.root.visible) this.redraw(vehicle, lit);
    this.lit = lit;
    this.picture.alpha = clamp(this.left / FADE_SECONDS, 0, 1);
  }

  private redraw({ spec, damage }: Vehicle, lit: boolean): void {
    const old = this.picture.texture;
    const scale = SCALE * Math.min(1, PLAN_LENGTH / spec.length);
    this.picture.texture = pixelTexture(drawPlan(this.sprites.carPixels(spec.sprite), damage, scale, lit ? this.hit : undefined));
    if (old !== Texture.EMPTY) old.destroy(true);
    this.root.visible = true;
  }
}
