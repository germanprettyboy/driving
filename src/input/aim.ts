import { angleDelta, clamp } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import type { Body } from '../physics/body.ts';

/**
 * The wheels are turned all the way once the car points so far away from where it should go, in radians. At speed that is less, because the same turn of the
 * wheels takes the car round more slowly: it is `REACH` divided by the speed in m/s.
 */
const [SLOW, FAST, REACH] = [0.5, 0.08, 2];
/** So many seconds of turning are seen ahead, so that the car does not swing past its way. */
const FORESIGHT = 0.2;
/** Beyond this angle the way lies behind the car, which then goes on turning to the side it has begun with. */
const BEHIND = 2.5;

/** Where the wheels go, -1 to 1, when a stick points to `aim` on the screen. In reverse the tail goes there. */
export function steerTowards(aim: number, { angle, spin, vx, vy }: Pick<Body, 'angle' | 'spin' | 'vx' | 'vy'>, backwards: boolean): number {
  let off = angleDelta(backwards ? angle + Math.PI : angle, aim);
  if (Math.abs(off) > BEHIND && off * spin < 0) off = -off;
  const fullLock = clamp(REACH / Math.max(Math.hypot(vx, vy) / PIXELS_PER_METRE, 1), FAST, SLOW);
  const turn = clamp((off - spin * FORESIGHT) / fullLock, -1, 1);
  return backwards ? -turn : turn;
}
