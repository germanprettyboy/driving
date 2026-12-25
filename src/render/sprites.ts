import { Rectangle, Texture, type TextureSource } from 'pixi.js';
import type { ArtBundle } from '../city/bundle.ts';
import type { Car } from '../physics/cars.ts';
import { spriteOf } from '../physics/handling.ts';
import type { Garage } from '../physics/garage.ts';
import type { Point } from '../physics/polygon.ts';
import { drawBus, isBusArt } from './bus-art.ts';
import { blankCar, brakeLights, exhaustTips, repaintCar, turnRight, unlit, withoutShadow, type Pixels } from './car-art.ts';
import { pixelTexture } from './pixel-texture.ts';
import font from '../../assets/sprites/ui/font.json';

/** `sprites` is drawn by tools/make-sprites.ts, the other folders hold finished art. Cars may be missing. */
const files = import.meta.glob<string>(
  ['/assets/sprites/**/*.png', '/assets/props/*.png', '/assets/cars/*.png', '/assets/roofs/*.png'],
  { eager: true, query: '?url', import: 'default' },
);

/** Whether there is a finished picture of a car. */
export function isDrawn(car: Car): boolean {
  return `/assets/${spriteOf(car)}.png` in files;
}

const ATLAS_SIZE = 2048;
/** These repeat across large surfaces or are large themselves and therefore get a texture of their own. */
const OWN_TEXTURE = ['ground/', 'roofs/'];

async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

interface Picture {
  name: string;
  image: HTMLImageElement | HTMLCanvasElement;
}

function paper(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas is not available');
  return context;
}

function readPixels(image: HTMLImageElement): Pixels {
  const context = paper(image.width, image.height);
  context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, rgba: context.getImageData(0, 0, image.width, image.height).data };
}

function toCanvas({ width, height, rgba }: Pixels): HTMLCanvasElement {
  const context = paper(width, height);
  const data = context.createImageData(width, height);
  data.data.set(rgba);
  context.putImageData(data, 0, 0);
  return context.canvas;
}

function sharpen(source: TextureSource): void {
  source.scaleMode = 'nearest';
}

/** All sprites, packed into as few textures as possible so that the graphics card can draw many in one go. */
export class SpriteLibrary {
  private readonly textures = new Map<string, Texture>();
  private readonly glyphs = new Map<string, Texture>();
  /** Pictures of the things in a city that loads piece by piece. */
  city: ArtBundle | null = null;
  private readonly standIns = new Set<string>();
  private readonly tips = new Map<string, Point[]>();
  private readonly drawn = new Map<string, { car: Pixels; lights: Pixels }>();

  /** There are thousands of props, so only those named in `props` are loaded; everything else need not wait for that list. */
  static async load(garage: Garage, props: Promise<ReadonlySet<string>>): Promise<SpriteLibrary> {
    const library = new SpriteLibrary();
    const driving = new Set(garage.fleet.flatMap(({ sprite }) => sprite ?? []));
    const loaded = await Promise.all(Object.entries(files).map(async ([path, url]) => {
      const name = path.replace('/assets/', '').replace('sprites/', '').replace('.png', '');
      if (name.startsWith('props/') && !driving.has(name) && !(await props).has(name)) return [];
      return [{ name, image: await loadImage(url) }];
    }));
    const images = loaded.flat();
    const standsAlone = (name: string): boolean => OWN_TEXTURE.some((folder) => name.startsWith(folder));
    for (const { name, image } of images.filter((entry) => standsAlone(entry.name))) {
      const texture = Texture.from(image);
      sharpen(texture.source);
      texture.source.addressMode = 'repeat';
      library.textures.set(name, texture);
    }
    const loose = images.filter(({ name }) => !standsAlone(name) && !name.startsWith('cars/') && !driving.has(name));
    library.pack([...loose, ...library.drawCars(garage, new Map(images.map(({ name, image }) => [name, image])))]);
    library.cutFont();
    return library;
  }

  has(name: string): boolean {
    return this.textures.has(name);
  }

  /** Whether a car still waits for its picture. */
  isStandIn(name: string): boolean {
    return this.standIns.has(name);
  }

  /** Where flames leave a car, seen from its middle, x forward. */
  exhausts(name: string): readonly Point[] {
    return this.tips.get(name) ?? [];
  }

  /** Plain pixels of an intact car that faces right, for bending it. */
  carPixels(name: string): Pixels {
    return this.pixelsOf(name).car;
  }

  lightPixels(name: string): Pixels {
    return this.pixelsOf(name).lights;
  }

  get(name: string): Texture {
    const texture = this.textures.get(name);
    if (!texture) throw new Error(`Sprite ${name}.png is missing in assets`);
    return texture;
  }

