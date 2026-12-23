import type { Garage } from '../physics/garage.ts';
import type { Handling } from '../physics/handling.ts';
import { SHARED_FIELDS, TUNING_FIELDS, type TuningKey } from '../physics/vehicle-spec.ts';

const STYLE = `
  .tuning { position: fixed; right: 12px; top: 12px; width: 300px; max-height: calc(100vh - 24px); overflow: auto;
    background: #14151ce6; color: #e8e8ee; font: 12px/1.35 ui-monospace, Menlo, monospace; padding: 12px; border: 1px solid #3b3e4c; }
  .tuning[hidden] { display: none; }
  .tuning h2 { font-size: 13px; margin: 0 0 8px; color: #ffd23e; }
  .tuning label { display: grid; grid-template-columns: 1fr auto; margin: 0 0 6px; }
  .tuning small { grid-column: 1 / -1; color: #9a9dab; }
  .tuning input { grid-column: 1 / -1; width: 100%; margin: 2px 0 0; accent-color: #ffd23e; }
  .tuning output.own { color: #ffd23e; }
  .tuning label:first-of-type { margin-top: 10px; }
  .tuning label[hidden] { display: none; }
  .tuning button[aria-pressed='true'] { border-color: #ffd23e; color: #ffd23e; }
  .tuning button { font: inherit; color: inherit; background: #2a2d3a; border: 1px solid #4a4e60; padding: 5px 9px; margin: 4px 6px 0 0; cursor: pointer; }
  .tuning p { margin: 8px 0 0; min-height: 1.4em; color: #9dff8a; }
`;

/** Sliders that change one car or all cars while driving. Yellow numbers were set by hand for this car. */
export class TuningPanel {
  private readonly root = document.createElement('section');
  private readonly heading = document.createElement('h2');
  private readonly message = document.createElement('p');
  private readonly refreshers: (() => void)[] = [];
  private readonly garage: Garage;
  private id: string;
  private everyCar = false;
  private saved: Handling;

  constructor(garage: Garage, id: string) {
    this.garage = garage;
    this.id = id;
    this.saved = structuredClone(garage.handling);
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    this.root.className = 'tuning';
    this.root.hidden = true;
    this.root.append(this.heading);
    for (const everyCar of [false, true]) {
      const button = this.addButton(everyCar ? 'All cars' : 'This car', () => {
        this.everyCar = everyCar;
        this.refresh();
      });
      this.refreshers.push(() => button.setAttribute('aria-pressed', String(this.everyCar === everyCar)));
    }
    for (const field of TUNING_FIELDS) this.addSlider(field);
    this.addButton('Undo changes', () => this.apply(structuredClone(this.saved)));
    this.addButton('Back to data sheet', () => {
      const { [this.id]: _, ...cars } = this.garage.handling.cars;
      this.apply({ ...this.garage.handling, cars });
    });
    this.addButton('Copy values', () => {
      void navigator.clipboard.writeText(this.json()).then(() => this.say('Copied.'));
    });
    // Vite looks for exactly this expression, so it must not be destructured.
    const hot = import.meta.hot;
    if (hot) {
      hot.on('tuning:saved', (reply: { ok: boolean; message?: string }) => {
        if (reply.ok) this.saved = structuredClone(this.garage.handling);
        this.say(reply.ok ? 'Saved to data/vehicles.json.' : (reply.message ?? 'Saving failed.'));
      });
      this.addButton('Save to file', () => hot.send('tuning:save', this.garage.handling));
    }
    this.root.append(this.message);
    document.body.append(this.root);
    this.refresh();
  }

  set visible(value: boolean) {
    this.root.hidden = !value;
    if (value) this.refresh();
  }

  /** Turns to another car. */
  show(id: string): void {
    this.id = id;
    this.refresh();
  }

  private addSlider({ key, label: text, help: hint, min, max, step }: (typeof TUNING_FIELDS)[number]): void {
    const label = document.createElement('label');
    const name = document.createElement('span');
    const output = document.createElement('output');
    const input = document.createElement('input');
    const help = document.createElement('small');
    name.textContent = text;
    help.textContent = hint;
    input.type = 'range';
    Object.assign(input, { min: String(min), max: String(max), step: String(step) });
    const shared = SHARED_FIELDS.find((field) => field.key === key);
    this.refreshers.push(() => {
      const { handling } = this.garage;
      const value = this.everyCar && shared ? handling.all[shared.key] : this.garage.spec(this.id)[key];
      label.hidden = this.everyCar && !shared;
      input.value = output.textContent = String(value);
      output.classList.toggle('own', !this.everyCar && handling.cars[this.id]?.[key] !== undefined);
    });
    input.addEventListener('input', () => {
      const { handling } = this.garage;
      const value = Number(input.value);
      if (this.everyCar) this.apply({ ...handling, all: { ...handling.all, [key]: value } });
      else this.apply({ ...handling, cars: { ...handling.cars, [this.id]: this.withOwn(key, value) } });
    });
    // Give the arrow keys back to the car.
    input.addEventListener('change', () => input.blur());
    label.append(name, output, help, input);
    this.root.append(label);
  }

  private withOwn(key: TuningKey, value: number): Handling['cars'][string] {
    return { ...this.garage.handling.cars[this.id], [key]: value };
  }

  private apply(handling: Handling): void {
    this.garage.handling = handling;
    this.refresh();
  }

  private refresh(): void {
    this.heading.textContent = this.everyCar ? 'All cars: handling' : `${this.garage.spec(this.id).name}: handling`;
    for (const refresh of this.refreshers) refresh();
  }

  private say(text: string): void {
    this.message.textContent = text;
  }

  private json(): string {
    return JSON.stringify(this.garage.handling, null, 2);
  }

  private addButton(text: string, run: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.addEventListener('click', () => {
      run();
      button.blur();
    });
    this.root.append(button);
    return button;
  }
}
