# Forty roofs for the larger city

Written by `npm run roofs:request` from `tools/roof-request/list.ts`. Change the list, not this file.

All forty at a glance, drawn from the same numbers as the descriptions: [overview.png](overview.png).

## How to order them

1. Start a chat with an image generator and attach two pictures: `docs/art/roofs-preview.png` (the approved look) and the guide of the roof.
2. Paste the **start prompt**, then the grey block of one roof. **One roof per picture.**
3. For the next roof stay in the chat, attach its guide and paste its block. Start a new chat when the style drifts.
4. Save every picture as PNG under the name given, such as `town_dormers.png`. A folder or a zip is fine, and so are partial deliveries.

Do not crop, scale or cut out anything. The import finds the block grid, reduces every block to one colour of the palette, makes white transparent
and writes the final size. Generators rarely hit every pixel; up to 2 blocks of deviation can be repaired, wrong counts cannot.

## Order again if

1. a wall, door or side face shows, or the picture is not seen exactly from above
2. a thing is missing, added, or present in a wrong number
3. an edge of the building is slanted, or a side is off by more than 2 blocks
4. blocks have different sizes, or edges are blurred
5. there is a shadow on the ground outside the roof

## Start prompt

```text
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
RED_TILES (red clay tiles, pattern TILES): #d96f59 #c75948 #b95043 #a64338 #923228 #872c23 #6b211b
ORANGE_TILES (orange clay tiles, pattern TILES): #eb8c52 #d87744 #cd6c3b #c26234 #b05730 #9b431f #7a3316
BROWN_TILES (brown clay tiles, pattern TILES): #c38159 #b97752 #a96b4b #98593a #844a2e #774128 #5a3020
SLATE (blue-grey slate, pattern SLATES): #7f90a1 #6a7a8a #596877 #4e5e6b #424f5a #3a4652 #2a343e
COPPER (green copper sheet, pattern SEAMS): #9ac4a8 #7aa88b #6f9c81 #5f8a73 #4f7561 #446655 #2f493c
ZINC (grey zinc sheet, pattern SEAMS): #b9c3c9 #a3aeb5 #939ea6 #828d95 #6d777f #5b646b #3c4349
BLUE_SHEET (blue metal sheet, pattern SEAMS): #8fabc0 #71899e #637b90 #546c80 #475c6d #3a4c5d #2b3946
Slope that falls to the top: surface C2, highlight C1, joints C4. To the left: C3, C2, C5. To the bottom: C4, C3, C6. To the right: C5, C4, C6.
Ridges and hips are lines 4 px wide in C1 with a line of 2 px in C6 on their lower right side. Valleys are lines 4 px wide in C6. The outer edge of the
roof is a line 2 px wide in C7. A flat top on a pitched roof is plain C3, its edge a line like a ridge.
Pattern TILES: rows 12 px deep, parallel to the ridge, separated by a joint of 2 px. Along a row the pattern repeats every 10 px: 2 px highlight, 6 px
surface, 2 px joint.
Pattern SLATES: rows 12 px deep, separated by a joint of 2 px. Slates 24 px long with a joint of 2 px between them, every second row moved by 12 px.
Pattern SEAMS: smooth sheet with lines that run down the slope every 24 px: 2 px highlight, then 2 px joint.

FLAT ROOFS, from the outside in: outline 2 px, parapet as wide as stated with a lit edge of 2 px on its top and left outer side, inner outline 2 px, plain
surface. The parapet throws a shadow on the surface: 8 px deep along the top, 4 px along the left.
CONCRETE (warm grey concrete): surface #bebaaf, parapet #cecbc0, lit edge #e3e2d8, shadow #98958c, outline #42474a
WHITE (white membrane): surface #e6e6e4, parapet #f8f8f5, lit edge #ffffff, shadow #b2b6b9, outline #5b5f62
GRAVEL (light grey gravel): surface #c9c8c0, parapet #dcdcd6, lit edge #eeeeea, shadow #a0a19c, outline #575b5e
DARK (dark bitumen): surface #727a80, parapet #9aa1a6, lit edge #b4babe, shadow #596167, outline #343a3f
BLUE_EDGE (light grey roof with a blue edge): surface #c9ccce, parapet #3f6ea5, lit edge #6b96c8, shadow #9fa5a9, outline #27415f
RED_EDGE (light grey roof with a red edge): surface #c9c8c4, parapet #b2423a, lit edge #d96f59, shadow #a09f9a, outline #5e1f1a
BLUE (blue membrane): surface #546c80, parapet #71899e, lit edge #8fabc0, shadow #43586a, outline #2b3946

THINGS. They always look the same and stand straight:
CHIMNEY 20 x 20: outline 2 px #5a3f31, brick #c4a68c with 2 px #dcc3ab along top and left, hole of 8 x 8 px #3b2a22 in the middle.
AIRCON 32 x 32: outline 2 px #343a3f, metal #b2b6b9 with 2 px #e3e6e8 along top and left, fan disc of 20 px #808589, hub of 6 px #343a3f.
HUT: small flat roof of a stairwell or lift. Outline 2 px #343a3f, rim 4 px #e3e6e8, plain middle #b2b6b9.
ROOF WINDOW 28 x 40: outline 2 px #343a3f, frame 2 px #b2b6b9, glass #77aeb8 with 2 px #a0d2d4 along top and left.
DORMER 40 x 44: outline 2 px C7. Left half C2, ridge of 4 px C1 from top to bottom, right half C5, front board of 6 px #f4f4f0 at the bottom.
SKYLIGHT: outline 2 px #343a3f, glass #77aeb8, white bars of 2 px #f4f4f0 between panes, 2 px #a0d2d4 along top and left of every pane.
DOME LIGHT: square. Outline 2 px #343a3f, frame 4 px #f4f4f0, glass #77aeb8 with a lighter square #a0d2d4 in its top left
quarter.
PARASOL 40: outline 2 px and pole of 6 px #343a3f, eight equal sectors.
TREE: round crown #4b7a3b, rim 2 to 3 px #33552b, light disc #6f9f52 half as wide as the crown, moved to the top left.
HELIPAD: disc #5b6066, ring #f0cf62, letter #f4f4f0. RED CROSS: #c8392f.
ANTENNA BASE 60 x 60: outline 2 px #343a3f, plate #b2b6b9 with 2 px #e3e6e8 along top and left, disc of 40 px #e3e6e8 with outline 4 px, red
centre of 12 px #c8392f.
SMOKESTACK 80: outline 3 px #5a3f31, brick ring #c4a68c, its top left part #dcc3ab, round hole of 40 px #3b2a22.
TANK: outline 3 px, second line of 3 px that starts 13 px from the edge, both #343a3f. Lid #e3e6e8, its top left part #f4f4f0, hatch of 28 px #808589 in the middle.
ROUND VENT 40: outline 3 px and inner ring of 2 px #343a3f, metal #e3e6e8, centre of 14 px #808589.
DECKING: boards 12 px wide #c38f5e, joints 2 px #9e6a40, ends every 80 px, every second board moved by 40 px. PAVING: slabs of 20 x 20 px
#d5cebf with joints 2 px #b9b09e. LAWN: soft checks of 24 x 24 px #6d9a4b and #83b05c. ASPHALT: plain #5b6066. Areas have an outline of 2 px #343a3f.
PARKING BAYS: white lines #f4f4f0.

RULE: draw only what the list says, in exactly that number and place. Everything not listed stays plain clean roof.

The roof:
```

