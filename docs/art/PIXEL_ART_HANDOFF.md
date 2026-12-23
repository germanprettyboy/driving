# Pixel art handoff

Paste section 1 into your pixel art generator as the style prompt, then add one asset line per request. Road geometry and markings are drawn by the game code, so the generator only makes sprites and textures.

## 1. Style prompt (use for every asset)

> True pixel art for a 1997 top-down driving game. Strict orthographic view from directly above, no perspective, no tilt. Scale: 20 pixels = 1 metre. Hard square pixels, one pixel size across the whole image, no anti-aliasing, no blur, no smooth gradients. 1 px dark outline in a darker shade of the object's own colour. Light from the top left. Each material uses three flat tones: highlight, base, shadow. Use only the supplied palette. Transparent background, no ground shadow, no text, no logos, no badges. One object, centred, exactly the stated canvas size.

**Negative prompt:** isometric, 3/4 view, side view, 3D render, photo, vector art, soft shading, glow, anti-aliasing, mixed pixel sizes, brand logo, licence plate text, background scenery.

## 2. Palette

| Ramp | Shadow | Base | Highlight |
|---|---|---|---|
| Red | #7A1F2B | #C4302B | #EE6A50 |
| Orange | #99461C | #E46E1E | #F7A54A |
| Yellow | #A87A14 | #ECBE1E | #FBE36A |
| Green | #174D38 | #288250 | #5DB872 |
| Teal | #145868 | #1E96AA | #62CBD0 |
| Blue | #1B2F66 | #285AAA | #5A92DC |
| Plum | #3F1F52 | #6E3282 | #A462B4 |
| White | #9A9C9E | #E8E8E0 | #FFFFFF |
| Silver | #5E646E | #969CA4 | #C8CDD2 |
| Graphite | #121216 | #24262C | #484C58 |
| Glass | #1E3048 | #3C5A78 | #8CB4D2 |
| Asphalt | #2E3034 | #3E4044 | #55585C |
| Stone | #6C685F | #96928A | #C4BCA8 |
| Grass | #2C5228 | #4E703C | #7A9C50 |
| Earth | #5C4430 | #846844 | #B4946C |
| Water | #28507A | #4078AA | #7AB4D8 |

## 3. Workflow and acceptance

1. Attach `assets/cars/car_031.png` as the style reference for every request.
2. Sizes below are the target body size. A sprite within about 10 % is fine, because `tools/fit.py` adjusts it.
3. The generator must use the same pixel block size as the reference. Reject chunkier or finer pixels.
4. Reject tilted views, lopsided bodywork, off-centre stripes, missing head or tail lights and near-copies of an approved car.
5. Cars point up, on a transparent background.
6. Check each sprite on asphalt `#3E4044` at game size.

## 4. Cars

Already done, skip these numbers: 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20, 31, 38, 61.

Prompt per car: "Top-down sports car pointing up, [description], canvas [size] px, original design not based on any real model." Canvas is width x length.

