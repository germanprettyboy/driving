// Plays the built game for a few seconds without a window and checks that it reacts.
// Usage: npm run build && npm run test:browser [-- webkit]
import { readdirSync } from 'node:fs';
import { webkit, type Page } from 'playwright';
import { preview } from 'vite';
import { launchChrome } from './chrome.ts';
import { decodePng } from './png.ts';

const useWebkit = process.argv[2] === 'webkit';
const port = useWebkit ? 5197 : 5196;
const server = await preview({ preview: { port, strictPort: true }, logLevel: 'error' });
const browser = useWebkit ? await webkit.launch() : await launchChrome();
let failed = 0;

function expect(what: string, ok: boolean): void {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
}

const mode = (page: Page): Promise<string | undefined> => page.evaluate(() => window.game?.mode);
const car = (page: Page): Promise<{ x: number; y: number; angle: number; speed: number }> =>
  page.evaluate(() => {
    const body = window.game?.world.player.body;
    if (!body) throw new Error('No game');
    return { x: body.x, y: body.y, angle: body.angle, speed: Math.hypot(body.vx, body.vy) };
  });
const view = (page: Page): Promise<{ scale: number; width: number; height: number; left: number; top: number }> =>
  page.evaluate(() => {
    if (!window.game) throw new Error('No game');
    return window.game.renderer.view;
  });