## The forty

| # | File | Roof | District | Size in px | Size in m |
| --- | --- | --- | --- | --- | --- |
| 1 | `town_dormers` | Old town house with three dormers | Old town | 280 x 220 | 14 x 11 |
| 2 | `town_row` | Row of four terraced houses | Old town | 560 x 220 | 28 x 11 |
| 3 | `town_corner` | Old town corner house | Old town | 360 x 360 | 18 x 18 |
| 4 | `town_narrow` | Narrow old town house | Old town | 160 x 320 | 8 x 16 |
| 5 | `courtyard_block` | City block around a courtyard | Old town | 600 x 600 | 30 x 30 |
| 6 | `mansard_zinc` | Zinc mansard with a long skylight | Old town | 360 x 280 | 18 x 14 |
| 7 | `church` | Church with a copper spire | Old town | 400 x 800 | 20 x 40 |
| 8 | `town_hall` | Town hall with a copper tower | Old town | 720 x 480 | 36 x 24 |
| 9 | `market_hall` | Market hall with a glass lantern | Old town | 800 x 400 | 40 x 20 |
| 10 | `inn_terrace` | Inn with a terrace | Old town | 520 x 400 | 26 x 20 |
| 11 | `gravel_block` | Apartment house with a gravel roof | Inner city | 440 x 280 | 22 x 14 |
| 12 | `slab_block` | Long apartment slab | Inner city | 960 x 240 | 48 x 12 |
| 13 | `corner_terrace` | Corner house with a roof terrace | Inner city | 520 x 520 | 26 x 26 |
| 14 | `green_roof` | Apartment house with a grass roof | Inner city | 480 x 320 | 24 x 16 |
| 15 | `u_apartments` | U-shaped apartment house | Inner city | 640 x 520 | 32 x 26 |
| 16 | `office_ac` | Office block with four air conditioners | Inner city | 600 x 400 | 30 x 20 |
| 17 | `atrium_office` | Office block with a glass atrium | Inner city | 600 x 600 | 30 x 30 |
| 18 | `hotel_terrace` | Hotel with a roof terrace | Inner city | 720 x 320 | 36 x 16 |
| 19 | `tower_core` | Tower with a lift core | High-rises | 600 x 600 | 30 x 30 |
| 20 | `tower_steps` | Stepped tower | High-rises | 640 x 640 | 32 x 32 |
| 21 | `tower_garden` | Tower with a roof garden | High-rises | 720 x 480 | 36 x 24 |
| 22 | `tower_twin` | Twin towers with a glass bridge | High-rises | 880 x 400 | 44 x 20 |
| 23 | `hospital` | Hospital | Public buildings | 960 x 720 | 48 x 36 |
| 24 | `clinic` | Clinic | Public buildings | 360 x 240 | 18 x 12 |
| 25 | `police_hq` | Police headquarters | Public buildings | 720 x 560 | 36 x 28 |
| 26 | `police_post` | Police post | Public buildings | 200 x 200 | 10 x 10 |
| 27 | `fire_station` | Fire station | Public buildings | 560 x 360 | 28 x 18 |
| 28 | `school` | School with a gym | Public buildings | 800 x 600 | 40 x 30 |
| 29 | `station` | Railway station | Public buildings | 1120 x 520 | 56 x 26 |
| 30 | `parking_deck` | Top deck of a car park | Public buildings | 800 x 640 | 40 x 32 |
| 31 | `supermarket` | Supermarket | Shops and cars | 800 x 520 | 40 x 26 |
| 32 | `fuel_station` | Fuel station with shop | Shops and cars | 480 x 440 | 24 x 22 |
| 33 | `car_dealer` | Car dealer with a glass front | Shops and cars | 560 x 360 | 28 x 18 |
| 34 | `respray_garage` | Workshop with two vents | Shops and cars | 320 x 240 | 16 x 12 |
| 35 | `mall` | Shopping centre with a glass cross | Shops and cars | 1200 x 800 | 60 x 40 |
| 36 | `factory_sawtooth` | Factory with a saw-tooth roof | Industry | 880 x 560 | 44 x 28 |
| 37 | `warehouse` | Warehouse with light strips | Industry | 960 x 480 | 48 x 24 |
| 38 | `logistics` | Goods depot with a loading canopy | Industry | 1120 x 580 | 56 x 29 |
| 39 | `boiler_house` | Boiler house with two smokestacks | Industry | 480 x 360 | 24 x 18 |
| 40 | `tank_farm` | Four storage tanks | Industry | 480 x 480 | 24 x 24 |

