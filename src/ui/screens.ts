import { Container, Graphics } from 'pixi.js';
import { CITIES, TITLE } from '../config.ts';
import type { Action } from '../input/input.ts';
import { PixelText } from '../render/pixel-text.ts';
import { GLYPH_WIDTH, type SpriteLibrary } from '../render/sprites.ts';
import { hasTouch, insetsOf, type View } from '../render/view.ts';

const HELP: readonly [string, string][] = [
  ['W A S D / arrows', 'drive'],
  ['Space', 'handbrake'],
  ['C', 'choose a car'],
  ['M', 'map, pick where to start'],
  ['R', 'back to start'],
  ['G / X', 'god mode / random start'],
  ...(Object.keys(CITIES).length > 1 ? [['L', 'another city'] as [string, string]] : []),
  ['+ / -', 'wanted level'],
  ['H / J', 'time of day / weather'],
  ['B / V', 'look of the picture / small map'],
  ['N', 'sound on / off'],
  ['T', 'debug and tuning'],
  ['Esc / P', 'menu'],
];

/** Height of a line of small letters. */
const LINE = 11;

/** What a phone shows instead, where there are no keys. */
const STEERING = { stick: ['Stick', 'points where the car goes'], wheel: ['Wheel', 'turn it with your thumb'] } as const;
const FINGERS: readonly [string, string][] = [
  [...STEERING.stick],
  ['Gas / brake', 'brake again to reverse'],
  ['Drift', 'handbrake'],
  ['Menu', 'cars, repairs, all settings'],
  ['Sideways', 'shows more of the road'],
];

/** Breaks lines at their spaces where they are longer than `most` letters. */
export function wrapped(lines: readonly string[], most: number): string[] {
  return lines.flatMap((line) => {
    const rows: string[] = [];
    for (const word of line.split(' ')) {
      const last = rows.at(-1);
      if (last !== undefined && last.length + 1 + word.length <= most) rows[rows.length - 1] = `${last} ${word}`;
      else rows.push(word);
    }
    return rows;
  });
}

export interface MenuItem {
  label: () => string;
  run: () => void;
  /** Without this the entry is always there. */
  isThere?: () => boolean;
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
  private readonly keys: [PixelText, PixelText][];
  private readonly fingers: [PixelText, PixelText][];
  /** Who has to be named, and the lines that this takes on a screen. */
  private readonly credits: readonly string[];
  private readonly creditLines: PixelText[] = [];
  private readonly sprites: SpriteLibrary;
  private readonly choices: PixelText;

  constructor(sprites: SpriteLibrary, credits: readonly string[]) {
    super();
    this.sprites = sprites;
    this.credits = credits;
    this.title = this.addText(new PixelText(sprites, { align: 'centre', colour: '#ffd23e' })).set(TITLE);
    this.prompt = this.addText(new PixelText(sprites, { size: 2, align: 'centre' }));
    this.choices = this.addText(new PixelText(sprites, { align: 'centre', colour: '#9be38a' }));
    const table = (lines: readonly [string, string][]): [PixelText, PixelText][] => lines.map(([name, meaning]) => [
      this.addText(new PixelText(sprites, { align: 'right', colour: '#ffd23e' })).set(name),
      this.addText(new PixelText(sprites)).set(meaning),
    ]);
    this.keys = table(HELP);
    this.fingers = table(FINGERS);
  }

  override place(view: View): void {
    super.place(view);
    const middle = Math.round(view.width / 2);
    const lines = wrapped(this.credits, Math.floor((view.width - 8) / GLYPH_WIDTH));
    while (this.creditLines.length < lines.length) this.creditLines.push(this.addText(new PixelText(this.sprites, { align: 'centre', colour: '#8f929c' })));
    const credits = view.height - 1 - insetsOf(view).bottom - lines.length * LINE;
    this.creditLines.forEach((text, i) => text.set(lines[i] ?? '').position.set(middle, credits + i * LINE));
    const [help, line, split] = hasTouch() ? [this.fingers, LINE + 3, middle - 56] : [this.keys, LINE, middle];
    // Where there is little room, everything above moves up.
    const top = Math.min(Math.round(view.height * 0.47), credits - 4 - help.length * line);
    const prompt = Math.min(Math.round(view.height * 0.35), top - 38);
    // Held sideways, a phone has buttons beside the title.
    const margin = hasTouch() && view.width > view.height ? 116 : 8;
    this.title.scale.set(Math.max(1, Math.min(5, Math.floor((view.width - margin * 2) / (TITLE.length * GLYPH_WIDTH)))));
    this.title.position.set(middle, Math.min(Math.round(view.height * 0.12), prompt - 46));
    this.prompt.set(hasTouch() ? 'tap to drive' : 'press any key');
    this.prompt.position.set(middle, prompt);
    this.choices.position.set(middle, prompt + 22);
    for (const table of [this.keys, this.fingers]) {
      table.forEach(([name, meaning], i) => {
        name.visible = meaning.visible = table === help;
        name.position.set(split - 8, top + i * line);
        meaning.position.set(split + 8, top + i * line);
      });
    }
  }

