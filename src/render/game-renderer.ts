import { Container, WebGLRenderer } from 'pixi.js';
import { lerp } from '../core/math.ts';
import { PIXELS_PER_METRE } from '../core/units.ts';
import type { Catalog } from '../map/types.ts';
import type { Day, Sky } from '../sim/daylight.ts';
import type { World } from '../sim/world.ts';
import { Actors } from './actors.ts';
import type { CityLink } from '../city/link.ts';
import { Camera, type Focus } from './camera.ts';
import { CityScenery } from './city-scenery.ts';
import { GatesLayer } from './gates-layer.ts';
import { LightsLayer } from './lights-layer.ts';
import { Effects } from './effects.ts';
import { HurtLayer } from './hurt-layer.ts';
import type { Look } from './looks.ts';
import { NightLights } from './night.ts';
import { PixelStage } from './pixel-stage.ts';
import { PoliceGear } from './police-gear.ts';
import { Scenery } from './scenery.ts';
import type { SpriteLibrary } from './sprites.ts';
import { coveredBy, fitUi, fitView, hasTouch, touchPad, type View } from './view.ts';

/** Below the city it is neither day nor night. */
const TUNNEL: Sky = { ground: [0.42, 0.39, 0.36], roofs: [0.42, 0.39, 0.36], shade: 0, dark: 0.7, mist: 0, sun: 0, rain: 0, wet: 0, snow: 0, cover: 0, cloud: 0, wind: 0, windows: 0 };

/** Crowns and roofs open up ahead of the player for so many seconds of driving, but no further than so many px. */
const SEEN_AHEAD = 0.45;
const FARTHEST_AHEAD = 240;

/** Puts the world on screen. Reads the simulation, never changes it. */
export class GameRenderer {
  readonly renderer = new WebGLRenderer();
  readonly camera = new Camera();
  readonly hurt = new HurtLayer();
  /** Nothing but black, not even the HUD. */
  blank = false;
  /** HUD and menus, on their own coarser grid. */
  readonly overlay = new Container();
  /** Drawn on top of the world, in device pixels. */
  readonly fine = new Container();
  view: View = fitView(1280, 720);
  /** Grid of the HUD and the menus. */
  ui: View = fitUi(this.view);
  /** Called with the new grid of the HUD whenever the size of the picture changes. */
  onResize: (ui: View) => void = () => {};

  private readonly stage = new PixelStage();
  private readonly screen = new Container();
  private readonly nothing = new Container();
  private scenery: Scenery | null = null;
  city: CityScenery | null = null;
  private lights: LightsLayer | null = null;
  private gates: GatesLayer | null = null;
  private actors: Actors | null = null;
  private effects: Effects | null = null;
  private gear: PoliceGear | null = null;
  private night: NightLights | null = null;
  look: Look = 'natural';
  /** Seconds for what moves by itself: clouds, leaves, waves, rain. */
  private time = 0;
  private windowWidth = 0;
  private windowHeight = 0;
  private pixelRatio = 0;
  private host: HTMLElement | null = null;

  async start(host: HTMLElement): Promise<void> {
    await this.renderer.init({
      width: 1280,
      height: 720,
      resolution: 1,
      antialias: false,
      backgroundColor: 0x000000,
      powerPreference: 'high-performance',
    });
    host.appendChild(this.renderer.canvas);
    this.screen.addChild(this.stage.picture, this.hurt.picture, this.fine, this.overlay);
    this.host = host;
    new ResizeObserver(() => this.fit()).observe(host);
    this.fit();
    // The page shows, hides or moves its controls for fingers.
    window.addEventListener('controls', () => this.arrange());
  }

  /** A place on the screen, in CSS pixels, on the grid of the HUD. */
  onUi(x: number, y: number): { x: number; y: number } {
    const { scale, left, top } = this.ui;
    return { x: (x * window.devicePixelRatio - left) / scale, y: (y * window.devicePixelRatio - top) / scale };
  }

  /** Where something in the world is on the grid of the HUD, and how many of its pixels one of the world has. */
  uiOf(x: number, y: number): { x: number; y: number; size: number } {
    const { camera, view, ui } = this;
    const size = view.scale / camera.zoom / ui.scale;
    return { x: (x - camera.x) * size + ui.width / 2, y: (y - camera.y) * size + ui.height / 2, size };
  }

  /** `link` draws the city if the map is one. */
  show(world: World, catalog: Catalog, sprites: SpriteLibrary, link: CityLink | null = null): void {
    if (link) this.city = new CityScenery(link, this.stage);
    else this.scenery = new Scenery(world.map, catalog, sprites, this.stage);
    // Under the cars and above the roofs.
    this.gear = new PoliceGear(this.stage.actors.world, this.stage.sky.world, sprites);
    this.actors = new Actors(this.stage.actors.world, world, sprites, this.city?.decks);
    if (link) this.lights = new LightsLayer(this.stage.actors.world, link.city.ways);
    if (world.gates) this.gates = new GatesLayer(this.stage.actors.world, world.gates);
    // After the actors, so that smoke and sparks cover the cars.
    this.effects = new Effects(this.stage.ground.world, this.stage.actors.world, sprites);
    this.night = new NightLights(this.stage.light.world, world, catalog);
    this.camera.jumpTo(this.focusOn(world, 1));
  }

