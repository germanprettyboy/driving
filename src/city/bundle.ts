import { toTexture, type Texture } from './canvas.ts';

/** One picture in the bundle: name, width, height, where its bytes begin and how many there are. */
export type BundleEntry = [name: string, width: number, height: number, start: number, length: number];

export async function inflate(bytes: Uint8Array<ArrayBuffer>, format: 'gzip' | 'deflate'): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function fetchBytes(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return new Uint8Array(await answer.arrayBuffer());
}

/** All pictures that the city may need in one file, made by tools/city-art.ts. Each one is unpacked when it is asked for. */
export class ArtBundle {
  private readonly bytes: Uint8Array<ArrayBuffer>;
  private readonly entries: ReadonlyMap<string, BundleEntry>;
  private readonly start: number;
  private readonly known = new Map<string, Promise<Texture>>();

  constructor(bytes: Uint8Array<ArrayBuffer>) {
    this.bytes = bytes;
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    this.start = 4 + length;
    const entries = JSON.parse(new TextDecoder().decode(bytes.subarray(4, this.start))) as BundleEntry[];
    this.entries = new Map(entries.map((entry) => [entry[0], entry]));
  }

  static async load(url: string): Promise<ArtBundle> {
    return new ArtBundle(await fetchBytes(url));
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  get(name: string): Promise<Texture> {
    let found = this.known.get(name);
    if (!found) this.known.set(name, found = this.unpack(name));
    return found;
  }

  private async unpack(name: string): Promise<Texture> {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`${name}.png is missing in assets`);
    const [, width, height, start, length] = entry;
    return toTexture({ width, height, rgba: await inflate(this.bytes.slice(this.start + start, this.start + start + length), 'deflate') });
  }
}
