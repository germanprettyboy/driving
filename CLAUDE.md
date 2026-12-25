# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## State of the project

**Milestone 1 (driving) is built and waits for the owner's verdict.** Do not start milestone 2 (walking, stealing cars) before the owner says that the
driving feels good. The owner ordered crash damage with injuries, the police, the real cities, everyday traffic, trams, buses, trains, hills and weather ahead of it; all are built. People on foot and cyclists still wait. Milestones and rules are in `docs/brief.md`; agreed changes in `docs/plan.md` take precedence.

Per milestone: ask when a choice changes how the game plays, decide technical details yourself, commit in small steps, then
stop and report how to start it, what to try, what is missing and what could not be verified.

The game must stay original: no names, art, maps, wording or HUD design from existing games. The city is real and comes from open map data (ODbL): the credit on the title
screen, in `README.md`, in `public/munich/README.md` and in `public/heidelberg/README.md` must stay, and names of streets or shops must not enter the repository.

## Commands

```
npm start                              # dev server, opens Chrome
npm test                               # Vitest
npx vitest run tests/vehicle.test.ts   # one file
npx vitest run -t "slides on the"      # one test by name
npm run typecheck
npm run build                          # needed before the next two
npm run test:browser                   # plays the build in headless Chrome; "-- webkit" for Safari's engine
npm run bench                          # frame rate in a real Chrome window, "-- 20 roadyard" for 20 seconds on that map,
                                       # "-- 12 munich straight" at 300 km/h along a motorway, "-- 12 munich pursuit" with five stars
UPDATE_PICTURES=1 npm test             # renews tests/reference after an intended change of road markings; look at them
npm run check:maps
npm run city                           # builds maps/hopfenstadt from tools/city, stops if the map was edited in Tiled ("-- --force")
npm run map:picture -- hopfenstadt     # draws a map, or "<map> <px per metre> <x y w h in metres> <file>" for a part of it
npm run art                            # draws sprites, skips files changed by hand
npm run page                           # the game as a page for any folder, with touch controls (tools/page), in dist/page; this is what the published page is made of
npm run test:page                      # plays that page as a phone would, upright and sideways; "npm run build" empties dist, so build first
npm run ways                           # packs the streets of the cities into public/<city>/ways.bin for the way to the marker; run it after new packs
npm run roofs:request                  # rewrites docs/art/roof-request from tools/roof-request/list.ts, stops at contradictions
```

Without Chrome or a screen, `CHROME=/path/to/chromium` lets `test:browser` and `bench` draw in software; frame rates then mean nothing. `tools/munich/README.md` tells how the city is made.

Tests, map check and both browser engines may run at the same time; `bench` needs the computer to itself. There is no linter. A milestone is done only after tests, build, browser check and bench have passed.

## Architecture

`src/game.ts` runs one frame: input, zero or more fixed 1/60 s simulation steps, sound, picture.

**Simulation** (`core`, `map`, `markings`, `physics`, `sim`, `ai`) must not import PixiJS, touch the browser or use `Math.random`;
`tests/boundaries.test.ts` enforces this. `World.step` pushes `SimEvent`s that picture and sound react to; `Game` empties the
list after each frame. Bodies keep their previous position, and drawing interpolates between the two.

**Driving** happens in two stages: `driveVehicle` (`physics/vehicle.ts`) turns input into velocity and spin, `Physics.step`
(`physics/solver.ts`) solves contacts and moves bodies, fast ones in several pieces. `driveVehicle` works in metres and seconds: engine and gearbox
(`drivetrain.ts`) turn the treads of two axles, the slip of each tread gives its force (`tyre.ts`), acceleration shifts weight between the axles.
Everything else follows from that; do not script drifts or wheelspin. `steerAngle` turns a key into the slip that a driver would feel for.
The game multiplies all forces by `force`; with `force` 1 every car must match its data sheet, brakes included (`tests/cars.test.ts`). `tests/vehicle.test.ts`
contains a driver with slow reactions who must stay on the road.

