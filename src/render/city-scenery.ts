import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { BLOCK } from '../city/draw.ts';
import type { CityLink } from '../city/link.ts';
import type { BlockPictures } from '../city/worker.ts';
import type { PixelStage } from './pixel-stage.ts';

/** Blocks that stay in memory, and those that may be handed to the graphics card in one frame. */
const KEPT = 72;
const PER_FRAME = 2;
/** Blocks are drawn this many px before they come into the picture, and where the player will be after so many seconds. */
const AHEAD = 260;
const SECONDS = 0.9;
/** What shows while the workers have not drawn a block yet. */
const MISSING = 0x77805f;

interface Block {
  column: number;
  row: number;
  inside: boolean;
  views: { layer: Container; view: Sprite }[];
  /** Pictures that were drawn but not shown yet. */
  fresh: BlockPictures | null;
  used: number;
  shown: boolean;
}

function textureOf(pixels: Uint8Array): Texture {
  // Every pixel is either solid or empty, so there is nothing to multiply.
  return new Texture({ source: new BufferImageSource({ resource: pixels, width: BLOCK, height: BLOCK, format: 'rgba8unorm', scaleMode: 'nearest', alphaMode: 'premultiplied-alpha' }) });
}

/** The city as pictures of 25 x 25 m that workers draw shortly before they are needed. */
export class CityScenery {
  /** Wipes away what passes below bridges. */
  readonly decks = new Container();
  /** Whether the player is in a tunnel and sees what is below the city. */
  inside = false;
  private readonly link: CityLink;
  private readonly blocks = new Map<string, Block>();
  private readonly layers: { ground: Container; roofs: Container; shade: Container };
  private readonly missing = new Container();
  private frame = 0;
  private asked = 0;

  constructor(link: CityLink, stage: PixelStage) {
    this.link = link;
    this.layers = { ground: new Container(), roofs: new Container(), shade: new Container() };
    stage.ground.world.addChild(this.missing, this.layers.ground);
    stage.shade.world.addChild(this.layers.shade);
    stage.roofs.world.addChild(this.layers.roofs);
  }

  /** Whether every block in the picture is there. */
  isComplete(minX: number, minY: number, maxX: number, maxY: number): boolean {
    for (const [column, row] of this.blocksIn(minX, minY, maxX, maxY)) if (!this.blocks.get(this.key(column, row))?.views.length) return false;
    return true;
  }

  update(minX: number, minY: number, maxX: number, maxY: number, vx: number, vy: number): void {
    this.frame++;
    this.missing.removeChildren().forEach((view) => view.destroy());
    let uploads = PER_FRAME;
    const visible = new Set<Block>();
    for (const [column, row] of this.blocksIn(minX, minY, maxX, maxY)) {
      const block = this.blocks.get(this.key(column, row));
      if (block?.fresh) {
        // Without a picture there would be a hole, so these do not wait.
        this.unpack(block);
        uploads--;
      }
      if (block && block.views.length > 0) visible.add(block);
      else {
        const hole = new Sprite({ texture: Texture.WHITE, width: BLOCK, height: BLOCK, tint: this.inside ? 0x0c0c0f : MISSING });
        hole.position.set(column * BLOCK, row * BLOCK);
        this.missing.addChild(hole);
      }
    }
    for (const block of this.blocks.values()) {
      if (block.fresh && uploads > 0) {
        this.unpack(block);
        uploads--;
      }
      const shown = visible.has(block);
      if (shown) block.used = this.frame;
      if (shown === block.shown) continue;
      block.shown = shown;
      for (const { layer, view } of block.views) {
        if (shown) layer.addChild(view);
        else view.removeFromParent();
      }
    }
    this.askFor(minX, minY, maxX, maxY, vx, vy);
    this.tidy();
  }

  private askFor(minX: number, minY: number, maxX: number, maxY: number, vx: number, vy: number): void {
    const most = this.link.hands * 2;
    const [x, y] = [(minX + maxX) / 2 + vx * 0.3, (minY + maxY) / 2 + vy * 0.3];
    const wanted: { column: number; row: number; away: number }[] = [];
    const [dx, dy] = [vx * SECONDS, vy * SECONDS];
    for (const [column, row] of this.blocksIn(minX - AHEAD + Math.min(dx, 0), minY - AHEAD + Math.min(dy, 0), maxX + AHEAD + Math.max(dx, 0), maxY + AHEAD + Math.max(dy, 0))) {
      const block = this.blocks.get(this.key(column, row));
      if (block) block.used = this.frame;
      else wanted.push({ column, row, away: Math.hypot((column + 0.5) * BLOCK - x, (row + 0.5) * BLOCK - y) });
    }
    wanted.sort((a, b) => a.away - b.away);
    for (const { column, row } of wanted) {
      if (this.asked >= most) return;
      const block: Block = { column, row, inside: this.inside, views: [], fresh: null, used: this.frame, shown: false };
      const key = this.key(column, row);
      this.blocks.set(key, block);
      this.asked++;
      this.link.draw(column, row, this.inside).then((pictures) => {
        block.fresh = pictures;
      }, (error: unknown) => {
        // Tried again only after a while.
        console.error(error);
        setTimeout(() => this.blocks.delete(key), 3000);
      }).finally(() => this.asked--);
    }
  }

  private unpack(block: Block): void {
    const { ground, roofs, shade, decks } = block.fresh as BlockPictures;
    block.fresh = null;
    const add = (layer: Container, pixels: Uint8Array | null): Sprite | null => {
      if (!pixels) return null;
      const view = new Sprite(textureOf(pixels));
      view.position.set(block.column * BLOCK, block.row * BLOCK);
      block.views.push({ layer, view });
      return view;
    };
    add(this.layers.ground, ground);
    add(this.layers.roofs, roofs);
    add(this.layers.shade, shade);
    const deck = add(this.decks, decks);
    if (deck) deck.blendMode = 'erase';
  }

  private tidy(): void {
    if (this.blocks.size <= KEPT) return;
    const old = [...this.blocks].filter(([, { used, views }]) => used < this.frame && views.length > 0).sort(([, a], [, b]) => a.used - b.used);
    for (const [key, { views }] of old.slice(0, this.blocks.size - KEPT)) {
      for (const { view } of views) {
        view.removeFromParent();
        view.destroy({ texture: true, textureSource: true });
      }
      this.blocks.delete(key);
    }
  }

  private *blocksIn(minX: number, minY: number, maxX: number, maxY: number): Iterable<[number, number]> {
    const { columns, rows, size } = this.link.city;
    const across = size / BLOCK;
    for (let row = Math.max(Math.floor(minY / BLOCK), 0); row <= Math.min(Math.floor(maxY / BLOCK), rows * across - 1); row++) {
      for (let column = Math.max(Math.floor(minX / BLOCK), 0); column <= Math.min(Math.floor(maxX / BLOCK), columns * across - 1); column++) yield [column, row];
    }
  }

  private key(column: number, row: number): string {
    return `${column} ${row} ${this.inside}`;
  }
}
