// Drives the built game in a real Chrome window and measures the frame rate.
// Usage: npm run build && npm run bench [-- seconds [map [straight | pursuit]]]
// "straight" races along the longest road at 300 km/h instead of weaving around the start.
// "pursuit" weaves around with five stars and a driver who cannot die.
import { preview } from 'vite';
import { launchChrome } from './chrome.ts';

const seconds = Number(process.argv[2] ?? 12);
const map = process.argv[3] ?? '';
const straight = process.argv[4] === 'straight';
const pursuit = process.argv[4] === 'pursuit';
/** A place on a motorway north of the city, in px. */
const MOTORWAY = [414300, 120740];
const server = await preview({ preview: { port: 5198, strictPort: true }, logLevel: 'error' });
const browser = await launchChrome({ headless: false, args: ['--start-maximized'] });
try {
  const page = await browser.newPage({ viewport: null });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if ((message.type() === 'error' || message.type() === 'warning') && !message.text().includes('GPU stall due to ReadPixels')) errors.push(message.text());
  });
  await page.goto(`http://localhost:5198/${map && `?map=${map}`}`);
  await page.waitForFunction(() => window.game?.mode !== undefined);
  await page.bringToFront();
  const loading = await page.evaluate(() => performance.now());
  await page.keyboard.press('Enter');
  const inCity = await page.evaluate(() => Boolean(window.game?.world.map.city));
  if (straight && inCity) {
    // Along a motorway into town: what counts is whether tiles and pictures arrive in time.
    await page.evaluate(async ([x, y]) => {
      const world = window.game?.world;
      const city = world?.map.city;
      if (!world || !city) return;
      const { body } = world.player;
      Object.assign(body, { x, y, vx: 0, vy: 0 });
      while (!city.isReady(x, y)) await new Promise((resolve) => setTimeout(resolve, 50));
      const guide = world.traffic?.motorists[0]?.route;
      if (!guide) throw new Error('No traffic here');
      const Way = guide.constructor as new (...values: unknown[]) => NonNullable<typeof guide>;
      let [i, s, last, angle] = [0, 0, performance.now(), 0.3];
      const look = (): typeof guide => {
        const spot = city.ways.at(body.x, body.y, Math.cos(angle) * 100, Math.sin(angle) * 100, 1200);
        if (!spot) throw new Error('No motorway here');
        [i, s] = [0, 0];
        return new Way(city.ways, () => 0.5, { road: spot.road, s: spot.s, direction: spot.direction }, 0, 1);
      };
      let route = look();
      // At this speed the first car in the way would end the run.
      if (world.traffic) world.traffic.enabled = false;
      const carry = (now: number): void => {
        s += ((now - last) / 1000) * 1667;
        last = now;
        route.grow(s + 1500);
        if (s > route.length) (route = look()).grow(1500);
        while (i < route.points.length - 2 && route.points[i + 1].s < s) i++;
        const [a, b] = [route.points[i], route.points[i + 1]];
        angle = Math.atan2(b.y - a.y, b.x - a.x);
        const t = Math.min((s - a.s) / (b.s - a.s), 1);
        Object.assign(body, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle, vx: Math.cos(angle) * 1667, vy: Math.sin(angle) * 1667, spin: 0 });
        if (!city.isReady(body.x, body.y)) late++;
        if (!window.game?.renderer.city?.isComplete(body.x - 640, body.y - 360, body.x + 640, body.y + 360)) bare++;
        Object.assign(window, { late, bare });
        requestAnimationFrame(carry);
      };
      let [late, bare] = [0, 0];
      requestAnimationFrame(carry);
    }, MOTORWAY);
  } else if (straight) {
    // The car is carried, because the point is what the picture has to load on the way.
    await page.evaluate(() => {
      const world = window.game?.world;
      if (!world) return;
      const { path } = world.map.roads.reduce((a, b) => (b.path.length > a.path.length ? b : a));
      const begin = performance.now();
      const carry = (now: number): void => {
        const s = (((now - begin) / 1000) * 1667) % path.length;
        const { x, y } = path.beside(s, 145);
        const { dx, dy } = path.at(s);
        Object.assign(world.player.body, { x, y, angle: Math.atan2(dy, dx), vx: dx * 1667, vy: dy * 1667, spin: 0 });
        requestAnimationFrame(carry);
      };
      carry(begin);
    });
  } else await page.keyboard.down('KeyW');
  if (pursuit) {
    await page.evaluate(() => {
      const world = window.game?.world;
      setInterval(() => {
        world?.repairPlayer();
        world?.police?.wanted.add(200);
      }, 200);
    });
    // Until the first cars and the helicopter are there.
    await page.waitForTimeout(9000);
  }
  await page.waitForTimeout(1500);

  const measuring = page.evaluate((limit) => new Promise<number[]>((resolve) => {
    const frames: number[] = [];
    let last = performance.now();
    const end = last + limit * 1000;
    const tick = (now: number): void => {
      frames.push(now - last);
      last = now;
      if (now < end) requestAnimationFrame(tick);
      else resolve(frames.slice(1));
    };
    requestAnimationFrame(tick);
  }), seconds);
  // Weave, slide and brake, so that effects, zoom and crashes are part of the picture.
  const until = Date.now() + seconds * 1000;
  if (straight) await page.waitForTimeout(seconds * 1000);
  for (let i = 0; Date.now() < until; i++) {
    const key = i % 2 === 0 ? 'KeyD' : 'KeyA';
    await page.keyboard.down(key);
    if (i % 3 === 0) await page.keyboard.down('Space');
    await page.waitForTimeout(350);
    await page.keyboard.up('Space');
    await page.keyboard.up(key);
    await page.waitForTimeout(500);
    if (i % 5 === 4) {
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyS');
      await page.waitForTimeout(900);
      await page.keyboard.up('KeyS');
      await page.keyboard.down('KeyW');
    }
  }
  const frames = (await measuring).sort((a, b) => a - b);
  const info = await page.evaluate(() => {
    const gl = window.game?.renderer.renderer.gl;
    const extension = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: gl && extension ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : 'unknown',
      canvas: `${window.game?.renderer.renderer.canvas.width}x${window.game?.renderer.renderer.canvas.height}`,
      scale: window.game?.renderer.view.scale,
      work: window.game?.stats.summary(),
      late: (window as { late?: number }).late,
      bare: (window as { bare?: number }).bare,
      police: window.game?.world.police?.squad.units.length,
    };
  });
  const mean = frames.reduce((sum, value) => sum + value, 0) / frames.length;
  const at = (share: number): number => frames[Math.min(Math.floor(frames.length * share), frames.length - 1)];
  console.log(`Chrome ${browser.version()}, ${info.gpu}`);
  console.log(`canvas ${info.canvas}, scale ${info.scale}x, ${frames.length} frames in ${seconds} s`);
  console.log(`average ${(1000 / mean).toFixed(1)} fps, slowest 1% ${(1000 / at(0.99)).toFixed(1)} fps, ` +
    `worst frame ${at(1).toFixed(1)} ms, frames over 25 ms: ${frames.filter((f) => f > 25).length}`);
  console.log(`ready to play after ${(loading / 1000).toFixed(1)} s`);
  if (info.late !== undefined) console.log(`frames without the tiles around the car: ${info.late}, with parts of the picture missing: ${info.bare}`);
  if (pursuit) console.log(`${info.police} police cars at the end`);
  console.log(`own work per frame: simulation ${info.work?.simulation.toFixed(2)} ms, drawing ${info.work?.drawing.toFixed(2)} ms`);
  console.log(errors.length === 0 ? 'no errors or warnings in the console' : `console: ${errors.join('\n')}`);
  if (errors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