## Old town

### 1. Old town house with three dormers

File `town_dormers.png`, category `house`, 14 x 11 m, guide [guides/town_dormers.png](guides/town_dormers.png)

```text
ROOF town_dormers
Canvas 280 x 220 px = 140 x 110 blocks. Output picture 1536 x 1024, 1 block = 9 x 9 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF RED_TILES: gable roof x 0 y 0 w 280 h 220, ridge from (0,110) to (280,110).
2. 3 identical DORMER in RED_TILES, 40 x 44 px each, top left corner at (40,142) (120,142) (200,142).
3. 1 CHIMNEY, 20 x 20 px each, top left corner at (220,100).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 280, 220]

### 2. Row of four terraced houses

File `town_row.png`, category `house`, 28 x 11 m, guide [guides/town_row.png](guides/town_row.png)

```text
ROOF town_row
Canvas 560 x 220 px = 280 x 110 blocks. Output picture 1536 x 1024, 1 block = 5 x 5 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF RED_TILES: gable roof x 0 y 0 w 140 h 220, ridge from (0,110) to (140,110).
2. ROOF SLATE: gable roof x 140 y 0 w 140 h 220, ridge from (140,110) to (280,110).
3. ROOF BROWN_TILES: gable roof x 280 y 0 w 140 h 220, ridge from (280,110) to (420,110).
4. ROOF RED_TILES: gable roof x 420 y 0 w 140 h 220, ridge from (420,110) to (560,110).
5. PARTY WALLS, plain #c4a68c: x 136 y 0 w 8 h 220; x 276 y 0 w 8 h 220; x 416 y 0 w 8 h 220.
6. 3 identical CHIMNEY, 20 x 20 px each, top left corner at (130,100) (270,100) (410,100).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 560, 220]

### 3. Old town corner house

File `town_corner.png`, category `house`, 18 x 18 m, guide [guides/town_corner.png](guides/town_corner.png)

```text
ROOF town_corner
Canvas 360 x 360 px = 180 x 180 blocks. Output picture 1536 x 1024, 1 block = 5 x 5 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF BROWN_TILES: hip roof x 0 y 0 w 360 h 200, ridge from (100,100) to (260,100); hip roof x 0 y 0 w 200 h 360, ridge from (100,100) to (100,260). The wings join into one roof with 45 degree valleys.
2. 1 CHIMNEY, 20 x 20 px each, top left corner at (220,90).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 360, 200], [0, 200, 200, 160]

### 4. Narrow old town house

File `town_narrow.png`, category `house`, 8 x 16 m, guide [guides/town_narrow.png](guides/town_narrow.png)

```text
ROOF town_narrow
Canvas 160 x 320 px = 80 x 160 blocks. Output picture 1024 x 1536, 1 block = 9 x 9 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF ORANGE_TILES: gable roof x 0 y 0 w 160 h 320, ridge from (80,0) to (80,320).
2. 1 ROOF WINDOW, 28 x 40 px each, top left corner at (106,140).
3. 1 CHIMNEY, 20 x 20 px each, top left corner at (70,50).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 160, 320]

### 5. City block around a courtyard

File `courtyard_block.png`, category `apartment`, 30 x 30 m, guide [guides/courtyard_block.png](guides/courtyard_block.png)

