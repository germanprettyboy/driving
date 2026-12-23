// Writes the order for forty roofs: docs/art/roof-request/ROOF_REQUEST.md and one drawn guide per roof.
// Usage: npm run roofs:request
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Canvas } from '../canvas.ts';
import { drawFont, FONT_CELL, FONT_ORDER } from '../font.ts';
import { encodePng } from '../png.ts';
import { REQUESTS, type Request } from './list.ts';
import { COVERINGS, DECKS, PAINT } from './materials.ts';
import { BLOCK, Plan, type Box } from './plan.ts';
import { startPrompt } from './prompt.ts';

const PIXELS_PER_METRE = 20;
const MOST_COLOURS = 24;
const folder = fileURLToPath(new URL('../../docs/art/roof-request/', import.meta.url));

const overlap = (a: Box, b: Box): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** Draws a roof and lists everything that contradicts itself. */
function draw({ id, size, steps, solid, open }: Request): { plan: Plan; problems: string[] } {
  const plan = new Plan(...size);
  for (const step of steps) step.paint(plan);
  const things = steps.flatMap((step) => step.things);
  things.forEach((a, i) => things.slice(i + 1).forEach((b) => {
    if (overlap(a, b)) plan.problems.push(`things overlap at ${a} and ${b}`);
  }));
  solid.forEach((box) => plan.check(box, 'ground plan'));
  let loose = 0;
  plan.cells.forEach((colour, i) => {
    const [x, y] = [(i % plan.cols) * BLOCK, Math.floor(i / plan.cols) * BLOCK];
    if ((colour !== null) !== solid.some((box) => overlap([x, y, BLOCK, BLOCK], box))) loose++;
  });
  if (!open && loose > 0) plan.problems.push(`ground plan and picture differ in ${loose} blocks`);
  const colours = new Set(plan.cells.filter((colour) => colour !== null)).size;
  if (colours > MOST_COLOURS) plan.problems.push(`${colours} colours`);
  return { plan, problems: plan.problems.map((problem) => `${id}: ${problem}`) };
}

/** Picture that the generator should deliver: a usual format and the largest whole block size that leaves a white edge. */
function output([width, height]: Request['size']): { sheet: readonly [number, number]; block: number } {
  const sheets = [[1536, 1024], [1024, 1536], [1024, 1024]] as const;
  const options = sheets.map((sheet) => ({ sheet, block: Math.floor(Math.min((sheet[0] - 32) / width, (sheet[1] - 32) / height) * BLOCK) }));
  return options.reduce((best, option) => (option.block > best.block ? option : best));
}

const font = drawFont();
const textWidth = (text: string): number => text.length * FONT_CELL.width;

function drawText(canvas: Canvas, text: string, left: number, top: number, colour: string): void {
  const { width, height, columns } = FONT_CELL;
  [...text].forEach((character, i) => {
    const place = FONT_ORDER.indexOf(character);
    if (place < 0) return;
    const [x, y] = [(place % columns) * width, Math.floor(place / columns) * height];
    for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) if (!font.isEmpty(x + u, y + v)) canvas.dot(left + i * width + u, top + v, colour);
  });
}

const metres = (pixels: number): string => String(pixels / PIXELS_PER_METRE);

function entry(roof: Request, number: number): string {
  const { id, name, category, size: [width, height], steps, solid } = roof;
  const { sheet, block } = output(roof.size);
  return `### ${number}. ${name}

File \`${id}.png\`, category \`${category}\`, ${metres(width)} x ${metres(height)} m, guide [guides/${id}.png](guides/${id}.png)

\`\`\`text
ROOF ${id}
Canvas ${width} x ${height} px = ${width / BLOCK} x ${height / BLOCK} blocks. Output picture ${sheet[0]} x ${sheet[1]}, 1 block = ${block} x ${block} output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
${steps.map((step, i) => `${i + 1}. ${step.text}`).join('\n')}
Nothing else on this roof.
\`\`\`

Ground plan in px: ${solid.map((box) => `[${box.join(', ')}]`).join(', ')}
`;
}

function table(): string {
  return REQUESTS.map(({ id, name, group, size: [width, height] }, i) =>
    `| ${i + 1} | \`${id}\` | ${name} | ${group} | ${width} x ${height} | ${metres(width)} x ${metres(height)} |`).join('\n');
}

/** All roofs at one pixel per block. */
function overview(plans: readonly Plan[]): Canvas {
  const [width, gap, label] = [1500, 16, 14];
  const spots: [number, number][] = [];
  let [x, y, tallest] = [gap, gap, 0];
  plans.forEach((plan, i) => {
    const space = Math.max(plan.cols, textWidth(title(i)));
    if (x + space + gap > width) [x, y, tallest] = [gap, y + tallest + label + gap, 0];
    spots.push([x, y]);
    x += space + gap;
    tallest = Math.max(tallest, plan.rows);
  });
  const sheet = new Canvas(width, y + tallest + label + gap).rect(0, 0, width, y + tallest + label + gap, '#4f5b46');
  plans.forEach((plan, i) => {
    const [left, top] = spots[i];
    const { rgba } = plan.picture(1);
    for (let row = 0; row < plan.rows; row++) {
      for (let col = 0; col < plan.cols; col++) {
        const from = (row * plan.cols + col) * 4;
        if (rgba[from + 3] > 0) sheet.rgba.set(rgba.subarray(from, from + 4), ((top + row) * width + left + col) * 4);
      }
    }
    drawText(sheet, title(i), left, top + plan.rows + 4, '#ffffff');
  });
  return sheet;
}

const title = (i: number): string => `${i + 1} ${REQUESTS[i].id.replaceAll('_', ' ').toUpperCase()}`;

const drawn = REQUESTS.map(draw);
const ids = REQUESTS.map(({ id }) => id);
const problems = drawn.flatMap((roof) => roof.problems);
if (new Set(ids).size !== ids.length) problems.push('a name is used twice');
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}

mkdirSync(`${folder}guides`, { recursive: true });
REQUESTS.forEach((roof, i) => {
  const { width, height, rgba } = drawn[i].plan.picture(output(roof.size).block, '#ffffff');
  writeFileSync(`${folder}guides/${roof.id}.png`, encodePng(width, height, rgba));
});
const sheet = overview(drawn.map(({ plan }) => plan));
writeFileSync(`${folder}overview.png`, encodePng(sheet.width, sheet.height, sheet.rgba));

const groups = [...new Set(REQUESTS.map(({ group }) => group))];
const entries = groups.map((group) =>
  `## ${group}\n\n${REQUESTS.map((roof, i) => (roof.group === group ? entry(roof, i + 1) : '')).filter(Boolean).join('\n')}`).join('\n');
writeFileSync(`${folder}ROOF_REQUEST.md`, startPrompt(table(), { COVERINGS, DECKS, PAINT }) + entries);
console.log(`${REQUESTS.length} roofs, ${problems.length} problems, sheet ${sheet.width}x${sheet.height}`);