  /** `dt` is 0 while paused, which freezes camera and effects. */
  draw(world: World, blend: number, dt: number, day: Day): void {
    // Moving the window to another screen changes the ratio without any event.
    if (window.devicePixelRatio !== this.pixelRatio) this.fit();
    if (this.blank) {
      this.renderer.render({ container: this.nothing, clear: true });
      return;
    }
    for (const event of world.events) {
      if (event.type === 'puncture') {
        this.effects?.burst(event);
        if (event.involvesPlayer) this.camera.shake(0.3);
      }
      if (event.type !== 'crash') continue;
      this.effects?.react(event);
      if (event.involvesPlayer && event.force > 0.12) this.camera.shake(event.force);
    }
    const focus = this.focusOn(world, blend);
    const { camera, view } = this;
    if (dt > 0) {
      camera.update(focus, view, world.map.width, world.map.height, dt);
      this.effects?.update(world, dt, day.sky.wet);
      this.hurt.update(world.driver, world.events, dt);
    }
    const halfWidth = (view.width * camera.zoom) / 2 + 10;
    const halfHeight = (view.height * camera.zoom) / 2 + 10;
    const area = [camera.x - halfWidth, camera.y - halfHeight, camera.x + halfWidth, camera.y + halfHeight] as const;
    if (this.city) {
      this.city.inside = world.map.city?.ground.isInTube(world.player.body) ?? false;
      this.city.update(...area, focus.vx, focus.vy);
    }
    this.scenery?.look(focus.x, focus.y, dt);
    this.scenery?.cull(...area);
    this.actors?.update(world, blend, dt, ...area);
    this.lights?.update(this.city?.inside === true, ...area);
    this.gates?.update(this.city?.inside === true, ...area);
    this.gear?.update(world, blend);
    if (camera.lively) this.time = (this.time + dt) % 36000;
    const inside = this.city?.inside === true;
    const sky = inside ? TUNNEL : day.sky;
    this.night?.update(world, sky, inside, [this.lights, this.gates], blend, dt, ...area);
    const speed = Math.hypot(focus.vx, focus.vy);
    const angle = speed > 30 ? Math.atan2(focus.vy, focus.vx) : world.player.body.angle;
    const ahead = this.city && !inside ? { x: Math.cos(angle), y: Math.sin(angle), more: Math.min(speed * SEEN_AHEAD, FARTHEST_AHEAD) } : null;
    this.stage.draw(this.renderer, camera, view, focus.x, focus.y, { sky, look: this.look, time: this.time, ahead });

    const { scale } = view;
    this.overlay.scale.set(this.ui.scale);
    this.overlay.position.set(this.ui.left, this.ui.top);
    this.fine.scale.set(scale / camera.zoom);
    this.fine.position.set(
      view.left + (view.width * scale) / 2 - (camera.x * scale) / camera.zoom,
      view.top + (view.height * scale) / 2 - (camera.y * scale) / camera.zoom,
    );
    this.renderer.render({ container: this.screen, clear: true });
  }

  private focusOn(world: World, blend: number): Focus {
    const { body, surge, sway } = world.player;
    const cos = Math.cos(body.angle) * PIXELS_PER_METRE;
    const sin = Math.sin(body.angle) * PIXELS_PER_METRE;
    return {
      x: lerp(body.previousX, body.x, blend),
      y: lerp(body.previousY, body.y, blend),
      vx: body.vx,
      vy: body.vy,
      ax: surge * cos - sway * sin,
      ay: surge * sin + sway * cos,
      rough: world.surfaceAt(body.x, body.y).rough,
    };
  }

  private fit(): void {
    if (!this.host) return;
    this.pixelRatio = window.devicePixelRatio;
    this.resize(
      Math.round(this.host.clientWidth * this.pixelRatio),
      Math.round(this.host.clientHeight * this.pixelRatio),
    );
  }

  private resize(width: number, height: number): void {
    if (width < 1 || height < 1 || (width === this.windowWidth && height === this.windowHeight)) return;
    this.windowWidth = width;
    this.windowHeight = height;
    this.renderer.resize(width, height);
    this.view = fitView(width, height, touchPad() !== null);
    this.stage.fit(this.view, width, height);
    this.arrange();
  }

  /** Everything that lies over the world finds its place. */
  private arrange(): void {
    this.ui = fitUi(this.view, hasTouch() ? window.devicePixelRatio : 0);
    this.hurt.fit(this.ui, this.windowWidth, this.windowHeight);
    this.camera.covered = coveredBy(this.view);
    this.onResize(this.ui);
  }
}
