import { Container } from 'pixi.js';
import { CITIES, creditsOf, STEP } from './config.ts';
import { Chart } from './chart/chart.ts';
import { Guide } from './chart/guide.ts';
import { CityPieces, SmallPieces } from './chart/pieces.ts';
import type { CityLink } from './city/link.ts';
import { FixedClock } from './core/clock.ts';
import { easeShare } from './core/math.ts';
import { PIXELS_PER_METRE } from './core/units.ts';
import { CATALOG, GARAGE, POLICE } from './data.ts';
import { DebugOverlay } from './debug/debug-overlay.ts';
import { FrameStats } from './debug/frame-stats.ts';
import { TuningPanel } from './debug/tuning-panel.ts';
import { Input } from './input/input.ts';
import type { GameMap } from './map/types.ts';
import { GameRenderer } from './render/game-renderer.ts';
import { LOOKS, LOOK_NAMES, type Look } from './render/looks.ts';
import { Minimap } from './render/minimap.ts';
import { Notes } from './render/notes.ts';
import { DamagePanel } from './render/damage-panel.ts';
import { Hud } from './render/hud.ts';
import { Stars } from './render/stars.ts';
import type { SpriteLibrary } from './render/sprites.ts';
import { hasTouch, touchPad } from './render/view.ts';
import { Sound } from './audio/sound.ts';
import type { Point } from './physics/polygon.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { Day, TIMES, WEATHERS, type TimeChoice } from './sim/daylight.ts';
import { World } from './sim/world.ts';
import { hasFullScreen, isFullScreen, toggleFullScreen } from './ui/full-screen.ts';
import { GarageScreen } from './ui/garage-screen.ts';
import { CapturedScreen, PauseMenu, TitleScreen } from './ui/screens.ts';

type Mode = 'title' | 'driving' | 'paused' | 'garage' | 'dead' | 'captured' | 'map';

/** The deadly crash is seen and heard for this long, then everything is cut off for the second number of seconds. */
const LAST_SIGHT = 0.12;
const VOID_SECONDS = 5;
/** The screen after a capture stays this long; a key ends it after the second number of seconds. */
const CAPTURED_SECONDS = 4.5;
const CAPTURED_LEAST = 1.2;
/** The marker is gone when the player comes this close to it. */
const ARRIVED = 45 * PIXELS_PER_METRE;
/** Or this close to the end of the way there, if the marker lies off the street. */
const AT_THE_END = 25 * PIXELS_PER_METRE;
/** The arrow points so far ahead along the way. */
const LOOK_AHEAD = 60 * PIXELS_PER_METRE;
/** What lies over the car is hardly there. */
const FAINT = 0.12;
const MOST_STARS = 5;

/** Connects input, simulation, picture and sound. */
export class Game {
  readonly world: World;
  readonly stats = new FrameStats();
  readonly renderer: GameRenderer;
  mode: Mode = 'title';

  private readonly clock = new FixedClock(STEP);
  private readonly input = new Input(window);
  private readonly sound = new Sound(window);
  private readonly instruments = new Container();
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
  readonly settings = loadSettings();
  readonly day: Day;
  readonly chart: Chart;
  private readonly notes: Notes;
  readonly minimap: Minimap;
  /** Finds the way to the marker; small maps have none. */
  readonly guide: Guide | null;
  /** Where the player wants to go. */
  marker: Point | null = null;
  /** Whether the map was opened on the title screen, to pick a start. */
  private isPicking = false;
  /** The player has been put somewhere and still has to be set onto a street, once the streets are there. */
  private arriving: 'exact' | 'near' | null = null;
  private lastFrame = 0;
  /** The screen on which a finger or a button of the mouse went down. */
  private pressedOn: Mode | null = null;
  /** Seconds since the driver died or was captured. */
  private gone = 0;

