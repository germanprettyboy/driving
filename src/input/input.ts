import { clamp } from '../core/math.ts';
import type { DriveInput, Vehicle } from '../physics/vehicle.ts';
import { steerTowards } from './aim.ts';
import { readGamepad, type PadState } from './gamepad.ts';

/** Things that happen once per key press. */
export type Action =
  | 'menu' | 'confirm' | 'up' | 'down' | 'debug' | 'reset' | 'mute' | 'enter' | 'map' | 'cars' | 'left' | 'right' | 'more' | 'less' | 'god' | 'random' | 'city'
  | 'time' | 'weather' | 'look' | 'minimap';

/** Keys are physical positions, so WASD works on every keyboard layout. */
const ACTION_KEYS: Record<string, Action> = {
  Escape: 'menu',
  KeyP: 'menu',
  Enter: 'confirm',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyC: 'cars',
  KeyT: 'debug',
  KeyR: 'reset',
  KeyN: 'mute',
  KeyE: 'enter',
  KeyM: 'map',
  KeyG: 'god',
  KeyX: 'random',
  KeyL: 'city',
  KeyH: 'time',
  KeyJ: 'weather',
  KeyB: 'look',
  KeyV: 'minimap',
};

/** These go by what is printed on the key, because plus and minus lie elsewhere on every layout. The equals sign is an American plus without Shift. */
const SIGN_KEYS: Record<string, Action> = { '+': 'more', '=': 'more', '-': 'less' };

const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const GAS = ['KeyW', 'ArrowUp'];
const BRAKE = ['KeyS', 'ArrowDown'];
const HANDBRAKE = ['Space'];
const GAME_KEYS = new Set([...LEFT, ...RIGHT, ...GAS, ...BRAKE, ...HANDBRAKE, ...Object.keys(ACTION_KEYS)]);

/** Merges keyboard and gamepad into driving input and one-time actions. */
export class Input {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<Action>();
  private pad: PadState | null = null;
  private anyKey = false;

  constructor(target: Window) {
    target.addEventListener('keydown', (event) => {
      // Leave browser shortcuts such as Cmd+R and text fields alone.
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      // A key that is still held down does not count as a new one.
      if (!event.repeat) this.anyKey = true;
      const sign = SIGN_KEYS[event.key];
      if (sign && !event.repeat) this.pressed.add(sign);
      if (!GAME_KEYS.has(event.code)) return;
      event.preventDefault();
      if (event.repeat) return;
      this.held.add(event.code);
      const action = ACTION_KEYS[event.code];
      if (action) this.pressed.add(action);
      if (event.code === 'Space') this.pressed.add('confirm');
      if (event.code === 'KeyW') this.pressed.add('up');
      if (event.code === 'KeyS') this.pressed.add('down');
      if (event.code === 'KeyA') this.pressed.add('left');
      if (event.code === 'KeyD') this.pressed.add('right');
    });
    target.addEventListener('keyup', (event) => {
      this.held.delete(event.code);
      // macOS swallows the release of other keys while Cmd is down.
      if (event.key === 'Meta') this.held.clear();
    });
    // A key released in another window never arrives here.
    target.addEventListener('blur', () => this.held.clear());
  }

  /** Call once per frame before reading anything. */
  poll(): void {
    const before = this.pad;
    this.pad = readGamepad();
    if (!this.pad) return;
    for (const action of this.pad.actions) {
      if (!before?.actions.has(action)) {
        this.pressed.add(action);
        this.anyKey = true;
      }
    }
  }

  /** The right stick points to where `car` should go, everything else turns its wheels. */
  drive(car?: Vehicle): DriveInput {
    const on = (keys: readonly string[]): number => (keys.some((key) => this.held.has(key)) ? 1 : 0);
    const { pad } = this;
    const turned = on(RIGHT) - on(LEFT) + (pad?.steer ?? 0);
    const aim = pad?.aim ?? null;
    return {
      steer: turned === 0 && aim !== null && car ? steerTowards(aim, car.body, car.gear < 0) : clamp(turned, -1, 1),
      throttle: Math.max(on(GAS), pad?.throttle ?? 0),
      brake: Math.max(on(BRAKE), pad?.brake ?? 0),
      handbrake: on(HANDBRAKE) === 1 || (pad?.handbrake ?? false),
    };
  }

  /** A click or a tap beside all buttons counts like any key. */
  tap(): void {
    this.anyKey = true;
  }

  /** Returns the actions since the last call. */
  takeActions(): Set<Action> {
    const taken = new Set(this.pressed);
    this.pressed.clear();
    return taken;
  }

  takeAnyKey(): boolean {
    const taken = this.anyKey;
    this.anyKey = false;
    return taken;
  }
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type !== 'range';
}