/** Waits for drawn frames instead of milliseconds, because a busy computer draws fewer of them. */
const frames = (page: Page, count: number): Promise<void> =>
  page.evaluate(async (wanted) => {
    for (let i = 0; i < wanted; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  }, count);
/** Whether something becomes true within a few seconds. */
const soon = async (page: Page, condition: () => Promise<boolean>): Promise<boolean> => {
  const deadline = performance.now() + 6000;
  while (performance.now() < deadline) {
    if (await condition()) return true;
    await frames(page, 2);
  }
  return false;
};
const press = async (page: Page, key: string): Promise<void> => {
  await page.keyboard.press(key);
  await frames(page, 3);
};
/** Holds keys until something becomes true. */
const hold = async (page: Page, keys: string[], condition: () => Promise<boolean>): Promise<boolean> => {
  for (const key of keys) await page.keyboard.down(key);
  const reached = await soon(page, condition);
  for (const key of keys) await page.keyboard.up(key);
  return reached;
};

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // Drawing in software grumbles about the pictures that this check takes.
    if ((message.type() === 'error' || message.type() === 'warning') && !message.text().includes('GPU stall due to ReadPixels')) errors.push(message.text());
  });
  await page.goto(`http://localhost:${port}/?map=hopfenstadt`);
  await page.waitForFunction(() => window.game?.mode !== undefined, null, { timeout: 15000 });
  await frames(page, 3);
  expect('starts on the title screen', (await mode(page)) === 'title');
  const start = await car(page);

  await press(page, 'Enter');
  expect('any key starts driving', (await mode(page)) === 'driving');
  const accelerates = async (): Promise<boolean> => {
    const { speed, x } = await car(page);
    return speed > 80 && x > start.x + 40;
  };
  expect('W accelerates', await hold(page, ['KeyW'], accelerates));
  expect('the engine turns and a gear is in', await page.evaluate(() => {
    const player = window.game?.world.player;
    return player !== undefined && player.revs > 0.2 && player.gear >= 0 && player.surge > 0;
  }));
  const { angle } = await car(page);
  expect('arrow keys steer to the right', await hold(page, ['ArrowUp', 'ArrowRight'], async () => (await car(page)).angle > angle + 0.3));

  await press(page, 'Escape');
  expect('Esc pauses', (await mode(page)) === 'paused');
  const frozen = await car(page);
  await frames(page, 15);
  expect('nothing moves while paused', (await car(page)).x === frozen.x);
  await press(page, 'KeyP');
  expect('P continues', (await mode(page)) === 'driving');
  await press(page, 'KeyP');
  await press(page, 'ArrowDown');
  await press(page, 'Enter');
  const reset = await car(page);
  expect('menu entry "back to start" works', (await mode(page)) === 'driving' && Math.abs(reset.x - start.x) < 1);
  const carName = (): Promise<string | undefined> => page.evaluate(() => window.game?.world.player.spec.name);
  await press(page, 'KeyC');
  expect('C opens the list of cars', (await mode(page)) === 'garage' && (await carName()) === 'Aal');
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'Enter']) await press(page, key);
  expect('choosing a car swaps it on the spot', (await mode(page)) === 'driving' && (await carName()) === 'Stier');
  await press(page, 'KeyC');
  await press(page, 'Escape');
  expect('Esc leaves the list without a change', (await mode(page)) === 'driving' && (await carName()) === 'Stier');
  await press(page, 'KeyT');
  expect('T opens the tuning panel for that car', await page.getByText('Stier: handling').isVisible());
  const braking = page.locator('.tuning label', { has: page.getByText('Brakes', { exact: true }) }).locator('input');
  const brakes = (): Promise<number | undefined> => page.evaluate(() => window.game?.world.player.spec.braking);
  const untouched = await brakes();
  await page.getByRole('button', { name: 'All cars' }).click();
  await braking.fill('0.8');
  expect('sliders for all cars change this one too', (await brakes()) !== untouched);
  await page.getByRole('button', { name: 'Undo changes' }).click();
  expect('undo brings the old value back', (await brakes()) === untouched);
  await press(page, 'KeyT');

  // A pretend gamepad in the standard layout: stick, triggers and buttons as the browser reports them.
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    Object.assign(window, { testPad: pad });
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
  const pad = async (button: number, value: number, stick = 0): Promise<void> => {
    await page.evaluate(([index, amount, axis]) => {
      const { testPad } = window as unknown as { testPad: { axes: number[]; buttons: object[] } };
      testPad.axes[0] = axis;
      testPad.buttons[index] = { pressed: amount > 0.5, touched: amount > 0, value: amount };
    }, [button, value, stick]);
  };
  await press(page, 'KeyR');
  const before = await car(page);
  await pad(7, 1);
  expect('gamepad: right trigger accelerates', await soon(page, async () => (await car(page)).speed > 200));
  await pad(7, 1, -1);
  expect('gamepad: stick steers to the left', await soon(page, async () => (await car(page)).angle < before.angle - 0.3));
  await pad(7, 0);
  const fast = (await car(page)).speed;
  await pad(6, 1);
  expect('gamepad: left trigger brakes', await soon(page, async () => (await car(page)).speed < fast * 0.7));
  await pad(6, 0);
  await pad(9, 1);
  await frames(page, 15);
  expect('gamepad: Start pauses once, even when held', (await mode(page)) === 'paused');
  await pad(9, 0);
  await frames(page, 3);
  await pad(9, 1);
  await frames(page, 3);
  expect('gamepad: Start continues', (await mode(page)) === 'driving');
  await pad(9, 0);

  // Straight into the nearest wall, at a speed in km/h.
  const crash = (kmh: number): Promise<void> => page.evaluate((speed) => {
    const world = window.game?.world;
    if (!world) return;
    const { body } = world.player;
    const solid = [...world.map.colliders, ...world.bodies.filter((other) => other !== body).map(({ shape }) => shape)];
    const approach = (wall: { minX: number; minY: number; maxY: number }): boolean => {
      const y = (wall.minY + wall.maxY) / 2;
      return !solid.some((other) => other !== wall && other.minX < wall.minX && other.maxX > wall.minX - 140 && other.minY < y + 35 && other.maxY > y - 35);
    };
    const wall = world.map.colliders.filter((shape) => shape.maxY - shape.minY > 200 && shape.maxX - shape.minX > 100 && approach(shape))
      .sort((a, b) => Math.hypot(a.minX - body.x, a.minY - body.y) - Math.hypot(b.minX - body.x, b.minY - body.y))[0];
    const [x, y] = [wall.minX - 70, (wall.minY + wall.maxY) / 2];
    Object.assign(body, { x, y, previousX: x, previousY: y, angle: 0, previousAngle: 0, vx: (speed / 3.6) * 20, vy: 0, spin: 0 });
  }, kmh);
  const state = (): Promise<{ health: number; plan: number; vessels: number; version: number }> => page.evaluate(() => {
    if (!window.game) throw new Error('No game');
    const { world, panel, renderer } = window.game;
    return { health: world.driver.health, plan: panel.left, vessels: renderer.hurt.reach, version: world.player.damage.version };
  });
  await press(page, 'KeyR');
  await crash(60);
  expect('a crash dents the car, calls the plan for 30 seconds and hurts the driver', await soon(page, async () => {
    const { health, plan, vessels, version } = await state();
    return health > 40 && health < 95 && plan > 27 && vessels > 0.2 && version > 0;
  }));
  const drawn = errors.length;
  await page.evaluate(() => window.game?.world.repairPlayer());
  await frames(page, 5);
  expect('a repair on the spot straightens the picture without trouble', errors.length === drawn);
  await press(page, 'KeyR');
  const fresh = await state();
  expect('a new start heals and repairs', fresh.health === 100 && fresh.plan === 0 && fresh.vessels < 0.05);
  await crash(170);
  expect('a deadly crash cuts to nothing', await soon(page, async () => (await mode(page)) === 'dead'));
  const died = performance.now();
  await frames(page, 3);
  const nothing = await page.screenshot();
  const { rgba } = decodePng(nothing);
  expect('the void is black everywhere', rgba.every((value, i) => i % 4 === 3 || value === 0));
  await press(page, 'Enter');
  expect('no key ends it early', (await mode(page)) === 'dead');
  await page.waitForFunction(() => window.game?.mode === 'driving', null, { timeout: 8000 });
  const seconds = (performance.now() - died) / 1000;
  const again = await state();
  expect(`after ${seconds.toFixed(1)} seconds it starts over`, seconds > 4.5 && seconds < 7 && again.health === 100);

  const police = (): Promise<{ level: number; cars: number; alarm: number; stars: number[] | null }> => page.evaluate(() => {
    const { police: force } = window.game?.world ?? {};
    if (!window.game || !force) throw new Error('No police');
    const { root } = window.game.stars;
    return {
      level: force.level,
      cars: force.squad.units.length,
      alarm: force.squad.units.filter(({ vehicle }) => vehicle.alarm).length,
      stars: root.visible ? root.children.slice(0, 5).map(({ tint }) => tint) : null,
    };
  });
  await press(page, 'KeyR');
  expect('no stars without a pursuit', (await police()).stars === null);
  await page.evaluate(() => window.game?.world.police?.wanted.add(65));
  expect('three of five stars light up, the others stay grey', await soon(page, async () => {
    const { level, stars } = await police();
    return level === 3 && stars?.length === 5 && new Set(stars.slice(0, 3)).size === 1 && new Set(stars.slice(3)).size === 1 && stars[2] !== stars[3];
  }));
  expect('police cars come with blue lights', await soon(page, async () => (await police()).alarm > 0));
  await press(page, 'KeyR');
  const calm = await police();
  expect('a new start ends the pursuit', calm.level === 0 && calm.alarm === 0 && calm.stars === null);

  await press(page, '+');
  // A German keyboard has its plus where an American one has a bracket.
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', code: 'BracketRight' })));
  await frames(page, 3);
  const raised = await police();
  await press(page, '-');
  const lowered = await police();
  await press(page, '-');
  expect('+ and - change the wanted level', raised.level === 2 && lowered.level === 1 && (await police()).stars === null);

  await press(page, '+');
  // The police need a while to get here, so the world runs ahead of the picture.
  const grip = await page.evaluate(() => {
    const world = window.game?.world;
    if (!world?.police) throw new Error('No police');
    for (let i = 0; i < 40 * 60 && world.police.grip < 0.6; i++) {
      world.step({ steer: 0, throttle: 0, brake: 0, handbrake: false }, 1 / 60);
      world.events.length = 0;
    }
    return world.police.grip;
  });
  expect('a player who stands gets surrounded', grip >= 0.6);
  expect('and is captured after a while', await soon(page, async () => (await mode(page)) === 'captured'));
  await press(page, 'Enter');
  expect('a key pressed at once does not skip the note', (await mode(page)) === 'captured');
  await page.waitForFunction(() => window.game?.mode === 'driving', null, { timeout: 8000 });
  // The stars go out with the next picture.
  await frames(page, 3);
  const free = await police();
  expect('then the player is free again, without stars', free.level === 0 && free.stars === null && (await state()).health === 100);

  for (const [width, height, scale] of [[3840, 2160, 3], [2560, 1440, 2], [1440, 900, 1], [500, 300, 1]]) {
    await page.setViewportSize({ width, height });
    const fits = async (): Promise<boolean> => {
      const { left, top, ...picture } = await view(page);
      return picture.scale === scale && left >= 0 && top >= 0 && left * 2 + picture.width * picture.scale <= width + 1;
    };
    expect(`${width}x${height} is drawn at ${scale}x`, await soon(page, fits));
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`http://localhost:${port}/?map=roadyard`);
  await page.waitForFunction(() => window.game?.mode !== undefined, null, { timeout: 15000 });
  await press(page, 'Enter');
  const rumbles = async (y: number): Promise<boolean | undefined> => {
    await page.evaluate((at) => {
      const body = window.game?.world.player.body;
      if (body) Object.assign(body, { x: 5500, y: at, previousX: 5500, previousY: at, angle: 0, previousAngle: 0, vx: 300, vy: 0 });
    }, y);
    await frames(page, 4);
    return page.evaluate(() => window.game?.world.rumble);
  };
  expect('the road yard opens and its Autobahn edge line rumbles', (await rumbles(966)) === true && (await rumbles(910)) === false);
  const roofs = (): Promise<string[]> => page.evaluate(() =>
    (window.game?.world.map.buildings ?? []).filter(({ picture }) => picture).map(({ style }) => style));
  const shown = new Set(await roofs());
  await page.goto(`http://localhost:${port}/?map=roofyard`);
  await page.waitForFunction(() => window.game?.mode !== undefined, null, { timeout: 15000 });
  for (const style of await roofs()) shown.add(style);
  const known = readdirSync('assets/roofs').filter((file) => file.endsWith('.png')).length;
  expect(`every finished roof stands in the road yard or the roof yard (${shown.size} of ${known})`, shown.size === known);

  // The big city, which loads while one drives.
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.game?.mode !== undefined, null, { timeout: 30000 });
  await press(page, 'Enter');
  const city = (): Promise<{ ready: boolean; drawn: boolean; tiles: number; cars: number; moving: number; trams: number; inside: boolean }> => page.evaluate(() => {
    const { world, renderer } = window.game ?? {};
    if (!world?.map.city || !renderer?.city) throw new Error('No city');
    const { body } = world.player;
    const { x, y } = renderer.camera;
    const motorists = world.traffic?.motorists ?? [];
    return {
      ready: world.map.city.isReady(body.x, body.y), drawn: renderer.city.isComplete(x - 640, y - 360, x + 640, y + 360), tiles: world.map.city.ground.tiles.size,
      cars: motorists.length, moving: motorists.filter(({ speed }) => speed > 2).length, trams: world.trams?.trams.length ?? 0, inside: renderer.city.inside,
    };
  });
  const place = (x: number, y: number): Promise<void> => page.evaluate(([px, py]) => {
    const game = window.game;
    if (!game) return;
    const { body } = game.world.player;
    Object.assign(body, { x: px, y: py, previousX: px, previousY: py, vx: 0, vy: 0, spin: 0, up: false, span: false, under: false });
    game.renderer.camera.jumpTo(body);
  }, [x, y]);
  expect('the big city opens and is drawn', (await city()).ready && await soon(page, async () => (await city()).drawn));
  const parked = await car(page);
  expect('one can drive there', await hold(page, ['KeyW'], async () => { const { x, y } = await car(page); return Math.hypot(x - parked.x, y - parked.y) > 60; }));
  expect('other people drive around', await soon(page, async () => (await city()).moving >= 5));
  await place(343571, 259174);
  expect('a place five kilometres away loads', await soon(page, async () => (await city()).ready) && await soon(page, async () => (await city()).drawn));
  expect('trams come by there', await soon(page, async () => (await city()).trams > 0));
  const { tiles } = await city();
  expect(`tiles left behind are dropped (${tiles} kept)`, tiles < 30);

  // Night, looks and the small map.
  const brightness = async (): Promise<number> => {
    const picture = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
    return page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = new OffscreenCanvas(64, 36);
      const pen = canvas.getContext('2d');
      if (!pen) throw new Error('No canvas');
      pen.drawImage(image, 0, 0, 64, 36);
      // The middle, without HUD.
      const { data } = pen.getImageData(16, 6, 32, 24);
      return data.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / (data.length * 0.75);
    }, picture);
  };
  const clock = async (hour: number): Promise<void> => {
    await page.evaluate((to) => {
      const { day } = window.game ?? {};
      if (day) [day.time, day.weather, day.hour] = ['passing', 'dry', to];
    }, hour);
    await page.waitForTimeout(600);
  };
  await clock(13);
  const noon = await brightness();
  await clock(23);
  const night = await brightness();
  expect(`night is darker than noon, but not black (${Math.round(noon)} and ${Math.round(night)})`, night < noon * 0.65 && night > 6);
  await press(page, 'KeyH');
  expect('H sets the time of day', await soon(page, () => page.evaluate(() => window.game?.day.time === 'morning' && Math.abs(window.game.day.hour - 6.9) < 0.01)));
  const seen = await page.evaluate(() => window.game?.renderer.look);
  await press(page, 'KeyB');
  expect('B changes the look', (await page.evaluate(() => window.game?.renderer.look)) !== seen);
  const small = (): Promise<boolean | undefined> => page.evaluate(() => window.game?.minimap.root.visible);
  const wasSmall = await small();
  await press(page, 'KeyV');
  expect('V folds the small map away', wasSmall === true && await soon(page, async () => (await small()) === false));
  await press(page, 'KeyV');

  // The map: zoom, a marker, a start picked on it, god mode, and the other city.
  const look = (): Promise<{ metres: number; marked: boolean; god: boolean; x: number; y: number }> => page.evaluate(() => {
    if (!window.game) throw new Error('No game');
    const { chart, world } = window.game;
    return { metres: chart.metres, marked: window.game.marker !== null, god: world.driver.invincible, x: world.player.body.x, y: world.player.body.y };
  });
  await press(page, 'KeyG');
  expect('G makes the driver invincible', (await look()).god);
  await press(page, 'KeyG');
  await press(page, 'KeyM');
  expect('M opens the map', (await mode(page)) === 'map');
  const { metres, x: fromX, y: fromY } = await look();
  await page.mouse.move(640, 360);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 200);
  expect('the wheel zooms out', await soon(page, async () => (await look()).metres > metres * 1.5));
  await page.mouse.click(900, 250);
  await page.getByRole('button', { name: 'Set marker' }).click();
  expect('a marker can be set', (await look()).marked);
  await press(page, 'KeyM');
  expect('there is a way to the marker', await soon(page, () => page.evaluate(() => (window.game?.guide?.route?.length ?? 0) > 2000)));
  await press(page, 'KeyM');
  await page.mouse.click(400, 420);
  await page.getByRole('button', { name: 'Drive from here' }).click();
  expect('a click on the map puts the player there', await soon(page, async () => {
    const { x, y } = await look();
    return Math.hypot(x - fromX, y - fromY) > 2000 && (await city()).ready;
  }));
  await page.goto(`http://localhost:${port}/?map=heidelberg`);
  await page.waitForFunction(() => window.game?.mode !== undefined, null, { timeout: 30000 });
  await press(page, 'Enter');
  expect('the second city opens and is drawn', (await city()).ready && await soon(page, async () => (await city()).drawn));

  expect('no errors or warnings in the console', errors.length === 0);
  for (const error of errors) console.log(`     ${error}`);
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed > 0 ? 1 : 0;
