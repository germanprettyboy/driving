// Draws every sprite and saves it as PNG in assets/sprites. Usage: npm run art
// A file you changed by hand is left alone; delete it to get the generated one back.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawFont, FONT_CELL, FONT_ORDER } from './font.ts';
import { drawGrounds, drawRoofs } from './draw-ground.ts';
import { drawPolice } from './draw-police.ts';
import { drawEffects, drawProps } from './draw-props.ts';
import { drawSigns } from './draw-signs.ts';
import { encodePng } from './png.ts';

const folder = fileURLToPath(new URL('../assets/sprites/', import.meta.url));
const ledgerFile = `${folder}generated.json`;
const ledger: Record<string, string> = existsSync(ledgerFile)
  ? (JSON.parse(readFileSync(ledgerFile, 'utf8')) as Record<string, string>)
  : {};

const hash = (data: Buffer): string => createHash('sha256').update(data).digest('hex').slice(0, 16);

const sprites = {
  ...drawGrounds(),
  ...drawRoofs(),
  ...drawProps(),
  ...drawSigns(),
  ...drawEffects(),
  ...drawPolice(),
  'ui/font': drawFont(),
};

let written = 0;
let kept = 0;
for (const [name, canvas] of Object.entries(sprites)) {
  const file = `${folder}${name}.png`;
  if (existsSync(file) && ledger[name] !== hash(readFileSync(file))) {
    console.log(`kept your version of ${name}.png`);
    kept++;
    continue;
  }
  const png = encodePng(canvas.width, canvas.height, canvas.rgba);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, png);
  ledger[name] = hash(png);
  written++;
}
writeFileSync(`${folder}ui/font.json`, `${JSON.stringify({ ...FONT_CELL, characters: FONT_ORDER }, null, 2)}\n`);
writeFileSync(ledgerFile, `${JSON.stringify(ledger, null, 2)}\n`);
console.log(`${written} sprites written, ${kept} kept`);
