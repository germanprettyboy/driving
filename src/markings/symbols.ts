import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Point } from '../physics/polygon.ts';

/**
 * Painted symbols as lists of shapes. Coordinates are metres as (right, forward) of a driver who reads
 * them, with the foot of the symbol at 0. Results are in pixels.
 */
export type Arrow =
  | 'straight' | 'left' | 'right' | 'straight_left' | 'straight_right' | 'left_right' | 'merge_left' | 'merge_right';
export type Shapes = Point[][];

type Pair = readonly [right: number, forward: number];

function shape(...points: Pair[]): Point[] {
  return points.map(([x, y]) => ({ x: x * M, y: y * M }));
}

function box(r0: number, f0: number, r1: number, f1: number): Point[] {
  return shape([r0, f0], [r1, f0], [r1, f1], [r0, f1]);
}

function mirrored(shapes: Shapes): Shapes {
  return shapes.map((points) => points.map((p) => ({ x: -p.x, y: p.y })));
}

/** Rounded piece of an outline from `a` to `b`, pulled towards `pull`. Leaves out `a` itself. */
function curve(a: Pair, pull: Pair, b: Pair): Pair[] {
  return [0.25, 0.5, 0.75, 1].map((t): Pair => {
    const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
    return [a[0] * p + pull[0] * q + b[0] * r, a[1] * p + pull[1] * q + b[1] * r];
  });
}

/**
 * Outlines after the drawings of the German marking rules (arrow 5 m long), measured from the middle of the
 * foot. Only the ones that point left are listed; right ones are mirrored.
 */
const ARROWS: Record<'straight' | 'left' | 'straight_left' | 'left_right' | 'merge_left', readonly Pair[]> = {
  straight: [[-0.15, 0], [-0.085, 3.02], [-0.27, 3.02], [0, 5], [0.27, 3.02], [0.085, 3.02], [0.15, 0]],
  left: [
    [-0.15, 0], [-0.04, 3.28], ...curve([-0.04, 3.28], [-0.05, 3.45], [-0.19, 3.47]), [-0.19, 2.64], [-0.53, 3.73], [-0.19, 5],
    [-0.19, 4.01], ...curve([-0.19, 4.01], [0.1, 3.98], [0.125, 3.3]), [0.15, 0],
  ],
  straight_left: [
    [-0.15, 0], [-0.115, 1.34], ...curve([-0.115, 1.34], [-0.13, 1.78], [-0.37, 1.81]), [-0.37, 1.26], [-0.7, 1.96], [-0.37, 2.8],
    [-0.37, 2.2], ...curve([-0.37, 2.2], [-0.16, 2.18], [-0.1, 2.06]), [-0.085, 3.02], [-0.27, 3.02], [0, 5], [0.27, 3.02], [0.085, 3.02], [0.15, 0],
  ],
  left_right: [
    [-0.15, 0], [-0.09, 3.2], ...curve([-0.09, 3.2], [-0.1, 3.45], [-0.25, 3.47]), [-0.25, 2.64], [-0.58, 3.73], [-0.25, 5],
    [-0.25, 4.01], ...curve([-0.25, 4.01], [-0.04, 3.98], [0, 3.72]), ...curve([0, 3.72], [0.04, 3.98], [0.25, 4.01]),
    [0.25, 5], [0.58, 3.73], [0.25, 2.64], [0.25, 3.47], ...curve([0.25, 3.47], [0.1, 3.45], [0.09, 3.2]), [0.15, 0],
  ],
  merge_left: [
    [0.145, 0], [0.09, 2.79], [0.07, 3.37], [-0.064, 3.82], [0.064, 4.5], [-0.38, 5], [-0.28, 2.8], [-0.17, 3.28], [-0.08, 3.08],
    [-0.08, 2.79], [-0.14, 0],
  ],
};

/** Arrows longer than the usual 5 m, as on an Autobahn, are also a fifth wider. */
export function arrow(kind: Arrow, length: number): Shapes {
  if (kind === 'right' || kind === 'straight_right' || kind === 'merge_right') {
    return mirrored(arrow(kind === 'right' ? 'left' : kind === 'straight_right' ? 'straight_left' : 'merge_left', length));
  }
  const wide = length > 5 ? 1.2 : 1;
  return [shape(...ARROWS[kind].map(([x, y]): Pair => [x * wide, (y * length) / 5]))];
}