  constructor(renderer: GameRenderer, map: GameMap, sprites: SpriteLibrary, link: CityLink | null = null) {
    this.renderer = renderer;
    this.link = link;
    const today = new Date();
    this.day = new Day(this.settings.time, this.settings.weather, link?.weather ?? null, link?.weather.dayOf(today.getMonth(), today.getDate()));
    this.world = new World(map, CATALOG, GARAGE.specs, POLICE);
    renderer.show(this.world, CATALOG, sprites, link);
    this.hud = new Hud(sprites);
    this.panel = new DamagePanel(sprites);
    this.stars = new Stars(sprites);
    const credits = map.city ? creditsOf(map.id) : [];
    this.title = new TitleScreen(sprites, credits);
    this.captured = new CapturedScreen(sprites);
    this.menu = new PauseMenu(sprites, [
      { label: () => 'resume', run: () => this.resume() },
      {
        label: () => (this.settings.random ? 'start somewhere else' : 'back to start'),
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
      { label: () => 'map', run: () => this.openMap() },
      { label: () => 'choose a car', run: () => this.openGarage() },
      { label: () => (this.settings.steering === 'stick' ? 'controls: stick' : 'controls: steering wheel'), run: () => this.changeSteering(), isThere: hasTouch },
      { label: () => `steering: ${this.settings.thumb} thumb`, run: () => this.changeThumb(), isThere: hasTouch },
      { label: () => `god mode: ${this.settings.god ? 'on' : 'off'}`, run: () => this.toggleGod() },
      { label: () => `random start: ${this.settings.random ? 'on' : 'off'}`, run: () => this.setRandom(!this.settings.random) },
      {
        label: () => `small map: ${this.hasMinimap ? 'on' : 'off'}`,
        run: () => this.toggleMinimap(),
      },
      { label: () => `time: ${this.settings.time}`, run: () => this.nextTime() },
      { label: () => `weather: ${this.settings.weather === 'measured' ? 'a year ago today' : this.settings.weather}`, run: () => this.nextWeather() },
      { label: () => `look: ${LOOK_NAMES[this.settings.look]}`, run: () => this.nextLook() },
      {
        label: () => `wanted level: ${this.world.police?.level ?? 0}`,
        run: () => {
          const { police } = this.world;
          if (!police) return;
          if (police.level < MOST_STARS) police.adjust(1);
          else while (police.level > 0) police.adjust(-1);
        },
      },
      {
        label: () => `police: ${this.world.police?.enabled ? 'on' : 'off'}`,
        run: () => {
          const { police } = this.world;
          if (police) police.enabled = !police.enabled;
        },
      },
      ...(map.city && Object.keys(CITIES).length > 1 ? [{ label: () => `city: ${map.name}`, run: () => this.goToNext() }] : []),
      ...(this.world.traffic
        ? [{
            label: () => `traffic: ${this.world.traffic?.enabled ? 'on' : 'off'}`,
            run: () => {
              const { traffic, trams, trains } = this.world;
              if (!traffic) return;
              traffic.enabled = !traffic.enabled;
              for (const rails of [trams, trains]) if (rails) rails.enabled = traffic.enabled;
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
        isThere: hasFullScreen,
      },
    ]);
    renderer.camera.lively = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.look = this.settings.look;
    this.notes = new Notes(sprites);
    const pieces = link ? new CityPieces(link.base, link.city.index, link.gazetteer) : new SmallPieces(map);
    this.guide = link && new Guide(`${link.base}ways.bin`);
    this.minimap = new Minimap(pieces, this.guide);
    this.chart = new Chart({
      world: this.world,
      credit: credits.join(', '),
      name: map.name,
      labels: link?.gazetteer.labels ?? [],
      close: () => this.closeMap(),
      start: (place) => this.startAt(place),
      mark: (place) => {
        this.marker = place;
      },
      marker: () => this.marker,
      route: () => this.guide?.route ?? null,
      random: () => this.settings.random,
      setRandom: (on) => this.setRandom(on),
      elsewhere: map.city ? Object.entries(CITIES).filter(([id]) => id !== map.id).map(([id, { name }]) => ({ name, go: () => this.goTo(id) })) : [],
    }, pieces);
    this.debug = new DebugOverlay(renderer, sprites);
    this.cars = new GarageScreen(sprites, GARAGE, (id) => {
      this.changeCar(id);
      this.resume();
    });
    this.tuning = new TuningPanel(GARAGE, this.world.player.spec.id);
    this.instruments.addChild(this.hud.root, this.panel.root, this.stars.root);
    renderer.overlay.addChild(this.minimap.root, this.instruments, this.notes.root, this.title.root, this.menu.root, this.cars.root, this.captured.root);
    renderer.onResize = (ui) => {
      this.hud.place(ui);
      this.notes.place(ui);
      this.minimap.place(ui);
      this.panel.place(ui);
      this.stars.place(ui);
      this.title.place(ui);
      this.menu.place(ui);
      this.cars.place(ui);
      this.captured.place(ui);
    };
    renderer.onResize(renderer.ui);
    this.title.root.visible = true;
    this.world.driver.invincible = this.settings.god;
    if (this.settings.random) this.reset();
    else if (this.settings.start?.map === map.id) this.travel(this.settings.start.place, 'exact');
    this.tellChoices();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    const { canvas } = renderer.renderer;
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (event) => this.point(event));
    this.tellPad();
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
    if (this.arriving && isThere) this.arrive();
    // Trams and trains follow the timetable of the hour that the clock of the game shows, and everybody else goes to work and home.
    const { trams, trains, traffic } = this.world;
    for (const part of [trams, trains, traffic]) if (part) part.hour = this.day.hour;
    if (driving && isThere) {
      const controls = this.input.drive(this.world.player);
      for (let steps = this.clock.advance(dt); steps > 0; steps--) this.world.step(controls, STEP);
    }
    const simulated = performance.now();
    if (this.mode === 'title') this.title.blink(seconds);
    // On a small screen they would shine through the menus.
    this.instruments.visible = driving || !hasTouch();
    this.hud.update(this.world.player);
    this.panel.update(this.world.player, this.world.events, driving ? dt : 0);
    this.stars.update(this.world.police, driving ? dt : 0);
    if (driving) this.guide?.update(body, this.marker, dt);
    const route = this.guide?.route ?? null;
    const away = this.marker ? Math.hypot(this.marker.x - body.x, this.marker.y - body.y) : 0;
    if (this.marker && (away < ARRIVED || (route && Math.hypot(route.end.x - body.x, route.end.y - body.y) < AT_THE_END))) {
      this.marker = null;
      this.notes.say('you are there');
    }
    this.notes.root.visible = driving || this.mode === 'title';
    this.notes.update(body, this.marker && (route?.ahead(LOOK_AHEAD) ?? this.marker), route?.left ?? away, this.settings.god && driving, driving && !isThere, dt);
    this.debug.update(this.world, this.renderer, this.stats, dt);
    this.sound.update(this.world, driving, this.world.player.body.under ? 0 : this.day.sky.rain);
    if (this.mode === 'map') {
      const { steer, throttle, brake } = this.input.drive();
      this.chart.update(Math.min(dt, 0.1), steer, throttle - brake, seconds);
    } else {
      if (driving) this.day.update(Math.min(dt, 0.1));
      this.minimap.root.visible = this.hasMinimap && driving;
      if (this.minimap.root.visible && isThere) this.minimap.update(this.world, this.marker, this.day.sky.dark, seconds, Math.min(dt, 0.1));
      this.renderer.draw(this.world, this.clock.blend, driving ? Math.min(dt, 0.1) : 0, this.day);
      if (driving) this.clearSight(Math.min(dt, 0.1));
    }
    this.world.events.length = 0;
    // The void takes real seconds, even on a computer that draws slowly.
    this.mourn(Math.min(dt, this.mode === 'dead' ? 1 : 0.1));
    this.arrest(Math.min(dt, 1));
    this.stats.add(dt, simulated - started, performance.now() - simulated);
  }

  /** Whatever of the HUD lies over the car lets it shine through. */
  private clearSight(dt: number): void {
    const { body, spec } = this.world.player;
    const { x, y, size } = this.renderer.uiOf(body.x, body.y);
    const reach = (spec.length / 2) * size + 5;
    for (const { root, box } of [this.minimap, this.panel, this.hud, this.stars, this.notes.pointer]) {
      const isOver = x + reach > box.left && x - reach < box.right && y + reach > box.top && y - reach < box.bottom;
      root.alpha += ((isOver ? FAINT : 1) - root.alpha) * easeShare(9, dt);
    }
  }

  /** Fingers and the mouse choose from the menus directly. What a finger lies on is chosen, and it happens when the finger is lifted. */
  private point({ type, clientX, clientY, button, pointerType }: PointerEvent): void {
    const { mode } = this;
    if (type === 'pointercancel') this.pressedOn = null;
    if (type === 'pointerdown') this.pressedOn = mode;
    const isPress = type === 'pointerup' && button === 0 && this.pressedOn === mode;
    if (type === 'pointerup') this.pressedOn = null;
    const { x, y } = this.renderer.onUi(clientX, clientY);
    if (mode === 'paused' && (isPress || this.pressedOn === mode || pointerType === 'mouse')) this.menu.point(x, y, isPress);
    else if (mode === 'garage' && isPress) this.cars.point(x, y);
    else if (isPress && (mode === 'title' || mode === 'captured')) this.input.tap();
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
    if (this.mode === 'map') {
      if (actions.has('menu') || actions.has('map')) this.closeMap();
      else if (actions.has('confirm')) this.chart.go();
      if (actions.has('more')) this.chart.zoomBy(1 / 1.8);
      if (actions.has('less')) this.chart.zoomBy(1.8);
      return;
    }
    if (actions.has('god') && this.mode !== 'garage') this.toggleGod();
    if (this.mode === 'title') {
      if (actions.has('map')) return this.openMap();
      if (actions.has('city')) return this.goToNext();
      if (actions.has('random')) return this.setRandom(!this.settings.random);
      if (!anyKey || actions.has('god')) return;
      this.title.root.visible = false;
      this.mode = 'driving';
      return;
    }
    if (this.mode === 'driving') {
      if (actions.has('time')) this.nextTime();
      if (actions.has('weather')) this.nextWeather();
      if (actions.has('look')) this.nextLook();
      if (actions.has('minimap')) this.toggleMinimap();
      if (actions.has('reset')) this.reset();
      if (actions.has('more')) this.world.police?.adjust(1);
      if (actions.has('less')) this.world.police?.adjust(-1);
      if (actions.has('menu')) this.pause();
      else if (actions.has('cars')) this.openGarage();
      else if (actions.has('map')) this.openMap();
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
    const { starts } = this.link?.gazetteer ?? {};
    if (this.settings.random && starts) {
      const [x, y, angle] = starts[Math.floor(Math.random() * starts.length)];
      this.travel({ x, y, angle }, 'exact');
      return;
    }
    this.world.resetPlayer();
    this.forgetCrash();
    this.renderer.camera.jumpTo(this.world.player.body);
  }

  /** Puts the player somewhere else in the city. The world waits until the place is there. */
  private travel(place: Point & { angle: number }, how: 'exact' | 'near'): void {
    Object.assign(this.world.map.playerSpawn, { x: place.x, y: place.y, angle: place.angle });
    this.arriving = how;
    this.world.resetPlayer();
    this.forgetCrash();
    this.renderer.camera.jumpTo(this.world.player.body);
  }

  private arrive(): void {
    const { map, player } = this.world;
    if (this.arriving === 'near') {
      const place = map.city ? map.city.streetNear(player.body.x, player.body.y) : roadNear(map, player.body);
      if (place) Object.assign(map.playerSpawn, place);
      const { x, y, angle } = map.playerSpawn;
      if (map.city) this.settings.start = { map: map.id, place: { x, y, angle } };
      saveSettings(this.settings);
      this.world.resetPlayer();
      this.renderer.camera.jumpTo(this.world.player.body);
    }
    this.arriving = null;
    map.city?.enter(this.world);
  }

  /** A place that the player has picked on the map becomes the start. */
  private startAt(place: Point): void {
    this.settings.random = false;
    this.marker = null;
    this.travel({ ...place, angle: 0 }, 'near');
    this.isPicking = false;
    this.closeMap();
  }

  private openMap(): void {
    this.isPicking = this.mode === 'title';
    this.mode = 'map';
    this.menu.root.visible = this.title.root.visible = false;
    this.chart.open(this.isPicking ? 'pick' : 'look');
    this.sound.update(this.world, false);
  }

  private closeMap(): void {
    this.chart.close();
    if (!this.isPicking) return this.resume();
    this.mode = 'title';
    this.title.root.visible = true;
    this.tellChoices();
  }

  /** Opens another city. The page starts afresh, with the city in its address in case the browser remembers nothing. */
  private goTo(id: string): void {
    this.settings.city = id;
    saveSettings(this.settings);
    const address = new URL(location.href);
    address.search = '';
    address.hash = id;
    history.replaceState(null, '', address);
    location.reload();
  }

  private goToNext(): void {
    const ids = Object.keys(CITIES);
    const next = ids[(ids.indexOf(this.world.map.id) + 1) % ids.length];
    if (this.world.map.city && next !== this.world.map.id) this.goTo(next);
  }

  private toggleGod(): void {
    this.settings.god = this.world.driver.invincible = !this.settings.god;
    if (this.settings.god) {
      this.world.repairPlayer();
      this.panel.hide();
      this.renderer.hurt.clear();
    }
    this.notes.say(`god mode ${this.settings.god ? 'on' : 'off'}`);
    this.remember();
  }

  private get hasMinimap(): boolean {
    return hasTouch() ? this.settings.smallMinimap : this.settings.minimap;
  }

  private toggleMinimap(): void {
    if (hasTouch()) this.settings.smallMinimap = !this.settings.smallMinimap;
    else this.settings.minimap = !this.settings.minimap;
    this.remember();
  }

  /** From one design of the controls for fingers to the other. The page has a button for it, see tools/page. */
  changeSteering(): void {
    this.settings.steering = this.settings.steering === 'stick' ? 'wheel' : 'stick';
    this.remember();
    this.tellPad();
  }

  private changeThumb(): void {
    this.settings.thumb = this.settings.thumb === 'right' ? 'left' : 'right';
    this.remember();
    this.tellPad();
  }

  /** The page lays out its controls for fingers as the player likes them, see tools/page. */
  private tellPad(): void {
    const pad = touchPad();
    if (!pad) return;
    Object.assign(pad.dataset, { steering: this.settings.steering, thumb: this.settings.thumb });
    window.dispatchEvent(new Event('controls'));
  }

  private nextTime(): void {
    this.settings.time = this.day.time = after(Object.keys(TIMES) as TimeChoice[], this.settings.time);
    this.notes.say(this.settings.time === 'passing' ? 'time passes' : this.settings.time);
    this.remember();
  }

  private nextWeather(): void {
    // Nobody measured any on small maps.
    const choices = this.link ? WEATHERS : WEATHERS.filter((weather) => weather !== 'measured');
    this.settings.weather = this.day.weather = after(choices, this.settings.weather);
    this.notes.say(this.day.report);
    this.remember();
  }

  private nextLook(): void {
    this.settings.look = this.renderer.look = after(Object.keys(LOOKS) as Look[], this.settings.look);
    this.notes.say(`look: ${LOOK_NAMES[this.settings.look]}`);
    this.remember();
  }

  private setRandom(on: boolean): void {
    this.settings.random = on;
    this.remember();
    // On the title screen the new place can load while the player still looks at it.
    if (on && this.mode === 'title') this.reset();
  }

  private remember(): void {
    saveSettings(this.settings);
    this.tellChoices();
  }

  private tellChoices(): void {
    const { god, random, steering } = this.settings;
    this.title.tell([...(god ? ['god mode'] : []), ...(random ? ['random start'] : [])], steering);
  }

  private toggleSound(): void {
    this.sound.muted = !this.sound.muted;
  }
}

/** The next one in a list, and the first one after the last. */
function after<T>(list: readonly T[], one: T): T {
  return list[(list.indexOf(one) + 1) % list.length];
}

/** The nearest place on a road of a small map, on the right-hand side. */
function roadNear({ roads }: GameMap, { x, y }: Point): (Point & { angle: number }) | null {
  let best: (Point & { angle: number }) | null = null;
  let least = Infinity;
  for (const { path, section } of roads) {
    for (let s = 0; s < path.length; s += 4 * PIXELS_PER_METRE) {
      const { dx, dy, ...point } = path.at(s);
      const off = Math.hypot(point.x - x, point.y - y);
      if (off >= least) continue;
      least = off;
      best = { ...path.beside(s, section.lanes.find(({ direction }) => direction === 1)?.offset ?? 0), angle: Math.atan2(dy, dx) };
    }
  }
  return best;
}