```text
ROOF courtyard_block
Canvas 600 x 600 px = 300 x 300 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF ORANGE_TILES: hip roof x 0 y 0 w 600 h 180, ridge from (90,90) to (510,90); hip roof x 0 y 420 w 600 h 180, ridge from (90,510) to (510,510); hip roof x 0 y 0 w 180 h 600, ridge from (90,90) to (90,510); hip roof x 420 y 0 w 180 h 600, ridge from (510,90) to (510,510). The wings join into one roof with 45 degree valleys.
2. PAVING area: x 180 y 180 w 240 h 240.
3. SHADOW of the roof on the paving, plain #8f8775: x 182 y 182 w 236 h 10; x 182 y 192 w 6 h 226.
4. 1 TREE, circle of 80 px diameter, centre at (300,300).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 600, 600]

### 6. Zinc mansard with a long skylight

File `mansard_zinc.png`, category `apartment`, 18 x 14 m, guide [guides/mansard_zinc.png](guides/mansard_zinc.png)

```text
ROOF mansard_zinc
Canvas 360 x 280 px = 180 x 140 blocks. Output picture 1536 x 1024, 1 block = 7 x 7 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF ZINC: hip roof x 0 y 0 w 360 h 280, slopes 60 px wide on all sides, then a flat plain top.
2. 1 SKYLIGHT, 160 x 40 px each, top left corner at (100,120). White bars divide it into panes of 20 x 40 px.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 360, 280]

### 7. Church with a copper spire

File `church.png`, category `landmark`, 20 x 40 m, guide [guides/church.png](guides/church.png)

```text
ROOF church
Canvas 400 x 800 px = 200 x 400 blocks. Output picture 1024 x 1536, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF SLATE: gable roof x 80 y 160 w 240 h 640, ridge from (200,160) to (200,800); gable roof x 0 y 480 w 400 h 200, ridge from (0,580) to (400,580). The wings join into one roof with 45 degree valleys.
2. ROOF COPPER: hip roof x 120 y 0 w 160 h 160, all four hips meet in (200,80).
3. GOLDEN BALL on the tip of the spire, plain #f0cf62: x 194 y 74 w 12 h 12.
Nothing else on this roof.
```

Ground plan in px: [120, 0, 160, 160], [80, 160, 240, 640], [0, 480, 80, 200], [320, 480, 80, 200]

### 8. Town hall with a copper tower

File `town_hall.png`, category `landmark`, 36 x 24 m, guide [guides/town_hall.png](guides/town_hall.png)

```text
ROOF town_hall
Canvas 720 x 480 px = 360 x 240 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF SLATE: hip roof x 0 y 0 w 720 h 200, ridge from (100,100) to (620,100); hip roof x 0 y 0 w 200 h 480, ridge from (100,100) to (100,380); hip roof x 520 y 0 w 200 h 480, ridge from (620,100) to (620,380). The wings join into one roof with 45 degree valleys.
2. ROOF COPPER: hip roof x 296 y 36 w 128 h 128, all four hips meet in (360,100).
3. 2 identical CHIMNEY, 20 x 20 px each, top left corner at (90,320) (610,320).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 720, 200], [0, 200, 200, 280], [520, 200, 200, 280]

### 9. Market hall with a glass lantern

File `market_hall.png`, category `landmark`, 40 x 20 m, guide [guides/market_hall.png](guides/market_hall.png)

```text
ROOF market_hall
Canvas 800 x 400 px = 400 x 200 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF COPPER: gable roof x 0 y 0 w 800 h 400, ridge from (0,200) to (800,200).
2. 1 SKYLIGHT, 640 x 48 px each, top left corner at (80,176). White bars divide it into panes of 32 x 24 px.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 800, 400]

### 10. Inn with a terrace

File `inn_terrace.png`, category `house`, 26 x 20 m, guide [guides/inn_terrace.png](guides/inn_terrace.png)

```text
ROOF inn_terrace
Canvas 520 x 400 px = 260 x 200 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF RED_TILES: hip roof x 0 y 0 w 520 h 240, ridge from (120,120) to (400,120).
2. 1 CHIMNEY, 20 x 20 px each, top left corner at (150,110).
3. DECKING area: x 60 y 240 w 400 h 160.
4. 6 identical PARASOL, circle of 40 px diameter, centre at (130,282) (260,282) (390,282) (130,352) (260,352) (390,352). Eight sectors, white and #c8392f in turn.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 520, 240], [60, 240, 400, 160]

## Inner city

### 11. Apartment house with a gravel roof

File `gravel_block.png`, category `apartment`, 22 x 14 m, guide [guides/gravel_block.png](guides/gravel_block.png)

```text
ROOF gravel_block
Canvas 440 x 280 px = 220 x 140 blocks. Output picture 1536 x 1024, 1 block = 6 x 6 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF GRAVEL: x 0 y 0 w 440 h 280, parapet 8 px.
2. 1 HUT, 80 x 60 px each, top left corner at (180,110).
3. 2 identical AIRCON, 32 x 32 px each, top left corner at (280,124) (328,124).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 440, 280]

### 12. Long apartment slab

