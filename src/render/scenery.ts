import { Container, FillPattern, Graphics, Sprite } from 'pixi.js';
import { createRng } from '../core/rng.ts';
import { BANK, type Bridge } from '../map/bridges.ts';
import { boundsOf } from '../map/junctions.ts';
import { BARRIER_THICKNESS } from '../map/load.ts';
import { convexHull, convexParts, thickLine } from '../map/shape.ts';
import type { Building, Catalog, GameMap } from '../map/types.ts';
import { SpatialGrid } from '../physics/grid.ts';
import type { Point } from '../physics/polygon.ts';
import { PaintLayer } from './paint-layer.ts';
import type { PixelStage } from './pixel-stage.ts';
import type { SpriteLibrary } from './sprites.ts';

/** Shadow offset per unit of height; the sun stands in the north-west. */
const SHADOW_X = 0.42;
const SHADOW_Y = 0.55;
const TREE_HEIGHT = 24;
const DECK_HEIGHT = 90;
const PIECES_TOGETHER = 24;


interface Piece {
  view: Container;
  /** Later pieces cover earlier ones. */
  order: number;
}

/**
 * Things of one layer that never move. Only those in sight are part of the picture, because PixiJS looks at
 * every child in every frame, hidden or not, and a city has tens of thousands.
 */
class Shelf {
  readonly view = new Container();
  private readonly pieces = new SpatialGrid<Piece>(640);
  private shown: Piece[] = [];

  add(view: Container, points: readonly Point[], margin: number): void {
    const { minX, minY, maxX, maxY } = boundsOf(points);
    this.pieces.insert({ view, order: this.pieces.size }, { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin });
  }

  show(minX: number, minY: number, maxX: number, maxY: number): void {
    const near: Piece[] = [];
    this.pieces.query(minX, minY, maxX, maxY, (piece) => near.push(piece));
    near.sort((a, b) => a.order - b.order);
    if (near.length === this.shown.length && near.every((piece, i) => piece === this.shown[i])) return;
    this.shown = near;
    this.view.removeChildren();
    for (const { view } of near) this.view.addChild(view);
  }
}

/** Draws everything that never moves. */
export class Scenery {
  private readonly ground = new Shelf();
  /** Barriers and trunks, above the road markings. */
  private readonly standing = new Shelf();
  private readonly shade = new Shelf();
  private readonly roofs = new Shelf();
  private readonly patterns = new Map<string, FillPattern>();
  private readonly sprites: SpriteLibrary;
  private readonly paint: PaintLayer;

  constructor(map: GameMap, catalog: Catalog, sprites: SpriteLibrary, stage: PixelStage) {
    this.sprites = sprites;
    const surface = (name: string): FillPattern => this.pattern(`ground/${catalog.surfaces[name].texture}`);

    const beyond = 1000;
    const base = new Graphics()
      .rect(-beyond, -beyond, map.width + beyond * 2, map.height + beyond * 2)
      .fill(surface(map.baseSurface));
    this.paint = new PaintLayer(map.markings, catalog.markings);
    stage.ground.world.addChild(base, this.ground.view, this.paint.view, this.standing.view);
    stage.shade.world.addChild(this.shade.view);
    stage.roofs.world.addChild(this.roofs.view);
    for (const area of map.areas) {
      this.ground.add(new Graphics().poly(area.points).fill(surface(area.surface)), area.points, 0);
    }

    for (const { surface: name, polygons } of map.ground) this.addGround(polygons, surface(name));

    for (const { kind, x, y, angle } of map.props) {
      const { flat, sprite } = catalog.props[kind];
      if (flat) this.addSprite(this.standing, sprite, x, y).rotation = angle;
    }

    for (const { kind, points, level } of map.barriers) {
      if (level === -1) continue;
      const view = new Graphics();
      const colours = kind === 'rail' ? ['#565b66', '#c9ced6'] : ['#6b675f', '#b4aea2'];
      for (const box of thickLine(points, BARRIER_THICKNESS)) view.poly(box).fill(colours[0]);
      for (const box of thickLine(points, BARRIER_THICKNESS - 5)) view.poly(box).fill(colours[1]);
      this.standing.add(view, points, BARRIER_THICKNESS);
    }

    for (const bridge of map.bridges) this.addBridgeShade(bridge);
    map.buildings.forEach((building, index) => this.addBuilding(building, index));
    for (const { kind, x, y } of map.props) {
      const { fixed, sprite, canopy } = catalog.props[kind];
      if (fixed) this.addSprite(this.standing, sprite, x, y);
      if (!canopy) continue;
      const shadow = this.addSprite(this.shade, canopy, x + TREE_HEIGHT * SHADOW_X, y + TREE_HEIGHT * SHADOW_Y);
      shadow.tint = 0x000000;
      this.addSprite(this.roofs, canopy, x, y);
    }
  }

