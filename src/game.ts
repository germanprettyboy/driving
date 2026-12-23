import { CITY_CREDIT, STEP } from './config.ts';
import type { CityLink } from './city/link.ts';
import { FixedClock } from './core/clock.ts';
import { CATALOG, GARAGE, POLICE } from './data.ts';
import { DebugOverlay } from './debug/debug-overlay.ts';
import { FrameStats } from './debug/frame-stats.ts';
import { TuningPanel } from './debug/tuning-panel.ts';
import { Input } from './input/input.ts';
import type { GameMap } from './map/types.ts';
import { GameRenderer } from './render/game-renderer.ts';
import { DamagePanel } from './render/damage-panel.ts';
import { Hud } from './render/hud.ts';
import { Stars } from './render/stars.ts';
import type { SpriteLibrary } from './render/sprites.ts';
import { Sound } from './audio/sound.ts';
import { World } from './sim/world.ts';
import { isFullScreen, toggleFullScreen } from './ui/full-screen.ts';
import { GarageScreen } from './ui/garage-screen.ts';
import { CapturedScreen, PauseMenu, TitleScreen } from './ui/screens.ts';

type Mode = 'title' | 'driving' | 'paused' | 'garage' | 'dead' | 'captured';

/** The deadly crash is seen and heard for this long, then everything is cut off for the second number of seconds. */
const LAST_SIGHT = 0.12;
const VOID_SECONDS = 5;
/** The screen after a capture stays this long; a key ends it after the second number of seconds. */
const CAPTURED_SECONDS = 4.5;
const CAPTURED_LEAST = 1.2;

/** Connects input, simulation, picture and sound. */
export class Game {
  readonly world: World;
  readonly stats = new FrameStats();
  readonly renderer: GameRenderer;
  mode: Mode = 'title';

  private readonly clock = new FixedClock(STEP);
  private readonly input = new Input(window);
  private readonly sound = new Sound(window);
  private readonly hud: Hud;
  readonly panel: DamagePanel;
  readonly stars: Stars;
  private readonly title: TitleScreen;
  private readonly menu: PauseMenu;
  private readonly captured: CapturedScreen;
  private readonly cars: GarageScreen;
  private readonly debug: DebugOverlay;
  private readonly tuning: TuningPanel;
  /** Brings the city, if the map is one. */
  private readonly link: CityLink | null;
  private lastFrame = 0;
  /** Seconds since the driver died or was captured. */
  private gone = 0;

  constructor(renderer: GameRenderer, map: GameMap, sprites: SpriteLibrary, link: CityLink | null = null) {
    this.renderer = renderer;
    this.link = link;
    this.world = new World(map, CATALOG, GARAGE.specs, POLICE);
    renderer.show(this.world, CATALOG, sprites, link);
    this.hud = new Hud(sprites);
    this.panel = new DamagePanel(sprites);
    this.stars = new Stars(sprites);
    this.title = new TitleScreen(sprites, map.city ? CITY_CREDIT : '');
    this.captured = new CapturedScreen(sprites);
    this.menu = new PauseMenu(sprites, [
      { label: () => 'resume', run: () => this.resume() },
      {
        label: () => 'back to start',
        run: () => {
          this.reset();
          this.resume();
        },
      },
      {
        label: () => 'repair and heal',
        run: () => {
          this.world.repairPlayer();
          this.forgetCrash();
          this.resume();
        },
      },
      { label: () => 'choose a car', run: () => this.openGarage() },
      {
        label: () => `police: ${this.world.police?.enabled ? 'on' : 'off'}`,
        run: () => {
          const { police } = this.world;
          if (police) police.enabled = !police.enabled;
        },
      },
      ...(this.world.traffic
        ? [{
            label: () => `traffic: ${this.world.traffic?.enabled ? 'on' : 'off'}`,
            run: () => {
              const { traffic, trams } = this.world;
              if (traffic && trams) trams.enabled = traffic.enabled = !traffic.enabled;
            },
          }]
        : []),
      { label: () => `sound: ${this.sound.muted ? 'off' : 'on'}`, run: () => this.toggleSound() },
      {
        label: () => `speed effects: ${renderer.camera.lively ? 'on' : 'off'}`,
        run: () => {
          renderer.camera.lively = !renderer.camera.lively;
        },
      },
      {
        label: () => `blood: ${renderer.hurt.blood ? 'on' : 'off'}`,
        run: () => {
          renderer.hurt.blood = !renderer.hurt.blood;
        },
      },
      {
        label: () => `full screen: ${isFullScreen() ? 'on' : 'off'}`,
        run: () => void toggleFullScreen().catch((error: unknown) => console.warn('Full screen refused', error)),
      },
    ]);
    renderer.camera.lively = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.debug = new DebugOverlay(renderer, sprites);
    this.cars = new GarageScreen(sprites, GARAGE, (id) => {
      this.changeCar(id);
      this.resume();
    });
    this.tuning = new TuningPanel(GARAGE, this.world.player.spec.id);
    renderer.overlay.addChild(this.hud.root, this.panel.root, this.stars.root, this.title.root, this.menu.root, this.cars.root, this.captured.root);
    renderer.onResize = (ui) => {
      this.hud.place(ui);
      this.panel.place(ui);
      this.stars.place(ui);
      this.title.place(ui);
      this.menu.place(ui);
      this.cars.place(ui);
      this.captured.place(ui);
    };
    renderer.onResize(renderer.ui);
    this.title.root.visible = true;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    // Outside Chrome, Esc leaves full screen before the game sees the key.
    document.addEventListener('fullscreenchange', () => {
      if (!isFullScreen()) this.pause();
    });
  }

