import { Sprite } from 'pixi.js';
import type { Action } from '../input/input.ts';
import type { Car } from '../physics/cars.ts';
import type { Garage } from '../physics/garage.ts';
import { PixelText } from '../render/pixel-text.ts';
import type { SpriteLibrary } from '../render/sprites.ts';
import type { View } from '../render/view.ts';
import { Sheet } from './screens.ts';

const DRIVE_NAMES: Record<Car['drive'], string> = { RWD: 'rear-wheel drive', AWD: 'all-wheel drive', FWD: 'front-wheel drive' };
const ENGINE_NAMES: Record<Car['engine'], string> = {
  front: 'engine in front', mid: 'mid engine', rear: 'engine in the rear', electric: 'electric',
};
const ROW = 14;
const FACTS = 8;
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

  constructor(sprites: SpriteLibrary, garage: Garage, choose: (id: string) => void) {
    super();
    this.sprites = sprites;
    this.garage = garage;
    this.choose = choose;
    const names = [...new Set(garage.cars.map((car) => car.group))];
    this.groups = names.map((name) => ({ name, cars: garage.cars.filter((car) => car.group === name) }));
    const longest = Math.max(...this.groups.map(({ cars }) => cars.length));
    this.heading = this.addText(new PixelText(sprites, { size: 2, align: 'centre', colour: YELLOW })).set('choose a car');
    this.hint = this.addText(new PixelText(sprites, { align: 'centre', colour: DIM })).set('arrows: choose   enter: drive   esc: back');
    this.groupLines = names.map(() => this.addText(new PixelText(sprites)));
    this.carLines = Array.from({ length: longest }, () => this.addText(new PixelText(sprites)));
    this.facts = Array.from({ length: FACTS }, () => this.addText(new PixelText(sprites, { align: 'centre' })));
    this.root.addChild(this.picture);
  }

  override place(view: View): void {
    super.place(view);
    const middle = Math.round(view.width / 2);
    const left = middle - 200;
    const top = Math.round(view.height / 2) - 74;
    this.heading.position.set(middle, top - 34);
    this.hint.position.set(middle, top + 176);
    this.groupLines.forEach((line, i) => line.position.set(left, top + i * ROW));
    this.carLines.forEach((line, i) => line.position.set(left + 124, top + i * ROW));
    this.picture.position.set(middle + 126, top + 26);
    this.facts.forEach((line, i) => line.position.set(middle + 126, top + 58 + i * ROW));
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
