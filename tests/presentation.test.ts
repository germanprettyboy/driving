import { describe, expect, it } from 'vitest';
import { engineVoice } from '../src/audio/engine-voice.ts';
import { GARAGE } from '../src/data.ts';
import { Camera, MAX_ZOOM } from '../src/render/camera.ts';
import { fitUi, fitView, freeOf } from '../src/render/view.ts';
import { wrapped } from '../src/ui/screens.ts';
import { TestTrack } from './helpers.ts';

describe('picture size', () => {
  it('uses whole-number scales and fills a 16:10 screen without bars', () => {
    expect(fitView(3840, 2400)).toEqual({ scale: 3, width: 1280, height: 800, left: 0, top: 0 });
    expect(fitView(2560, 1440)).toEqual({ scale: 2, width: 1280, height: 720, left: 0, top: 0 });
  });

  it('grows by at most 15 percent, then adds bars', () => {
    const wide = fitView(3440, 1440);
    expect(wide.scale).toBe(2);
    expect(wide.width).toBe(1472);
    expect(wide.left).toBe((3440 - 1472 * 2) / 2);
  });

  it('lays a coarser grid for HUD and menus over the whole picture', () => {
    expect(fitUi(fitView(3840, 2400))).toEqual({ scale: 8, width: 480, height: 300, left: 0, top: 0 });
    expect(fitUi(fitView(1280, 720))).toEqual({ scale: 2, width: 640, height: 360, left: 0, top: 0 });
  });

  it('still shows something in a tiny window', () => {
    expect(fitView(200, 100)).toMatchObject({ scale: 1, width: 200, height: 100 });
  });

  it('shows as much on a phone held upright as on one held sideways', () => {
    const [upright, sideways] = [fitView(1170, 1992, true), fitView(1992, 1170, true)];
    expect(upright).toMatchObject({ scale: 2, width: 585, height: 996 });
    expect(sideways).toMatchObject({ scale: 2, width: 996, height: 585 });
  });

  it('makes the menus of a phone large enough to be hit, but not those of a tablet huge', () => {
    for (const [width, height, ratio] of [[1170, 1992, 3], [2250, 1026, 3], [750, 1334, 2], [1080, 1920, 3]]) {
      const ui = fitUi(fitView(width, height, true), ratio);
      expect(Math.min(ui.width, ui.height)).toBeGreaterThanOrEqual(250);
      // Entries stand 18 pixels apart at least.
      expect((18 * ui.scale) / ratio).toBeGreaterThanOrEqual(18);
    }
    expect(fitUi(fitView(1640, 2360, true), 2).scale).toBe(3);
  });
});

describe('credits', () => {
  it('are broken at spaces to fit a narrow screen, line by line', () => {
    expect(wrapped(['one two three', 'four'], 7)).toEqual(['one two', 'three', 'four']);
    expect(wrapped(['one two three', 'four'], 80)).toEqual(['one two three', 'four']);
    expect(wrapped(['overlong'], 4)).toEqual(['overlong']);
  });
});

describe('controls for fingers', () => {
  const [pedals, stick, menu] = [{ left: 10, top: 230, right: 180, bottom: 340 }, { left: 600, top: 200, right: 740, bottom: 340 }, { left: 10, top: 10, right: 150, bottom: 55 }];

  it('leave the column between them to the car on a phone held sideways', () => {
    expect(freeOf(750, 350, [pedals, stick, menu])).toEqual({ left: 180, top: 0, right: 150, bottom: 0 });
  });

  it('leave the band above them on a phone held upright', () => {
    const low = [pedals, stick].map((box) => ({ ...box, left: box.left * 0.5, right: box.right * 0.5, top: box.top + 300, bottom: box.bottom + 300 }));
    expect(freeOf(390, 650, [...low, menu])).toEqual({ left: 0, top: 55, right: 0, bottom: 150 });
  });

  it('take nothing when there are none', () => {
    expect(freeOf(750, 350, [])).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });

  it('never cover the car, however it drives', () => {
    const view = fitView(1170, 1992, true);
    const covered = { left: 0, top: 84, right: 0, bottom: 230 };
    for (let turn = 0; turn < 8; turn++) {
      const [x, y] = [Math.cos((turn * Math.PI) / 4), Math.sin((turn * Math.PI) / 4)];
      for (const kmh of [0, 50, 130, 300]) {
        const camera = new Camera();
        camera.covered = covered;
        camera.lively = false;
        const car = { x: 8000, y: 8000, vx: (x * kmh * 20) / 3.6, vy: (y * kmh * 20) / 3.6, ax: 0, ay: 0, rough: 0 };
        camera.jumpTo(car);
        for (let i = 0; i < 600; i++) camera.update(car, view, 16000, 16000, 1 / 60);
        const [across, down] = [(car.x - camera.x) / camera.zoom + view.width / 2, (car.y - camera.y) / camera.zoom + view.height / 2];
        expect(across).toBeGreaterThan(45);
        expect(across).toBeLessThan(view.width - 45);
        expect(down).toBeGreaterThan(covered.top + 45);
        expect(down).toBeLessThan(view.height - covered.bottom - 45);
      }
    }
  });
});