File `slab_block.png`, category `apartment`, 48 x 12 m, guide [guides/slab_block.png](guides/slab_block.png)

```text
ROOF slab_block
Canvas 960 x 240 px = 480 x 120 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF CONCRETE: x 0 y 0 w 960 h 240, parapet 8 px.
2. 3 identical HUT, 64 x 64 px each, top left corner at (128,88) (448,88) (768,88).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 960, 240]

### 13. Corner house with a roof terrace

File `corner_terrace.png`, category `apartment`, 26 x 26 m, guide [guides/corner_terrace.png](guides/corner_terrace.png)

```text
ROOF corner_terrace
Canvas 520 x 520 px = 260 x 260 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF SLATE: hip roof x 0 y 0 w 520 h 220, ridge from (110,110) to (410,110); hip roof x 0 y 0 w 220 h 520, ridge from (110,110) to (110,410). The wings join into one roof with 45 degree valleys.
2. WHITE WALL around the terrace, plain #f4f4f0: x 36 y 36 w 148 h 148.
3. DECKING area: x 42 y 42 w 136 h 136.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 520, 220], [0, 220, 220, 300]

### 14. Apartment house with a grass roof

File `green_roof.png`, category `apartment`, 24 x 16 m, guide [guides/green_roof.png](guides/green_roof.png)

```text
ROOF green_roof
Canvas 480 x 320 px = 240 x 160 blocks. Output picture 1536 x 1024, 1 block = 6 x 6 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF CONCRETE: x 0 y 0 w 480 h 320, parapet 8 px.
2. LAWN area: x 28 y 28 w 424 h 264.
3. PAVING area: x 28 y 148 w 182 h 24; x 270 y 148 w 182 h 24.
4. 1 HUT, 60 x 60 px each, top left corner at (210,130).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 480, 320]

### 15. U-shaped apartment house

File `u_apartments.png`, category `apartment`, 32 x 26 m, guide [guides/u_apartments.png](guides/u_apartments.png)

```text
ROOF u_apartments
Canvas 640 x 520 px = 320 x 260 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 640 h 200 + x 0 y 0 w 200 h 520 + x 440 y 0 w 200 h 520, joined into one shape, parapet 8 px.
2. 3 identical HUT, 56 x 56 px each, top left corner at (292,72) (72,332) (512,332).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 640, 200], [0, 200, 200, 320], [440, 200, 200, 320]

### 16. Office block with four air conditioners

File `office_ac.png`, category `office`, 30 x 20 m, guide [guides/office_ac.png](guides/office_ac.png)

```text
ROOF office_ac
Canvas 600 x 400 px = 300 x 200 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF DARK: x 0 y 0 w 600 h 400, parapet 8 px.
2. 4 identical AIRCON, 32 x 32 px each, top left corner at (188,112) (252,112) (316,112) (380,112).
3. 1 HUT, 120 x 64 px each, top left corner at (240,224).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 600, 400]

### 17. Office block with a glass atrium

File `atrium_office.png`, category `office`, 30 x 30 m, guide [guides/atrium_office.png](guides/atrium_office.png)

```text
ROOF atrium_office
Canvas 600 x 600 px = 300 x 300 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF GRAVEL: x 0 y 0 w 600 h 600, parapet 8 px.
2. 1 SKYLIGHT, 200 x 200 px each, top left corner at (200,200). White bars divide it into panes of 40 x 40 px.
3. 2 identical HUT, 64 x 64 px each, top left corner at (68,268) (468,268).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 600, 600]

### 18. Hotel with a roof terrace

File `hotel_terrace.png`, category `office`, 36 x 16 m, guide [guides/hotel_terrace.png](guides/hotel_terrace.png)

```text
ROOF hotel_terrace
Canvas 720 x 320 px = 360 x 160 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 720 h 320, parapet 8 px.
2. DECKING area: x 40 y 40 w 360 h 240.
3. 8 identical PARASOL, circle of 40 px diameter, centre at (100,112) (180,112) (260,112) (340,112) (100,208) (180,208) (260,208) (340,208). Eight sectors, white and #3f6ea5 in turn.
4. 1 HUT, 120 x 160 px each, top left corner at (460,80).
5. 2 identical AIRCON, 32 x 32 px each, top left corner at (632,104) (632,184).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 720, 320]

## High-rises

### 19. Tower with a lift core

File `tower_core.png`, category `tower`, 30 x 30 m, guide [guides/tower_core.png](guides/tower_core.png)

```text
ROOF tower_core
Canvas 600 x 600 px = 300 x 300 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF DARK: x 0 y 0 w 600 h 600, parapet 16 px.
2. 1 HUT, 200 x 200 px each, top left corner at (200,160).
3. 4 identical AIRCON, 32 x 32 px each, top left corner at (188,440) (252,440) (316,440) (380,440).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 600, 600]

### 20. Stepped tower

File `tower_steps.png`, category `tower`, 32 x 32 m, guide [guides/tower_steps.png](guides/tower_steps.png)