| File | Name | Canvas | Description |
|--|--|--|--|
| `car_001.png` | Kobold | 35 x 79 | open two-seat roadster, visible cockpit with two seats, short rear deck, rounded nose, tan interior, twin bonnet vents, single racing stripe, signal red paint |
| `car_012.png` | Koi | 35 x 85 | compact two-door coupe, fixed roof, tidy proportions, rounded nose, black roof, single racing stripe, large rear wing, graphite paint |
| `car_013.png` | Blitz | 38 x 91 | compact two-door coupe, fixed roof, tidy proportions, pointed wedge nose, roof with one centre ridge, rear window louvres, side intakes behind the doors, racing green paint |
| `car_014.png` | Kestrel | 36 x 89 | compact two-door coupe, fixed roof, tidy proportions, blunt square nose, body-colour roof, twin bonnet vents, single racing stripe, burnt orange paint |
| `car_015.png` | Ronin | 38 x 88 | compact two-door coupe, fixed roof, tidy proportions, split twin-intake nose, black roof, quad exhaust tips, rear window louvres, silver paint |
| `car_016.png` | Oni | 38 x 88 | compact two-door coupe, fixed roof, tidy proportions, rounded nose, two-tone roof, thin slit headlights, twin bonnet vents, plum paint |
| `car_017.png` | Puma | 36 x 84 | compact two-door coupe, fixed roof, tidy proportions, pointed wedge nose, body-colour roof, flared wheel arches, quad exhaust tips, teal paint |
| `car_018.png` | Raptor | 38 x 95 | compact two-door coupe, fixed roof, tidy proportions, blunt square nose, black roof, small ducktail spoiler, thin slit headlights, signal red paint |
| `car_019.png` | Senator | 38 x 95 | compact two-door coupe, fixed roof, tidy proportions, split twin-intake nose, two-tone roof, round headlights, flared wheel arches, sun yellow paint |
| `car_021.png` | Meridian | 39 x 95 | long-bonnet grand tourer, cabin set far back, elegant curves, blunt square nose, black roof, small ducktail spoiler, thin slit headlights, burnt orange paint |
| `car_022.png` | Regent | 39 x 98 | long-bonnet grand tourer, cabin set far back, elegant curves, split twin-intake nose, two-tone roof, round headlights, flared wheel arches, silver paint |
| `car_023.png` | Ventura | 40 x 94 | long-bonnet grand tourer, cabin set far back, elegant curves, rounded nose, roof with one centre ridge, large rear wing, small ducktail spoiler, plum paint |
| `car_024.png` | Sirocco | 39 x 99 | long-bonnet grand tourer, cabin set far back, elegant curves, pointed wedge nose, body-colour roof, side intakes behind the doors, round headlights, teal paint |
| `car_025.png` | Baron | 39 x 95 | long-bonnet grand tourer, cabin set far back, elegant curves, blunt square nose, two-tone roof, single racing stripe, large rear wing, signal red paint |
| `car_026.png` | Nordwind | 39 x 98 | long-bonnet grand tourer, cabin set far back, elegant curves, split twin-intake nose, roof with one centre ridge, rear window louvres, side intakes behind the doors, sun yellow paint |
| `car_027.png` | Voyager | 38 x 91 | long-bonnet grand tourer, cabin set far back, elegant curves, rounded nose, body-colour roof, twin bonnet vents, single racing stripe, deep blue paint |
| `car_028.png` | Condor | 40 x 95 | long-bonnet grand tourer, cabin set far back, elegant curves, pointed wedge nose, black roof, quad exhaust tips, rear window louvres, off white paint |
| `car_029.png` | Marquis | 40 x 90 | long-bonnet grand tourer, cabin set far back, elegant curves, blunt square nose, roof with one centre ridge, thin slit headlights, twin bonnet vents, graphite paint |
| `car_030.png` | Imperator | 40 x 94 | long-bonnet grand tourer, cabin set far back, elegant curves, split twin-intake nose, body-colour roof, flared wheel arches, quad exhaust tips, racing green paint |
| `car_032.png` | Toro Grande | 42 x 99 | low mid-engine supercar, cabin forward, wide rear haunches, blunt square nose, two-tone roof, thin slit headlights, twin bonnet vents, signal red paint |
| `car_033.png` | Rosso | 40 x 92 | low mid-engine supercar, cabin forward, wide rear haunches, split twin-intake nose, body-colour roof, flared wheel arches, quad exhaust tips, sun yellow paint |
| `car_034.png` | Papaya | 39 x 91 | low mid-engine supercar, cabin forward, wide rear haunches, rounded nose, black roof, small ducktail spoiler, thin slit headlights, deep blue paint |
| `car_035.png` | Ringer | 39 x 89 | low mid-engine supercar, cabin forward, wide rear haunches, pointed wedge nose, two-tone roof, round headlights, flared wheel arches, off white paint |
| `car_036.png` | Nova | 39 x 92 | low mid-engine supercar, cabin forward, wide rear haunches, blunt square nose, roof with one centre ridge, large rear wing, small ducktail spoiler, graphite paint |
| `car_037.png` | Kaze | 39 x 90 | low mid-engine supercar, cabin forward, wide rear haunches, split twin-intake nose, black roof, side intakes behind the doors, round headlights, racing green paint |
| `car_039.png` | Arrow | 39 x 91 | low mid-engine supercar, cabin forward, wide rear haunches, pointed wedge nose, roof with one centre ridge, rear window louvres, side intakes behind the doors, silver paint |
| `car_040.png` | Specter | 39 x 91 | low mid-engine supercar, cabin forward, wide rear haunches, blunt square nose, body-colour roof, twin bonnet vents, single racing stripe, plum paint |
| `car_041.png` | Titan | 41 x 91 | extreme mid-engine hypercar, very wide, deep air channels, rounded nose, two-tone roof, single racing stripe, large rear wing, deep blue paint |
| `car_042.png` | Ghost | 40 x 92 | extreme mid-engine hypercar, very wide, deep air channels, pointed wedge nose, roof with one centre ridge, rear window louvres, side intakes behind the doors, off white paint |
| `car_043.png` | Halo | 40 x 94 | extreme mid-engine hypercar, very wide, deep air channels, blunt square nose, body-colour roof, twin bonnet vents, single racing stripe, graphite paint |
| `car_044.png` | Volt Rex | 39 x 91 | extreme mid-engine hypercar, very wide, deep air channels, split twin-intake nose, black roof, quad exhaust tips, rear window louvres, racing green paint |
| `car_045.png` | Apex | 39 x 92 | extreme mid-engine hypercar, very wide, deep air channels, rounded nose, roof with one centre ridge, thin slit headlights, twin bonnet vents, burnt orange paint |
| `car_046.png` | Aurora | 41 x 92 | extreme mid-engine hypercar, very wide, deep air channels, pointed wedge nose, body-colour roof, flared wheel arches, quad exhaust tips, silver paint |
| `car_047.png` | Silberpfeil | 40 x 95 | extreme mid-engine hypercar, very wide, deep air channels, blunt square nose, black roof, small ducktail spoiler, thin slit headlights, plum paint |
| `car_048.png` | Walkure | 39 x 90 | extreme mid-engine hypercar, very wide, deep air channels, split twin-intake nose, two-tone roof, round headlights, flared wheel arches, teal paint |
| `car_049.png` | Tempest | 40 x 95 | extreme mid-engine hypercar, very wide, deep air channels, rounded nose, body-colour roof, large rear wing, small ducktail spoiler, signal red paint |
| `car_050.png` | Zenit | 40 x 89 | extreme mid-engine hypercar, very wide, deep air channels, pointed wedge nose, black roof, side intakes behind the doors, round headlights, sun yellow paint |
| `car_051.png` | Bronco Rojo | 39 x 96 | broad American-style muscle coupe, long flat bonnet, square tail, split twin-intake nose, two-tone roof, round headlights, flared wheel arches, racing green paint |
| `car_052.png` | Hornet | 38 x 95 | broad American-style muscle coupe, long flat bonnet, square tail, rounded nose, roof with one centre ridge, large rear wing, small ducktail spoiler, burnt orange paint |
| `car_053.png` | Brawler | 39 x 100 | broad American-style muscle coupe, long flat bonnet, square tail, pointed wedge nose, black roof, side intakes behind the doors, round headlights, silver paint |
| `car_054.png` | Outlaw | 39 x 102 | broad American-style muscle coupe, long flat bonnet, square tail, blunt square nose, two-tone roof, single racing stripe, large rear wing, plum paint |
| `car_055.png` | Rattler | 39 x 96 | broad American-style muscle coupe, long flat bonnet, square tail, split twin-intake nose, roof with one centre ridge, rear window louvres, side intakes behind the doors, teal paint |
| `car_056.png` | Stallion 69 | 36 x 95 | broad American-style muscle coupe, long flat bonnet, square tail, rounded nose, body-colour roof, twin bonnet vents, single racing stripe, signal red paint |
| `car_057.png` | Bandit | 38 x 100 | broad American-style muscle coupe, long flat bonnet, square tail, pointed wedge nose, two-tone roof, quad exhaust tips, rear window louvres, sun yellow paint |
| `car_058.png` | Goat | 38 x 105 | broad American-style muscle coupe, long flat bonnet, square tail, blunt square nose, roof with one centre ridge, thin slit headlights, twin bonnet vents, deep blue paint |
| `car_059.png` | Roadhog | 39 x 105 | broad American-style muscle coupe, long flat bonnet, square tail, split twin-intake nose, body-colour roof, flared wheel arches, quad exhaust tips, off white paint |
| `car_060.png` | Sidewinder | 39 x 100 | broad American-style muscle coupe, long flat bonnet, square tail, rounded nose, black roof, small ducktail spoiler, thin slit headlights, graphite paint |
| `car_062.png` | Raufbold | 36 x 86 | short hatchback, long roof, stubby nose and vertical tail, split twin-intake nose, body-colour roof, flared wheel arches, quad exhaust tips, teal paint |
| `car_063.png` | Dachs | 38 x 91 | short hatchback, long roof, stubby nose and vertical tail, rounded nose, black roof, small ducktail spoiler, thin slit headlights, signal red paint |
| `car_064.png` | Frettchen | 35 x 81 | short hatchback, long roof, stubby nose and vertical tail, pointed wedge nose, two-tone roof, round headlights, flared wheel arches, sun yellow paint |
| `car_065.png` | Rabauke | 38 x 88 | short hatchback, long roof, stubby nose and vertical tail, blunt square nose, body-colour roof, roof spoiler, small ducktail spoiler, deep blue paint |
| `car_066.png` | Terrier | 35 x 78 | short hatchback, long roof, stubby nose and vertical tail, split twin-intake nose, black roof, side intakes behind the doors, round headlights, off white paint |
| `car_067.png` | Hummel | 32 x 74 | short hatchback, long roof, stubby nose and vertical tail, rounded nose, two-tone roof, single racing stripe, roof spoiler, graphite paint |
| `car_068.png` | Keiler | 38 x 89 | short hatchback, long roof, stubby nose and vertical tail, pointed wedge nose, roof with one centre ridge, roof rails, side intakes behind the doors, racing green paint |
| `car_069.png` | Samurai | 36 x 80 | short hatchback, long roof, stubby nose and vertical tail, blunt square nose, black roof, twin bonnet vents, single racing stripe, burnt orange paint |
| `car_070.png` | Funke | 36 x 86 | short hatchback, long roof, stubby nose and vertical tail, split twin-intake nose, two-tone roof, quad exhaust tips, roof rails, silver paint |
| `car_071.png` | Duke | 38 x 100 | four-door performance saloon, long roof, three-box outline, pointed wedge nose, roof with one centre ridge, roof rails, side intakes behind the doors, sun yellow paint |
| `car_072.png` | Chancellor | 39 x 100 | four-door performance saloon, long roof, three-box outline, blunt square nose, body-colour roof, twin bonnet vents, single racing stripe, deep blue paint |
| `car_073.png` | Legat | 39 x 100 | four-door performance saloon, long roof, three-box outline, split twin-intake nose, two-tone roof, quad exhaust tips, roof rails, off white paint |
| `car_074.png` | Quadro | 38 x 92 | four-door performance saloon, long roof, three-box outline, rounded nose, roof with one centre ridge, thin slit headlights, twin bonnet vents, graphite paint |
| `car_075.png` | Notar | 38 x 99 | four-door performance saloon, long roof, three-box outline, pointed wedge nose, body-colour roof, flared wheel arches, quad exhaust tips, racing green paint |
| `car_076.png` | Blade | 36 x 94 | four-door performance saloon, long roof, three-box outline, blunt square nose, black roof, small ducktail spoiler, thin slit headlights, burnt orange paint |
| `car_077.png` | Stromer | 40 x 99 | four-door performance saloon, long roof, three-box outline, split twin-intake nose, roof with one centre ridge, round headlights, flared wheel arches, silver paint |
| `car_078.png` | Ampere | 39 x 100 | four-door performance saloon, long roof, three-box outline, rounded nose, body-colour roof, roof spoiler, small ducktail spoiler, plum paint |
| `car_079.png` | Courier | 35 x 90 | four-door performance saloon, long roof, three-box outline, pointed wedge nose, black roof, side intakes behind the doors, round headlights, teal paint |
| `car_080.png` | Konsul | 39 x 105 | four-door performance saloon, long roof, three-box outline, blunt square nose, two-tone roof, single racing stripe, roof spoiler, signal red paint |
| `car_081.png` | Schotter | 36 x 92 | motorsport car, functional aero parts, purposeful stance, rounded nose, body-colour roof, large rear wing, small ducktail spoiler, graphite paint |
| `car_082.png` | Geysir | 35 x 90 | motorsport car, functional aero parts, purposeful stance, pointed wedge nose, black roof, side intakes behind the doors, round headlights, racing green paint |
| `car_083.png` | Urquell | 35 x 88 | motorsport car, functional aero parts, purposeful stance, blunt square nose, two-tone roof, single racing stripe, large rear wing, burnt orange paint |
| `car_084.png` | Delta Fox | 35 x 78 | motorsport car, functional aero parts, purposeful stance, split twin-intake nose, roof with one centre ridge, rear window louvres, side intakes behind the doors, silver paint |
| `car_085.png` | Ice Fox | 35 x 84 | motorsport car, functional aero parts, purposeful stance, rounded nose, black roof, twin bonnet vents, single racing stripe, plum paint |
| `car_086.png` | Zielflagge | 38 x 91 | motorsport car, functional aero parts, purposeful stance, pointed wedge nose, two-tone roof, quad exhaust tips, rear window louvres, teal paint |
| `car_087.png` | Skalpell | 31 x 62 | motorsport car, functional aero parts, purposeful stance, blunt square nose, roof with one centre ridge, thin slit headlights, twin bonnet vents, signal red paint |
| `car_088.png` | Atom | 36 x 70 | motorsport car, functional aero parts, purposeful stance, split twin-intake nose, body-colour roof, flared wheel arches, quad exhaust tips, sun yellow paint |
| `car_089.png` | Bogen | 38 x 75 | motorsport car, functional aero parts, purposeful stance, rounded nose, two-tone roof, small ducktail spoiler, thin slit headlights, deep blue paint |
| `car_090.png` | Schleifer | 39 x 89 | motorsport car, functional aero parts, purposeful stance, pointed wedge nose, roof with one centre ridge, round headlights, flared wheel arches, off white paint |
| `car_091.png` | Silberfisch | 36 x 90 | vintage sports car, rounded body, chrome details, thin tyres, split twin-intake nose, body-colour roof, flared wheel arches, quad exhaust tips, silver paint |
| `car_092.png` | Gentleman | 34 x 89 | vintage sports car, rounded body, chrome details, thin tyres, rounded nose, black roof, small ducktail spoiler, thin slit headlights, plum paint |
| `car_093.png` | Legende | 32 x 84 | vintage sports car, rounded body, chrome details, thin tyres, pointed wedge nose, roof with one centre ridge, round headlights, flared wheel arches, teal paint |
| `car_094.png` | Corsa 62 | 32 x 86 | vintage sports car, rounded body, chrome details, thin tyres, blunt square nose, body-colour roof, large rear wing, small ducktail spoiler, signal red paint |
| `car_095.png` | Miura Nera | 35 x 88 | vintage sports car, rounded body, chrome details, thin tyres, split twin-intake nose, black roof, side intakes behind the doors, round headlights, sun yellow paint |
| `car_096.png` | Keil | 38 x 82 | vintage sports car, rounded body, chrome details, thin tyres, rounded nose, two-tone roof, single racing stripe, large rear wing, deep blue paint |
| `car_097.png` | Sturm 40 | 40 x 88 | vintage sports car, rounded body, chrome details, thin tyres, pointed wedge nose, body-colour roof, rear window louvres, side intakes behind the doors, off white paint |
| `car_098.png` | Cobra Kai | 35 x 79 | vintage sports car, rounded body, chrome details, thin tyres, blunt square nose, black roof, twin bonnet vents, single racing stripe, graphite paint |
| `car_099.png` | Fuji | 32 x 82 | vintage sports car, rounded body, chrome details, thin tyres, split twin-intake nose, two-tone roof, quad exhaust tips, rear window louvres, racing green paint |
| `car_100.png` | Gozira | 36 x 92 | vintage sports car, rounded body, chrome details, thin tyres, rounded nose, roof with one centre ridge, thin slit headlights, twin bonnet vents, burnt orange paint |

