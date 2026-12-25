import { describe, expect, it } from 'vitest';
import { engineVoice } from '../src/audio/engine-voice.ts';
import { GARAGE } from '../src/data.ts';
import { Camera, MAX_ZOOM } from '../src/render/camera.ts';
import { fitUi, fitView } from '../src/render/view.ts';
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