describe('camera', () => {
  const view = fitView(3840, 2400);
  const still = { x: 8000, y: 8000, vx: 0, vy: 0, ax: 0, ay: 0, rough: 0 };
  const follow = (change: Partial<typeof still>, seconds = 10): Camera => {
    const camera = new Camera();
    camera.jumpTo(still);
    for (let i = 0; i < seconds * 60; i++) camera.update({ ...still, ...change }, view, 16000, 16000, 1 / 60);
    return camera;
  };
  const kmh = (value: number): number => (value / 3.6) * 20;

  it('looks ahead and zooms out at speed', () => {
    const camera = follow({ vx: kmh(200) });
    expect(camera.x).toBeGreaterThan(8300);
    expect(camera.zoom).toBeGreaterThan(1.35);
    expect(camera.zoom).toBeLessThanOrEqual(MAX_ZOOM);
  });

  /** Where the car appears, as distance to the nearest border behind it in shares of the view. */
  const behind = (camera: Camera, vx: number, vy: number): number => {
    const across = 0.5 - (Math.sign(vx) * (camera.x - 8000)) / (view.width * camera.zoom);
    const down = 0.5 - (Math.sign(vy) * (camera.y - 8000)) / (view.height * camera.zoom);
    return Math.min(vx === 0 ? 1 : across, vy === 0 ? 1 : down);
  };

  it('keeps the car near the middle in town and close to the border from 100 km/h on, whatever the direction', () => {
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const share = (speed: number): number => behind(follow({ vx: x * kmh(speed), vy: y * kmh(speed) }), x, y);
      expect(share(40)).toBeGreaterThan(0.35);
      expect(share(100)).toBeLessThan(0.18);
      expect(share(130)).toBeLessThan(0.115);
      expect(share(250)).toBeLessThan(0.115);
      expect(share(250)).toBeGreaterThan(0.04);
    }
  });

  it('shows well over a second of road at 130 km/h in every direction', () => {
    const v = kmh(130);
    for (const [vx, vy] of [[v, 0], [-v, 0], [0, v], [0, -v]]) {
      const camera = follow({ vx, vy });
      const size = (vx !== 0 ? view.width : view.height) * camera.zoom;
      expect((1 - behind(camera, vx, vy)) * size).toBeGreaterThan(v * 1.2);
    }
  });

  it('never loses the car from the picture, not even under full braking', () => {
    for (const [x, y] of [[1, 0], [0, 1], [0.7, 0.7]]) {
      const camera = follow({ vx: x * kmh(130), vy: y * kmh(130), ax: -x * 600, ay: -y * 600 });
      expect(Math.abs(camera.x - 8000)).toBeLessThanOrEqual((view.width * camera.zoom) / 2 - 70);
      expect(Math.abs(camera.y - 8000)).toBeLessThanOrEqual((view.height * camera.zoom) / 2 - 70);
    }
  });

  it('falls behind when the car pulls away and is thrown ahead when it brakes', () => {
    expect(follow({ ax: 300 }, 0.5).x).toBeLessThan(8000 - 35);
    expect(follow({ ax: -450 }, 0.5).x).toBeGreaterThan(8000 + 50);
    expect(follow({ ax: -5000 }).x).toBeLessThanOrEqual(8000 + 81);
  });

  it('smears the ground at speed only, along the way, and never without bounds', () => {
    expect(follow({ vx: kmh(30) }).blurX).toBe(0);
    expect(follow({ vy: kmh(130) }).blurY).toBeGreaterThan(5);
    expect(follow({ vy: kmh(130) }).blurX).toBe(0);
    expect(follow({ vx: kmh(420) }).blurX).toBeLessThanOrEqual(22);
  });

  it('can be told to stay calm', () => {
    const camera = new Camera();
    camera.lively = false;
    camera.jumpTo(still);
    for (let i = 0; i < 60; i++) camera.update({ ...still, ax: 400, rough: 1 }, view, 16000, 16000, 1 / 60);
    expect([camera.x, camera.y, camera.blurX]).toEqual([8000, 8000, 0]);
  });

  it('rests exactly at normal zoom and stays on the map', () => {
    const camera = follow({});
    expect(camera.zoom).toBe(1);
    expect(camera.x).toBe(8000);
    camera.update({ ...still, x: 5, y: 5 }, view, 10000, 10000, 1 / 60);
    expect(camera.x).toBe(view.width / 2);
    expect(camera.y).toBe(view.height / 2);
  });
});

describe('engine sound', () => {
  it('climbs within a gear, drops at every shift and falls quiet while shifting', () => {
    const track = new TestTrack();
    let [drops, before, gear] = [0, 0, 0];
    track.run(8, { throttle: 1 }, () => {
      const { vehicle } = track;
      const { pitch, volume } = engineVoice(vehicle);
      if (vehicle.gear > gear) {
        drops++;
        expect(volume).toBeLessThan(0.2);
      } else if (vehicle.shifting === 0 && vehicle.revs > 0.8) {
        before = Math.max(before, pitch);
        expect(volume).toBeGreaterThan(0.25);
      }
      ({ gear } = vehicle);
    });
    expect(drops).toBeGreaterThanOrEqual(3);
    expect(before).toBeGreaterThan(300);
  });

  it('is deep for few cylinders, high for many and a whine for electric cars', () => {
    const pitch = (id: string): number => engineVoice({ ...new TestTrack(id).vehicle, revs: 1, throttle: 1 }).pitch;
    expect(pitch('hummel')).toBeLessThan(pitch('aal'));
    expect(pitch('aal')).toBeLessThan(pitch('stier'));
    expect(pitch('stier')).toBeLessThan(pitch('titan'));
    expect(GARAGE.spec('tempest').cylinders).toBe(0);
    expect(engineVoice(new TestTrack('tempest').vehicle)).toMatchObject({ electric: true, volume: 0 });
  });
});
