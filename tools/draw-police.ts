import { Canvas } from './canvas.ts';

/** Darkest to lightest. */
type Paint = readonly [outline: string, shade: string, base: string, light: string, shine: string];

const SILVER: Paint = ['#2b2e36', '#9298a3', '#c3c8cf', '#dfe3e8', '#f6f8fa'];
const BLUE: Paint = ['#0d1a3a', '#17357a', '#2450b0', '#3f72d6', '#7ea6ef'];
const GRAPHITE: Paint = ['#111216', '#25272e', '#383b45', '#50545f', '#7a7f8c'];
const OLIVE: Paint = ['#14181a', '#28332f', '#3c4b45', '#55675e', '#7d9186'];
const GLASS: Paint = ['#12161f', '#1b2532', '#26374a', '#3c566e', '#7fa0b5'];
const NEON = '#d9e32a';
const TAIL = '#c4202e';
const TAIL_DARK = '#7e1220';

interface Look {
  length: number;
  width: number;
  paint: Paint;
  /** Radius of the corners in px: across and along, at the nose and at the tail. */
  nose: readonly [number, number];
  tail: readonly [number, number];
  /** Px from the nose: lower edge of the windscreen, start and end of the roof, end of the rear window. */
  screen: number;
  roof: readonly [number, number];
  rear: number;
  /** Px between the side of the car and the roof. */
  shoulder: number;
  /** Where the lamps on the roof sit. */
  beacon: number;
  livery: boolean;
}

/** Px from the middle line to the side of the car, `y` px behind the nose. */
function halfWidth({ length, width, nose, tail }: Look, y: number): number {
  const half = width / 2;
  const corner = ([across, along]: readonly [number, number], from: number): number => {
    if (from >= along) return 0;
    const share = 1 - from / along;
    return across * (1 - Math.sqrt(1 - share * share));
  };
  return half - corner(nose, y + 0.5) - corner(tail, length - y - 0.5);
}

/** A car from above with its nose up, two px of room on either side for the mirrors. */
function body(look: Look): Canvas {
  const { length, width, paint, livery } = look;
  const canvas = new Canvas(width + 4, length);
  const middle = canvas.width / 2;
  const [outline, shade, base, light, shine] = paint;
  const at = (x: number, y: number, colour: string): Canvas => canvas.dot(x, y, colour).dot(canvas.width - 1 - x, y, colour);
  for (let y = 0; y < length; y++) {
    const half = halfWidth(look, y);
    const [above, below] = [y > 0 ? halfWidth(look, y - 1) : 0, y < length - 1 ? halfWidth(look, y + 1) : 0];
    for (let x = 0; x < canvas.width; x++) {
      const beside = x + 0.5 - middle;
      const inside = half - Math.abs(beside);
      if (inside < 0) continue;
      const edge = inside < 1 || Math.abs(beside) > above || Math.abs(beside) > below;
      const flank = livery && inside < 5.5;
      const [, fShade, fBase, fLight] = flank ? BLUE : paint;
      const colour = edge ? outline
        : beside < 0 ? (inside < 2 ? (flank ? BLUE[4] : shine) : inside < 3 ? fLight : fBase)
          : inside < 3 ? fShade : fBase;
      canvas.dot(x, y, colour);
      if (livery && !edge && inside >= 5.5 && inside < 6.5) canvas.dot(x, y, NEON);
    }
  }
  // Seams of the bonnet and the boot.
  const crease = Math.round(width * 0.26);
  for (let y = 5; y < look.screen - 5; y++) at(Math.round(middle - crease - (look.screen - y) * -0.03), y, y % 9 === 8 ? base : shade);
  canvas.rect(Math.round(middle - 1), 6, 1, look.screen - 12, light);
  cabin(canvas, look);
  lamps(canvas, look);
  // Mirrors stand beside the lower end of the windscreen.
  for (const [dx, dy, colour] of [[0, 0, outline], [1, 0, outline], [0, 1, outline], [1, 1, livery ? BLUE[3] : light], [2, 1, outline], [0, 2, outline], [1, 2, outline]] as const) {
    at(dx, look.screen + 2 + dy, colour);
  }
  // Doors.
  const door = Math.round((look.roof[0] + look.roof[1]) / 2);
  for (const y of [look.screen + 6, door, look.roof[1] + 2]) {
    const x = Math.round(middle - halfWidth(look, y));
    for (let i = 1; i < 4; i++) at(x + i, y, livery ? BLUE[1] : shade);
  }
  return canvas;
}

