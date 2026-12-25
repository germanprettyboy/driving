import { Sprite } from 'pixi.js';
import type { Action } from '../input/input.ts';
import type { Car } from '../physics/cars.ts';
import type { Garage } from '../physics/garage.ts';
import { PixelText } from '../render/pixel-text.ts';
import type { SpriteLibrary } from '../render/sprites.ts';
import { hasTouch, insetsOf, type View } from '../render/view.ts';
import { Sheet } from './screens.ts';

const DRIVE_NAMES: Record<Car['drive'], string> = { RWD: 'rear-wheel drive', AWD: 'all-wheel drive', FWD: 'front-wheel drive' };
const ENGINE_NAMES: Record<Car['engine'], string> = {
  front: 'engine in front', mid: 'mid engine', rear: 'engine in the rear', electric: 'electric',
};
const ROW = 14;
/** Rows for fingers are so high if there is room. */
const TALL_ROW = 26;
const FACTS = 8;
/** The names of the cars stand so far beside those of the classes. */
const ASIDE = 124;
const BRIGHT = '#ffffff';
const DIM = '#8f929c';
const YELLOW = '#ffd23e';

/** Lists every car by class and shows its data. */
export class GarageScreen extends Sheet {
  private readonly garage: Garage;
  private readonly sprites: SpriteLibrary;
  private readonly groups: readonly { name: string; cars: readonly Car[] }[];
  private readonly choose: (id: string) => void;
  private readonly heading: PixelText;
  private readonly hint: PixelText;
  private readonly groupLines: PixelText[];
  private readonly carLines: PixelText[];
  private readonly facts: PixelText[];
  private readonly picture = new Sprite({ anchor: 0.5 });
  private group = 0;
  private row = 0;
  /** Where the lists begin and how high a line is. */
  private left = 0;
  private top = 0;
  private step = ROW;
  /** Middle of the picture, above the data. */
  private shown = { x: 0, y: 0 };

  constructor(sprites: SpriteLibrary, garage: Garage, choose: (id: string) => void) {
    super();
    this.sprites = sprites;
    this.garage = garage;
    this.choose = choose;
    const names = [...new Set(garage.cars.map((car) => car.group))];
    this.groups = names.map((name) => ({ name, cars: garage.cars.filter((car) => car.group === name) }));
    const longest = Math.max(...this.groups.map(({ cars }) => cars.length));
    this.heading = this.addText(new PixelText(sprites, { size: 2, align: 'centre', colour: YELLOW })).set('choose a car');
    this.hint = this.addText(new PixelText(sprites, { align: 'centre', colour: DIM }));
    this.groupLines = names.map(() => this.addText(new PixelText(sprites)));
    this.carLines = Array.from({ length: longest }, () => this.addText(new PixelText(sprites)));
    this.facts = Array.from({ length: FACTS }, () => this.addText(new PixelText(sprites, { align: 'centre' })));
    this.root.addChild(this.picture);
  }

  override place(view: View): void {
    super.place(view);
    const middle = Math.round(view.width / 2);
    const insets = insetsOf(view);
    const isNarrow = view.width < 420;
    const rows = Math.max(this.groupLines.length, this.carLines.length);
    let facts = ROW;
    this.hint.visible = !isNarrow;
    if (isNarrow) {
      // A phone held upright: picture and data above, the lists below, then room for the buttons of the page.
      const top = insets.top + 12;
      this.heading.position.set(middle, top);
      this.shown = { x: middle, y: top + 50 };
      facts = 12;
      this.left = middle - 110;
      this.top = top + 82 + FACTS * facts + 10;
      this.step = Math.min(TALL_ROW, Math.floor((view.height - insets.bottom - 62 - this.top) / rows));
    } else {
      this.step = hasTouch() ? Math.min(TALL_ROW, Math.floor((view.height - insets.bottom - 62) / rows)) : ROW;
      this.left = middle - 200;
      this.top = Math.round(view.height / 2) - (hasTouch() ? Math.round((rows * this.step) / 2) - 12 : 74);
      this.heading.position.set(middle, this.top - (hasTouch() ? 26 : 34));
      this.shown = { x: middle + 126, y: this.top + 26 };
    }
    this.hint.set(hasTouch() ? 'tap a class, then a car, and the car once more to drive' : 'arrows: choose   enter: drive   esc: back');
    this.hint.position.set(middle, hasTouch() ? view.height - insets.bottom - 14 : this.top + 176);
    this.groupLines.forEach((line, i) => line.position.set(this.left, this.top + i * this.step));
    this.carLines.forEach((line, i) => line.position.set(this.left + ASIDE, this.top + i * this.step));
    this.picture.position.set(this.shown.x, this.shown.y);
    this.facts.forEach((line, i) => line.position.set(this.shown.x, this.shown.y + 32 + i * facts));
  }

  /** Something is pressed at a place on the grid of the HUD. A car that is chosen already is taken, by its name or its picture. */
  point(x: number, y: number): void {
    const { cars } = this.groups[this.group];
    if (Math.hypot(x - this.shown.x, (y - this.shown.y) * 2) < 60) return this.choose(cars[this.row].id);
    const row = Math.floor((y - this.top + (this.step - 7) / 2) / this.step);
    const across = x - this.left;
    if (row < 0 || across < -16) return;
    if (across < ASIDE - 6) {
      if (row >= this.groups.length) return;
      if (row !== this.group) this.row = 0;
      this.group = row;
    } else if (across < ASIDE + 100 && row < cars.length) {
      if (row === this.row) return this.choose(cars[row].id);
      this.row = row;
    } else return;
    this.show();
  }

  open(id: string): void {
    const { group, number } = this.garage.car(id);
    this.group = this.groups.findIndex(({ name }) => name === group);
    this.row = this.groups[this.group].cars.findIndex((car) => car.number === number);
    this.root.visible = true;
    this.show();
  }

  handle(actions: ReadonlySet<Action>): void {
    const step = (forth: Action, back: Action): number => (actions.has(forth) ? 1 : 0) - (actions.has(back) ? 1 : 0);
    const { length } = this.groups;
    this.group = (this.group + step('right', 'left') + length) % length;
    const { cars } = this.groups[this.group];
    this.row = (Math.min(this.row, cars.length - 1) + step('down', 'up') + cars.length) % cars.length;
    if (actions.has('confirm')) this.choose(cars[this.row].id);
    else if (actions.size > 0) this.show();
  }

  private show(): void {
    const { cars } = this.groups[this.group];
    const car = cars[this.row];
    const { sprite } = this.garage.spec(car.id);
    this.groupLines.forEach((line, i) => line.set(this.groups[i].name, i === this.group ? YELLOW : DIM));
    this.carLines.forEach((line, i) => {
      const chosen = i === this.row;
      line.set(cars[i] ? `${chosen ? '>' : ' '} ${cars[i].name}` : '', chosen ? BRIGHT : DIM);
    });
    this.picture.texture = this.sprites.get(sprite);
    const facts = [
      car.name,
      `${car.horsepower} hp, ${car.mass} kg`,
      `0-100 in ${car.sprint.toFixed(1)} s`,
      `100-0 in ${Math.round(car.stop)} m`,
      `${car.topKmh} km/h`,
      DRIVE_NAMES[car.drive],
      ENGINE_NAMES[car.engine],
      this.sprites.isStandIn(sprite) ? 'picture follows' : '',
    ];
    this.facts.forEach((line, i) => line.set(facts[i], i === 0 ? BRIGHT : i === FACTS - 1 ? DIM : '#d5d6db'));
  }
}
