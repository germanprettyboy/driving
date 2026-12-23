import { BufferImageSource, Texture } from 'pixi.js';
import type { Pixels } from './car-art.ts';

function premultiply(rgba: Pixels['rgba'], resource: Uint8Array): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    for (let k = 0; k < 3; k++) resource[i + k] = (rgba[i + k] * alpha) / 255;
    resource[i + 3] = alpha;
  }
}

/** A texture from plain pixels, for pictures that are worked out during play. Destroy it together with its source. */
export function pixelTexture({ width, height, rgba }: Pixels): Texture {
  const resource = new Uint8Array(rgba.length);
  premultiply(rgba, resource);
  const source = new BufferImageSource({ resource, width, height, format: 'rgba8unorm', scaleMode: 'nearest', alphaMode: 'premultiplied-alpha' });
  return new Texture({ source });
}

/** Puts other pixels of the same size into such a texture. */
export function repaint({ source }: Texture, { rgba }: Pixels): void {
  premultiply(rgba, source.resource as Uint8Array);
  source.update();
}
