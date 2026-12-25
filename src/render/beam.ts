import type { Polygon } from '../physics/polygon.ts';

/** How far this many rays, spread evenly over an angle to both sides, come before something stops them. */
export class Beam {
  readonly rays: number;
  readonly half: number;
  readonly cos: Float32Array;
  readonly sin: Float32Array;
  /** Length of each ray in px, from the left to the right of the beam. */
  readonly lengths: Float32Array;

  constructor(rays: number, half: number) {
    this.rays = rays;
    this.half = half;
    const angles = Array.from({ length: rays }, (_, i) => ((i / (rays - 1)) * 2 - 1) * half);
    this.cos = Float32Array.from(angles, Math.cos);
    this.sin = Float32Array.from(angles, Math.sin);
    this.lengths = new Float32Array(rays);
  }

  begin(reach: number): void {
    this.lengths.fill(reach);
  }

  /** Lets a shape stop the rays that hit it. `x`, `y`, `cos` and `sin` tell where the lamp is and where it points. */
  block({ xs, ys }: Pick<Polygon, 'xs' | 'ys'>, x: number, y: number, cos: number, sin: number): void {
    const { lengths, rays, half } = this;
    const count = xs.length;
    const step = (half * 2) / (rays - 1);
    let [ax, ay] = local(xs[count - 1] - x, ys[count - 1] - y, cos, sin);
    let from = Math.atan2(ay, ax);
    for (let i = 0; i < count; i++) {
      const [bx, by] = local(xs[i] - x, ys[i] - y, cos, sin);
      const to = Math.atan2(by, bx);
      // Edges that pass behind the lamp are none of its business.
      if (Math.abs(to - from) < Math.PI) {
        const first = Math.max(Math.ceil((Math.min(from, to) + half) / step), 0);
        const last = Math.min(Math.floor((Math.max(from, to) + half) / step), rays - 1);
        const [ex, ey] = [bx - ax, by - ay];
        const area = ax * ey - ay * ex;
        for (let ray = first; ray <= last; ray++) {
          const across = this.cos[ray] * ey - this.sin[ray] * ex;
          if (across === 0) continue;
          const away = area / across;
          if (away > 0 && away < lengths[ray]) lengths[ray] = away;
        }
      }
      [ax, ay, from] = [bx, by, to];
    }
  }
}

function local(dx: number, dy: number, cos: number, sin: number): [number, number] {
  return [dx * cos + dy * sin, dy * cos - dx * sin];
}