  run(): void {
    const frame = (now: number): void => {
      requestAnimationFrame(frame);
      const dt = this.lastFrame === 0 ? 0 : (now - this.lastFrame) / 1000;
      this.lastFrame = now;
      this.frame(dt, now / 1000);
    };
    requestAnimationFrame(frame);
  }

  private frame(dt: number, seconds: number): void {
    this.input.poll();
    this.handleActions();
    const started = performance.now();
    const driving = this.mode === 'driving';
    const { body } = this.world.player;
    this.link?.follow(body.x, body.y, body.vx, body.vy);
    // After a jump across the city the world stands still until the place is there.
    const isThere = this.link?.city.isReady(body.x, body.y) ?? true;
    if (driving && isThere) {
      const controls = this.input.drive();
      for (let steps = this.clock.advance(dt); steps > 0; steps--) this.world.step(controls, STEP);
    }
    const simulated = performance.now();
    if (this.mode === 'title') this.title.blink(seconds);
    this.hud.update(this.world.player);
    this.panel.update(this.world.player, this.world.events, driving ? dt : 0);
    this.stars.update(this.world.police, driving ? dt : 0);
    this.debug.update(this.world, this.renderer, this.stats, dt);
    this.sound.update(this.world, driving);
    this.renderer.draw(this.world, this.clock.blend, driving ? Math.min(dt, 0.1) : 0);
    this.world.events.length = 0;
    // The void takes real seconds, even on a computer that draws slowly.
    this.mourn(Math.min(dt, this.mode === 'dead' ? 1 : 0.1));
    this.arrest(Math.min(dt, 1));
    this.stats.add(dt, simulated - started, performance.now() - simulated);
  }

  /** Death: the picture and all sound break off, nothing for a while, then a new start. */
  private mourn(dt: number): void {
    if (!this.world.driver.dead || (this.mode !== 'driving' && this.mode !== 'dead')) return;
    this.gone += dt;
    if (this.mode === 'driving') {
      if (this.gone < LAST_SIGHT) return;
      this.mode = 'dead';
      this.gone = 0;
      this.renderer.blank = this.sound.cut = true;
    } else if (this.gone >= VOID_SECONDS) {
      this.reset();
      this.renderer.blank = this.sound.cut = false;
      this.resume();
    }
  }

  /** Capture: the picture stands still behind a note, then it goes on at the police station with the first car. */
  private arrest(dt: number): void {
    if (this.mode === 'driving' && this.world.police?.captured && !this.world.driver.dead) {
      this.mode = 'captured';
      this.gone = 0;
      this.captured.root.visible = true;
    } else if (this.mode === 'captured') {
      this.gone += dt;
      if (this.gone >= CAPTURED_SECONDS) this.release();
    }
  }

  private release(): void {
    this.captured.root.visible = false;
    this.world.releasePlayer();
    this.tuning.show(this.world.player.spec.id);
    this.forgetCrash();
    this.renderer.camera.jumpTo(this.world.player.body);
    this.resume();
  }

  private handleActions(): void {
    const actions = this.input.takeActions();
    const anyKey = this.input.takeAnyKey();
    if (this.mode === 'dead') return;
    if (this.mode === 'captured') {
      if (anyKey && this.gone > CAPTURED_LEAST) this.release();
      return;
    }
    if (actions.has('debug')) this.tuning.visible = this.debug.visible = !this.debug.visible;
    if (actions.has('mute')) this.toggleSound();
    if (this.mode === 'title') {
      if (!anyKey) return;
      this.title.root.visible = false;
      this.mode = 'driving';
      return;
    }
    if (this.mode === 'driving') {
      if (actions.has('reset')) this.reset();
      if (actions.has('more')) this.world.police?.adjust(1);
      if (actions.has('less')) this.world.police?.adjust(-1);
      if (actions.has('menu')) this.pause();
      else if (actions.has('cars')) this.openGarage();
      return;
    }
    if (actions.has('menu') || (this.mode === 'garage' && actions.has('cars'))) this.resume();
    else if (this.mode === 'garage') this.cars.handle(actions);
    else this.menu.handle(actions);
  }

  private pause(): void {
    if (this.mode !== 'driving') return;
    this.mode = 'paused';
    this.menu.open();
    // A hidden tab draws no more frames, so silence the engine right here.
    this.sound.update(this.world, false);
  }

  private resume(): void {
    this.mode = 'driving';
    this.menu.root.visible = this.cars.root.visible = false;
    this.clock.reset();
  }

  private openGarage(): void {
    this.mode = 'garage';
    this.menu.root.visible = false;
    this.cars.open(this.world.player.spec.id);
    this.sound.update(this.world, false);
  }

  /** Swaps the player's car on the spot. */
  changeCar(id: string): void {
    this.world.changeCar(GARAGE.spec(id));
    this.tuning.show(id);
  }

  /** Takes the traces of a crash off the screen. */
  private forgetCrash(): void {
    this.gone = 0;
    this.panel.hide();
    this.renderer.hurt.clear();
  }

  private reset(): void {
    this.world.resetPlayer();
    this.forgetCrash();
    this.renderer.camera.jumpTo(this.world.player.body);
  }

  private toggleSound(): void {
    this.sound.muted = !this.sound.muted;
  }
}