  /** What the player has chosen for the start. */
  tell(choices: readonly string[], steering: keyof typeof STEERING): void {
    this.choices.set(choices.join('  -  '));
    this.fingers[0].forEach((text, i) => text.set(STEERING[steering][i]));
  }

  blink(seconds: number): void {
    this.prompt.visible = seconds % 1.1 < 0.75;
  }
}

/** On a phone below this height every line counts, so the heading goes. */
const LOW = 330;

export class PauseMenu extends Sheet {
  private readonly all: readonly MenuItem[];
  private items: readonly MenuItem[] = [];
  private readonly heading: PixelText;
  private readonly lines: PixelText[];
  private selected = 0;
  private view: View | null = null;
  /** Lines per column, where the first one stands and how far they are apart. */
  private rows = 1;
  private top = 0;
  private step = 1;

  constructor(sprites: SpriteLibrary, items: readonly MenuItem[]) {
    super();
    this.all = items;
    this.heading = this.addText(new PixelText(sprites, { size: 3, align: 'centre', colour: '#ffd23e' })).set('paused');
    this.lines = items.map(() => this.addText(new PixelText(sprites, { size: 2, align: 'centre' })));
  }

  /** The entries stand in two columns, on a phone held upright in one. */
  override place(view: View): void {
    super.place(view);
    this.view = view;
    this.items = this.all.filter(({ isThere }) => isThere?.() ?? true);
    const { width, height } = view;
    const insets = insetsOf(view);
    const columns = width < 460 ? 1 : 2;
    const middle = Math.round(width / 2);
    const start = insets.top + (hasTouch() ? 12 : Math.round(height * 0.05));
    this.heading.visible = height > LOW || !hasTouch();
    this.heading.position.set(middle, start);
    this.rows = Math.ceil(this.items.length / columns);
    this.top = start + (this.heading.visible ? 48 : 0);
    this.step = Math.min(Math.floor((height - this.top - insets.bottom - 8) / this.rows), 26);
    const aside = columns === 1 ? 0 : Math.round(width * 0.22);
    this.lines.forEach((line, i) => {
      line.visible = i < this.items.length;
      line.position.set(middle + (i < this.rows ? -aside : aside), this.top + (i % this.rows) * this.step);
    });
    this.selected = Math.min(this.selected, this.items.length - 1);
  }

  open(): void {
    this.selected = 0;
    if (this.view) this.place(this.view);
    this.root.visible = true;
  }

  handle(actions: ReadonlySet<Action>): void {
    const { rows, items: { length } } = this;
    if (actions.has('down')) this.selected = (this.selected + 1) % length;
    if (actions.has('up')) this.selected = (this.selected + length - 1) % length;
    if ((actions.has('left') || actions.has('right')) && length > rows) this.selected = Math.min(this.selected < rows ? this.selected + rows : this.selected - rows, length - 1);
    if (actions.has('confirm')) this.items[this.selected].run();
    this.items.forEach((item, i) => {
      const label = item.label();
      this.lines[i].set(i === this.selected ? `> ${label} <` : label, i === this.selected ? '#ffffff' : '#8f929c');
    });
  }

  /** A finger or the mouse is at a place on the grid of the HUD: the entry there is chosen, and `press` runs it. */
  point(x: number, y: number, press: boolean): void {
    const row = Math.floor((y - this.top + (this.step - 14) / 2) / this.step);
    const index = row + (this.items.length > this.rows && x > (this.view?.width ?? 0) / 2 ? this.rows : 0);
    if (row < 0 || row >= this.rows || index >= this.items.length) return;
    this.selected = index;
    if (press) this.items[index].run();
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
