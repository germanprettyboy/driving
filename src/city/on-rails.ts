import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Body } from '../physics/body.ts';
import type { World } from '../sim/world.ts';

/** Where something on rails is and where it will be: `s` from its nose in px, `after` in seconds until the nose is there at the earliest. */
export interface Outlook {
  points: { x: number; y: number; s: number; after: number }[];
  raised: boolean;
  length: number;
  width: number;
  /** So many m further away than usual people wait for it. */
  clear?: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** A tram or a train, as the picture, the sound and other drivers know it. */
export interface OnRails {
  readonly bodies: readonly Body[];
  readonly x: number;
  readonly y: number;
  /** m/s. */
  readonly speed: number;
  /** How strongly the wheels squeal in a bend, 0 to 1. */
  readonly squeal: number;
  /** How far the doors are open, 0 to 1, and on which side of the bodies: 1 is the right one. */
  readonly doors: number;
  readonly side: 1 | -1;
  /** Whether it runs with its last body in front. */
  readonly turned: boolean;
  /** What tunnels leave of each body; without it everything shows. */
  readonly shown?: readonly Shown[];
  /** Null, or in several pieces where it runs on bridges and on the ground. */
  outlook(): Outlook | Outlook[] | null;
}

/** Which parts of a car are out of a tunnel, in px from its rear end. */
export type Shown = readonly (readonly [from: number, to: number])[];

/** What platforms are made of. */
const PLATFORM: ReadonlySet<string> = new Set(['pavement', 'paving', 'concrete']);

/** On which side of some bodies on rails there is a platform. */
export function sideOfPlatform(world: World, bodies: readonly Body[], otherwise: 1 | -1 = 1): 1 | -1 {
  const ground = world.map.city?.ground;
  if (!ground) return otherwise;
  let sum = 0;
  for (const { x, y, angle, halfWidth } of bodies) {
    for (const side of [1, -1]) {
      const off = side * (halfWidth + 1.2 * M);
      if (PLATFORM.has(ground.at(x - Math.sin(angle) * off, y + Math.cos(angle) * off))) sum += side;
    }
  }
  return sum === 0 ? otherwise : sum < 0 ? -1 : 1;
}