function cabin(canvas: Canvas, look: Look): void {
  const { width, screen, roof: [roofStart, roofEnd], rear, shoulder, paint } = look;
  const [outline, shade, base, light] = paint;
  const [dark, deep, glass, pale, sheen] = GLASS;
  const middle = canvas.width / 2;
  const half = width / 2 - shoulder;
  const band = (y: number, reach: number, fill: (x: number, beside: number) => string): void => {
    for (let x = Math.round(middle - reach); x < Math.round(middle + reach); x++) canvas.dot(x, y, fill(x, x + 0.5 - middle));
  };
  // Windscreen: wide at the bonnet, narrower at the roof, with a sheen on the left.
  for (let y = screen - 2; y <= roofStart; y++) {
    const t = (y - screen + 2) / (roofStart - screen + 2);
    const reach = half + 2.5 - t * 2.5;
    band(y, reach, (_, beside) => {
      if (y === screen - 2 || Math.abs(beside) > reach - 1) return dark;
      const slant = beside + half - (y - screen) * 0.6;
      return slant > 3 && slant < 6 ? sheen : slant >= 6 && slant < 9 ? pale : y > roofStart - 3 ? deep : glass;
    });
  }
  // Side windows beside the roof.
  for (let y = roofStart; y <= roofEnd; y++) {
    band(y, half + 2, (_, beside) => (Math.abs(beside) > half + 1 ? dark : Math.abs(beside) > half - 1 ? (beside < 0 ? pale : deep) : base));
  }
  const pillar = Math.round((roofStart + roofEnd) / 2);
  band(pillar, half + 2, () => shade);
  for (let y = roofStart + 1; y < roofEnd; y++) {
    band(y, half - 1.5, (_, beside) => (beside < -half + 3.5 ? light : beside > half - 3.5 ? shade : base));
  }
  band(roofStart, half, () => outline);
  band(roofEnd, half, () => outline);
  if (rear <= roofEnd) return;
  for (let y = roofEnd + 1; y <= rear; y++) {
    const t = (y - roofEnd) / (rear - roofEnd);
    const reach = half - 0.5 + t * 1.5;
    band(y, reach, (_, beside) => {
      if (y === rear || Math.abs(beside) > reach - 1) return dark;
      const slant = beside + half - (rear - y) * 0.6;
      return slant > 3 && slant < 6 ? pale : glass;
    });
  }
}

function lamps(canvas: Canvas, look: Look): void {
  const { length } = look;
  const middle = canvas.width / 2;
  const mirror = (x: number, y: number, colour: string): void => {
    canvas.dot(x, y, colour).dot(canvas.width - 1 - x, y, colour);
  };
  const front = look.nose[1] - 2;
  for (let i = 0; i < 7; i++) {
    const y = Math.round(front * 0.55 + (i < 3 ? 1 : 0));
    const x = Math.round(middle - halfWidth(look, y)) + 2 + i;
    mirror(x, y, i < 5 ? '#fff6d0' : '#c9c39c');
    mirror(x, y + 1, i < 4 ? '#e9dfae' : '#8d8a78');
  }
  for (let i = 0; i < 8; i++) {
    const y = length - 4;
    const x = Math.round(middle - halfWidth(look, y)) + 2 + i;
    mirror(x, y, TAIL);
    mirror(x, y + 1, i < 6 ? TAIL : TAIL_DARK);
  }
}

/** Letters on the bonnet and digits on the roof, three px wide. */
const SMALL: Record<string, string> = {
  P: '##.#.###.#..#..', O: '####.##.##.####', L: '#..#..#..#..###', I: '###.#..#..#.###', Z: '###..#.#.#..###', E: '####..##.#..###',
  0: '####.##.##.####', 1: '.#.##..#..#.###', 2: '##...#.#.#..###', 3: '##...#.#...###.', 4: '#.##.####..#..#', 5: '####..##...###.', 7: '###..#..#.#..#.',
};

