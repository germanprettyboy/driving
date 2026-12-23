import { Container, Sprite } from 'pixi.js';
import { restOf } from '../ai/police.ts';
import { lerp, lerpAngle } from '../core/math.ts';
import type { World } from '../sim/world.ts';
import type { SpriteLibrary } from './sprites.ts';

/** How far its shadow lies beside the helicopter, in px. */
const HEIGHT = 74;
const ROTOR_SPEED = 21;

/** Spikes on the street and the helicopter above the roofs. */
export class PoliceGear {
  private readonly bands = new Container();
  private readonly sky: Container;
  private readonly sprites: SpriteLibrary;
  private readonly helicopter = new Container();
  private readonly shadow = new Container();
  private readonly beam: Sprite;
  private readonly rotors: Sprite[];
  private shown = 0;

  constructor(ground: Container, sky: Container, sprites: SpriteLibrary) {
    this.sprites = sprites;
    this.sky = sky;
    ground.addChild(this.bands);
    const part = (name: string): Sprite => new Sprite({ texture: sprites.get(name), anchor: 0.5 });
    // Its middle is the rotor, not the middle of the picture with the long tail.
    const hull = (): Sprite => new Sprite({ texture: sprites.get('police/helicopter'), anchor: { x: 98 / 150, y: 0.5 } });
    this.rotors = [part('police/rotor'), part('police/rotor')];
    this.helicopter.addChild(hull(), this.rotors[0]);
    const dark = hull();
    dark.tint = this.rotors[1].tint = 0x000000;
    this.shadow.addChild(dark, this.rotors[1]);
    this.shadow.alpha = 0.26;
    this.beam = part('police/beam');
    this.beam.alpha = 0.34;
  }

  update({ police, time, player }: World, blend: number): void {
    if (!police) return;
    if (police.spikes.length !== this.shown) this.lay(police.spikes);
    police.spikes.forEach((spikes, i) => {
      const pieces = this.bands.children[i].children;
      const rest = Math.ceil(pieces.length * restOf(spikes));
      pieces.forEach((piece, k) => {
        piece.visible = k < rest;
      });
    });
    const { helicopter } = police;
    if (!helicopter.flying) {
      if (this.sky.children.length > 0) this.sky.removeChildren();
      return;
    }
    if (this.sky.children.length === 0) this.sky.addChild(this.beam, this.shadow, this.helicopter);
    const x = lerp(helicopter.previousX, helicopter.x, blend);
    const y = lerp(helicopter.previousY, helicopter.y, blend);
    const angle = lerpAngle(helicopter.previousAngle, helicopter.angle, blend);
    this.helicopter.position.set(x, y);
    this.shadow.position.set(x + HEIGHT * 0.7, y + HEIGHT);
    this.helicopter.rotation = this.shadow.rotation = angle;
    for (const rotor of this.rotors) rotor.rotation = time * ROTOR_SPEED;
    this.beam.visible = helicopter.sees(player.body.x, player.body.y);
    this.beam.position.set(lerp(player.body.previousX, player.body.x, blend), lerp(player.body.previousY, player.body.y, blend));
  }

  private lay(spikes: NonNullable<World['police']>['spikes']): void {
    this.shown = spikes.length;
    for (const band of this.bands.removeChildren()) band.destroy({ children: true });
    for (const { x, y, angle, half } of spikes) {
      const picture = this.sprites.get('police/spikes');
      const count = Math.ceil((half * 2) / picture.width);
      const band = new Container();
      for (let i = 0; i < count; i++) {
        const piece = new Sprite({ texture: picture, anchor: { x: 0, y: 0.5 } });
        piece.x = i * picture.width - (count * picture.width) / 2;
        band.addChild(piece);
      }
      band.position.set(x, y);
      band.rotation = angle;
      this.bands.addChild(band);
    }
  }
}