/** Seven rows from top to bottom. */
const LETTERS: Record<string, readonly string[]> = {
  0: ['.#.', '#.#', '#.#', '#.#', '#.#', '#.#', '.#.'],
  1: ['.#', '##', '.#', '.#', '.#', '.#', '.#'],
  2: ['##.', '..#', '..#', '.#.', '#..', '#..', '###'],
  3: ['###', '..#', '..#', '.##', '..#', '..#', '###'],
  4: ['#.#', '#.#', '#.#', '###', '..#', '..#', '..#'],
  5: ['###', '#..', '#..', '##.', '..#', '..#', '##.'],
  6: ['.##', '#..', '#..', '##.', '#.#', '#.#', '.#.'],
  7: ['###', '..#', '..#', '.#.', '.#.', '.#.', '.#.'],
  8: ['.#.', '#.#', '#.#', '.#.', '#.#', '#.#', '.#.'],
  9: ['.#.', '#.#', '#.#', '.##', '..#', '..#', '##.'],
  A: ['.#.', '#.#', '#.#', '###', '#.#', '#.#', '#.#'],
  B: ['##.', '#.#', '#.#', '##.', '#.#', '#.#', '##.'],
  I: ['#', '#', '#', '#', '#', '#', '#'],
  S: ['.##', '#..', '#..', '.#.', '..#', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '#.#', '#.#', '###'],
  X: ['#.#', '#.#', '#.#', '.#.', '#.#', '#.#', '#.#'],
};

/** Letters stretched along the road, centred on the lane. Sizes in metres per block. */
export function word(text: string, width: number, height: number): Shapes {
  const glyphs = [...text].map((letter) => LETTERS[letter]).filter((rows) => rows !== undefined);
  const blocks = glyphs.reduce((sum, rows) => sum + rows[0].length + 1, -1);
  const shapes: Shapes = [];
  let left = -(blocks * width) / 2;
  for (const rows of glyphs) {
    for (let column = 0; column < rows[0].length; column++) {
      for (let row = 0; row < rows.length; row++) {
        if (rows[row][column] !== '#') continue;
        let end = row;
        while (rows[end + 1]?.[column] === '#') end++;
        shapes.push(box(left + column * width, (rows.length - 1 - end) * height, left + (column + 1) * width, (rows.length - row) * height));
        row = end;
      }
    }
    left += (rows[0].length + 1) * width;
  }
  return shapes;
}

export function wordLength(height: number): number {
  return 7 * height * M;
}

function stroke(a: Pair, b: Pair, width = 0.11): Point[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [r, f] = [((b[1] - a[1]) / length) * (width / 2), (-(b[0] - a[0]) / length) * (width / 2)];
  return shape([a[0] + r, a[1] + f], [b[0] + r, b[1] + f], [b[0] - r, b[1] - f], [a[0] - r, a[1] - f]);
}

function ring(r: number, f: number, radiusR: number, radiusF: number, width = 0.11): Shapes {
  const count = 16;
  const at = (i: number, grow: number): Pair => {
    const angle = (i / count) * Math.PI * 2;
    return [r + Math.cos(angle) * (radiusR + grow), f + Math.sin(angle) * (radiusF + grow)];
  };
  return Array.from({ length: count }, (_, i) =>
    shape(at(i, width / 2), at(i + 1, width / 2), at(i + 1, -width / 2), at(i, -width / 2)));
}

/** Bicycle seen from the side, slightly stretched. */
export function bicycle(): Shapes {
  const [rear, front, crank, seat, head]: Pair[] = [[-0.36, 0.4], [0.36, 0.4], [-0.04, 0.42], [-0.17, 1.12], [0.24, 1.18]];
  return [
    ...ring(rear[0], rear[1], 0.24, 0.36), ...ring(front[0], front[1], 0.24, 0.36),
    stroke(rear, crank), stroke(rear, seat), stroke(crank, seat), stroke(crank, head), stroke(seat, head), stroke(head, front),
    stroke(head, [0.2, 1.45]), stroke([0.16, 1.45], [0.42, 1.45]), stroke([-0.34, 1.24], [-0.06, 1.24], 0.14),
  ];
}

export function wheelchair(): Shapes {
  const shapes = [
    ...ring(0, 0.62, 0.42, 0.5, 0.13),
    ...ring(-0.12, 1.95, 0.05, 0.05, 0.16),
    stroke([-0.12, 1.7], [-0.12, 0.95], 0.16), stroke([-0.12, 1.02], [0.34, 1.02], 0.14), stroke([-0.12, 1.42], [0.24, 1.42], 0.12),
    stroke([0.32, 1.05], [0.5, 0.35], 0.14), stroke([0.46, 0.36], [0.72, 0.36], 0.14),
  ];
  return shapes.map((points) => points.map(({ x, y }) => ({ x: x * 1.4, y: y * 1.4 })));
}