function write(canvas: Canvas, text: string, y: number, colour: string): void {
  let x = Math.round((canvas.width - text.length * 4 + 1) / 2);
  for (const letter of text) {
    [...SMALL[letter]].forEach((dot, i) => {
      if (dot === '#') canvas.dot(x + (i % 3), y + Math.floor(i / 3), colour);
    });
    x += 4;
  }
}

/** Lamps across the roof: blue glass left and right, grey between. */
function bar(canvas: Canvas, look: Look): void {
  const middle = canvas.width / 2;
  const y = Math.round(look.beacon) - 3;
  canvas.rect(middle - 12, y, 24, 6, '#14161c').rect(middle - 11, y + 1, 8, 4, '#1c3f9c').rect(middle + 3, y + 1, 8, 4, '#1c3f9c');
  canvas.rect(middle - 11, y + 1, 8, 1, '#4b78e0').rect(middle + 3, y + 1, 8, 1, '#4b78e0').rect(middle - 3, y + 1, 6, 4, '#7d838f');
}

function patrolEstate(): Canvas {
  const look: Look = {
    length: 96, width: 37, paint: SILVER, nose: [9, 10], tail: [5, 6], screen: 28, roof: [39, 84], rear: 90, shoulder: 5.5, beacon: 46, livery: true,
  };
  const canvas = body(look);
  write(canvas, 'POLIZEI', 14, BLUE[2]);
  // Rails of an estate car.
  for (const x of [10, 30]) canvas.rect(x, 52, 1, 28, '#4a4e58');
  write(canvas, '21', 62, BLUE[2]);
  bar(canvas, look);
  return canvas;
}

function plainSaloon(): Canvas {
  const look: Look = {
    length: 97, width: 37, paint: GRAPHITE, nose: [10, 11], tail: [6, 8], screen: 30, roof: [41, 66], rear: 77, shoulder: 5.5, beacon: 41, livery: false,
  };
  const canvas = body(look);
  // Two small lamps behind the windscreen, not to be seen at first sight.
  for (const x of [12, 25]) canvas.rect(x, 38, 4, 2, '#1c3f9c').rect(x, 38, 4, 1, '#4b78e0');
  return canvas.rect(29, 80, 1, 5, '#0a0a0c');
}

function highwayCoupe(): Canvas {
  const look: Look = {
    length: 95, width: 38, paint: SILVER, nose: [12, 14], tail: [7, 9], screen: 34, roof: [47, 66], rear: 80, shoulder: 6, beacon: 50, livery: true,
  };
  const canvas = body(look);
  write(canvas, 'POLIZEI', 18, BLUE[2]);
  for (const x of [12, 26]) canvas.rect(x, 26, 4, 1, '#2b2e36').rect(x, 28, 4, 1, '#2b2e36');
  for (let i = 0; i < 6; i++) canvas.rect(9 + i * 4, 86, 2, 2, i % 2 === 0 ? BLUE[2] : NEON);
  bar(canvas, look);
  return canvas;
}

function ramWagon(): Canvas {
  const look: Look = {
    length: 100, width: 41, paint: BLUE, nose: [6, 6], tail: [4, 5], screen: 31, roof: [42, 90], rear: 95, shoulder: 5, beacon: 47, livery: false,
  };
  const canvas = body(look);
  canvas.rect(8, 7, 1, 21, NEON).rect(36, 7, 1, 21, NEON);
  write(canvas, 'POLIZEI', 17, '#f6f8fa');
  write(canvas, '35', 66, '#f6f8fa');
  // The ram in front.
  canvas.rect(5, 0, 35, 4, '#14161c').rect(6, 1, 33, 1, '#6b707b').rect(12, 0, 2, 7, '#14161c').rect(31, 0, 2, 7, '#14161c');
  for (const x of [10, 34]) canvas.rect(x, 54, 1, 32, '#0d1a3a');
  bar(canvas, look);
  return canvas;
}

