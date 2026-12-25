import { Canvas } from './canvas.ts';

/**
 * Traffic signs at their real size (triangles and stop signs 90 cm, round ones 60 cm), laid flat so that they
 * can be read from above: the top of a sign points where the driver it is meant for is heading.
 */
const WIDTH = 22;
const HEIGHT = 26;
/** Middle of every plate, which is also the middle of the post. */
const X = 11;
const Y = 13;

const RED = '#c3202c';
const WHITE = '#f0f0ea';
const BLACK = '#17181c';
const YELLOW = '#f2c21a';
const BLUE = '#1d58a8';
const EDGE = '#2a2c31';

type Corner = readonly [x: number, y: number];

function sign(): Canvas {
  return new Canvas(WIDTH, HEIGHT).rect(X - 1, Y + 6, 2, HEIGHT - Y - 6, '#8d9299').rect(X, Y + 6, 1, HEIGHT - Y - 6, '#5e646e');
}

/** Fills a polygon whose corners are given from the middle of the plate. */
function plate(canvas: Canvas, corners: readonly Corner[], colour: string): Canvas {
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const [px, py] = [x + 0.5 - X, y + 0.5 - Y];
      let inside = false;
      corners.forEach(([ax, ay], i) => {
        const [bx, by] = corners[(i + 1) % corners.length];
        if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      });
      if (inside) canvas.dot(x, y, colour);
    }
  }
  return canvas;
}

/** Equilateral triangle, tip up for warnings and down for give way. */
function triangle(size: number, tip: 1 | -1): Corner[] {
  const height = size * 0.866;
  return [[0, -tip * height * 0.6], [size / 2, tip * height * 0.4], [-size / 2, tip * height * 0.4]];
}

function warning(): Canvas {
  return plate(plate(plate(sign(), triangle(21, 1), EDGE), triangle(19, 1), RED), triangle(12, 1), WHITE);
}

function giveWay(): Canvas {
  return plate(plate(plate(sign(), triangle(21, -1), EDGE), triangle(19, -1), RED), triangle(11, -1), WHITE);
}

function octagon(size: number): Corner[] {
  const [far, near] = [size / 2, size * 0.207];
  const corners: Corner[] = [[-near, -far], [near, -far], [far, -near], [far, near], [near, far], [-near, far], [-far, near], [-far, -near]];
  // Moved by half a pixel to have the word in its middle.
  return corners.map(([x, y]): Corner => [x + 0.5, y + 0.5]);
}