```text
ROOF tower_steps
Canvas 640 x 640 px = 320 x 320 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF CONCRETE: x 0 y 0 w 640 h 640, parapet 16 px.
2. SHADOW of the middle step, plain #98958c: x 112 y 112 w 440 h 440.
3. FLAT ROOF CONCRETE: x 100 y 100 w 440 h 440, parapet 16 px.
4. SHADOW of the top step, plain #98958c: x 212 y 212 w 240 h 240.
5. FLAT ROOF CONCRETE: x 200 y 200 w 240 h 240, parapet 16 px.
6. 1 ANTENNA BASE, 60 x 60 px each, top left corner at (290,290).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 640, 640]

### 21. Tower with a roof garden

File `tower_garden.png`, category `tower`, 36 x 24 m, guide [guides/tower_garden.png](guides/tower_garden.png)

```text
ROOF tower_garden
Canvas 720 x 480 px = 360 x 240 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF CONCRETE: x 0 y 0 w 720 h 480, parapet 16 px.
2. LAWN area: x 36 y 36 w 312 h 408.
3. 4 identical TREE, circle of 72 px diameter, centre at (192,96) (192,192) (192,288) (192,384).
4. DECKING area: x 372 y 36 w 312 h 408.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 720, 480]

### 22. Twin towers with a glass bridge

File `tower_twin.png`, category `tower`, 44 x 20 m, guide [guides/tower_twin.png](guides/tower_twin.png)

```text
ROOF tower_twin
Canvas 880 x 400 px = 440 x 200 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF DARK: x 0 y 0 w 400 h 400, parapet 16 px.
2. FLAT ROOF DARK: x 480 y 0 w 400 h 400, parapet 16 px.
3. 1 SKYLIGHT, 80 x 100 px each, top left corner at (400,150). White bars divide it into panes of 20 x 50 px.
4. 2 identical HUT, 120 x 120 px each, top left corner at (140,140) (620,140).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 400, 400], [400, 150, 80, 100], [480, 0, 400, 400]

## Public buildings

### 23. Hospital

File `hospital.png`, category `public`, 48 x 36 m, guide [guides/hospital.png](guides/hospital.png)

```text
ROOF hospital
Canvas 960 x 720 px = 480 x 360 blocks. Output picture 1536 x 1024, 1 block = 2 x 2 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 320 h 720 + x 320 y 260 w 320 h 200 + x 640 y 0 w 320 h 720, joined into one shape, parapet 12 px.
2. 1 HELIPAD, circle of 240 px diameter, centre at (800,360). Dark disc, yellow ring 8 px wide that starts 8 px inside the edge, white letter H 80 px wide and 100 px high with bars 20 px thick, centred.
3. 1 RED CROSS, 120 x 120 px each, top left corner at (420,300). Both bars 40 px thick, flat paint without outline or shadow.
4. 3 identical AIRCON, 32 x 32 px each, top left corner at (80,344) (144,344) (208,344).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 320, 720], [320, 260, 320, 200], [640, 0, 320, 720]

### 24. Clinic

File `clinic.png`, category `public`, 18 x 12 m, guide [guides/clinic.png](guides/clinic.png)

```text
ROOF clinic
Canvas 360 x 240 px = 180 x 120 blocks. Output picture 1536 x 1024, 1 block = 8 x 8 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 360 h 240, parapet 8 px.
2. 1 RED CROSS, 96 x 96 px each, top left corner at (132,72). Both bars 32 px thick, flat paint without outline or shadow.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 360, 240]

### 25. Police headquarters

File `police_hq.png`, category `public`, 36 x 28 m, guide [guides/police_hq.png](guides/police_hq.png)

```text
ROOF police_hq
Canvas 720 x 560 px = 360 x 280 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF BLUE_EDGE: x 0 y 0 w 720 h 220 + x 0 y 0 w 200 h 560 + x 520 y 0 w 200 h 560, joined into one shape, parapet 12 px.
2. 1 HELIPAD, circle of 160 px diameter, centre at (360,110). Dark disc, yellow ring 8 px wide that starts 8 px inside the edge, white letter H 56 px wide and 68 px high with bars 12 px thick, centred.
3. 1 ANTENNA BASE, 60 x 60 px each, top left corner at (70,360).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 720, 220], [0, 220, 200, 340], [520, 220, 200, 340]

### 26. Police post

File `police_post.png`, category `public`, 10 x 10 m, guide [guides/police_post.png](guides/police_post.png)

```text
ROOF police_post
Canvas 200 x 200 px = 100 x 100 blocks. Output picture 1536 x 1024, 1 block = 9 x 9 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF BLUE: x 0 y 0 w 200 h 200, parapet 8 px.
2. 1 AIRCON, 32 x 32 px each, top left corner at (84,84).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 200, 200]

### 27. Fire station

File `fire_station.png`, category `public`, 28 x 18 m, guide [guides/fire_station.png](guides/fire_station.png)

```text
ROOF fire_station
Canvas 560 x 360 px = 280 x 180 blocks. Output picture 1536 x 1024, 1 block = 5 x 5 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF RED_EDGE: x 0 y 0 w 560 h 360, parapet 12 px.
2. 4 identical SKYLIGHT, 60 x 120 px each, top left corner at (40,120) (130,120) (220,120) (310,120). White bars divide it into panes of 30 x 40 px.
3. 1 HUT, 100 x 100 px each, top left corner at (420,130).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 560, 360]