  /** Keeps only what touches the given rectangle in the picture. */
  cull(minX: number, minY: number, maxX: number, maxY: number): void {
    this.paint.update(minX, minY, maxX, maxY);
    for (const shelf of [this.ground, this.standing, this.shade, this.roofs]) shelf.show(minX, minY, maxX, maxY);
  }

  private pattern(name: string): FillPattern {
    let pattern = this.patterns.get(name);
    if (!pattern) {
      pattern = new FillPattern({ texture: this.sprites.get(name), repetition: 'repeat', textureSpace: 'global' });
      this.patterns.set(name, pattern);
    }
    return pattern;
  }

  private addSprite(shelf: Shelf, name: string, x: number, y: number): Sprite {
    const texture = this.sprites.get(name);
    const sprite = new Sprite({ texture, anchor: 0.5, x: Math.round(x), y: Math.round(y) });
    shelf.add(sprite, [{ x, y }], Math.max(texture.width, texture.height));
    return sprite;
  }

  /** Long roads come in pieces, so that only what is near gets drawn. */
  private addGround(polygons: readonly Point[][], fill: FillPattern): void {
    for (let i = 0; i < polygons.length; i += PIECES_TOGETHER) {
      const together = polygons.slice(i, i + PIECES_TOGETHER);
      const view = new Graphics();
      for (const polygon of together) view.poly(polygon);
      this.ground.add(view.fill(fill), together.flat(), 0);
    }
  }

  private addBuilding(building: Building, seed: number): void {
    this.addShadow(building);
    const { style, picture } = building;
    if (picture) {
      const { width, height } = this.sprites.get(`roofs/${style}`);
      const place = (shelf: Shelf, x: number, y: number): Sprite => {
        const sprite = this.addSprite(shelf, `roofs/${style}`, x, y);
        // Odd sizes have their middle between two pixels.
        sprite.position.set(Math.round(x - width / 2) + width / 2, Math.round(y - height / 2) + height / 2);
        sprite.scale.set(picture.turned !== picture.mirrored ? -1 : 1, picture.turned ? -1 : 1);
        return sprite;
      };
      place(this.roofs, picture.x, picture.y);
      // Canopies are not solid, so the shadow of the ground plan leaves them out.
      place(this.shade, picture.x + building.height * SHADOW_X, picture.y + building.height * SHADOW_Y).tint = 0x000000;
      return;
    }
    const [points] = building.parts;
    const view = new Graphics().poly(points).fill(this.pattern(`roofs/${style}`));
    if (style === 'tiles' && points.length === 4) addRidge(view, points);
    view.poly(points).stroke({ width: 6, color: '#33323a', alignment: 1 });
    if (style !== 'tiles') {
      view.poly(points).stroke({ width: 3, color: '#d0cbbf', alignment: 1 });
      addRoofBoxes(view, points, seed);
    }
    this.roofs.add(view, points, 5);
  }

