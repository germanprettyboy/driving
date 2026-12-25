import { Canvas } from './canvas.ts';

/** Eight metres; every pattern below divides it evenly, so that the edges meet. */
const SIZE = 160;

function base(colour: string, seed: number, size = SIZE): Canvas {
  return new Canvas(size, size, seed).rect(0, 0, size, size, colour);
}

function pick(canvas: Canvas, colours: readonly string[]): string {
  return colours[Math.floor(canvas.random() * colours.length)];
}

/** Small irregular blots, wrapping at the edges. */
function blots(canvas: Canvas, count: number, size: number, colours: readonly string[]): Canvas {
  for (let i = 0; i < count; i++) {
    const colour = pick(canvas, colours);
    let x = Math.floor(canvas.random() * SIZE);
    let y = Math.floor(canvas.random() * SIZE);
    for (let k = 0; k < size; k++) {
      canvas.wrap(x, y, colour);
      if (canvas.random() < 0.5) x += canvas.random() < 0.5 ? 1 : -1;
      else y += canvas.random() < 0.5 ? 1 : -1;
    }
  }
  return canvas;
}

function asphalt(): Canvas {
  return base('#3e4044', 11).speckle(0.09, ['#3a3c40', '#424448']).speckle(0.012, ['#4c4f53', '#33353a']);
}

function concrete(): Canvas {
  const canvas = blots(base('#8b8a84', 12).speckle(0.07, ['#878680', '#8f8e88']), 30, 14, ['#85847e', '#908f89']);
  // Slabs of four metres with a dark joint and a lit edge.
  for (let i = 0; i < SIZE; i++) {
    for (const joint of [0, 80]) {
      canvas.dot(i, joint, '#74736d').dot(joint, i, '#74736d').dot(i, joint + 1, '#989790').dot(joint + 1, i, '#989790');
    }
  }
  return canvas;
}

/** Rows of slabs with joints; every second row is shifted by half a slab. */
function slabs(seed: number, width: number, height: number, joint: string, tones: readonly [string, string, string][], size = SIZE): Canvas {
  const canvas = base(joint, seed, size);
  for (let row = 0; row < size / height; row++) {
    for (let column = 0; column < size / width; column++) {
      const [shadow, body, light] = tones[Math.floor(canvas.random() * tones.length)];
      const x = column * width + (row % 2) * (width >> 1);
      const y = row * height;
      for (let j = 1; j < height; j++) {
        for (let i = 1; i < width; i++) {
          const colour = j === 1 || i === 1 ? light : j === height - 1 || i === width - 1 ? shadow : body;
          canvas.wrap(x + i, y + j, colour);
        }
      }
    }
  }
  return canvas;
}

/** Concrete slabs of 35 by 35 cm in rows, laid with an offset of half a slab. */
function pavement(): Canvas {
  return slabs(13, 7, 7, '#86827a', [
    ['#918d85', '#97938b', '#9e9a91'], ['#938f87', '#99958d', '#a09c93'], ['#8f8b83', '#95918a', '#9c988f'],
  ], 168).speckle(0.01, ['#8b877f', '#a5a198']);
}

/** Granite slabs of 80 by 40 cm, as in pedestrian zones. */
function paving(): Canvas {
  return slabs(18, 16, 8, '#8c8270', [
    ['#a3967f', '#b0a38b', '#beb59f'], ['#9f927c', '#ac9f88', '#b9b09a'], ['#a7997f', '#b4a68c', '#c1b7a1'],
  ]);
}

/** Large setts of 16 to 17 cm with their joints, in shifted rows. */
function cobble(): Canvas {
  const canvas = base('#57534f', 14);
  for (let row = 0; row < SIZE / 4; row++) {
    for (let column = 0; column < SIZE / 4; column++) {
      const [body, light] = [['#78736c', '#8a857d'], ['#716c66', '#827d75'], ['#7f7a73', '#928d84'], ['#6b6761', '#7b766f']][Math.floor(canvas.random() * 4)];
      const x = column * 4 + (row % 2) * 2;
      for (let j = 1; j < 4; j++) for (let i = 1; i < 4; i++) canvas.wrap(x + i, row * 4 + j, j === 1 && i < 3 ? light : body);
    }
  }
  return canvas;
}

/** Small setts of about 10 cm, too small for joints of their own. */
function setts(): Canvas {
  const canvas = base('#7c7873', 24);
  for (let y = 0; y < SIZE; y += 2) {
    for (let x = 0; x < SIZE; x += 2) {
      const tone = pick(canvas, ['#7c7873', '#84807a', '#75716c', '#807c75', '#6e6a66']);
      const shift = (y / 2) % 2;
      canvas.wrap(x + shift, y, tone).wrap(x + shift + 1, y, tone).wrap(x + shift, y + 1, tone).wrap(x + shift + 1, y + 1, '#6a6662');
    }
  }
  return canvas;
}

/** Long stones with a joint after each. Slanted joints show on kerbs that run across as well as down. */
function stones(seed: number, length: number, colour: string, tones: readonly string[], joint: string): Canvas {
  const canvas = base(colour, seed).speckle(0.2, tones);
  for (let y = 0; y < SIZE; y++) for (let x = (length - (y % length)) % length; x < SIZE; x += length) canvas.dot(x, y, joint);
  return canvas;
}