### 28. School with a gym

File `school.png`, category `public`, 40 x 30 m, guide [guides/school.png](guides/school.png)

```text
ROOF school
Canvas 800 x 600 px = 400 x 300 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF GRAVEL: x 0 y 0 w 800 h 220 + x 480 y 220 w 320 h 380, joined into one shape, parapet 8 px.
2. 6 identical DOME LIGHT, 60 x 60 px each, top left corner at (70,80) (190,80) (310,80) (430,80) (550,80) (670,80).
3. 4 identical SKYLIGHT, 200 x 20 px each, top left corner at (540,292) (540,364) (540,436) (540,508). White bars divide it into panes of 40 x 20 px.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 800, 220], [480, 220, 320, 380]

### 29. Railway station

File `station.png`, category `landmark`, 56 x 26 m, guide [guides/station.png](guides/station.png)

```text
ROOF station
Canvas 1120 x 520 px = 560 x 260 blocks. Output picture 1536 x 1024, 1 block = 2 x 2 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF SLATE: gable roof x 0 y 120 w 360 h 280, ridge from (0,260) to (360,260).
2. ROOF SLATE: gable roof x 760 y 120 w 360 h 280, ridge from (760,260) to (1120,260).
3. ROOF ZINC: gable roof x 360 y 0 w 400 h 520, ridge from (560,0) to (560,520).
4. 1 SKYLIGHT, 280 x 440 px each, top left corner at (420,40). White bars divide it into panes of 40 x 40 px.
Nothing else on this roof.
```

Ground plan in px: [0, 120, 360, 280], [360, 0, 400, 520], [760, 120, 360, 280]

### 30. Top deck of a car park

File `parking_deck.png`, category `office`, 40 x 32 m, guide [guides/parking_deck.png](guides/parking_deck.png)

```text
ROOF parking_deck
Canvas 800 x 640 px = 400 x 320 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF DARK: x 0 y 0 w 800 h 640, parapet 12 px.
2. 12 PARKING BAYS side by side, each 50 x 100 px, the row starts at x 98 y 18: 13 white lines, 4 px wide and 100 px long, one every 50 px. No cars.
3. 12 PARKING BAYS side by side, each 50 x 100 px, the row starts at x 98 y 522: 13 white lines, 4 px wide and 100 px long, one every 50 px. No cars.
4. 8 PARKING BAYS side by side, each 50 x 100 px, the row starts at x 198 y 218: 9 white lines, 4 px wide and 100 px long, one every 50 px. No cars.
5. 8 PARKING BAYS side by side, each 50 x 100 px, the row starts at x 198 y 322: 9 white lines, 4 px wide and 100 px long, one every 50 px. No cars.
6. LINE between the two middle rows, plain #f4f4f0: x 198 y 318 w 404 h 4.
7. ASPHALT area: x 30 y 220 w 80 h 200.
8. RAMP LINES across the way down, plain #f4f4f0: x 40 y 250 w 60 h 6; x 40 y 290 w 60 h 6; x 40 y 330 w 60 h 6; x 40 y 370 w 60 h 6.
9. 1 HUT, 72 x 80 px each, top left corner at (698,280).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 800, 640]

## Shops and cars

### 31. Supermarket

File `supermarket.png`, category `shop`, 40 x 26 m, guide [guides/supermarket.png](guides/supermarket.png)

```text
ROOF supermarket
Canvas 800 x 520 px = 400 x 260 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 800 h 520, parapet 8 px.
2. 6 identical DOME LIGHT, 80 x 80 px each, top left corner at (160,100) (360,100) (560,100) (160,340) (360,340) (560,340).
3. 2 identical AIRCON, 32 x 32 px each, top left corner at (352,244) (416,244).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 800, 520]

### 32. Fuel station with shop

File `fuel_station.png`, category `shop`, 24 x 22 m, guide [guides/fuel_station.png](guides/fuel_station.png)

```text
ROOF fuel_station
Canvas 480 x 440 px = 240 x 220 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF DARK: x 80 y 0 w 320 h 160, parapet 8 px.
2. 1 AIRCON, 32 x 32 px each, top left corner at (224,64).
3. FLAT ROOF RED_EDGE: x 0 y 200 w 480 h 240, parapet 16 px.
Nothing else on this roof.
```

Ground plan in px: [80, 0, 320, 160], [100, 260, 20, 20], [360, 260, 20, 20], [100, 360, 20, 20], [360, 360, 20, 20]

### 33. Car dealer with a glass front

File `car_dealer.png`, category `shop`, 28 x 18 m, guide [guides/car_dealer.png](guides/car_dealer.png)

```text
ROOF car_dealer
Canvas 560 x 360 px = 280 x 180 blocks. Output picture 1536 x 1024, 1 block = 5 x 5 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 560 h 300, parapet 8 px.
2. 1 HUT, 80 x 60 px each, top left corner at (240,114).
3. 1 SKYLIGHT, 560 x 60 px each, top left corner at (0,300). White bars divide it into panes of 40 x 30 px.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 560, 360]

