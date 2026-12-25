import { Container, Mesh, MeshGeometry, RenderTexture, Shader, type Renderer } from 'pixi.js';
import type { Sky } from '../sim/daylight.ts';
import { MAX_ZOOM, type Camera } from './camera.ts';
import { LOOKS, type Look } from './looks.ts';
import { noiseTexture } from './noise-art.ts';
import { FRAGMENT, VERTEX } from './stage-shader.ts';
import type { View } from './view.ts';

/** How the world looks at the moment. */
export interface Mood {
  sky: Sky;
  look: Look;
  /** Seconds for everything that moves by itself. */
  time: number;
  /** Where the player is going, or null where nothing has to open up above the car: direction, and how many px further ahead one has to see. */
  ahead: { x: number; y: number; more: number } | null;
}

/** Spare art pixels around the visible part, for scrolling by fractions. */
const MARGIN = 2;
/** Light is soft, so its picture needs only one pixel for so many art pixels along each side. */
const LIGHT_GRAIN = 4;
/** Roofs and crowns open up around the player as far as this in px. */
const OPEN = 86;
/** Patterns repeat after so many px. Positions count from there, because numbers in shaders are short. */
const REPEATS = 65536;

class Layer {
  /** World coordinates go in here. */
  readonly world = new Container();
  private readonly root = new Container();
  texture: RenderTexture;

  /** `grain` is the number of art pixels per pixel of the texture. */
  constructor(grain = 1) {
    this.world.scale.set(1 / grain);
    this.root.addChild(this.world);
    this.texture = RenderTexture.create({ width: 8, height: 8 });
  }

  /** Returns the old texture, to be destroyed once nothing uses it any more. */
  resize(width: number, height: number): RenderTexture {
    const old = this.texture;
    this.texture = RenderTexture.create({ width, height, scaleMode: 'linear', antialias: false });
    return old;
  }

  draw(renderer: Renderer, originX: number, originY: number): void {
    this.world.position.set(-originX * this.world.scale.x, -originY * this.world.scale.y);
    renderer.render({ container: this.root, target: this.texture, clear: true, clearColor: [0, 0, 0, 0] });
  }
}

/**
 * Draws the world in art pixels and enlarges it.
 *
 * Fixed things sit on the pixel grid of the world. Moving things use a grid that travels with the
 * player. Both are shifted by fractions of an art pixel when enlarged, so the ground scrolls
 * smoothly while the player's car does not tremble.
 */
export class PixelStage {
  readonly ground = new Layer();
  readonly actors = new Layer();
  readonly shade = new Layer();
  readonly roofs = new Layer();
  /** What flies above the roofs. */
  readonly sky = new Layer();
  /** Light of lamps, added up. */
  readonly light = new Layer(LIGHT_GRAIN);
  private skyIsClear = false;
  readonly picture: Mesh<MeshGeometry, Shader>;
  private readonly shader: Shader;
  private readonly noise = noiseTexture();
  private lightWidth = 0;
  private lightHeight = 0;
  private width = 0;
  private height = 0;