For each approved car, later add a damaged and a wrecked version by editing the approved sprite, keeping its outline.

## 5. Roundabout centrepieces

| File | Canvas | Description |
|--|--|--|
| `obelisk.png` | 280 x 280 | Stone obelisk on a stepped square base, long shadow drawn separately |
| `fountain_{1-4}.png` | 280 x 280 | Round stone fountain, 4-frame water loop |
| `beer_garden.png` | 480 x 480 | Wooden tables, benches, two chestnut trees |
| `maypole.png` | 240 x 240 | Blue and white striped pole seen from above, with shadow |
| `column.png` | 320 x 320 | Tall column with a gilded figure on a round plinth |
| `arch.png` | 280 x 480 | Triumphal arch from above, road passage running top to bottom |
| `market.png` | 640 x 640 | Market stalls with striped awnings and crates |
| `statue.png` | 400 x 400 | Green bronze figure on a square pedestal in a paved plaza |
| `gas_station.png` | 640 x 640 | Small petrol station, canopy, pumps and shop |
| `containers.png` | 640 x 640 | Stacked shipping containers, no lettering |
| `construction.png` | 640 x 400 | Excavator, dirt piles, plywood ramp |
| `hay_bale.png` | 80 x 80 | Round straw bale |
| `linden.png` | 280 x 280 | Large old tree with a dense crown |

## 6. Vegetation, street items and textures

| File | Canvas | Description |
|--|--|--|
| `tree_{1-4}.png` | 100 x 100 | Four different deciduous crowns |
| `bush_{1-3}.png` | 40 x 40 | Small shrubs |
| `lamp.png`, `bollard.png`, `cone.png` | 40 x 40 | One object each |
| `tex_asphalt.png`, `tex_cobble.png`, `tex_pavement.png`, `tex_grass.png`, `tex_dirt.png`, `tex_water.png` | 160 x 160 | Seamless tiling texture, low contrast, no focal point |