### 34. Workshop with two vents

File `respray_garage.png`, category `shop`, 16 x 12 m, guide [guides/respray_garage.png](guides/respray_garage.png)

```text
ROOF respray_garage
Canvas 320 x 240 px = 160 x 120 blocks. Output picture 1536 x 1024, 1 block = 8 x 8 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF BLUE_SHEET: gable roof x 0 y 0 w 320 h 240, ridge from (0,120) to (320,120).
2. 2 identical ROUND VENT, circle of 40 px diameter, centre at (100,120) (220,120).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 320, 240]

### 35. Shopping centre with a glass cross

File `mall.png`, category `shop`, 60 x 40 m, guide [guides/mall.png](guides/mall.png)

```text
ROOF mall
Canvas 1200 x 800 px = 600 x 400 blocks. Output picture 1536 x 1024, 1 block = 2 x 2 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF WHITE: x 0 y 0 w 1200 h 800, parapet 12 px.
2. 1 SKYLIGHT, 920 x 120 px each, top left corner at (140,340). White bars divide it into panes of 40 x 40 px.
3. 2 identical SKYLIGHT, 120 x 240 px each, top left corner at (540,100) (540,460). White bars divide it into panes of 40 x 40 px.
4. 4 identical HUT, 100 x 100 px each, top left corner at (240,160) (860,160) (240,540) (860,540).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 1200, 800]

## Industry

### 36. Factory with a saw-tooth roof

File `factory_sawtooth.png`, category `industry`, 44 x 28 m, guide [guides/factory_sawtooth.png](guides/factory_sawtooth.png)

```text
ROOF factory_sawtooth
Canvas 880 x 560 px = 440 x 280 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. SAW-TOOTH ROOF: x 0 y 0 w 880 h 560, 8 identical teeth side by side, each 110 px wide and 560 px high. In every tooth the left 80 px are ZINC with horizontal seams, the right 30 px glass in panes of 40 px with white bars. Dark line of 2 px between teeth.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 880, 560]

### 37. Warehouse with light strips

File `warehouse.png`, category `industry`, 48 x 24 m, guide [guides/warehouse.png](guides/warehouse.png)

```text
ROOF warehouse
Canvas 960 x 480 px = 480 x 240 blocks. Output picture 1536 x 1024, 1 block = 3 x 3 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF ZINC: gable roof x 0 y 0 w 960 h 480, ridge from (0,240) to (960,240).
2. 10 identical SKYLIGHT, 24 x 160 px each, top left corner at (148,40) (308,40) (468,40) (628,40) (788,40) (148,280) (308,280) (468,280) (628,280) (788,280). White bars divide it into panes of 24 x 40 px.
Nothing else on this roof.
```

Ground plan in px: [0, 0, 960, 480]

### 38. Goods depot with a loading canopy

File `logistics.png`, category `industry`, 56 x 29 m, guide [guides/logistics.png](guides/logistics.png)

```text
ROOF logistics
Canvas 1120 x 580 px = 560 x 290 blocks. Output picture 1536 x 1024, 1 block = 2 x 2 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. ROOF BLUE_SHEET: gable roof x 40 y 460 w 1040 h 120, ridge from (40,520) to (1080,520).
2. FLAT ROOF GRAVEL: x 0 y 0 w 1120 h 520, parapet 8 px.
3. 12 identical DOME LIGHT, 48 x 48 px each, top left corner at (96,130) (272,130) (448,130) (624,130) (800,130) (976,130) (96,342) (272,342) (448,342) (624,342) (800,342) (976,342).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 1120, 520], [40, 520, 1040, 60]

### 39. Boiler house with two smokestacks

File `boiler_house.png`, category `industry`, 24 x 18 m, guide [guides/boiler_house.png](guides/boiler_house.png)

```text
ROOF boiler_house
Canvas 480 x 360 px = 240 x 180 blocks. Output picture 1536 x 1024, 1 block = 5 x 5 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF DARK: x 0 y 0 w 480 h 360, parapet 8 px.
2. PIPE that joins the smokestacks, plain #b2b6b9: x 140 y 168 w 200 h 24.
3. 2 identical SMOKESTACK, circle of 80 px diameter, centre at (140,180) (340,180).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 480, 360]

### 40. Four storage tanks

File `tank_farm.png`, category `industry`, 24 x 24 m, guide [guides/tank_farm.png](guides/tank_farm.png)

```text
ROOF tank_farm
Canvas 480 x 480 px = 240 x 240 blocks. Output picture 1536 x 1024, 1 block = 4 x 4 output pixels, centred on white.
Draw in this order, later parts cover earlier ones:
1. FLAT ROOF CONCRETE: x 0 y 0 w 480 h 480, parapet 8 px.
2. PIPES that cross in the middle, plain #808589: x 236 y 40 w 8 h 400; x 40 y 236 w 400 h 8.
3. 4 identical TANK, circle of 180 px diameter, centre at (130,130) (350,130) (130,350) (350,350).
Nothing else on this roof.
```

Ground plan in px: [0, 0, 480, 480]
