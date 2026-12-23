import { Container, Graphics } from 'pixi.js';
import type { Polygon } from '../physics/polygon.ts';
import type { GameRenderer } from '../render/game-renderer.ts';
import { PixelText } from '../render/pixel-text.ts';
import type { SpriteLibrary } from '../render/sprites.ts';
import type { World } from '../sim/world.ts';
import type { FrameStats } from './frame-stats.ts';

const LINES = 10;

/** Numbers in the corner, collision shapes and road lines on the ground. */
export class DebugOverlay {
  visible = false;
  private readonly text = new Container();
  private readonly lines: PixelText[];
  private readonly shapes = new Graphics();
  private untilRefresh = 0;

  constructor(renderer: GameRenderer, sprites: SpriteLibrary) {
    this.lines = Array.from({ length: LINES }, (_, i) => {
      const line = new PixelText(sprites, { colour: '#9dff8a' });
      line.position.set(6, 6 + i * 10);
      return line;
    });
    this.text.addChild(...this.lines);
    renderer.overlay.addChild(this.text);
    renderer.fine.addChild(this.shapes);
  }

  update(world: World, renderer: GameRenderer, stats: FrameStats, dt: number): void {
    this.text.visible = this.shapes.visible = this.visible;
    if (!this.visible) return;
    this.drawShapes(world, renderer);
    this.untilRefresh -= dt;
    if (this.untilRefresh > 0) return;
    this.untilRefresh = 0.25;
    const { player } = world;
    const { body } = player;
    const { fps, low, simulation, drawing } = stats.summary();
    const texts = [
      `fps ${fps.toFixed(0)}  1% low ${low.toFixed(0)}`,
      `sim ${simulation.toFixed(2)} ms  draw ${drawing.toFixed(2)} ms`,
      `vehicles ${world.vehicles.length}  props ${world.props.length}`,
      `awake ${world.bodies.filter((b) => !b.resting && b.inverseMass > 0).length}`,
      `pos ${body.x.toFixed(0)} ${body.y.toFixed(0)}  ${world.map.surfaces.at(body.x, body.y)}`,
      `speed ${player.forward.toFixed(0)}  side ${player.side.toFixed(0)}  gear ${player.gear + 1}  revs ${player.revs.toFixed(2)}`,
      `spin ${body.spin.toFixed(1)}  skid ${player.front.skid.toFixed(1)} ${player.rear.skid.toFixed(1)}`,
      `pull ${(player.surge / 9.81).toFixed(1)} g  turn ${(player.sway / 9.81).toFixed(1)} g`,
      `zoom ${renderer.camera.zoom.toFixed(2)}  scale ${renderer.view.scale}x`,
      this.policeText(world),
    ];
    texts.forEach((text, i) => this.lines[i].set(text));
  }

  private policeText({ police }: World): string {
    if (!police?.enabled) return 'police off';
    const { squad, wanted, quarry } = police;
    const roles = new Map<string, number>();
    for (const { role } of squad.units) roles.set(role, (roles.get(role) ?? 0) + 1);
    const parts = [...roles].map(([role, count]) => `${count} ${role}`).join(' ');
    return `wanted ${wanted.level} (${wanted.points.toFixed(0)})  seen ${Number.isFinite(quarry.age) ? quarry.age.toFixed(1) : '-'} s  ${parts}`;
  }

  private drawShapes(world: World, renderer: GameRenderer): void {
    const { camera, view } = renderer;
    const halfWidth = (view.width * camera.zoom) / 2;
    const halfHeight = (view.height * camera.zoom) / 2;
    const [minX, minY] = [camera.x - halfWidth, camera.y - halfHeight];
    const [maxX, maxY] = [camera.x + halfWidth, camera.y + halfHeight];
    const width = (2 * camera.zoom) / view.scale;
    const { shapes } = this;
    const outline = ({ xs, ys }: Polygon): void => {
      shapes.poly(xs.flatMap((x, i) => [x, ys[i]]));
    };
    shapes.clear();
    for (const { points, closed } of world.map.roads) shapes.poly(points, closed);
    shapes.stroke({ width, color: '#3ad1ff' });
    for (const { x, y } of world.map.junctions) shapes.circle(x, y, 12);
    shapes.stroke({ width, color: '#ff5ad1' });
    world.physics.queryFixed(minX, minY, maxX, maxY, outline);
    shapes.stroke({ width, color: '#ff5a3d' });
    for (const { shape } of world.bodies) {
      if (shape.minX < maxX && shape.maxX > minX && shape.minY < maxY && shape.maxY > minY) outline(shape);
    }
    shapes.stroke({ width, color: '#ffe14a' });
    // Ways that police drivers have in mind.
    for (const { vehicle, errand, role } of world.police?.squad.units ?? []) {
      if (role === 'wreck' || errand.way.length === 0) continue;
      shapes.moveTo(vehicle.body.x, vehicle.body.y);
      for (const { x, y } of errand.way) shapes.lineTo(x, y);
    }
    shapes.stroke({ width, color: '#5f8cff' });
    const { body } = world.player;
    shapes.moveTo(body.x, body.y).lineTo(body.x + body.vx * 0.3, body.y + body.vy * 0.3);
    shapes.stroke({ width, color: '#ffffff' });
  }
}
