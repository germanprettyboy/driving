// Plays dist/page as a phone would, held sideways and upright, with fingers only: every button answers, the car goes where the stick points or the wheel turns it,
// nothing covers it.
// Usage: npm run page && npm run test:page [-- <folder for pictures>]
import { devices, type CDPSession, type Page } from 'playwright';
import { preview } from 'vite';
import { launchChrome } from './chrome.ts';

type Finger = readonly [x: number, y: number, id: number];
/** What the check looks at behind the scenes. */
interface Inside {
  menu: { items: { label: () => string }[]; lines: { x: number; y: number }[]; root: { visible: boolean } };
  cars: { groupLines: { x: number; y: number }[]; carLines: { x: number; y: number }[]; group: number; row: number };
  chart: { metres: number; isOpen: boolean };
}

const PORT = 5198;
/** The grass of an airfield in px, where there is nothing to hit. */
const MEADOW = [340000, 90000];
const pictures = process.argv[2];
const server = await preview({ build: { outDir: 'dist/page' }, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
const browser = await launchChrome();
let failed = 0;

function expect(what: string, ok: boolean): void {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
}

async function play(name: string): Promise<void> {
  const { defaultBrowserType: _, ...device } = devices[name];
  const context = await browser.newContext(device);
  const page: Page = await context.newPage();
  page.setDefaultTimeout(8000);
  const wire: CDPSession = await context.newCDPSession(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  console.log(`\n${name}, ${device.viewport.width} x ${device.viewport.height}`);

  const mode = (): Promise<string | undefined> => page.evaluate(() => window.game?.mode);
  const soon = async (condition: () => Promise<boolean>, seconds = 8): Promise<boolean> => {
    const deadline = performance.now() + seconds * 1000;
    while (performance.now() < deadline) {
      if (await condition()) return true;
      await page.waitForTimeout(40);
    }
    return false;
  };
  const isIn = (wanted: string): Promise<boolean> => soon(async () => (await mode()) === wanted);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: readonly Finger[]): Promise<unknown> =>
    wire.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map(([x, y, id]) => ({ x, y, id })) });
  const tap = (x: number, y: number): Promise<void> => page.touchscreen.tap(x, y);
  const middleOf = async (selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} is not there`);
    return { ...box, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const push = async (selector: string): Promise<void> => {
    const { x, y } = await middleOf(selector);
    await tap(x, y);
    // A finger stays away for a moment.
    await page.waitForTimeout(120);
  };
  const button = (label: string): Promise<void> => page.locator('#chart').getByRole('button', { name: label }).tap();
  /** A place on the grid of the HUD, in CSS pixels. */
  const tapUi = async (x: number, y: number): Promise<void> => {
    const at = await page.evaluate(([ux, uy]) => {
      const { scale, left, top } = window.game?.renderer.ui ?? { scale: 1, left: 0, top: 0 };
      return { x: (ux * scale + left) / devicePixelRatio, y: (uy * scale + top) / devicePixelRatio };
    }, [x, y]);
    await tap(at.x, at.y);
    await page.waitForTimeout(150);
  };
  const entry = async (start: string): Promise<void> => {
    const at = await page.evaluate((wanted) => {
      const { menu } = window.game as unknown as Inside;
      const index = menu.items.findIndex(({ label }) => label().startsWith(wanted));
      return index < 0 ? null : { x: menu.lines[index].x, y: menu.lines[index].y };
    }, start);
    if (!at) throw new Error(`The menu has no entry "${start}"`);
    await tapUi(at.x, at.y + 7);
  };
  const car = (): Promise<{ angle: number; speed: number; gear: number; vx: number; vy: number }> => page.evaluate(() => {
    const player = window.game?.world.player;
    if (!player) throw new Error('No game');
    const { angle, vx, vy } = player.body;
    return { angle, vx, vy, speed: Math.hypot(vx, vy), gear: player.gear };
  });
  const shoot = async (what: string): Promise<void> => {
    if (pictures) await page.screenshot({ path: `${pictures}/${name.replaceAll(' ', '-')}-${what}.png` });
  };
  const off = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => window.game?.mode === 'title', null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await shoot('title');

  await push('#pad .start');
  expect('"Pick a start" opens the map', await isIn('map'));
  await page.waitForTimeout(700);
  await shoot('map');
  const metres = (): Promise<number> => page.evaluate(() => (window.game as unknown as Inside).chart.metres);
  const far = await metres();
  await button('Closer');
  expect('the map comes closer', await soon(async () => (await metres()) < far * 0.7));
  await button('Farther away');
  expect('and goes away again', await soon(async () => (await metres()) > far * 0.9));
  await button('Random start');
  expect('its switch switches', (await page.evaluate(() => window.game?.settings.random)) === true);
  await button('Random start');
  await button('Close the map');
  expect('and it closes', await isIn('title'));

  const design = (): Promise<string | undefined> => page.evaluate(() => window.game?.settings.steering);
  await push('#pad .design');
  expect('the other design of the controls can be chosen', (await design()) === 'wheel' && (await mode()) === 'title');
  await shoot('title-wheel');
  await push('#pad .design');
  expect('and the first one again', (await design()) === 'stick');

  const { width, height } = device.viewport;
  await tap(width / 2, height * 0.42);
  expect('a tap starts driving', await isIn('driving'));
  await page.evaluate(() => {
    const game = window.game;
    if (!game) return;
    game.world.driver.invincible = true;
    if (game.world.traffic) game.world.traffic.enabled = false;
  });
  await page.waitForTimeout(600);
  await shoot('drive');

  const stick = await middleOf('#steer');
  const gas = await middleOf('#pad .gas');
  const brake = await middleOf('#pad .brake');
  const pointTo = (angle: number): Finger => [stick.x + Math.cos(angle) * stick.width * 0.4, stick.y + Math.sin(angle) * stick.width * 0.4, 2];
  const restart = async (): Promise<number> => {
    await page.evaluate(([x, y]) => {
      const game = window.game;
      if (!game) return;
      const { body } = game.world.player;
      game.world.repairPlayer();
      Object.assign(body, { x, y, angle: 1, previousX: x, previousY: y, previousAngle: 1, vx: 0, vy: 0, spin: 0 });
      game.renderer.camera.jumpTo(body);
    }, MEADOW);
    await soon(() => page.evaluate(() => { const { map, player } = window.game?.world ?? {}; return map?.city?.isReady(player?.body.x ?? 0, player?.body.y ?? 0) === true; }), 20);
    await page.waitForTimeout(200);
    return (await car()).angle;
  };
  const start = await restart();
  for (const turn of [0.5, -0.5]) {
    await restart();
    const aim = start + turn;
    await touch('touchStart', [[gas.x, gas.y, 1]]);
    await touch('touchStart', [[gas.x, gas.y, 1], pointTo(aim)]);
    const reached = await soon(async () => off((await car()).angle, aim) < 0.12, 12);
    if (turn > 0) await shoot('steer');
    expect(`the car turns to where the stick points, ${turn > 0 ? 'to its right' : 'to its left'}`, reached);
    await touch('touchEnd', []);
  }
  await restart();
  const back = start + Math.PI + 0.4;
  await touch('touchStart', [[brake.x, brake.y, 1]]);
  await touch('touchStart', [[brake.x, brake.y, 1], pointTo(back)]);
  expect('in reverse its tail goes there', await soon(async () => { const { angle, gear } = await car(); return gear < 0 && off(angle + Math.PI, back) < 0.15; }, 12));
  await touch('touchEnd', []);
  await restart();

  await push('#pad .map');
  expect('MAP opens the map', await isIn('map'));
  await page.waitForTimeout(400);
  await button('Show my car');
  await button('Close the map');
  expect('and one gets back to driving', await isIn('driving'));

  await push('#pad .pause');
  expect('MENU pauses', await isIn('paused'));
  await page.waitForTimeout(300);
  await shoot('menu');
  const look = await page.evaluate(() => window.game?.settings.look);
  await entry('look');
  expect('a tap on an entry of the menu works', (await page.evaluate(() => window.game?.settings.look)) !== look);
  for (let i = 0; i < 12 && (await page.evaluate(() => window.game?.settings.look)) !== look; i++) await entry('look');
  await entry('wanted level');
  expect('also the one for the police', (await page.evaluate(() => window.game?.world.police?.level)) === 1);
  for (let i = 0; i < 5; i++) await entry('wanted level');
  expect('which begins again after five stars', (await page.evaluate(() => window.game?.world.police?.level)) === 0);
  await entry('choose a car');
  expect('the list of cars opens', await isIn('garage'));
  await page.waitForTimeout(300);
  const lists = await page.evaluate(() => {
    const { cars } = window.game as unknown as Inside;
    return { group: cars.groupLines.map(({ x, y }) => ({ x, y })), car: cars.carLines.map(({ x, y }) => ({ x, y })) };
  });
  const chosen = (): Promise<{ group: number; row: number }> => page.evaluate(() => {
    const { group, row } = (window.game as unknown as Inside).cars;
    return { group, row };
  });
  await tapUi(lists.group[3].x + 20, lists.group[3].y + 4);
  await tapUi(lists.car[2].x + 20, lists.car[2].y + 4);
  const now = await chosen();
  expect('a class and a car can be tapped', now.group === 3 && now.row === 2);
  await shoot('cars');
  const before = await page.evaluate(() => window.game?.world.player.spec.id);
  await push('#pad .ok');
  expect('DRIVE takes it', await isIn('driving') && (await page.evaluate(() => window.game?.world.player.spec.id)) !== before);
  await push('#pad .pause');
  await isIn('paused');
  await entry('choose a car');
  await isIn('garage');
  await push('#pad .back');
  expect('BACK leaves the list', await isIn('driving'));

  // Where the car is on the screen at speed, and what lies there.
  const isClear = async (design: string): Promise<void> => {
    for (const [direction, dx, dy] of [['east', 1, 0], ['south', 0, 1], ['west', -1, 0], ['north', 0, -1], ['south-east', 0.7, 0.7], ['south-west', -0.7, 0.7], ['north-east', 0.7, -0.7], ['north-west', -0.7, -0.7]] as const) {
      const covers = await page.evaluate(([x, y]) => {
        const game = window.game;
        if (!game) return ['no game'];
        const { camera, view } = game.renderer;
        const { lively } = camera;
        camera.lively = false;
        const seen: string[] = [];
        for (const kmh of [30, 80, 160, 260]) {
          const speed = (kmh / 3.6) * 20;
          const car = { x: 3e5, y: 3e5, vx: x * speed, vy: y * speed, ax: 0, ay: 0, rough: 0 };
          camera.jumpTo(car);
          for (let i = 0; i < 500; i++) camera.update(car, view, 6e5, 6e5, 1 / 60);
          const at = { x: ((car.x - camera.x) / camera.zoom + view.width / 2) * view.scale / devicePixelRatio, y: ((car.y - camera.y) / camera.zoom + view.height / 2) * view.scale / devicePixelRatio };
          const reach = (45 / camera.zoom) * view.scale / devicePixelRatio;
          for (const element of document.querySelectorAll('#pad .drive > *')) {
            const box = element.getBoundingClientRect();
            if (at.x + reach > box.left && at.x - reach < box.right && at.y + reach > box.top && at.y - reach < box.bottom) seen.push(`${element.className || element.id} at ${kmh} km/h`);
          }
          if (at.x < reach || at.y < reach || at.x > innerWidth - reach || at.y > innerHeight - reach) seen.push(`the edge at ${kmh} km/h`);
        }
        camera.lively = lively;
        camera.jumpTo(game.world.player.body);
        return seen;
      }, [dx, dy]);
      expect(`driving ${direction} the ${design} does not cover the car${covers.length ? `: ${covers.join(', ')}` : ''}`, covers.length === 0);
    }
  };
  await isClear('stick');
  const hud = await page.evaluate(() => {
    const game = window.game;
    if (!game) return null;
    return { map: game.minimap.root.visible };
  });
  expect('the small map is off', hud?.map === false);

  await push('#pad .pause');
  await isIn('paused');
  await entry('controls: stick');
  await entry('resume');
  await isIn('driving');
  await page.waitForTimeout(300);
  await isClear('wheel');
  await shoot('wheel');
  await push('#pad .pause');
  await isIn('paused');
  await entry('steering: right');
  await entry('resume');
  expect('the controls change sides', await isIn('driving') && (await middleOf('#steer')).x < width / 2 && (await middleOf('#pad .gas')).x > width / 2);
  await page.waitForTimeout(300);
  await shoot('mirrored');
  const wheel = await middleOf('#steer');
  const pedal = await middleOf('#pad .gas');
  /** A thumb on the rim, `angle` radians clockwise from the left. */
  const onRim = (angle: number): Finger => [wheel.x - Math.cos(angle) * wheel.width * 0.44, wheel.y - Math.sin(angle) * wheel.width * 0.44, 2];
  const turned = (): Promise<number> => page.evaluate(() => (navigator.getGamepads()[0] as unknown as { turned?: number }).turned ?? 0);
  for (const side of [1, -1]) {
    const heading = await restart();
    const from = side > 0 ? 0 : Math.PI / 2;
    await touch('touchStart', [[pedal.x, pedal.y, 1]]);
    await touch('touchStart', [[pedal.x, pedal.y, 1], onRim(from)]);
    expect('touching the wheel does not turn it', (await turned()) === 0);
    for (let step = 1; step <= 8; step++) await touch('touchMove', [[pedal.x, pedal.y, 1], onRim(from + (side * step * Math.PI) / 16)]);
    const much = await turned();
    expect(`a quarter turn ${side > 0 ? 'clockwise' : 'back'} turns it most of the way: ${much.toFixed(2)}`, much * side > 0.75 && much * side < 1);
    expect(`and the car to its ${side > 0 ? 'right' : 'left'}`, await soon(async () => ((await car()).angle - heading) * side > 0.3, 12));
    if (side > 0) await shoot('wheel-turned');
    await touch('touchEnd', []);
    expect('let go, it turns back', await soon(async () => (await turned()) === 0, 3));
  }
  expect(`nothing went wrong${errors.length ? `: ${errors.join('; ')}` : ''}`, errors.length === 0);
  await context.close();
}

try {
  await play('iPhone 13 landscape');
  await play('iPhone 13');
} catch (error) {
  failed++;
  console.error(error);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) {
  console.error(`\n${failed} checks failed`);
  process.exitCode = 1;
}