function interceptor(): Canvas {
  const look: Look = {
    length: 92, width: 39, paint: BLUE, nose: [15, 20], tail: [7, 8], screen: 32, roof: [47, 60], rear: 66, shoulder: 7, beacon: 47, livery: false,
  };
  const canvas = body(look);
  for (let y = 4; y < 88; y++) if (y < 29 || y > 68) canvas.rect(16, y, 2, 1, '#f6f8fa').rect(25, y, 2, 1, '#f6f8fa');
  canvas.rect(11, 68, 21, 14, '#14161c');
  for (let y = 69; y < 82; y += 3) canvas.rect(12, y, 19, 2, '#2b3040').rect(12, y, 19, 1, '#454c60');
  canvas.rect(7, 88, 29, 2, '#14161c').rect(7, 88, 29, 1, BLUE[3]);
  for (const x of [15, 26]) canvas.rect(x, 90, 3, 2, '#7d838f');
  bar(canvas, look);
  return canvas;
}

function siegeTruck(): Canvas {
  const look: Look = {
    length: 118, width: 48, paint: OLIVE, nose: [5, 5], tail: [2, 2], screen: 30, roof: [36, 112], rear: 0, shoulder: 5, beacon: 41, livery: false,
  };
  const canvas = body(look);
  canvas.rect(3, 0, 46, 5, '#14161c').rect(4, 1, 44, 1, '#7d838f');
  for (let x = 8; x < 46; x += 7) canvas.rect(x, 0, 2, 9, '#14161c');
  // Hatch, bolts and vents on the armoured roof.
  canvas.disc(26, 66, 9, OLIVE[0]).disc(26, 66, 8, OLIVE[3]).disc(26, 66, 6, OLIVE[2]).rect(22, 65, 8, 2, OLIVE[0]);
  for (const x of [11, 40]) for (let y = 52; y < 110; y += 8) canvas.rect(x, y, 1, 1, OLIVE[4]);
  canvas.rect(16, 88, 20, 12, OLIVE[0]);
  for (let y = 89; y < 99; y += 2) canvas.rect(17, y, 18, 1, OLIVE[3]);
  write(canvas, 'POLIZEI', 19, '#dfe3e8');
  bar(canvas, look);
  return canvas;
}

/** Soft light around a lamp. */
function glow(radius: number, colour: string): Canvas {
  const canvas = new Canvas(radius * 2, radius * 2);
  for (let y = 0; y < radius * 2; y++) {
    for (let x = 0; x < radius * 2; x++) {
      const share = 1 - Math.hypot(x + 0.5 - radius, y + 0.5 - radius) / radius;
      // A few even steps instead of a smooth fade keep it pixel art.
      const alpha = Math.round(Math.ceil(Math.max(share, 0) * 6) / 6 * 120);
      if (alpha > 0) canvas.dot(x, y, `${colour}${alpha.toString(16).padStart(2, '0')}`);
    }
  }
  return canvas;
}

function star(): Canvas {
  const rows = ['.....##.....', '.....##.....', '....####....', '############', '.##########.', '..########..', '...######...', '..########..', '..###..###..', '.##......##.'];
  const canvas = new Canvas(12, 10);
  rows.forEach((row, y) => [...row].forEach((dot, x) => dot === '#' && canvas.dot(x, y, '#ffffff')));
  return canvas;
}

function spikes(): Canvas {
  const canvas = new Canvas(24, 11).rect(0, 4, 24, 3, '#24262c').rect(0, 4, 24, 1, '#50545f');
  for (let x = 1; x < 24; x += 4) {
    canvas.rect(x, 1, 1, 3, '#dfe3e8').rect(x + 2, 7, 1, 3, '#aeb4bd').dot(x, 0, '#ffffff').dot(x + 2, 10, '#ffffff');
  }
  return canvas;
}

/** What is left of a tyre on its rim, lying along the car. */
function flatTyre(): Canvas {
  const canvas = new Canvas(19, 9).rect(3, 1, 13, 7, '#0e0f12').rect(5, 3, 9, 3, '#8d929c').rect(5, 3, 9, 1, '#c3c8cf').rect(8, 3, 1, 3, '#50545f').rect(11, 3, 1, 3, '#50545f');
  for (const [x, y] of [[1, 0], [2, 1], [0, 3], [2, 4], [1, 6], [2, 7], [16, 0], [17, 2], [16, 4], [18, 5], [16, 7], [17, 8], [6, 0], [12, 8], [9, 8], [10, 0]]) canvas.dot(x, y, '#1b1d24');
  return canvas;
}