const GLYPHS: Record<string, readonly string[]> = {
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '..#', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
  S: ['###', '#..', '###', '..#', '###'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  O: ['###', '#.#', '#.#', '#.#', '###'],
  P: ['###', '#.#', '###', '#..', '#..'],
};

function write(canvas: Canvas, text: string, x: number, y: number, colour: string): Canvas {
  [...text].forEach((letter, i) => {
    GLYPHS[letter].forEach((row, j) => [...row].forEach((dot, k) => {
      if (dot === '#') canvas.dot(x + i * 4 + k, y + j, colour);
    }));
  });
  return canvas;
}

function limit(canvas: Canvas, speed: number, y: number): Canvas {
  // Two digits are seven pixels wide, so the plate has a pixel in its middle.
  canvas.disc(X + 0.5, y + 0.5, 6.5, RED).disc(X + 0.5, y + 0.5, 5, WHITE);
  return write(canvas, String(speed), X - 3, y - 2, BLACK);
}

function stop(): Canvas {
  return write(plate(plate(plate(sign(), octagon(21), EDGE), octagon(19), WHITE), octagon(17.4), RED), 'STOP', X - 7, Y - 2, WHITE);
}

function priorityRoad(): Canvas {
  const diamond = (size: number): Corner[] => [[0, -size], [size, 0], [0, size], [-size, 0]];
  return plate(plate(plate(sign(), diamond(9.6), EDGE), diamond(8.4), WHITE), diamond(5.4), YELLOW);
}

/** Priority at the next junction only: a thick arrow over a thin crossroad. */
function priorityNext(): Canvas {
  return warning().rect(X - 1, Y - 4, 2, 7, BLACK).rect(X - 2, Y - 2, 4, 1, BLACK).rect(X - 3, Y + 1, 6, 1, BLACK);
}

function zone30(): Canvas {
  const canvas = sign().rect(X - 8, Y - 10, 17, 19, EDGE).rect(X - 7, Y - 9, 15, 17, WHITE);
  // The word below the number is too small to read, as on a real sign seen from this far.
  return limit(canvas, 30, Y - 2).rect(X - 5, Y + 6, 2, 1, BLACK).rect(X - 2, Y + 6, 2, 1, BLACK).rect(X + 1, Y + 6, 2, 1, BLACK).rect(X + 4, Y + 6, 2, 1, BLACK);
}

function zebra(): Canvas {
  const canvas = sign().rect(X - 8, Y - 8, 16, 16, EDGE).rect(X - 7, Y - 7, 14, 14, BLUE);
  plate(canvas, [[0, -6.5], [6.5, 6], [-6.5, 6]], WHITE);
  canvas.rect(X - 1, Y - 3, 2, 2, BLACK).rect(X - 1, Y - 1, 2, 3, BLACK).dot(X - 2, Y + 2, BLACK).dot(X + 1, Y + 2, BLACK);
  for (const x of [-4, -2, 0, 2]) canvas.rect(X + x, Y + 4, 1, 1, BLACK);
  return canvas;
}

function noEntry(): Canvas {
  return sign().disc(X, Y, 7, EDGE).disc(X, Y, 6.4, RED).rect(X - 4, Y - 1, 8, 2, WHITE);
}

/** Lies along the road, unlike all other signs: the arrow points where traffic goes. */
function oneWay(): Canvas {
  const canvas = new Canvas(WIDTH, HEIGHT).rect(X - 9, Y - 4, 18, 8, EDGE).rect(X - 8, Y - 3, 16, 6, BLUE);
  return plate(canvas.rect(X - 6, Y - 1, 9, 2, WHITE), [[2, -3], [7, 0], [2, 3]], WHITE);
}

function roadWorks(): Canvas {
  return warning().rect(X - 1, Y - 4, 2, 2, BLACK).rect(X - 1, Y - 2, 1, 3, BLACK).rect(X, Y - 1, 2, 1, BLACK).rect(X - 2, Y + 1, 1, 2, BLACK)
    .rect(X, Y + 1, 1, 2, BLACK).rect(X + 1, Y + 2, 3, 1, BLACK);
}

function bend(): Canvas {
  return warning().rect(X - 2, Y, 2, 3, BLACK).rect(X - 1, Y - 2, 2, 3, BLACK).rect(X - 1, Y - 4, 1, 2, BLACK).dot(X - 2, Y - 3, BLACK).dot(X, Y - 3, BLACK);
}

/** Where buses stop: a green letter in a green ring on yellow, with the timetable below it. */
function busStop(): Canvas {
  const green = '#0f6b3c';
  const canvas = sign().disc(X + 0.5, Y - 1.5, 8, EDGE).disc(X + 0.5, Y - 1.5, 7.2, YELLOW).disc(X + 0.5, Y - 1.5, 6.2, green).disc(X + 0.5, Y - 1.5, 5, YELLOW);
  canvas.rect(X - 2, Y - 5, 1, 7, green).rect(X + 2, Y - 5, 1, 7, green).rect(X - 1, Y - 2, 3, 1, green);
  return canvas.rect(X - 4, Y + 7, 9, 5, EDGE).rect(X - 3, Y + 8, 7, 3, WHITE).rect(X - 2, Y + 9, 5, 1, '#8d9299');
}

export function drawSigns(): Record<string, Canvas> {
  const signs: Record<string, Canvas> = {
    give_way: giveWay(), stop: stop(), priority_road: priorityRoad(), priority_next: priorityNext(), zone_30: zone30(), zebra: zebra(),
    no_entry: noEntry(), one_way: oneWay(), road_works: roadWorks(), bend: bend(), bus_stop: busStop(),
  };
  for (let speed = 10; speed <= 90; speed += 10) signs[`speed_${speed}`] = limit(sign().disc(X + 0.5, Y + 0.5, 7.5, EDGE), speed, Y);
  return Object.fromEntries(Object.entries(signs).map(([name, canvas]) => [`signs/${name}`, canvas]));
}
