# Road markings: one system for all maps

All maps (Munich-style, Milan-style, countryside, American) use this single system. It is a simplified version of German marking practice (StVO and RMS). It is a game specification, not a legal reference. Traffic drives on the right.

## 1. Scale and colour

- 1 m = 20 game pixels. A 1280 x 720 view shows 64 x 36 m. The diagrams were drawn at 8 px = 1 m; the metre values apply.
- Lane width: 3.5 m (70 px) main roads and Autobahn (inner lanes may be 3.75 m), 3.25 m city, 3.0 m old town.
- Permanent markings: off-white `#E8E8E0`. Construction zones: yellow `#F0C828`, which overrides white.
- Asphalt: `#3E4044`.

| Line width | Normal roads | Autobahn |
|---|---|---|
| Narrow | 2 px | 3 px |
| Wide | 5 px | 6 px |

Widths are rounded up for readability.

## 2. Line types

![Line types](images/01-line-types.png)

Dash and gap in metres:

| Type | City | Rural | Autobahn | Meaning |
|---|---|---|---|---|
| Lane line | 3 / 6 | 4 / 8 | 6 / 12 | May cross |
| Warning line | 3 / 1.5 | 4 / 2 | 6 / 3 | Solid line or hazard ahead |
| Block line | 3 / 3 | 3 / 3 | 3 / 3 | Exits and merges, wide |
| Solid | continuous | continuous | continuous | Do not cross |
| Double solid | continuous | continuous | continuous | Separates directions on 2+2 roads |
| One-sided | solid + dashed | same | same | Cross only from the dashed side |

## 3. Road classes

![Road classes](images/02-road-classes.png)

| Class id | Lanes | Speed | Centre | Lane lines | Edge lines |
|---|---|---|---|---|---|
| `residential` | 2, unmarked | 30 | none | none | none (kerb) |
| `city` | 1+1 | 50 | dashed | none | none (kerb) |
| `city_main` | 2+2 or 3+3 | 50-60 | double solid or median | dashed | none (kerb) |
| `rural` | 1+1 | 100 | dashed, solid where sight is poor | none | narrow solid |
| `autobahn` | 2+2 or 3+3 | none or 130 | median with barrier | dashed 6/12 | wide solid, both sides |
| `dirt` | 1 | - | none | none | none |
| `pedestrian` | - | walking pace | none, paving texture | none | none |

## 4. Where lines change

The generator derives these from the road graph. Distances are measured back from the stop line or hazard.

| Situation | City | Rural | Autobahn |
|---|---|---|---|
| Solid lane line before a junction | 20 m | 40 m | - |
| Warning line before that solid section | 24 m | 50 m | - |
| Sharp bend or blind crest (centre) | solid through bend | solid through bend + 30 m each side | - |
| Exit or entry lane | - | block line | block line, 100 m |

- Inside a junction there are no lines. Where turning lanes are offset, draw 1 m / 1 m guide dashes.
- Where a lane ends, show three merge arrows, then taper.

## 5. Junctions and crossings

![Junction](images/03-junction.png)

| Element | Geometry | Use |
|---|---|---|
| Stop line | 0.5 m solid bar across approach lanes only | Traffic lights and stop signs |
| Give-way line | dashes 0.5 m long, 0.25 m gap, 0.5 m thick | Yield without lights |
| Zebra crossing | bars 0.5 m, gaps 0.5 m, parallel to traffic, 3-4 m deep | Unsignalised crossings; in this game also used at signalised city junctions for readability |
| Signalised pedestrian crossing | two dashed narrow lines, 0.5 / 0.2 | Alternative where a zebra is too heavy |
| Shark teeth | row of triangles pointing at approaching traffic | Cycle track priority |

The stop line sits 1 m before the crossing.

## 6. Autobahn exits and entries

![Autobahn exit](images/05-autobahn-exit.png)

Order along an exit: edge line, block line beside the deceleration lane, hatched nose, separate edge lines. Entries mirror this. The hard shoulder is 2.5 m.

## 7. Painted symbols

![Symbols](images/04-symbols.png)

Symbols are elongated along the driving direction and rotate with the lane. The images are placeholders for the sprites and may be refined.

| Symbol | Where it appears | Repetition |
|---|---|---|
| Turn arrows (5 m city, 7.5 m rural) | Lanes with a fixed direction | 2-3 times before the junction, about 15 m apart |
| Speed number (30, 50, 60) | Entry to a zone; near schools | Once per lane at the entry, again after major junctions in 30 zones |
| `BUS` | Bus lanes (wide solid line beside them) and bus stops with zigzag line | Start of lane and after each junction |
| `TAXI` | Taxi ranks | Once per rank |
| Bicycle | Cycle lanes; red surface where crossing junctions | Every 30 m and at both ends of a junction |
| Zigzag line | Bus stops, no-parking stretches | Continuous along the stretch |
| Hatched area | Traffic islands, lane splits, unused width | As geometry requires |
| Wheelchair symbol | Disabled parking bays | Once per bay |
| Parking bay lines | Car parks and kerbside parking | Per bay |

Trams: two dark rails per track, 1.435 m apart. A track shared with cars has no extra line; a separate track has a wide solid line or a kerb.

## 8. Immersion

- Wear: fade paint by random pixel dropout, strongest in wheel tracks and on old-town streets. Autobahn paint stays crisp.
- Layer order: asphalt, patches and cracks, markings, manhole covers, rails, skid marks, debris, vehicles.
- Skid marks and tyre tracks persist over markings and fade slowly.
- Old removed markings show as faint dark ghosts near construction zones.
- Rain (later): markings get brighter and slightly reflective.
- Autobahn edge lines give a short rumble sound when driven over.

## 9. Implementation rules

1. Map files store road class, lane count per direction, one-way flag, speed limit and tags (`bus_lane`, `cycle_lane`, `parking`, `tram`, `blind_bend`). Markings are generated from these, never painted tile by tile.
2. Manual overrides are allowed for symbols and unusual junctions.
3. All dimensions, colours and distances live in one data file, `markings.json`.
4. Traffic AI obeys lines: no lane change across solid lines, stop behind stop lines, yield at give-way lines. The player is not restricted.
5. Dash patterns run continuously along curves and across road segments, measured by arc length.
6. Tests: generate one road of each class and one junction, and compare against reference screenshots.
