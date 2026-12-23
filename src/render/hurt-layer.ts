import { BufferImageSource, Mesh, MeshGeometry, Shader } from 'pixi.js';
import { clamp, easeShare } from '../core/math.ts';
import { FULL_HEALTH, type Driver } from '../sim/driver.ts';
import type { SimEvent } from '../sim/world.ts';
import { growVeins } from './veins.ts';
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

// Colours leave the shader multiplied by their opacity.
const FRAGMENT = `
  in vec2 vShare;
  out vec4 finalColor;
  uniform sampler2D uVeins;
  uniform vec2 uGrid;
  uniform vec4 uHurt; // how far vessels reach, redness, strength of sparks, seconds

  void main() {
    vec2 cell = (floor(vShare * uGrid) + 0.5) / uGrid;
    vec2 off = abs(cell * 2.0 - 1.0);
    float corner = clamp((dot(off, off) - 0.5) / 1.5, 0.0, 1.0);
    float red = uHurt.y * (0.6 + 0.8 * floor(corner * 8.0 + 0.5) / 8.0);
    vec4 colour = vec4(vec3(0.72, 0.02, 0.03) * red, red);

    vec4 vein = texture(uVeins, cell);
    if (vein.g > 0.0 && vein.r <= uHurt.x) {
      // Sparks run from the corners to the tips; the tips glow while the vessels grow.
      float run = fract(vein.r * 2.5 - uHurt.w * 1.9 + vein.b * 5.0);
      float spark = max(smoothstep(0.9, 1.0, run), smoothstep(uHurt.x - 0.07, uHurt.x, vein.r)) * uHurt.z;
      float flicker = 0.85 + 0.15 * sin(uHurt.w * 41.0 + vein.b * 40.0) * uHurt.z;
      vec3 blood = mix(vec3(0.36, 0.0, 0.03), vec3(0.74, 0.05, 0.09), vein.g) * flicker;
      float cover = 0.88 * clamp((uHurt.x - vein.r) * 12.0 + 0.35, 0.0, 1.0);
      vec4 vessel = vec4(mix(blood, vec3(1.0, 0.62, 0.55), spark), 1.0) * cover;
      colour = vessel + colour * (1.0 - vessel.a);
    }
    finalColor = colour;
  }
`;

/** Vessels shoot out within a tenth of a second and draw back slowly. */
const OUT = 16;
const BACK = 1.1;
/** Sparks after an injury die away at this rate per second. */
const CALMING = 0.7;
/** Heartbeats per second of a healthy and of a dying driver. */
const CALM_HEART = 1.2;
const RACING_HEART = 2.5;

/** What the driver sees when hurt: vessels that spark from the corners, and a faint red over everything. */
export class HurtLayer {
  readonly picture: Mesh<MeshGeometry, Shader>;
  /** Vessels can be switched off; the red stays, because it tells how the driver is. */
  blood = true;
  /** How far the vessels reach, 0 to 1. */
  reach = 0;
  private red = 0;
  private flare = 0;
  private heart = 0;
  private time = 0;
  private readonly shader: Shader;
  private source: BufferImageSource | null = null;

  constructor() {
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    this.source = this.drawVeins(480, 270);
    this.shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT },
      resources: {
        uVeins: this.source,
        settings: {
          uRect: { value: new Float32Array(4), type: 'vec4<f32>' },
          uGrid: { value: new Float32Array([480, 270]), type: 'vec2<f32>' },
          uHurt: { value: new Float32Array(4), type: 'vec4<f32>' },
        },
      },
    });
    this.picture = new Mesh({ geometry, shader: this.shader });
    this.picture.visible = false;
  }

  fit(ui: View, windowWidth: number, windowHeight: number): void {
    const old = this.source;
    this.source = this.drawVeins(ui.width, ui.height);
    const { resources } = this.shader;
    resources.uVeins = this.source;
    old?.destroy();
    const { uniforms } = resources.settings;
    uniforms.uGrid = new Float32Array([ui.width, ui.height]);
    uniforms.uRect = new Float32Array([
      (ui.left / windowWidth) * 2 - 1,
      1 - (ui.top / windowHeight) * 2,
      ((ui.width * ui.scale) / windowWidth) * 2,
      ((-ui.height * ui.scale) / windowHeight) * 2,
    ]);
  }

  /** Forgets old pain, for a fresh start. */
  clear(): void {
    this.reach = this.red = this.flare = 0;
    this.picture.visible = false;
  }

  update(driver: Driver, events: readonly SimEvent[], dt: number): void {
    const harm = events.reduce((sum, event) => sum + (event.type === 'hurt' ? event.harm : 0), 0);
    if (harm > 0) this.flare = Math.max(this.flare, clamp(0.45 + harm / 50, 0, 1));
    const lost = 1 - driver.health / FULL_HEALTH;
    this.time += dt;
    this.heart += dt * (CALM_HEART + (RACING_HEART - CALM_HEART) * lost);
    // Two quick thumps, then a rest.
    const phase = this.heart % 1;
    const beat = Math.exp(-((phase - 0.1) ** 2) / 0.003) + 0.6 * Math.exp(-((phase - 0.34) ** 2) / 0.004);
    const steady = lost < 0.01 ? 0 : 0.16 + 0.62 * lost;
    const wanted = Math.max(steady * (1 + 0.1 * beat), this.flare * 0.95);
    this.reach += (wanted - this.reach) * easeShare(wanted > this.reach ? OUT : BACK, dt);
    const wantedRed = lost < 0.01 && this.flare < 0.05 ? 0 : 0.03 + 0.15 * lost * (1 + 0.25 * beat) + 0.12 * this.flare;
    this.red += (wantedRed - this.red) * easeShare(wantedRed > this.red ? OUT : BACK, dt);
    this.flare *= Math.exp(-CALMING * dt);
    if (this.flare < 0.02) this.flare = 0;
    this.picture.visible = this.reach > 0.01 || this.red > 0.004;
    const sparks = clamp(this.flare * 1.3 + 0.35 * lost, 0, 1);
    this.shader.resources.settings.uniforms.uHurt = new Float32Array([this.blood ? this.reach : -1, this.red, sparks, this.time % 1000]);
  }

  private drawVeins(width: number, height: number): BufferImageSource {
    return new BufferImageSource({
      resource: growVeins(width, height), width, height, format: 'rgba8unorm', scaleMode: 'nearest', alphaMode: 'no-premultiply-alpha',
    });
  }
}