/** Granite kerb stones, 1 m long. */
function kerb(): Canvas {
  return stones(25, 20, '#bdb8ac', ['#c4bfb3', '#b5b0a4'], '#8e897f');
}

/** Concrete gutter slabs, 50 cm long. */
function gutter(): Canvas {
  return stones(26, 10, '#64625f', ['#6a6865', '#5e5c5a'], '#514f4d');
}

function grass(): Canvas {
  const canvas = blots(base('#4e703c', 15).speckle(0.1, ['#496a38', '#537641']), 60, 26, ['#496a38', '#547843']);
  for (let i = 0; i < 190; i++) {
    const x = Math.floor(canvas.random() * SIZE);
    const y = Math.floor(canvas.random() * SIZE);
    // A tuft: two light blades over a dark foot.
    canvas.wrap(x, y, '#7a9c50').wrap(x, y + 1, '#668847').wrap(x + 2, y + 1, '#668847').wrap(x + 1, y + 2, '#3a5c30');
  }
  return canvas;
}

function dirt(): Canvas {
  const canvas = blots(base('#846844', 16).speckle(0.12, ['#7c613f', '#8c7049']), 70, 22, ['#7a5f3d', '#8f734c']);
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(canvas.random() * SIZE);
    const y = Math.floor(canvas.random() * SIZE);
    canvas.wrap(x, y, '#b4946c').wrap(x + 1, y, '#a4845d').wrap(x, y + 1, '#5c4430').wrap(x + 1, y + 1, '#5c4430');
  }
  return canvas;
}

function sand(): Canvas {
  const canvas = base('#d6bd82', 17).speckle(0.08, ['#cfb57a', '#ddc68e']);
  for (let y = 8; y < SIZE; y += 16) {
    for (let x = 0; x < SIZE; x++) {
      const wave = Math.round(Math.sin((x / SIZE) * Math.PI * 4 + y) * 3);
      canvas.wrap(x, y + wave, '#c4aa6e').wrap(x, y + wave + 1, '#e4cf9a');
    }
  }
  return canvas;
}

/** Slow green river water: long dark troughs and short lit ripples. */
function water(): Canvas {
  const canvas = blots(base('#2f5f66', 27).speckle(0.05, ['#2c5a61', '#33656b']), 46, 34, ['#2b585f', '#34676d']);
  for (let i = 0; i < 74; i++) {
    const x = Math.floor(canvas.random() * SIZE);
    const y = Math.floor(canvas.random() * SIZE);
    const length = 5 + Math.floor(canvas.random() * 9);
    for (let k = 0; k < length; k++) {
      const bow = k < 2 || k > length - 3 ? 1 : 0;
      canvas.wrap(x + k, y + bow, '#5b929a').wrap(x + k, y + bow + 1, '#264f56');
    }
  }
  return canvas;
}

/** Rows of plants on bare earth, all running the same way. */
function rows(seed: number, earth: string, apart: number, colours: readonly [string, string, string], thick: number): Canvas {
  const canvas = base(earth, seed).speckle(0.12, [shadeOf(earth, 0.92), shadeOf(earth, 1.08)]);
  for (let y = 0; y < SIZE; y += apart) {
    for (let x = 0; x < SIZE; x++) {
      const wobble = canvas.random() < 0.25 ? 1 : 0;
      for (let k = 0; k < thick; k++) {
        const [dark, body, light] = colours;
        canvas.wrap(x, y + k + wobble, k === thick - 1 ? dark : canvas.random() < 0.3 ? light : body);
      }
    }
  }
  return canvas;
}

