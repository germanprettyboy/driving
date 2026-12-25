import { clamp } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import type { World } from '../sim/world.ts';
import { engineVoice } from './engine-voice.ts';
import { Rig } from './rig.ts';
import { rotorVolume, sirenVoices } from './sirens.ts';
import { heardAt, murmur, trainVoice, tramVoice } from './street-sounds.ts';

const MASTER_VOLUME = 0.5;
/** Crashes further away than this are silent, in px. */
const EARSHOT = 1050;

/** All sounds are made on the spot from simple waves and noise, no files involved. */
export class Sound {
  private rig: Rig | null = null;
  private quiet = false;
  private shifts = 0;

  /** Browsers allow sound only after a key press or click. Safari insists on being asked right inside that event. */
  constructor(target: Window) {
    const unlock = (): void => {
      this.rig ??= new Rig(new AudioContext(), this.quiet ? 0 : MASTER_VOLUME);
      if (this.rig.context.state !== 'running') void this.rig.context.resume();
    };
    target.addEventListener('keydown', unlock);
    target.addEventListener('pointerdown', unlock);
    // For a finger only lifting it counts as a wish of the player.
    target.addEventListener('pointerup', unlock);
  }

  get muted(): boolean {
    return this.quiet;
  }

  set muted(value: boolean) {
    this.quiet = value;
    this.rig?.setVolume(value ? 0 : MASTER_VOLUME);
  }

  /** Cuts everything off in the middle of a wave, or brings it back. */
  set cut(value: boolean) {
    this.rig?.jumpTo(value || this.quiet ? 0 : MASTER_VOLUME);
  }

  update(world: World, running: boolean, rain = 0): void {
    const { rig } = this;
    if (!rig) return;
    if (!running) {
      rig.silence();
      return;
    }
    const { player } = world;
    const { body } = player;
    const speed = Math.hypot(body.vx, body.vy);
    const { dust, rough } = world.surfaceAt(body.x, body.y);
    rig.setEngine(engineVoice(player));
    rig.setTyres(player.skid, speed / PIXELS_PER_METRE, rough, dust !== null);
    // Bare rims on the road sound much like an edge line.
    rig.setRumble(world.rumble || player.damage.flats.includes(1) ? speed : 0);
    if (player.shifts !== this.shifts && player.gear > 0 && player.throttle > 0.6) rig.shift(player.spec.cylinders);
    this.shifts = player.shifts;
    rig.setSirens(sirenVoices(world));
    rig.setRotor(rotorVolume(world));
    rig.setTram(tramVoice(world));
    rig.setTrain(trainVoice(world));
    const around = murmur(world);
    rig.setMurmur(around.volume, around.speed);
    rig.setRain(rain);
    for (const event of world.events) {
      if (event.type === 'puncture') rig.burst();
      if (event.type === 'horn' || event.type === 'bell' || event.type === 'whistle') {
        const heard = heardAt(world, event.x, event.y, event.type === 'whistle' ? 450 : 75);
        if (heard && event.type === 'horn') rig.horn(heard.near, heard.side, event.voice);
        else if (heard && event.type === 'whistle') rig.whistle(heard.near, heard.side);
        else if (heard) rig.bell(heard.near, heard.side);
      }
      if (event.type !== 'crash') continue;
      const { x, y, force, involvesPlayer } = event;
      const near = involvesPlayer ? 1 : 1 - Math.hypot(x - body.x, y - body.y) / EARSHOT;
      if (near > 0 && force > 0.03) rig.crash(clamp(force * near, 0, 1));
    }
  }
}