**Cars**: `data/cars.json` holds data sheets, `data/vehicles.json` what the sheets do not tell plus values set by hand for
single cars (`physics/handling.ts`, applied by `Garage`). `buildDrivetrain` works out gears, drag and launch grip from the sheet. Setting `Garage.handling` changes `VehicleSpec` objects in place, so cars on the
road follow at once. `TUNING_FIELDS` in `physics/vehicle-spec.ts` defines valid ranges and sliders. The handoff's `reference` field with real
model names must never enter `data/` or the game. `render/car-art.ts` turns pictures to the right, finds tail lamps and tailpipes and draws boxes for
missing art while the game loads.

**Damage** (`physics/damage.ts`): every `Vehicle.damage` holds a lattice of shifted nodes. `World.bend` turns an `Impact` into a `Blow`, the energy into depth
(yield and stiffness as in crash tests), depth into `Wear`, which `driveVehicle` multiplies in, and into a new convex outline (`reshapeBody`). An intact car
has `Wear` 1 everywhere, so data sheets still hold. `sim/driver.ts` hurts the player by change of speed and by how far the door came in. The picture
bends sprites pixel by pixel (`render/wreck-art.ts`). A bent car keeps its own texture until it is gone and only gets new pixels: PixiJS batches may point to a
texture after nothing shows it any more. `tests/crash-lab.ts` crashes cars at a given speed.

**Police** (`ai`): `Police.update` runs before the cars move and yields a `DriveInput` per unit; they have the same pedals and physics as the player. `Wanted` counts
points and stars, `Quarry` is what they know about the player (late by a reaction time, out of date when unseen), never read `world.player` for decisions.
`Squad` gives each `Unit` a role a few times per second, the role an `Errand` (way, pace), and `Pilot` drives it with own skill, misjudgement and nerve.
Ways come from `TravelMap`s over `Terrain` (one distance map to the player, one to where the player is heading, worked out in pieces) or, on patrol, from
`Streets`, which knows lanes, right of way and painted stop lines and will serve the traffic of milestone 3. Cars appear and vanish only beyond the picture (`OUT_OF_VIEW`).
Aggression per star: `rammers`, `pit` and `capture` decide whether they stop, turn around or kill. `Squad.spin` is the PIT manoeuvre, its measures were
tried out, `hold` closes one of the `SIDES` of a standing player. `Capture` watches whether both ways out are blocked; `Game` shows the note, `World.releasePlayer` goes on.
Numbers per star are in `data/police.json`. Police cars are in `Garage.fleet`, not in `Garage.cars`, and maps cannot place them. `tests/chase-lab.ts` has a
player who flees through the city; judge changes over several seeds, single pursuits differ a lot.

**Maps** are Tiled object layers, no tiles. `map/load.ts` derives everything from them, in this order: rounded road lines, junctions with
right of way (`arms.ts`), turn lanes (`turn-lanes.ts` stores `Flare`s on roads), rounded kerbs (`corners.ts`), marking layout, parking
bays, signs (`signs.ts`, added to the props), ground (`ground.ts`). `GameMap.ground` is one ordered list of shapes that the picture, the
grip grid and the reference pictures share. Buildings are finished roofs (points, `roofs.ts`) or drawn ones (polygons); both store their
solid ground plan in `Building.parts`. A picture may reach beyond it: cars pass under the canopy of `fuel_station`. Picture and (from milestone 3) traffic lanes share the same road lines. Loading collects problems instead of
throwing. `map/catalogue.ts` finds maps through Vite, so a new map must never need code.