  constructor() {
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const vec4 = { value: new Float32Array(4), type: 'vec4<f32>' as const };
    this.shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT },
      resources: {
        uGround: this.ground.texture.source,
        uActors: this.actors.texture.source,
        uShade: this.shade.texture.source,
        uRoofs: this.roofs.texture.source,
        uSky: this.sky.texture.source,
        uLight: this.light.texture.source,
        uNoise: this.noise.source,
        settings: {
          uRect: { ...vec4, value: new Float32Array(4) },
          uStill: { ...vec4, value: new Float32Array(4) },
          uMoving: { ...vec4, value: new Float32Array(4) },
          uTextureSize: { value: new Float32Array(2), type: 'vec2<f32>' },
          uSharpness: { value: 1, type: 'f32' },
          uShadeStrength: { value: 0, type: 'f32' },
          uLightPlace: { ...vec4, value: new Float32Array(4) },
          uOrigin: { value: new Float32Array(2), type: 'vec2<f32>' },
          uGroundTone: { value: new Float32Array(3), type: 'vec3<f32>' },
          uRoofTone: { value: new Float32Array(3), type: 'vec3<f32>' },
          uTime: { value: 0, type: 'f32' },
          uDark: { value: 0, type: 'f32' },
          uMist: { value: 0, type: 'f32' },
          uSun: { value: 0, type: 'f32' },
          uRain: { value: 0, type: 'f32' },
          uWet: { value: 0, type: 'f32' },
          uSnow: { value: 0, type: 'f32' },
          uCover: { value: 0, type: 'f32' },
          uCloud: { value: 0.5, type: 'f32' },
          uWind: { value: 1, type: 'f32' },
          uAlive: { value: 0, type: 'f32' },
          uLook: { value: 0, type: 'i32' },
          uBlur: { value: new Float32Array(2), type: 'vec2<f32>' },
          uOpen: { ...vec4, value: new Float32Array(4) },
          uAhead: { value: new Float32Array(2), type: 'vec2<f32>' },
        },
      },
    });
    this.picture = new Mesh({ geometry, shader: this.shader });
  }

  fit(view: View, windowWidth: number, windowHeight: number): void {
    this.width = Math.ceil(view.width * MAX_ZOOM) + MARGIN * 2;
    this.height = Math.ceil(view.height * MAX_ZOOM) + MARGIN * 2;
    const layers = [this.ground, this.actors, this.shade, this.roofs, this.sky];
    this.skyIsClear = false;
    const outdated = layers.map((layer) => layer.resize(this.width, this.height));
    this.lightWidth = Math.ceil(this.width / LIGHT_GRAIN) + 1;
    this.lightHeight = Math.ceil(this.height / LIGHT_GRAIN) + 1;
    outdated.push(this.light.resize(this.lightWidth, this.lightHeight));
    const { resources } = this.shader;
    resources.uGround = this.ground.texture.source;
    resources.uActors = this.actors.texture.source;
    resources.uShade = this.shade.texture.source;
    resources.uRoofs = this.roofs.texture.source;
    resources.uSky = this.sky.texture.source;
    resources.uLight = this.light.texture.source;
    for (const texture of outdated) texture.destroy(true);
    const { uniforms } = resources.settings;
    uniforms.uTextureSize = new Float32Array([this.width, this.height]);
    // Window pixels to clip space, where y points up.
    uniforms.uRect = new Float32Array([
      (view.left / windowWidth) * 2 - 1,
      1 - (view.top / windowHeight) * 2,
      ((view.width * view.scale) / windowWidth) * 2,
      ((-view.height * view.scale) / windowHeight) * 2,
    ]);
  }

  draw(renderer: Renderer, camera: Camera, view: View, anchorX: number, anchorY: number, { sky, look, time, ahead }: Mood): void {
    const { zoom } = camera;
    const spanX = view.width * zoom;
    const spanY = view.height * zoom;
    // At normal zoom, snapping to screen pixels keeps every edge perfectly hard.
    const snap = (value: number): number => (zoom === 1 ? Math.round(value * view.scale) / view.scale : value);
    const left = snap(camera.x - spanX / 2);
    const top = snap(camera.y - spanY / 2);
    const originX = Math.floor(left) - 1;
    const originY = Math.floor(top) - 1;
    const movingX = originX + snap(anchorX - Math.floor(anchorX));
    const movingY = originY + snap(anchorY - Math.floor(anchorY));

    this.ground.draw(renderer, originX, originY);
    this.shade.draw(renderer, originX, originY);
    this.roofs.draw(renderer, originX, originY);
    this.actors.draw(renderer, originX + (anchorX - Math.floor(anchorX)), originY + (anchorY - Math.floor(anchorY)));
    // Mostly nothing flies. Then clearing the picture once is enough.
    const empty = this.sky.world.children.length === 0;
    if (!empty || !this.skyIsClear) this.sky.draw(renderer, originX + (anchorX - Math.floor(anchorX)), originY + (anchorY - Math.floor(anchorY)));
    this.skyIsClear = empty;
    // On a grid of its own that lies still in the world, so that pools of light do not swim.
    const [lightX, lightY] = [Math.floor(originX / LIGHT_GRAIN) * LIGHT_GRAIN, Math.floor(originY / LIGHT_GRAIN) * LIGHT_GRAIN];
    this.light.draw(renderer, lightX, lightY);

    const { uniforms } = this.shader.resources.settings;
    uniforms.uStill = new Float32Array([left - originX, top - originY, spanX, spanY]);
    uniforms.uMoving = new Float32Array([left - movingX, top - movingY, spanX, spanY]);
    uniforms.uSharpness = view.scale / zoom;
    // Less than a pixel would only cost time.
    const blurred = Math.hypot(camera.blurX, camera.blurY) >= 1;
    uniforms.uBlur = new Float32Array(blurred ? [camera.blurX, camera.blurY] : [0, 0]);
    // An ellipse that reaches further ahead than behind.
    const shift = ahead ? ahead.more / 2 : 0;
    uniforms.uOpen = new Float32Array(ahead ? [anchorX + ahead.x * shift - originX, anchorY + ahead.y * shift - originY, OPEN, OPEN + shift] : [0, 0, 0, 0]);
    uniforms.uAhead = new Float32Array(ahead ? [ahead.x, ahead.y] : [1, 0]);
    const wrap = (value: number): number => ((value % REPEATS) + REPEATS) % REPEATS;
    uniforms.uOrigin = new Float32Array([wrap(originX), wrap(originY)]);
    uniforms.uLightPlace = new Float32Array([originX - lightX, originY - lightY, 1 / LIGHT_GRAIN / this.lightWidth, 1 / LIGHT_GRAIN / this.lightHeight]);
    uniforms.uGroundTone = Float32Array.from(sky.ground);
    uniforms.uRoofTone = Float32Array.from(sky.roofs);
    const alive = look === 'plain' ? 0 : 1;
    Object.assign(uniforms, {
      uShadeStrength: sky.shade, uTime: time, uDark: sky.dark, uMist: sky.mist * alive, uSun: sky.sun, uRain: sky.rain, uWet: sky.wet * alive,
      uSnow: sky.snow, uCover: sky.cover, uCloud: sky.cloud, uWind: sky.wind, uAlive: alive, uLook: LOOKS[look],
    });
  }
}