function shadeOf(colour: string, by: number): string {
  const parts = [1, 3, 5].map((i) => Math.min(Math.round(Number.parseInt(colour.slice(i, i + 2), 16) * by), 255));
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function wheat(): Canvas {
  return rows(31, '#c2a04e', 5, ['#a88640', '#d0b05c', '#e6cb7c'], 4).speckle(0.02, ['#f0dc98']);
}

function field(): Canvas {
  return rows(32, '#6a4d34', 8, ['#54392a', '#7e5d40', '#946f4e'], 4);
}

function greens(): Canvas {
  return rows(33, '#6d5238', 10, ['#33592e', '#4f8040', '#74a656'], 6);
}

function meadow(): Canvas {
  const canvas = blots(base('#5e8242', 34).speckle(0.1, ['#587b3e', '#658a48']), 60, 24, ['#577a3d', '#668b49']);
  for (let i = 0; i < 260; i++) {
    const [x, y] = [Math.floor(canvas.random() * SIZE), Math.floor(canvas.random() * SIZE)];
    if (i % 5 === 0) canvas.wrap(x, y, pick(canvas, ['#e8d85c', '#f2f0e4', '#c98ab8', '#e8d85c'])).wrap(x, y + 1, '#466a34');
    else canvas.wrap(x, y, '#8aab5a').wrap(x, y + 1, '#739650').wrap(x + 1, y + 2, '#466a34');
  }
  return canvas;
}

function gravel(): Canvas {
  const canvas = base('#99958a', 35).speckle(0.35, ['#8e8a7f', '#a5a196', '#858177', '#aeaa9f']);
  for (let i = 0; i < 260; i++) {
    const [x, y] = [Math.floor(canvas.random() * SIZE), Math.floor(canvas.random() * SIZE)];
    canvas.wrap(x, y, '#c0bcb0').wrap(x + 1, y, '#b2aea2').wrap(x, y + 1, '#6e6b62').wrap(x + 1, y + 1, '#6e6b62');
  }
  return canvas;
}

function snow(): Canvas {
  const canvas = blots(base('#e4ebf2', 36).speckle(0.06, ['#dbe4ee', '#eef3f8']), 50, 40, ['#d8e2ed', '#edf2f8']);
  for (let y = 12; y < SIZE; y += 32) {
    for (let x = 0; x < SIZE; x++) {
      if (Math.floor(x / 26 + y) % 3 === 0) continue;
      const wave = Math.round(Math.sin((x / SIZE) * Math.PI * 4 + y * 0.3) * 5);
      canvas.wrap(x, y + wave, '#c8d5e4').wrap(x, y + wave + 1, '#f8fbff');
    }
  }
  return canvas;
}

/** Clear water over sand, where one can still stand. */
function shallows(): Canvas {
  const canvas = blots(base('#7fb0a4', 37).speckle(0.06, ['#79aa9e', '#88b8ab']), 60, 30, ['#78a99e', '#8bbaac']);
  for (let y = 6; y < SIZE; y += 20) {
    for (let x = 0; x < SIZE; x++) {
      const wave = Math.round(Math.sin((x / SIZE) * Math.PI * 6 + y) * 3);
      if ((x + y * 3) % 40 < 27) canvas.wrap(x, y + wave, '#bfe0d6').wrap(x, y + wave + 1, '#6c9d92');
    }
  }
  return canvas;
}

function rock(): Canvas {
  const canvas = blots(base('#7d7a74', 38).speckle(0.14, ['#75726c', '#85827b']), 90, 34, ['#726f69', '#88857e', '#6c6964']);
  for (let i = 0; i < 46; i++) {
    let [x, y] = [Math.floor(canvas.random() * SIZE), Math.floor(canvas.random() * SIZE)];
    for (let k = 0; k < 14; k++) {
      canvas.wrap(x, y, '#57544f').wrap(x, y - 1, '#98958d');
      x += 1;
      if (canvas.random() < 0.45) y += canvas.random() < 0.6 ? 1 : -1;
    }
  }
  return canvas;
}

function roofTiles(): Canvas {
  const canvas = base('#a34a33', 21);
  for (let y = 0; y < SIZE; y += 8) {
    for (let x = 0; x < SIZE; x += 8) {
      const shade = pick(canvas, ['#a34a33', '#ab5138', '#9b452f', '#b25a40']);
      const shift = (y / 8) % 2 ? 4 : 0;
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) canvas.wrap(x + shift + i, y + j, shade);
      for (let i = 0; i < 8; i++) canvas.wrap(x + shift + i, y + 7, '#6f2c1f').wrap(x + shift + i, y + 6, '#87392a');
      for (let j = 0; j < 6; j++) canvas.wrap(x + shift, y + j, '#87392a').wrap(x + shift + 2, y + j, '#c46e52');
    }
  }
  return canvas;
}

function roofFlat(): Canvas {
  const canvas = blots(base('#686d77', 22).speckle(0.06, ['#646973', '#6d727c']), 26, 30, ['#646973', '#6c717b']);
  for (let i = 0; i < SIZE; i++) {
    for (const seam of [39, 119]) canvas.dot(i, seam, '#565b65').dot(i, seam + 1, '#787d87');
  }
  return canvas;
}

function roofGravel(): Canvas {
  return base('#9c937f', 23).speckle(0.34, ['#928975', '#a69d89', '#887f6b', '#b0a793']).speckle(0.03, ['#746c5a', '#c4bca8']);
}

export function drawGrounds(): Record<string, Canvas> {
  return {
    'ground/asphalt': asphalt(),
    'ground/concrete': concrete(),
    'ground/pavement': pavement(),
    'ground/setts': setts(),
    'ground/kerb': kerb(),
    'ground/gutter': gutter(),
    'ground/paving': paving(),
    'ground/cobble': cobble(),
    'ground/grass': grass(),
    'ground/dirt': dirt(),
    'ground/sand': sand(),
    'ground/water': water(),
    'ground/wheat': wheat(),
    'ground/field': field(),
    'ground/greens': greens(),
    'ground/meadow': meadow(),
    'ground/gravel': gravel(),
    'ground/snow': snow(),
    'ground/shallows': shallows(),
    'ground/rock': rock(),
  };
}

export function drawRoofs(): Record<string, Canvas> {
  return { 'roofs/tiles': roofTiles(), 'roofs/flat': roofFlat(), 'roofs/gravel': roofGravel() };
}
