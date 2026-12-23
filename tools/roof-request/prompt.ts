import type { Covering, Deck, PAINT } from './materials.ts';

interface Colours {
  COVERINGS: Record<string, Covering>;
  DECKS: Record<string, Deck>;
  PAINT: typeof PAINT;
}

/** Everything that all forty roofs share. */
export function startPrompt(table: string, { COVERINGS, DECKS, PAINT: p }: Colours): string {
  const coverings = Object.entries(COVERINGS).map(([name, { title, kind, ramp }]) => `${name} (${title}, pattern ${kind.toUpperCase()}): ${ramp.join(' ')}`);
  const decks = Object.entries(DECKS).map(([name, { title, field, parapet, light, shade, outline }]) =>
    `${name} (${title}): surface ${field}, parapet ${parapet}, lit edge ${light}, shadow ${shade}, outline ${outline}`);
  return `# Forty roofs for the larger city

Written by \`npm run roofs:request\` from \`tools/roof-request/list.ts\`. Change the list, not this file.

All forty at a glance, drawn from the same numbers as the descriptions: [overview.png](overview.png).

## How to order them

1. Start a chat with an image generator and attach two pictures: \`docs/art/roofs-preview.png\` (the approved look) and the guide of the roof.
2. Paste the **start prompt**, then the grey block of one roof. **One roof per picture.**
3. For the next roof stay in the chat, attach its guide and paste its block. Start a new chat when the style drifts.
4. Save every picture as PNG under the name given, such as \`town_dormers.png\`. A folder or a zip is fine, and so are partial deliveries.

Do not crop, scale or cut out anything. The import finds the block grid, reduces every block to one colour of the palette, makes white transparent
and writes the final size. Generators rarely hit every pixel; up to 2 blocks of deviation can be repaired, wrong counts cannot.

## Order again if

1. a wall, door or side face shows, or the picture is not seen exactly from above
2. a thing is missing, added, or present in a wrong number
3. an edge of the building is slanted, or a side is off by more than 2 blocks
4. blocks have different sizes, or edges are blurred
5. there is a shadow on the ground outside the roof

## Start prompt

\`\`\`text
Generate an image. Pixel art for a top-down video game: one roof, seen exactly from above like an architectural roof plan. No perspective, no walls, no
doors, no ground, no shadow outside the building, no text, no people, no dirt.

Attached: picture 1 shows the finished style (colours, light, tile patterns). Picture 2 is the exact layout guide of this roof. Keep every edge, position,
size and count of the guide. Only refine the surfaces so that they look like picture 1.

GRID. The roof is built from square blocks of one flat colour. 1 block = 2 x 2 px. All coordinates are px, x to the right, y down, measured from the top left
corner of the canvas. All are even, so every edge lies on a block edge. "x y w h" is the top left corner with width and height. Blocks have hard
edges: no anti-aliasing, no gradients, no noise. At most 24 colours. Everything outside the roof is pure white #ffffff.

LIGHT comes from the top left. Every thing on a roof casts a shadow of its own shape, moved 4 px right and 4 px down, in the shadow colour of the surface
below it, hard edged and opaque.

PITCHED ROOFS. All slopes have the same angle, so hips and valleys always run at 45 degrees. Colours from bright to dark are C1 to C7:
${coverings.join('\n')}
Slope that falls to the top: surface C2, highlight C1, joints C4. To the left: C3, C2, C5. To the bottom: C4, C3, C6. To the right: C5, C4, C6.
Ridges and hips are lines 4 px wide in C1 with a line of 2 px in C6 on their lower right side. Valleys are lines 4 px wide in C6. The outer edge of the
roof is a line 2 px wide in C7. A flat top on a pitched roof is plain C3, its edge a line like a ridge.
Pattern TILES: rows 12 px deep, parallel to the ridge, separated by a joint of 2 px. Along a row the pattern repeats every 10 px: 2 px highlight, 6 px
surface, 2 px joint.
Pattern SLATES: rows 12 px deep, separated by a joint of 2 px. Slates 24 px long with a joint of 2 px between them, every second row moved by 12 px.
Pattern SEAMS: smooth sheet with lines that run down the slope every 24 px: 2 px highlight, then 2 px joint.

FLAT ROOFS, from the outside in: outline 2 px, parapet as wide as stated with a lit edge of 2 px on its top and left outer side, inner outline 2 px, plain
surface. The parapet throws a shadow on the surface: 8 px deep along the top, 4 px along the left.
${decks.join('\n')}

THINGS. They always look the same and stand straight:
CHIMNEY 20 x 20: outline 2 px ${p.brickOutline}, brick ${p.brick} with 2 px ${p.brickLight} along top and left, hole of 8 x 8 px ${p.hole} in the middle.
AIRCON 32 x 32: outline 2 px ${p.outline}, metal ${p.metal} with 2 px ${p.metalLight} along top and left, fan disc of 20 px ${p.metalDark}, hub of 6 px ${p.outline}.
HUT: small flat roof of a stairwell or lift. Outline 2 px ${p.outline}, rim 4 px ${p.metalLight}, plain middle ${p.metal}.
ROOF WINDOW 28 x 40: outline 2 px ${p.outline}, frame 2 px ${p.metal}, glass ${p.glass} with 2 px ${p.glassLight} along top and left.
DORMER 40 x 44: outline 2 px C7. Left half C2, ridge of 4 px C1 from top to bottom, right half C5, front board of 6 px ${p.white} at the bottom.
SKYLIGHT: outline 2 px ${p.outline}, glass ${p.glass}, white bars of 2 px ${p.white} between panes, 2 px ${p.glassLight} along top and left of every pane.
DOME LIGHT: square. Outline 2 px ${p.outline}, frame 4 px ${p.white}, glass ${p.glass} with a lighter square ${p.glassLight} in its top left
quarter.
PARASOL 40: outline 2 px and pole of 6 px ${p.outline}, eight equal sectors.
TREE: round crown ${p.leaf}, rim 2 to 3 px ${p.leafDark}, light disc ${p.leafLight} half as wide as the crown, moved to the top left.
HELIPAD: disc ${p.asphalt}, ring ${p.yellow}, letter ${p.white}. RED CROSS: ${p.red}.
ANTENNA BASE 60 x 60: outline 2 px ${p.outline}, plate ${p.metal} with 2 px ${p.metalLight} along top and left, disc of 40 px ${p.metalLight} with outline 4 px, red
centre of 12 px ${p.red}.
SMOKESTACK 80: outline 3 px ${p.brickOutline}, brick ring ${p.brick}, its top left part ${p.brickLight}, round hole of 40 px ${p.hole}.
TANK: outline 3 px, second line of 3 px that starts 13 px from the edge, both ${p.outline}. Lid ${p.metalLight}, its top left part ${p.white}, hatch of 28 px ${p.metalDark} in the middle.
ROUND VENT 40: outline 3 px and inner ring of 2 px ${p.outline}, metal ${p.metalLight}, centre of 14 px ${p.metalDark}.
DECKING: boards 12 px wide ${p.wood}, joints 2 px ${p.woodDark}, ends every 80 px, every second board moved by 40 px. PAVING: slabs of 20 x 20 px
${p.paving} with joints 2 px ${p.pavingLine}. LAWN: soft checks of 24 x 24 px ${p.lawn} and ${p.lawnLight}. ASPHALT: plain ${p.asphalt}. Areas have an outline of 2 px ${p.outline}.
PARKING BAYS: white lines ${p.white}.

RULE: draw only what the list says, in exactly that number and place. Everything not listed stays plain clean roof.

The roof:
\`\`\`

## The forty

| # | File | Roof | District | Size in px | Size in m |
| --- | --- | --- | --- | --- | --- |
${table}

`;
}
