import { angleDelta, clamp } from '../core/math.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';
import type { Motorist } from './motorist.ts';
import type { Outlook } from './on-rails.ts';

/** Room between a car and a tram that passes: beside each other, as trams swing out in bends, and where their ways cross. */
const BESIDE = 0.3 * M;
const ACROSS = 0.5 * M;
/** The nose of a waiting car stays this far away from where a tram sweeps. */
const CLEAR = 0.7;
/** Seconds that a driver wants to be gone before the tram comes, and those for somebody who turns in front of it to pick up speed. */
const EARLY = 1.6;
const AHEAD = 3.2;
/** m/s² of a driver who gets across, and the speed that is enough for that. */
const AWAY = 1.8;
const ENOUGH = 8;
const COMFORT = 2.1;
const HARDEST = 7;

interface Touch {
  /** Along the tram, from its nose, in px, and seconds until the nose is there. */
  s: number;
  after: number;
  /** Direction of the tram there against that of the car. */
  turned: number;
}

/** Where along the way of a tram a car would be hit that stands at a place, null if nowhere. */
function touch({ points, width }: Outlook, { x, y }: Point, level: number, angle: number, halfWidth: number, spare = 1): Touch | null {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]];
    // A bridge above or below does not matter.
    if (a.level !== level && b.level !== level) continue;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const length = dx * dx + dy * dy || 1;
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / length, 0, 1);
    const off = Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
    if (off > width / 2 + halfWidth + ACROSS * spare) continue;
    const turned = angleDelta(angle, Math.atan2(dy, dx));
    // A car reaches further to the side the more it stands across.
    const room = Math.abs(Math.sin(turned)) > 0.3 ? ACROSS : BESIDE;
    if (off > width / 2 + halfWidth + room * spare) continue;
    return { s: a.s + (b.s - a.s) * t, after: a.after + (b.after - a.after) * t, turned };
  }
  return null;
}

/**
 * Trams come first, everywhere. Tells a driver where to wait for one, as a distance along the route, or null if the way is free.
 * Whoever already is on the rails goes on: nobody stops there on purpose.
 */
export function waitForTram(motorist: Motorist, outlooks: readonly Outlook[]): number | null {
  const { body } = motorist.vehicle;
  const speed = Math.max(motorist.speed, 0);
  const start = motorist.s;
  const reach = (speed * speed) / (2 * COMFORT) + 26;
  const way = motorist.ahead(reach);
  if (way.length < 2) return null;
  let [minX, maxX, minY, maxY] = [body.x, body.x, body.y, body.y];
  for (const { x, y } of way) [minX, maxX, minY, maxY] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)];
  let line: number | null = null;
  for (const outlook of outlooks) {
    const near = outlook.width / 2 + body.halfWidth + ACROSS;
    if (outlook.minX > maxX + near || outlook.maxX < minX - near || outlook.minY > maxY + near || outlook.maxY < minY - near) continue;
    const found = (i: number): Touch | null => {
      const [a, b] = [way[Math.max(i - 1, 0)], way[Math.min(i + 1, way.length - 1)]];
      return touch(outlook, way[i], way[i].level, Math.atan2(b.y - a.y, b.x - a.x), body.halfWidth);
    };
    let i = 0;
    // The stretch that the car is on already.
    const nose = start + body.halfLength;
    const [cos, sin] = [Math.cos(body.angle) * body.halfLength, Math.sin(body.angle) * body.halfLength];
    const isOn = [-0.6, 0, 0.6, 1].some((share) => touch(outlook, { x: body.x + cos * share, y: body.y + sin * share }, way[0].level, body.angle, body.halfWidth * 0.8, 0));
    if (isOn) {
      while (i < way.length && (way[i].s < nose || found(i))) i++;
    }
    while (i < way.length) {
      const first = found(i);
      if (!first) {
        i++;
        continue;
      }
      let [soonest, last, entered] = [first.after, i, first.s];
      for (let next: Touch | null = first; next; next = ++last < way.length ? found(last) : null) {
        soonest = Math.min(soonest, next.after);
        entered = Math.min(entered, next.s);
      }
      // The points are two metres apart, the rails may begin anywhere between them.
      const enter = i > 0 ? (way[i - 1].s + way[i].s) / 2 : way[i].s;
      const leave = way[Math.min(last, way.length - 1)].s;
      const along = Math.abs(first.turned) < 0.6;
      const seconds = (px: number): number => {
        const metres = Math.max(px / M, 0);
        const up = Math.max(ENOUGH * ENOUGH - speed * speed, 0) / (2 * AWAY);
        return metres <= up ? (Math.sqrt(speed * speed + 2 * AWAY * metres) - speed) / AWAY : (Math.max(ENOUGH - speed, 0)) / AWAY + (metres - up) / Math.max(ENOUGH, speed);
      };
      // Behind the tail of one that goes the same way there is only distance to keep.
      const follows = along && entered < 0 && first.s < -outlook.length + 2 * M;
      const { leader } = motorist;
      const queue = leader !== null && leader.speed < 2 && !along && leader.gap * M + nose < leave + body.halfLength + motorist.tail + M;
      const needed = along ? seconds(enter - start + body.halfLength) + AHEAD : seconds(leave - start + motorist.tail + M) + EARLY;
      if (!follows && (queue || needed > soonest)) {
        const stop = enter - (CLEAR + (outlook.clear ?? 0)) * M;
        const room = motorist.to(stop);
        // Too late to stop: across before the tram if that works out, otherwise the brakes do what they can.
        const stands = motorist.rail !== null && speed < 1.5;
        const late = !stands && (room < -CLEAR || (speed * speed) / (2 * Math.max(room + CLEAR, 0.1)) > HARDEST);
        if (!late || (needed - EARLY > soonest && room > -CLEAR)) line = line === null ? stop : Math.min(line, stop);
      }
      i = last + 1;
    }
  }
  if (line === null) return null;
  // Better at the line of the junction than in the middle of it.
  const { next } = motorist;
  if (next && !next.passed && next.line < line) {
    const room = motorist.to(next.line);
    if (room > 0 && (speed * speed) / (2 * room) < 3) return next.line;
  }
  return line;
}
