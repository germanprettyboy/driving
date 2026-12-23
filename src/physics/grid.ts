/** A rectangle along the axes, such as the bounds of a polygon. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Entry<T> {
  item: T;
  bounds: Readonly<Bounds>;
  /** Cells the item was put into, even if its bounds move later. */
  keys: number[];
  stamp: number;
}

/** Uniform grid that finds items near a rectangle. */
export class SpatialGrid<T> {
  private readonly cells = new Map<number, Entry<T>[]>();
  private readonly entries = new Map<T, Entry<T>>();
  private readonly cellSize: number;
  private stamp = 0;

  constructor(cellSize: number) {
    this.cellSize = cellSize;
  }

  get size(): number {
    return this.entries.size;
  }

  has(item: T): boolean {
    return this.entries.has(item);
  }

  clear(): void {
    for (const { keys } of this.entries.values()) for (const key of keys) (this.cells.get(key) as Entry<T>[]).length = 0;
    this.entries.clear();
  }

  insert(item: T, bounds: Readonly<Bounds>): void {
    const entry: Entry<T> = { item, bounds, keys: [], stamp: 0 };
    this.entries.set(item, entry);
    this.eachCell(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, (key) => {
      entry.keys.push(key);
      const cell = this.cells.get(key);
      if (cell) cell.push(entry);
      else this.cells.set(key, [entry]);
    });
  }

  remove(item: T): void {
    const entry = this.entries.get(item);
    if (!entry) return;
    this.entries.delete(item);
    for (const key of entry.keys) {
      const cell = this.cells.get(key) as Entry<T>[];
      cell.splice(cell.indexOf(entry), 1);
    }
  }

  /** Calls `visit` once for every item whose bounds touch the rectangle. `visit` must not change the grid. */
  query(minX: number, minY: number, maxX: number, maxY: number, visit: (item: T) => void): void {
    const stamp = ++this.stamp;
    this.eachCell(minX, minY, maxX, maxY, (key) => {
      const cell = this.cells.get(key);
      if (!cell) return;
      for (const entry of cell) {
        if (entry.stamp === stamp) continue;
        entry.stamp = stamp;
        const { bounds } = entry;
        if (bounds.minX <= maxX && minX <= bounds.maxX && bounds.minY <= maxY && minY <= bounds.maxY) {
          visit(entry.item);
        }
      }
    });
  }

  private eachCell(minX: number, minY: number, maxX: number, maxY: number, use: (key: number) => void): void {
    const x0 = Math.floor(minX / this.cellSize);
    const x1 = Math.floor(maxX / this.cellSize);
    const y0 = Math.floor(minY / this.cellSize);
    const y1 = Math.floor(maxY / this.cellSize);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) use((y + 32768) * 65536 + (x + 32768));
    }
  }
}
