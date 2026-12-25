import type { Action } from './input.ts';

/** The steering wheel for fingers on a page tells exactly how far it is turned, from -1 to 1. */
type Wheel = Gamepad & { turned?: number };

export interface PadState {
  steer: number;
  /** Where the right stick points on the screen, in radians. */
  aim: number | null;
  throttle: number;
  brake: number;
  handbrake: boolean;
  actions: Set<Action>;
}

const DEAD_ZONE = 0.14;
/** A stick that is pushed less far points nowhere. */
const POINTING = 0.3;

/** Button numbers of the standard gamepad layout. */
const BUTTONS: readonly [number, Action][] = [
  [0, 'confirm'],
  [2, 'cars'],
  [3, 'enter'],
  [8, 'map'],
  [9, 'menu'],
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
];

/** Removes stick wobble and softens the middle, so that small corrections stay small. */
export function shapeStick(value: number): number {
  const size = Math.abs(value);
  if (size < DEAD_ZONE) return 0;
  const travel = Math.min((size - DEAD_ZONE) / (1 - DEAD_ZONE - 0.04), 1);
  return Math.sign(value) * travel ** 1.4;
}

export function readGamepad(): PadState | null {
  const pad: Wheel | null | undefined = navigator.getGamepads().find((candidate) => candidate?.connected && candidate.mapping === 'standard');
  if (!pad) return null;
  const value = (index: number): number => pad.buttons[index]?.value ?? 0;
  const down = (index: number): boolean => pad.buttons[index]?.pressed ?? false;
  const actions = new Set<Action>();
  for (const [index, action] of BUTTONS) if (down(index)) actions.add(action);
  const cross = (down(15) ? 1 : 0) - (down(14) ? 1 : 0);
  const [aimX, aimY] = [pad.axes[2] ?? 0, pad.axes[3] ?? 0];
  return {
    steer: cross || (pad.turned ?? shapeStick(pad.axes[0] ?? 0)),
    aim: Math.hypot(aimX, aimY) < POINTING ? null : Math.atan2(aimY, aimX),
    throttle: value(7),
    brake: value(6),
    handbrake: down(0) || down(5),
    actions,
  };
}