  /** The banks grow towards the span, and their shade with them. */
  private addBridgeShade({ over, from, to, half }: Bridge): void {
    const view = new Graphics();
    const all: Point[] = [];
    const height = (s: number): number => DECK_HEIGHT * Math.min(Math.max(1 - Math.max(from - s, s - to) / BANK, 0), 1);
    const step = BANK / 8;
    for (const side of [1, -1]) {
      const { dx, dy } = over.path.at((from + to) / 2);
      // Only on the side turned away from the sun.
      if ((-dy * SHADOW_X + dx * SHADOW_Y) * side <= 0.05) continue;
      const rows: [Point, Point][] = [];
      for (let s = from - BANK; s < to + BANK + step; s += step) {
        const edge = over.path.beside(Math.min(s, to + BANK), side * half);
        const high = height(s);
        rows.push([edge, { x: edge.x + high * SHADOW_X, y: edge.y + high * SHADOW_Y }]);
      }
      for (let i = 0; i + 1 < rows.length; i++) view.poly([rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]]);
      all.push(...rows.flat());
    }
    if (all.length > 0) this.shade.add(view.fill('#000000'), all, 0);
  }

  /** The area between every convex part of the ground plan and its copy moved away from the sun. */
  private addShadow({ parts, height }: Building): void {
    const shadow = new Graphics();
    const hulls = parts.flatMap(convexParts).map((part) =>
      convexHull([...part, ...part.map((p) => ({ x: p.x + height * SHADOW_X, y: p.y + height * SHADOW_Y }))]));
    for (const hull of hulls) shadow.poly(hull);
    this.shade.add(shadow.fill('#000000'), hulls.flat(), 0);
  }
}

/** Darkens the far half of a pitched roof and draws the ridge. */
function addRidge(view: Graphics, points: readonly Point[]): void {
  const [a, b, c, d] = points;
  const wide = Math.hypot(b.x - a.x, b.y - a.y) >= Math.hypot(d.x - a.x, d.y - a.y);
  const middle = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const start = wide ? middle(a, d) : middle(a, b);
  const end = wide ? middle(b, c) : middle(d, c);
  view.poly(wide ? [start, end, c, d] : [start, b, c, end]).fill({ color: '#000000', alpha: 0.2 });
  view.moveTo(start.x, start.y).lineTo(end.x, end.y).stroke({ width: 4, color: '#d98a6a' });
}

/** Scatters vents and skylights over a flat roof. */
function addRoofBoxes(view: Graphics, points: readonly Point[], seed: number): void {
  if (points.length !== 4) return;
  const random = createRng(seed * 97 + 5);
  const [a, b, , d] = points;
  const at = (u: number, v: number): Point => ({
    x: Math.round(a.x + (b.x - a.x) * u + (d.x - a.x) * v),
    y: Math.round(a.y + (b.y - a.y) * u + (d.y - a.y) * v),
  });
  const area = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(d.x - a.x, d.y - a.y);
  const count = Math.min(Math.floor(area / 26000) + 1, 7);
  const taken: Point[] = [];
  for (let i = 0; i < count; i++) {
    const { x, y } = at(0.16 + random() * 0.6, 0.2 + random() * 0.5);
    if (taken.some((p) => Math.abs(p.x - x) < 55 && Math.abs(p.y - y) < 50)) continue;
    taken.push({ x, y });
    if (random() < 0.45) {
      view.rect(x, y, 35, 22).fill('#1e3048').rect(x + 2, y + 2, 14, 18).fill('#5a7c9c').rect(x + 19, y + 2, 14, 18).fill('#4c6c8c');
      view.poly([x + 2, y + 2, x + 9, y + 2, x + 2, y + 12]).poly([x + 19, y + 2, x + 26, y + 2, x + 19, y + 12]).fill('#8cb4d2');
    } else {
      view.rect(x + 6, y + 6, 28, 28).fill('#3a3a42').rect(x, y, 28, 28).fill('#5e646e').rect(x + 1, y + 1, 26, 26).fill('#969ca4');
      view.rect(x + 1, y + 1, 26, 1).rect(x + 1, y + 1, 1, 26).fill('#c8cdd2').circle(x + 14, y + 14, 10).fill('#5e646e').circle(x + 14, y + 14, 8).fill('#24262c');
      view.rect(x + 13, y + 6, 2, 16).rect(x + 6, y + 13, 16, 2).fill('#969ca4');
    }
  }
}
