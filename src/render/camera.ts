import { clamp, easeShare, lerp, smoothstep } from '../core/math.ts';
import { NOTHING_COVERED, type Covered, type View } from './view.ts';

export const MAX_ZOOM = 1.5;

/** How far the camera looks ahead, as share of the view: in town, and from about 110 km/h on, when the car drives close to the border. */
const TOWN_LOOK = 0.18;
const FAST_LOOK = 0.41;
/** 90, 75 and 112 km/h in px/s. */
const TOWN_FULL = 500;
const FAST_START = 415;
const FAST_FULL = 620;
/** The middle of the car stays at least this far inside the picture, in world px. */
const BORDER = 72;
/** 50 and 230 km/h in px/s. */
const ZOOM_START = 280;
const ZOOM_FULL = 1280;
/** The camera is thrown against each acceleration by this many px for each px/s², up to a limit. */
const THROW = 0.17;
const THROW_LIMIT = 80;
/** Seconds of movement that smear the ground, from walking pace to `BLUR_FULL` px/s. */
const SHUTTER = 0.013;
const BLUR_START = 200;
const BLUR_FULL = 800;
const LONGEST_BLUR = 22;

export interface Focus {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Acceleration in px/s². */
  ax: number;
  ay: number;
  /** How much the ground shakes, 0 to 1. */
  rough: number;
}

/** Follows the player, looks ahead and zooms out at speed. North always stays up. */
export class Camera {
  x = 0;
  y = 0;
  /** World pixels per art pixel: 1 is normal, larger shows more. */
  zoom = 1;
  /** Path of the ground while the shutter is open, in world px. */
  blurX = 0;
  blurY = 0;
  /** Blur, throw and trembling can be switched off. */
  lively = true;
  /** How much of the picture controls for fingers cover on every side, in art px. The car stays in the middle of the rest and never gets behind them. */
  covered: Covered = NOTHING_COVERED;
  private lookX = 0;
  private lookY = 0;
  private throwX = 0;
  private throwY = 0;
  private tremor = 0;
  private time = 0;

  jumpTo(focus: { x: number; y: number }): void {
    this.x = focus.x;
    this.y = focus.y;
    this.lookX = this.lookY = this.throwX = this.throwY = this.blurX = this.blurY = this.tremor = 0;
    this.zoom = 1;
  }

  /** Shakes the picture; 1 is a heavy crash. */
  shake(amount: number): void {
    this.tremor = Math.min(Math.max(this.tremor, amount), 1);
  }

  update(focus: Focus, view: View, mapWidth: number, mapHeight: number, dt: number): void {
    this.time += dt;
    const speed = Math.hypot(focus.vx, focus.vy);
    const target = lerp(1, MAX_ZOOM, smoothstep(ZOOM_START, ZOOM_FULL, speed));
    // Zoom out slowly, come back even slower, so that corners do not pump the picture.
    this.zoom = lerp(this.zoom, target, easeShare(target > this.zoom ? 1.6 : 0.9, dt));
    if (Math.abs(this.zoom - 1) < 0.004 && target === 1) this.zoom = 1;

    const halfWidth = (view.width * this.zoom) / 2;
    const halfHeight = (view.height * this.zoom) / 2;
    const look = TOWN_LOOK * smoothstep(0, TOWN_FULL, speed) + (FAST_LOOK - TOWN_LOOK) * smoothstep(FAST_START, FAST_FULL, speed);
    const share = easeShare(2.6, dt);
    // As shares of the view, so that zooming alone never moves the car within the picture.
    this.lookX = lerp(this.lookX, (focus.vx / Math.max(speed, 1)) * look, share);
    this.lookY = lerp(this.lookY, (focus.vy / Math.max(speed, 1)) * look, share);

    // Pulling away, the car shoots forward in the picture before the camera catches up; braking throws the view ahead.
    const strength = this.lively ? THROW : 0;
    const pull = Math.hypot(focus.ax, focus.ay) * strength;
    const kept = pull > THROW_LIMIT ? THROW_LIMIT / pull : 1;
    const follow = easeShare(9, dt);
    this.throwX = lerp(this.throwX, -focus.ax * strength * kept, follow);
    this.throwY = lerp(this.throwY, -focus.ay * strength * kept, follow);

    const { left, top, right, bottom } = this.covered;
    const [freeX, freeY] = [(view.width - left - right) * this.zoom, (view.height - top - bottom) * this.zoom];
    const [roomX, roomY] = [Math.max(freeX / 2 - BORDER, 0), Math.max(freeY / 2 - BORDER, 0)];
    this.x = keepInside(focus.x + ((right - left) / 2) * this.zoom + clamp(this.lookX * freeX + this.throwX, -roomX, roomX), halfWidth, mapWidth);
    this.y = keepInside(focus.y + ((bottom - top) / 2) * this.zoom + clamp(this.lookY * freeY + this.throwY, -roomY, roomY), halfHeight, mapHeight);

    if (this.lively) {
      const tremble = Math.min((speed / 1400) ** 2 * 1.1 + focus.rough * Math.min(speed / 350, 1) * 1.6, 2.2);
      this.x += Math.sin(this.time * 97) * Math.sin(this.time * 41) * tremble;
      this.y += Math.cos(this.time * 89) * Math.sin(this.time * 53) * tremble;
    }
    const shutter = this.lively ? SHUTTER * smoothstep(BLUR_START, BLUR_FULL, speed) : 0;
    const longest = Math.min(shutter, LONGEST_BLUR / Math.max(speed, 1));
    this.blurX = focus.vx * longest;
    this.blurY = focus.vy * longest;

    if (this.tremor > 0) {
      const reach = this.tremor ** 1.5 * 17;
      this.x += Math.round(Math.sin(this.time * 71) * reach);
      this.y += Math.round(Math.cos(this.time * 83) * reach);
      this.tremor = Math.max(0, this.tremor - dt * 2.6);
    }
  }
}

function keepInside(value: number, half: number, size: number): number {
  return size <= half * 2 ? size / 2 : clamp(value, half, size - half);
}
