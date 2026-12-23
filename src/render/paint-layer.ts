import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { PaintTiles, rasterise } from '../markings/raster.ts';
import type { MarkingPlan } from '../markings/plan.ts';
import type { MarkingSpec } from '../markings/spec.ts';

/** Edge length of one tile in art pixels. */
const TILE = 512;
/** Tiles kept in memory, one megabyte each. The largest picture shows about 20. */
const LIMIT = 48;

interface Tile {
  column: number;
  row: number;
  /** Null where nothing is painted. */
  sprite: Sprite | null;
  lastSeen: number;
}

/** Road markings, drawn pixel by pixel shortly before they come into view. */
export class PaintLayer {
  readonly view = new Container();
  private readonly source: PaintTiles;
  private readonly spec: MarkingSpec;
  private readonly tiles = new Map<string, Tile>();
  private frame = 0;

  constructor(plan: MarkingPlan, spec: MarkingSpec) {
    this.source = new PaintTiles(plan.paints, TILE);
    this.spec = spec;
  }

  update(minX: number, minY: number, maxX: number, maxY: number): void {
    this.frame++;
    const [x0, x1] = [Math.floor(minX / TILE), Math.floor(maxX / TILE)];
    const [y0, y1] = [Math.floor(minY / TILE), Math.floor(maxY / TILE)];
    let ahead: [number, number] | null = null;
    for (let row = y0 - 1; row <= y1 + 1; row++) {
      for (let column = x0 - 1; column <= x1 + 1; column++) {
        const inView = row >= y0 && row <= y1 && column >= x0 && column <= x1;
        const known = this.tiles.get(`${column},${row}`);
        if (known) known.lastSeen = this.frame;
        else if (inView) this.draw(column, row);
        else ahead ??= [column, row];
      }
    }
    // One tile of the surrounding ring per frame spreads the work out.
    if (ahead) this.draw(...ahead);
    if (this.tiles.size > LIMIT) this.forgetOldest();
    for (const { column, row, sprite } of this.tiles.values()) {
      if (sprite) sprite.visible = column >= x0 && column <= x1 && row >= y0 && row <= y1;
    }
  }

  private draw(column: number, row: number): void {
    const paints = this.source.at(column, row);
    const tile: Tile = { column, row, sprite: null, lastSeen: this.frame };
    this.tiles.set(`${column},${row}`, tile);
    if (paints.length === 0) return;
    const rgba = new Uint8Array(TILE * TILE * 4);
    if (!rasterise(rgba, TILE, TILE, column * TILE, row * TILE, paints, this.spec.colours)) return;
    const source = new BufferImageSource({
      resource: rgba, width: TILE, height: TILE, format: 'rgba8unorm', scaleMode: 'nearest', alphaMode: 'premultiplied-alpha',
    });
    tile.sprite = new Sprite({ texture: new Texture({ source }), x: column * TILE, y: row * TILE });
    this.view.addChild(tile.sprite);
  }

  private forgetOldest(): void {
    const old = [...this.tiles].filter(([, tile]) => tile.lastSeen < this.frame).sort(([, a], [, b]) => a.lastSeen - b.lastSeen);
    for (const [key, { sprite }] of old.slice(0, this.tiles.size - LIMIT)) {
      sprite?.destroy({ texture: true, textureSource: true });
      this.tiles.delete(key);
    }
  }
}