**The cities** (`CITIES` in `config.ts`: `public/munich`, start map, 34 x 30 km, and `public/heidelberg`, 20 x 20 km) are far too large to load. `tools/munich` makes them from surveys, aerial photos and maps (its `README.md` has the order of
the programs, `docs/real-cities.md` what is measured, known or guessed) and cuts them into tiles of 500 m, 16 to a pack; positions are px from the north-west corner. `write()` in `bake.py` and `readTile` in `city/tile.ts` share one format. Measure on photos, never copy
from them, and take nothing from Google Maps. `city/worker.ts` reads (`tile.ts`), clears (`settleTile`), prepares (`build.ts`) and draws (`draw.ts`) tiles in the background, `CityLink` orders what lies ahead and drops what is
left behind, `City` puts chunks of 100 m into the `World` and takes them out again: **bodies, props and vehicles come and go all the time**, `World.fleetVersion` tells the picture.
`GameMap.city` is set there, while roads, buildings and ground of the map are empty; `CityGround`, `CityTerrain` and `CityWays` answer the questions that those answer elsewhere. The simulation
waits while `City.isReady` is false. `CityScenery` keeps pictures of 500 px (ground, roofs, shade, and decks, which hide what drives below a bridge); at the edge of a tile `withThings` adds what reaches over from the neighbours.
`body.up` is on a bridge, `body.under` in a tunnel; they change only where a road leads up or down. They say where a body is now, not where its way leads: whoever decides about places ahead compares levels place by place
(`RoutePoint.level`, `CityGround.blocks`). `city/hills.ts` holds heights every 10 m: slopes pull vehicles (`Ground.slope`), capped by speed limit, and shade the ground. `tests/city-lab.ts` runs all this from disk, another city with `CITY=heidelberg`. The pictures of all things lie once, in `munich/art.bin`.

**What stands in the city** comes from `tools/munich/arrangements.py`: scenes of tables, trees, stalls that `scenery.py` fits in whole, turned to walls and paths. Never scatter things at random; add a
scene, look at it with `gallery.py`, bake a pack, look at it with `munich-picture.ts`.

**The map** (`src/chart`, key M) is part of the page, not of PixiJS: `chart.ts` handles fingers, wheel, marks and names on a 2D canvas, `pieces.ts` lets workers draw squares (`paint.ts`), coarse ones from
`map.bin` (`tools/munich/atlas.py`), those of 1 m per pixel and closer from the packs themselves. `map.json` holds names of places and `starts` for the random start. `Game.travel` puts the player anywhere:
the world waits until the place is loaded, `City.streetNear` finds the lane. `settings.ts` remembers god mode, random start, picked start and city.

**Traffic** (`city/traffic.ts`): each `Motorist` drives a real car along a `Route` (lane, bends, `Crossing`s) with distance keeping after the usual car-following formula. `Traffic.follow` decides at
junctions (`mustWait`: whose lines cross, and who gets there when), `look` finds what is ahead. Vans and trucks are props with a data sheet from `data/traffic.json` (`fleet.ts`), `rush.ts` says how many drive at which hour.
Judge changes over several places, single minutes differ a lot.

**Timetables**: `trams.json`, `trains.json`, `buses.json` of a city hold every trip of one working day; they speak of tracks and streets by the numbers of one run of `network.py`, so they belong to the packs of the same run. The clock of the game is theirs.
Trams (`trams.ts`, `timetable.ts`) and trains (`trains.ts`, `train-plan.ts`) are rows of `railed` bodies that are placed on the track every step (`on-rails.ts`); crashes push others, hardly them. `rail-sense.ts` is what drivers see of them. Trams claim the way ahead so
that they never meet on single track. Trains are numbers up to 1 km away and bodies near the player, `ghost` ones in tunnels touch nobody. Buses (`buses.ts`, `bus-plan.ts`) are motorists with a planned `Route` and `halts`; `physics/trailer.ts` pulls the rear half of long ones.
Which vehicle serves a trip is a guess after the size of the fleets (`data/trams.json`, `trains.json`, `buses.json`), lengths and widths are real. `render/roof-pen.ts` draws the roofs of all of them.

**Night and weather** (`sim/daylight.ts`: `Day` is the clock, `skyAt` turns hour and weather into tones and amounts; both only change picture and sound; `weather-log.ts` reads the year that `weather.json` holds). `city/lights.ts` works out per tile, in the worker, where lamps,
windows and shop fronts shine; `map/lamps.ts` tells which things shine and how. `render/night.ts` draws all light into a sixth texture (`PixelStage.light`, a quarter of the resolution, added up): colour is light
on the street, alpha light on crowns and skylights, 128 is one street lamp. Headlights are fans of rays (`render/beam.ts`) that end at walls and cars.

