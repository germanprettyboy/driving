import { Canvas } from './canvas.ts';

type Ramp = readonly [shadow: string, base: string, highlight: string];

/** Colours from docs/art/PIXEL_ART_HANDOFF.md. */
const ORANGE: Ramp = ['#99461c', '#e46e1e', '#f7a54a'];
const GREEN: Ramp = ['#174d38', '#288250', '#5db872'];
const BLUE: Ramp = ['#1b2f66', '#285aaa', '#5a92dc'];
const YELLOW: Ramp = ['#a87a14', '#ecbe1e', '#fbe36a'];
const SILVER: Ramp = ['#5e646e', '#969ca4', '#c8cdd2'];
const EARTH: Ramp = ['#5c4430', '#846844', '#b4946c'];

/** A round thing seen from above: outline, body, and a highlight towards the top left. */
function dome(canvas: Canvas, x: number, y: number, radius: number, [shadow, base, highlight]: Ramp): Canvas {
  canvas.disc(x, y, radius, shadow).disc(x, y, radius - 1, base);
  return canvas.disc(x - radius * 0.28, y - radius * 0.28, radius * 0.45, highlight).disc(x, y, radius * 0.42, base);
}

function cone(): Canvas {
  const canvas = new Canvas(18, 18).rect(1, 1, 16, 16, ORANGE[0]).rect(2, 2, 14, 14, ORANGE[1]).rect(2, 2, 14, 1, ORANGE[2]);
  return canvas.rect(2, 2, 1, 14, ORANGE[2]).disc(9, 9, 6, ORANGE[0]).disc(9, 9, 5, '#e8e8e0').disc(9, 9, 3, ORANGE[1])
    .disc(8.5, 8.5, 1.5, ORANGE[2]);
}

function bin(): Canvas {
  const canvas = dome(new Canvas(22, 22), 11, 11, 11, GREEN).disc(11, 11, 7, GREEN[0]).disc(11, 11, 6, '#121216');
  return canvas.rect(5, 10, 12, 2, GREEN[1]).rect(5, 10, 12, 1, GREEN[2]);
}

function barrel(): Canvas {
  const canvas = new Canvas(28, 28).disc(14, 14, 14, BLUE[0]).disc(14, 14, 13, BLUE[1]).disc(14, 14, 11, BLUE[0]);
  canvas.disc(14, 14, 10, BLUE[1]).disc(10.5, 10.5, 4, BLUE[2]).disc(12, 12, 4.4, BLUE[1]);
  return canvas.disc(19, 9, 2.2, SILVER[0]).disc(19, 9, 1.4, SILVER[2]).disc(9, 20, 1.6, BLUE[0]);
}

function crate(): Canvas {
  const [shadow, base, light] = EARTH;
  const canvas = new Canvas(40, 40, 7).rect(0, 0, 40, 40, base);
  for (let y = 1; y < 39; y += 6) canvas.rect(1, y, 38, 1, light).rect(1, y + 5, 38, 1, shadow);
  for (let i = 0; i < 40; i++) canvas.dot(4 + Math.floor(canvas.random() * 32), 2 + Math.floor(canvas.random() * 36), '#77603f');
  for (const x of [3, 32]) canvas.rect(x, 1, 5, 38, '#9a7b52').rect(x, 1, 1, 38, light).rect(x + 4, 1, 1, 38, shadow);
  canvas.frame(0, 0, 40, 40, '#3e2d1f');
  for (const x of [5, 34]) for (const y of [4, 20, 35]) canvas.rect(x, y, 1, 1, '#24262c');
  return canvas;
}

function lamp(): Canvas {
  return new Canvas(15, 15).disc(7.5, 7.5, 7.5, '#121216').disc(7.5, 7.5, 6.5, '#484c58').disc(7.5, 7.5, 4.5, YELLOW[2])
    .disc(6.5, 6.5, 2, '#ffffff');
}

function bollard(): Canvas {
  return dome(new Canvas(15, 15), 7.5, 7.5, 7.5, SILVER).disc(7.5, 7.5, 2.5, '#24262c');
}

function skip(): Canvas {
  const canvas = new Canvas(100, 55, 31).rect(0, 0, 100, 55, YELLOW[0]).rect(1, 1, 98, 53, YELLOW[1]).rect(1, 1, 98, 1, YELLOW[2]);
  canvas.rect(1, 1, 1, 53, YELLOW[2]).rect(8, 8, 84, 39, YELLOW[0]).rect(9, 9, 82, 37, '#3b332a');
  for (let i = 0; i < 170; i++) {
    const [w, h] = canvas.random() < 0.5 ? [5, 3] : [3, 4];
    const colour = ['#6c685f', '#846844', '#96928a', '#87392a', '#5c4430'][Math.floor(canvas.random() * 5)];
    const x = 10 + Math.floor(canvas.random() * 75);
    const y = 10 + Math.floor(canvas.random() * 31);
    canvas.rect(x, y, w, h, colour).rect(x, y + h, w, 1, '#24201b');
  }
  for (const x of [26, 50, 74]) canvas.rect(x, 1, 2, 7, YELLOW[0]).rect(x, 47, 2, 7, YELLOW[0]);
  return canvas;
}

function trunk(): Canvas {
  return new Canvas(12, 12).disc(6, 6, 6, '#3e2d1f').disc(6, 6, 5, EARTH[0]).disc(5, 5, 2.5, EARTH[1]);
}

export function drawProps(): Record<string, Canvas> {
  return {
    'props/cone': cone(),
    'props/bin': bin(),
    'props/barrel': barrel(),
    'props/crate': crate(),
    'props/lamp': lamp(),
    'props/bollard': bollard(),
    'props/skip': skip(),
    'props/trunk': trunk(),
  };
}

/** Exhaust flame that burns to the left: white at the tailpipe, red at its tip. */
function flame(length: number, height: number): Canvas {
  const canvas = new Canvas(length, height);
  const middle = (height - 1) / 2;
  for (let y = 0; y < height; y++) {
    const reach = Math.round(length * (1 - Math.abs(y - middle) / (middle + 0.6)) ** 0.8);
    for (let i = 0; i < reach; i++) {
      const colour = ['#fff6d0', '#ffd23e', '#ff8a2a', '#e2452a'][Math.min(Math.floor((i / reach) * 4), 3)];
      canvas.rect(length - 1 - i, y, 1, 1, colour);
    }
  }
  return canvas;
}

export function drawEffects(): Record<string, Canvas> {
  return {
    'effects/dot': new Canvas(2, 2).rect(0, 0, 2, 2, '#ffffff'),
    'effects/puff': new Canvas(22, 22).disc(11, 11, 11, '#ffffff'),
    'effects/flame_small': flame(5, 3),
    'effects/flame_middle': flame(9, 5),
    'effects/flame_large': flame(14, 5),
  };
}
