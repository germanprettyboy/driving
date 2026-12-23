import { Container, Sprite } from 'pixi.js';
import { GLYPH_HEIGHT, GLYPH_WIDTH, type SpriteLibrary } from './sprites.ts';

export interface TextOptions {
  colour?: string;
  /** Whole-number enlargement. */
  size?: number;
  align?: 'left' | 'centre' | 'right';
}

/** One line of text in the game's own pixel font, with a hard shadow. */
export class PixelText extends Container {
  private readonly sprites: SpriteLibrary;
  private readonly letters: { front: Sprite; back: Sprite }[] = [];
  private readonly size: number;
  private readonly align: 'left' | 'centre' | 'right';
  private colour: string;
  private content = '';

  constructor(sprites: SpriteLibrary, options: TextOptions = {}) {
    super();
    this.sprites = sprites;
    this.size = options.size ?? 1;
    this.align = options.align ?? 'left';
    this.colour = options.colour ?? '#ffffff';
  }

  set(text: string, colour = this.colour): this {
    const content = text.toUpperCase();
    if (content === this.content && colour === this.colour) return this;
    this.content = content;
    this.colour = colour;
    while (this.letters.length < content.length) this.addLetter();
    const width = content.length * GLYPH_WIDTH * this.size;
    const start = this.align === 'left' ? 0 : this.align === 'right' ? -width : -Math.round(width / 2);
    this.letters.forEach(({ front, back }, index) => {
      const texture = this.sprites.glyph(content[index] ?? ' ');
      front.visible = back.visible = texture !== undefined;
      if (!texture) return;
      const x = start + index * GLYPH_WIDTH * this.size;
      front.texture = back.texture = texture;
      front.tint = colour;
      front.position.set(x, 0);
      back.position.set(x + this.size, this.size);
    });
    return this;
  }

  static heightOf(size: number): number {
    return GLYPH_HEIGHT * size;
  }

  private addLetter(): void {
    const back = new Sprite({ tint: '#15151b', scale: this.size });
    const front = new Sprite({ scale: this.size });
    // All shadows below all letters.
    this.addChildAt(back, 0);
    this.addChild(front);
    this.letters.push({ front, back });
  }
}