function shred(): Canvas {
  const canvas = new Canvas(7, 3);
  ['.####..', '######.', '..#####'].forEach((row, y) => [...row].forEach((dot, x) => dot === '#' && canvas.dot(x, y, y === 0 ? '#3a3c44' : '#121317')));
  return canvas;
}

/** From above, flying to the right. The rotor is a picture of its own. */
function helicopter(): Canvas {
  const canvas = new Canvas(150, 44);
  const middle = 22;
  const [outline, shade, base, light, shine] = BLUE;
  // Tail boom with its small rotor and fins.
  for (let x = 6; x < 80; x++) {
    const half = 2 + ((x - 6) / 74) * 5;
    canvas.rect(x, Math.round(middle - half), 1, Math.round(half * 2), base).rect(x, Math.round(middle - half), 1, 1, outline);
    canvas.rect(x, Math.round(middle + half) - 1, 1, 1, outline).rect(x, Math.round(middle - half) + 1, 1, 1, light);
  }
  canvas.rect(10, 8, 7, 28, outline).rect(11, 9, 5, 26, shade).rect(11, 9, 1, 26, light).rect(2, 15, 14, 2, '#7d838f').rect(4, middle - 4, 6, 8, '#d9e32a');
  // Cabin.
  for (let x = 66; x < 142; x++) {
    const t = (x - 104) / 38;
    const half = 17 * Math.sqrt(Math.max(1 - t * t, 0)) ** 0.8;
    for (let y = Math.round(middle - half); y < middle + half; y++) {
      const inside = half - Math.abs(y + 0.5 - middle);
      canvas.dot(x, y, inside < 1.3 ? outline : inside < 3 ? (y < middle ? shine : shade) : x > 122 ? GLASS[2] : base);
    }
  }
  for (let y = 9; y < 35; y++) canvas.dot(122, y, outline);
  canvas.rect(126, 13, 8, 3, GLASS[4]).rect(124, 17, 10, 2, GLASS[3]).rect(123, middle, 18, 1, outline);
  canvas.rect(78, 12, 40, 1, NEON).rect(78, 31, 40, 1, NEON);
  canvas.disc(98, middle, 8, outline).disc(98, middle, 7, '#7d838f').disc(98, middle, 3, '#dfe3e8');
  // Skids.
  canvas.rect(78, 1, 50, 2, '#14161c').rect(78, 41, 50, 2, '#14161c').rect(88, 2, 2, 7, '#14161c').rect(116, 2, 2, 7, '#14161c').rect(88, 35, 2, 7, '#14161c')
    .rect(116, 35, 2, 7, '#14161c');
  return canvas;
}

function rotor(): Canvas {
  const canvas = new Canvas(188, 188);
  for (let i = 0; i < 4; i++) {
    const [cos, sin] = [Math.cos((i * Math.PI) / 2), Math.sin((i * Math.PI) / 2)];
    for (let r = 6; r < 93; r++) {
      for (let w = -2; w <= 2; w++) canvas.dot(Math.floor(94 + cos * r - sin * w), Math.floor(94 + sin * r + cos * w), r > 86 ? '#d9e32ae0' : w === -2 ? '#50545fd0' : '#1b1d24d0');
    }
  }
  return canvas.disc(94, 94, 5, '#50545f').disc(94, 94, 3, '#aeb4bd');
}

export function drawPolice(): Record<string, Canvas> {
  return {
    'cars/car_901': patrolEstate(),
    'cars/car_902': plainSaloon(),
    'cars/car_903': highwayCoupe(),
    'cars/car_904': ramWagon(),
    'cars/car_905': interceptor(),
    'cars/car_906': siegeTruck(),
    'police/lamp': new Canvas(8, 8).rect(0, 0, 8, 8, '#8fb9ff').rect(1, 1, 6, 6, '#ffffff'),
    'police/glow': glow(46, '#4f8cff'),
    'police/beam': glow(150, '#fff3c4'),
    'police/spikes': spikes(),
    'police/helicopter': helicopter(),
    'effects/flat': flatTyre(),
    'effects/shred': shred(),
    'police/rotor': rotor(),
    'ui/star': star(),
  };
}
