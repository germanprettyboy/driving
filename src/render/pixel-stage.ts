import { Container, Mesh, MeshGeometry, RenderTexture, Shader, type Renderer } from 'pixi.js';
import { MAX_ZOOM, type Camera } from './camera.ts';
import type { View } from './view.ts';

const VERTEX = `
  in vec2 aPosition;
  in vec2 aUV;
  out vec2 vShare;
  uniform vec4 uRect;
  void main() {
    gl_Position = vec4(uRect.xy + aPosition * uRect.zw, 0.0, 1.0);
    vShare = aUV;
  }
`;

// Enlarges the low-resolution pictures. Every art pixel stays a hard square; only where its edge
// falls inside a screen pixel (while zooming) that one screen pixel is mixed. At whole-number
// scale this is exactly nearest-neighbour.
const FRAGMENT = `
  in vec2 vShare;
  out vec4 finalColor;
  uniform sampler2D uGround;
  uniform sampler2D uActors;
  uniform sampler2D uShade;
  uniform sampler2D uRoofs;
  uniform sampler2D uSky;
  uniform vec4 uStill;
  uniform vec4 uMoving;
  uniform vec2 uTextureSize;
  uniform float uSharpness;
  uniform float uShadeStrength;
  uniform vec2 uBlur;
  const int LOOKS = 8;

  vec2 crisp(vec4 region, vec2 shift) {
    vec2 texel = region.xy + vShare * region.zw + shift;
    vec2 seam = floor(texel + 0.5);
    return (seam + clamp((texel - seam) * uSharpness, -0.5, 0.5)) / uTextureSize;
  }

  void main() {
    // At speed everything fixed smears along the way. Whole steps keep even the smear on the pixel grid.
    vec3 colour = vec3(0.0);
    vec4 roofs = vec4(0.0);
    float shade = 0.0;
    int looks = uBlur == vec2(0.0) ? 1 : LOOKS;
    for (int i = 0; i < LOOKS; i++) {
      if (i >= looks) break;
      vec2 still = crisp(uStill, looks == 1 ? vec2(0.0) : floor(uBlur * (float(i) / float(LOOKS - 1) - 0.5) + 0.5));
      colour += texture(uGround, still).rgb;
      roofs += texture(uRoofs, still);
      shade += texture(uShade, still).a;
    }
    float part = 1.0 / float(looks);
    colour *= part;
    roofs *= part;
    vec4 actors = texture(uActors, crisp(uMoving, vec2(0.0)));
    colour = actors.rgb + colour * (1.0 - actors.a);
    colour *= 1.0 - shade * part * uShadeStrength;
    colour = roofs.rgb + colour * (1.0 - roofs.a);
    vec4 sky = texture(uSky, crisp(uMoving, vec2(0.0)));
    colour = sky.rgb + colour * (1.0 - sky.a);
    finalColor = vec4(colour, 1.0);
  }
`;

const SHADE_STRENGTH = 0.34;
/** Spare art pixels around the visible part, for scrolling by fractions. */
const MARGIN = 2;

class Layer {
  /** World coordinates go in here. */
  readonly world = new Container();
  private readonly root = new Container();
  texture: RenderTexture;

  constructor() {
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
    this.world.position.set(-originX, -originY);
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
  private skyIsClear = false;
  readonly picture: Mesh<MeshGeometry, Shader>;
  private readonly shader: Shader;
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
        settings: {
          uRect: { ...vec4, value: new Float32Array(4) },
          uStill: { ...vec4, value: new Float32Array(4) },
          uMoving: { ...vec4, value: new Float32Array(4) },
          uTextureSize: { value: new Float32Array(2), type: 'vec2<f32>' },
          uSharpness: { value: 1, type: 'f32' },
          uShadeStrength: { value: SHADE_STRENGTH, type: 'f32' },
          uBlur: { value: new Float32Array(2), type: 'vec2<f32>' },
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
    const { resources } = this.shader;
    resources.uGround = this.ground.texture.source;
    resources.uActors = this.actors.texture.source;
    resources.uShade = this.shade.texture.source;
    resources.uRoofs = this.roofs.texture.source;
    resources.uSky = this.sky.texture.source;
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

  draw(renderer: Renderer, camera: Camera, view: View, anchorX: number, anchorY: number): void {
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

    const { uniforms } = this.shader.resources.settings;
    uniforms.uStill = new Float32Array([left - originX, top - originY, spanX, spanY]);
    uniforms.uMoving = new Float32Array([left - movingX, top - movingY, spanX, spanY]);
    uniforms.uSharpness = view.scale / zoom;
    // Less than a pixel would only cost time.
    const blurred = Math.hypot(camera.blurX, camera.blurY) >= 1;
    uniforms.uBlur = new Float32Array(blurred ? [camera.blurX, camera.blurY] : [0, 0]);
  }
}
