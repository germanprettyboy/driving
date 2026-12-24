import { Container, Graphics } from 'pixi.js';
import { TITLE } from '../config.ts';
import type { Action } from '../input/input.ts';
import { PixelText } from '../render/pixel-text.ts';
import type { SpriteLibrary } from '../render/sprites.ts';
import { insetsOf, type View } from '../render/view.ts';

const HELP: readonly [string, string][] = [
  ['W A S D / arrows', 'drive'],
  ['Space', 'handbrake'],
  ['C', 'choose a car'],
  ['M', 'map, pick where to start'],
  ['R', 'back to start'],
  ['G / X', 'god mode / random start'],
  ['L', 'another city'],
  ['+ / -', 'wanted level'],
  ['H / J', 'time of day / weather'],
  ['B / V', 'look of the picture / small map'],
  ['N', 'sound on / off'],
  ['T', 'debug and tuning'],
  ['Esc / P', 'menu'],
];

export interface MenuItem {
  label: () => string;
  run: () => void;
}

/** A dark sheet over the frozen game. */
export class Sheet {
  readonly root = new Container();
  private readonly backdrop = new Graphics();
  private readonly shade: string;

  constructor(shade = '#0d0e14') {
    this.shade = shade;
    this.root.addChild(this.backdrop);
    this.root.visible = false;
  }

  place(view: View): void {
    this.backdrop.clear().rect(0, 0, view.width, view.height).fill({ color: this.shade, alpha: 0.72 });
  }

  addText(text: PixelText): PixelText {
    this.root.addChild(text);
    return text;
  }
}

export class TitleScreen extends Sheet {
  private readonly title: PixelText;
  private readonly prompt: PixelText;
  private readonly help: [PixelText, PixelText][];
  private readonly credit: PixelText;
  private readonly choices: PixelText;

  constructor(sprites: SpriteLibrary, credit: string) {
    super();
    this.title = this.addText(new PixelText(sprites, { size: 5, align: 'centre', colour: '#ffd23e' })).set(TITLE);
    this.prompt = this.addText(new PixelText(sprites, { size: 2, align: 'centre' })).set('press any key');
    this.credit = this.addText(new PixelText(sprites, { align: 'centre', colour: '#8f929c' })).set(credit);
    this.choices = this.addText(new PixelText(sprites, { align: 'centre', colour: '#9be38a' }));
    this.help = HELP.map(([keys, meaning]) => [
      this.addText(new PixelText(sprites, { align: 'right', colour: '#ffd23e' })).set(keys),
      this.addText(new PixelText(sprites)).set(meaning),
    ]);
  }

  override place(view: View): void {
    super.place(view);
    const middle = Math.round(view.width / 2);
    this.title.position.set(middle, Math.round(view.height * 0.12));
    this.prompt.position.set(middle, Math.round(view.height * 0.35));
    this.choices.position.set(middle, Math.round(view.height * 0.35) + 22);
    this.credit.position.set(middle, view.height - 12 - insetsOf(view).bottom);
    this.help.forEach(([keys, meaning], i) => {
      const y = Math.round(view.height * 0.47) + i * 11;
      keys.position.set(middle - 8, y);
      meaning.position.set(middle + 8, y);
    });
  }

  /** What the player has chosen for the start. */
  tell(choices: readonly string[]): void {
    this.choices.set(choices.join('  -  '));
  }

  blink(seconds: number): void {
    this.prompt.visible = seconds % 1.1 < 0.75;
  }
}

export class PauseMenu extends Sheet {
  private readonly items: readonly MenuItem[];
  private readonly heading: PixelText;
  private readonly lines: PixelText[];
  private selected = 0;

  constructor(sprites: SpriteLibrary, items: readonly MenuItem[]) {
    super();
    this.items = items;
    this.heading = this.addText(new PixelText(sprites, { size: 3, align: 'centre', colour: '#ffd23e' })).set('paused');
    this.lines = items.map(() => this.addText(new PixelText(sprites, { size: 2, align: 'centre' })));
  }

  override place(view: View): void {
    super.place(view);
    const middle = Math.round(view.width / 2);
    const top = Math.round(view.height * 0.05);
    const half = this.half;
    const step = Math.min(Math.floor((view.height - top - 60) / half), 26);
    this.heading.position.set(middle, top);
    const aside = Math.round(view.width * 0.22);
    this.lines.forEach((line, i) => line.position.set(middle + (i < half ? -aside : aside), top + 48 + (i % half) * step));
  }

  /** The entries stand in two columns, so many in the first. */
  private get half(): number {
    return Math.ceil(this.items.length / 2);
  }

  open(): void {
    this.selected = 0;
    this.root.visible = true;
  }

  handle(actions: ReadonlySet<Action>): void {
    const count = this.items.length;
    if (actions.has('down')) this.selected = (this.selected + 1) % count;
    if (actions.has('up')) this.selected = (this.selected + count - 1) % count;
    if (actions.has('left') || actions.has('right')) this.selected = Math.min(this.selected < this.half ? this.selected + this.half : this.selected - this.half, count - 1);
    if (actions.has('confirm')) this.items[this.selected].run();
    this.lines.forEach((line, i) => {
      const label = this.items[i].label();
      line.set(i === this.selected ? `> ${label} <` : label, i === this.selected ? '#ffffff' : '#8f929c');
    });
  }
}

/** Shown for a few seconds after the police had the player surrounded for too long. */
export class CapturedScreen extends Sheet {
  private readonly title: PixelText;
  private readonly note: PixelText;

  constructor(sprites: SpriteLibrary) {
    super('#0a1230');
    this.title = this.addText(new PixelText(sprites, { size: 5, align: 'centre', colour: '#9dbcff' })).set('captured');
    this.note = this.addText(new PixelText(sprites, { size: 2, align: 'centre' })).set('they keep your car');
  }

  override place(view: View): void {
    super.place(view);
    const middle = Math.round(view.width / 2);
    this.title.position.set(middle, Math.round(view.height * 0.38));
    this.note.position.set(middle, Math.round(view.height * 0.38) + 48);
  }
}