  /** Hands over a texture as soon as it is there: at once, or when it was fetched from the pictures of the city. */
  lend(name: string, use: (texture: Texture) => void): void {
    const found = this.textures.get(name);
    if (found) return use(found);
    if (!this.city) throw new Error(`Sprite ${name}.png is missing in assets`);
    this.city.get(name).then(({ width, height, pixels }) => {
      let texture = this.textures.get(name);
      if (!texture) this.textures.set(name, texture = pixelTexture({ width, height, rgba: new Uint8ClampedArray(pixels.buffer) }));
      use(texture);
    }, (error: unknown) => console.error(error));
  }

  glyph(character: string): Texture | undefined {
    return this.glyphs.get(character);
  }

  /** The same car in another colour. Made when somebody is first seen in it. */
  painted(name: string, paint: number): string {
    if (paint === 0 || !name.startsWith('cars/') || this.standIns.has(name)) return name;
    const other = `${name}~${paint}`;
    if (!this.textures.has(other)) {
      const { car, lights } = this.pixelsOf(name);
      const pixels = repaintCar(car, paint);
      this.drawn.set(other, { car: pixels, lights });
      this.tips.set(other, this.tips.get(name) ?? []);
      this.textures.set(other, pixelTexture(pixels));
      this.textures.set(`${other}_brake`, this.get(`${name}_brake`));
    }
    return other;
  }

  private pixelsOf(name: string): { car: Pixels; lights: Pixels } {
    const found = this.drawn.get(name);
    if (!found) throw new Error(`${name} is not a car`);
    return found;
  }

  /** Turns car pictures to the right, adds brake lights and fills in for missing ones. */
  private drawCars(garage: Garage, art: ReadonlyMap<string, HTMLImageElement>): Picture[] {
    const groups = [...new Set(garage.fleet.map(({ group }) => group))];
    const bus = (name: string, wide: number): Pixels => {
      const { width, height, pixels } = drawBus(name, wide);
      return { width, height, rgba: new Uint8ClampedArray(pixels.buffer) };
    };
    return garage.fleet.flatMap((car) => {
      const { sprite, trailer } = garage.spec(car.id);
      const image = art.get(sprite);
      const isBus = isBusArt(sprite);
      if (!image && !isBus) this.standIns.add(sprite);
      const pixels = isBus ? bus(sprite, car.width) : image ? (car.sprite ? withoutShadow(readPixels(image)) : turnRight(readPixels(image))) : blankCar(car.length, car.width, groups.indexOf(car.group));
      this.tips.set(sprite, exhaustTips(pixels).map(({ x, y }) => ({ x: x - pixels.width / 2, y: y + 0.5 - pixels.height / 2 })));
      // Only the last part of a bus has lamps at its end.
      const lights = trailer ? unlit(pixels) : brakeLights(pixels);
      this.drawn.set(sprite, { car: pixels, lights });
      const rear = trailer && bus(trailer.sprite, trailer.width);
      return [
        { name: sprite, image: toCanvas(pixels) },
        { name: `${sprite}_brake`, image: toCanvas(lights) },
        ...(rear ? [{ name: trailer.sprite, image: toCanvas(rear) }, { name: `${trailer.sprite}_brake`, image: toCanvas(brakeLights(rear)) }] : []),
      ];
    });
  }

  /** Places images on shelves, tallest first, and starts another sheet when one is full. */
  private pack(images: Picture[]): void {
    let context = paper(ATLAS_SIZE, ATLAS_SIZE);
    let places: { name: string; frame: Rectangle }[] = [];
    const finish = (): void => {
      const { source } = Texture.from(context.canvas);
      sharpen(source);
      for (const { name, frame } of places) this.textures.set(name, new Texture({ source, frame }));
    };
    let x = 1;
    let y = 1;
    let shelf = 0;
    for (const { name, image } of [...images].sort((a, b) => b.image.height - a.image.height)) {
      if (x + image.width + 1 > ATLAS_SIZE) {
        x = 1;
        y += shelf + 1;
        shelf = 0;
      }
      if (image.width + 2 > ATLAS_SIZE || image.height + 2 > ATLAS_SIZE) throw new Error(`Sprite ${name} is larger than a sheet`);
      if (y + image.height + 1 > ATLAS_SIZE) {
        finish();
        context = paper(ATLAS_SIZE, ATLAS_SIZE);
        places = [];
        [x, y, shelf] = [1, 1, 0];
      }
      context.drawImage(image, x, y);
      places.push({ name, frame: new Rectangle(x, y, image.width, image.height) });
      x += image.width + 1;
      shelf = Math.max(shelf, image.height);
    }
    finish();
  }

  private cutFont(): void {
    const sheet = this.get('ui/font');
    [...font.characters].forEach((character, index) => {
      const frame = new Rectangle(
        sheet.frame.x + (index % font.columns) * font.width,
        sheet.frame.y + Math.floor(index / font.columns) * font.height,
        font.width,
        font.height,
      );
      this.glyphs.set(character, new Texture({ source: sheet.source, frame }));
    });
  }
}

export const GLYPH_WIDTH = font.width;
export const GLYPH_HEIGHT = font.height;