**The shader** (`render/stage-shader.ts`) multiplies the ground by sky plus light, then adds clouds, water, wind, wet streets, rain, mist and the `Look` (`render/looks.ts`). It knows water, hard ground and leaves
by codes in the alpha of the city's pictures (`MATERIALS` in `city/draw.ts`), so keep alpha intact there; small maps have none. A new effect needs an amount that is 0 at noon in dry weather or belongs to a look.

**Small map and way**: `render/minimap.ts` draws the chart's coarse pieces from the same `PieceSource` (only one of the two maps calls `want` at a time). `chart/guide.ts` asks a worker for the quickest way through
`StreetNet` (`chart/street-net.ts`), which holds all streets of a city from `ways.bin`; `RouteLine` follows the player along it.

**The small city** (`maps/hopfenstadt`, 3000 x 800 m) is generated, seeded and the same on every run: `tools/city/main.ts` lays the streets,
loads them once to learn what the game derives (kerbs, bays, signs), then fills the free ground kept in `Site`. Change the plan, not the map file.

**Size of maps** must not cost frame time. `Scenery` and `Actors` keep only what is near in the PixiJS tree (hidden children are not free), resting
bodies stay in `Physics.idle` until hit; setting `resting` to false is enough to wake one. Map checks compare bounds before shapes.

**Road markings** (`markings`, rules and sources in `docs/roads.md`, which overrides `docs/road-markings/ROAD_MARKINGS.md`; numbers in
`data/markings.json`) are derived, never drawn by hand. Look up the real rule before changing one. `map/arms.ts` decides right of way per junction, `Layout` where crossings, stop lines and interruptions lie,
`planMarkings` turns that into flat shapes (`paints`) plus `lines` and `stops` for the traffic of milestone 3. `raster.ts` draws shapes
pixel by pixel; the game (`render/paint-layer.ts`, in tiles) and the reference pictures in `tests/reference` share it. Positions along a
road are `s` (arc length) and `offset` (positive to the right of the line), see `map/road-path.ts`. In front of turn lanes the lanes move
sideways: `Painter.band` and `besideLane` follow them, `Painter.exact`, `across` and `bar` take true offsets.

**Picture** (`render/pixel-stage.ts`): the world is drawn at 1 art pixel per world unit into six small textures (ground,
actors, shade, roofs, sky, light), then one shader pass enlarges and combines them. Ground, shade and roofs sit on the world's pixel grid.
Actors and sky use a grid that travels with the player, otherwise the car would tremble against the smoothly scrolling ground.
The shader also smears everything fixed along the way at speed, in whole art pixels. `Camera.lively` switches that, throw and trembling off. HUD and
menus go into `GameRenderer.overlay` (a coarser grid of about 480x270), debug lines into `GameRenderer.fine` (world units, screen sharpness).

**Fingers**: `public/` has no page for phones, `tools/page` has: `pad.html` and `retro.js` are the two designs (`Settings.steering`), `input/aim.ts` turns a stick into steering, `freeOf` in `render/view.ts` finds the part of the picture that no control covers, where the
camera keeps the car.

**Two small networks** (`arrow-net.npz`, `line-net.npz`) read arrows and white lines from photos while a city is built; the game does not know them. In `marking.py` the photo decides, rules fill what trees and shadows hide.

## Conventions

- World units are art pixels, 20 per metre (fixed by the owner), y points down, angle 0 faces right, positive turns clockwise.
- Relative imports carry the `.ts` ending and code uses only erasable TypeScript, because Node runs `tools/*.ts` directly.
- Write `import.meta.hot` in full; Vite does not recognise it destructured.
- Polygons have positive area in y-down coordinates and outward normals; create them with `createPolygon`.
- PixiJS is the only runtime dependency. Use WebGL; its documentation calls WebGPU experimental.
- `src/config.ts` holds the working title. The owner has not chosen one yet.
- Game text is English.
