# Fahrerflucht (working title)

A retro top-down driving game for the browser. Drive, steal cars, cause trouble, get away.

**Status:** milestone 1 of 7, plus crash damage, injuries, police, everyday traffic, trams, buses and trains. A hundred cars. Nobody on foot yet.

**Two real cities at their real size, north up.** Munich, 34 x 30 km, everything inside the motorway ring and what lies around it. Heidelberg, 20 x 20 km, with the towns around it, the river
valley and the wooded hills. They load piece by piece while you drive. Names of streets and shops are left out.

- **Streets** with their real course, width, lanes, kerbs, arrows and white lines, read from official aerial photos and height models.
- **Buildings:** 607,000 in Munich and 228,000 in Heidelberg, with their real roofs, heights, dormers, solar panels and colours.
- **Green:** 5.9 million trees where the surveys found them, hedges, vineyards, fields in their own colours.
- **Trams, buses and trains** on their real lines by the timetable of a working day: 30,000 trips a day in Munich.
- **Hills** that slow a car down, and the weather of the past year, hour by hour.

[docs/real-cities.md](docs/real-cities.md) says what comes from where, how exact it is and what is guessed.

Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [Overture Maps Foundation](https://overturemaps.org); Datenquelle: Bayerische
Vermessungsverwaltung – [www.geodaten.bayern.de](https://geodaten.bayern.de/opengeodata/) (CC BY 4.0); LGL-BW (2026) Datenlizenz Deutschland – Namensnennung – Version 2.0,
[www.lgl-bw.de](https://www.lgl-bw.de); Landeshauptstadt München – GeodatenService and [opendata.muenchen.de](https://opendata.muenchen.de) ([dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0));
timetables: DELFI e.V., [GTFS.de](https://gtfs.de) (CC BY 4.0); weather: [Deutscher Wetterdienst](https://www.dwd.de) (CC BY 4.0); all changed. The files in `public/munich` and `public/heidelberg` are databases
made from them and stay under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), see [public/munich/README.md](public/munich/README.md) and
[public/heidelberg/README.md](public/heidelberg/README.md).

## Start

```
npm start
```

Needs [Node.js](https://nodejs.org) 22.12 or later. The first start installs the libraries, then the game opens in Chrome.
In any other browser, open the address shown in the terminal.

## Controls

| Keyboard | Gamepad | |
| --- | --- | --- |
| W A S D or arrows | left stick, triggers | steer, gas, brake and reverse |
| Space | A or right shoulder | handbrake |
| C | X (left button) | choose a car |
| Esc or P | Start | menu |
| M | Back | map: drag it, zoom with + and -, a wheel or two fingers; press on a place to start or set a marker there |
| R | | back to start, or to another place with random start |
| G | | god mode: neither driver nor car can be hurt |
| V | | small map on or off |
| H | | time of day: passing, morning, noon, evening, night |
| J | | weather: changing, dry, rain |
| B | | look of the picture |
| X | | on the title screen: random start on or off |
| L | | on the title screen: the other city |
| + and - | | one star more or less |
| N | | sound on or off |
| T | | debug view and handling sliders |

**On a phone or tablet** the controls for fingers appear by themselves: a stick or an old steering wheel at one thumb, pedals and handbrake at the other. The menu swaps the design and the sides
and holds everything that has a key above. Held sideways, the screen shows more of the road.

## Cars and handling

`data/cars.json` holds the data sheet of every car: power, weight, sprint, stopping distance, top speed, driven wheels, size and outline.
Engine, gearbox, air resistance and tyres are worked out from it, so a car drives like its sheet says. `data/vehicles.json` adds what sheets do
not tell: values for all cars, what a rating point, the driven wheels and the place of the engine change, and values set by hand for single cars.

Speeds are real, forces are stronger: `force` 2.2 makes every car pull, brake and turn 2.2 times as hard as in real life. 1 is reality.

- **Drift:** tap the handbrake in a bend, then hold the slide with the gas and little steering. Works best with rear-wheel drive.
- **Burnout:** gas and brake together while standing.
- **Speed effects** (streaks on the ground, moving camera) can be switched off in the menu. They start off if the system asks for less motion.

Press T and move the sliders while driving, for this car or for all of them. **Save to file** writes to `data/vehicles.json`; editing
that file directly also changes the running game.

**Adding a car:** add a line to `data/cars.json`. Its picture is `assets/cars/car_<id with three digits>.png`, seen from above with the nose
up, 20 pixels per metre. Brake lights are found by their red. Until the picture exists, a plain box in the colour of the class drives
instead. All 100 cars have pictures: 14 were drawn one by one, `docs/art/cars/kit.py` builds the other 86 from parts of those. To replace
one, put a new picture of the same size in its place; prompts are in `docs/art/PIXEL_ART_HANDOFF.md`.

## Crashes

Metal gives way where it is hit: how deep follows from weight, speed and direction, as in crash tests. A bent car drives like one: less power, less
grip, bent wheels, weak brakes, at worst a dead engine. Up to about 28 km/h against a wall only the paint suffers.

- **Bottom left:** a plan of the car appears after a hit for 30 seconds. The redder a part, the deeper it is pushed in.
- **Red vessels** grow from the corners while the driver is hurt. Eight quiet seconds and the pain fades, but not all of it comes back.
- **Death** is five seconds of nothing, then a new start. The menu entry "blood" turns the red off, "repair and heal" makes everything good again.

## Day, night and weather

A day lasts 24 minutes, one minute per hour, and the game starts in the evening. H holds the clock at a time you like.

- **Light:** street lamps, lit windows, shop fronts, signs, fires, traffic lights and every car light up the street around them. Headlights throw shadows, go out when the lamp is smashed,
  and drivers switch them on one after another at dusk or when it rains. Police cars flash blue, the helicopter has a searchlight.
- **Weather (J):** changing, dry, rain, snow, or "a year ago today": the weather that was measured in that city on this day of last year, at the hour of the game. Streets get wet and dry slowly,
  snow stays lying. All that only changes sound and picture, not the grip.
- **Looks (B):** natural, cinema, neon, noir, comic, tube, and plain, which switches moving clouds, water and leaves off for slow computers.

All of this is in the menu too and is remembered.

## Small map and way

The small map in the corner shows more at speed. Set a marker on the big map (M): both maps then show the quickest way by car, the arrow at the top points along it, and a new way is found when you leave it.

## Traffic, trams, buses and trains

- **Drivers** keep right, keep their distance, sort themselves into lanes, indicate, give way and stop at red lights. Those who are hit stop with hazard lights on, then drive on if
  the car still can. They make room for sirens and use the horn when somebody is in their way. How many there are follows the hour: thin at night, thickest at half past seven and at five, with up to 57 at a time.
- **What drives:** the cars with a finished picture in eight colours, vans, post, minibuses, coaches, trucks, tankers, rubbish trucks, ambulances. `data/traffic.json`
  holds their share and data sheets.
- **Trams** run where and when the timetable says, in the lengths and widths of the real ones, and change ends or turn at the end of the line. They ring and brake for anything on the track, but
  50 tonnes need a long way: whoever stays there gets shoved aside.
- **Buses** drive their lines from stop to stop, many of them bent in the middle, open their doors and pull out again. They use their own lanes and stations.
- **Trains** run on the railways, as long as the real ones, stop at platforms, whistle and stop for nobody.
- The clock of the game is the clock of the timetable: hold it at night, and hardly anything runs.
- The menu entry "traffic" switches all of them off and on.

## Police

Two patrols drive around town, by the rules: right lane, speed limit, give way, stop signs. Racing past a patrol, hitting cars or street furniture and ramming the police bring stars; if no patrol sees it, somebody calls after a few seconds.

| Stars | Cars | What they do |
| --- | --- | --- |
| 1 | 2 Patrol Estates | follow at a distance, stop the player from the front, surround them |
| 2 | 4, also Plain Saloons without livery | hit the tail from the side, which turns a fast car around; box in from all sides |
| 3 | 6, also Highway Coupes | push and ram, drive head-on, road blocks |
| 4 | 8, also Ram Wagons | ram in turns, spikes, a helicopter that sees behind houses |
| 5 | 10, also Interceptors and Siege Trucks | everything, faster, with the best drivers and up to three cars ramming |

- **Captured:** with both ways out blocked and no movement, a bar below the stars fills in 5 to 9 seconds. Moving off empties it again. When it is
  full, the police keep the car, and it goes on in the first car in front of the nearest police building.
- **Spikes** burst every tyre that rolls over them, one by one. A flat tyre has little grip, drags to its side and leaves the rim on the road.
  R or "repair and heal" brings new ones.

Every driver has skill and nerve of their own. Beginners brake late, run wide and crash. All of them know only what somebody has seen: out of sight they
search, and a star goes after 12 to 24 seconds. They leave the street only if the player does. The last star blinks while nobody sees the player.

`data/police.json` holds cars, numbers, speeds and skill per star. The menu entry "police" switches them off; asking for a star with +
brings them back.

## Adding a map

Create `maps/<id>/map.json` and `maps/<id>/map.tmj` (made with Tiled), then run `npm run check:maps`. No code is needed.
[docs/maps.md](docs/maps.md) describes the format. Open such a map with `?map=<id>` at the end of the
address: `hopfenstadt` is a small made-up city of 3000 x 800 m, `testyard` is a small course for driving, `roadyard` shows every road class and marking, `roofyard` the 40 city roofs,
`propyard` the first set of props and trees, `propyard_plants`, `propyard_vehicles`, `propyard_town` and `propyard_works` the second.

`munich` and `heidelberg` are no Tiled maps. [tools/munich/README.md](tools/munich/README.md) tells how they are made from map data.

`npm run city` builds Hopfenstadt from the plan in `tools/city`: `streets.ts` holds the streets, `landmarks.ts` the buildings with a fixed
place, `districts.ts` what fills the blocks. It stops if the map was changed in Tiled since; `npm run city -- --force` overwrites those changes.

Road markings, kerbs, turn lanes and traffic signs are never drawn by hand: they follow from the road class, its tags and the junctions, by
German rules. [docs/roads.md](docs/roads.md) lists the rules and their sources, `data/markings.json` holds the sizes and colours.

## Roofs

`data/roofs.json` lists the finished roofs with size, solid parts and the regions they suit; their pictures are `assets/roofs/<id>.png` at
20 pixels per metre. To add one, add both; maps can use it at once. Entries with `"stand_in": true` wait for better art under the same file name.
[docs/art/ROOFS.md](docs/art/ROOFS.md) lists all roofs.

## Replacing art

Every sprite is a PNG in `assets/sprites`. Edit or replace it; `npm run art` regenerates the others and leaves changed files
alone. Finished art in `assets/cars`, `assets/props` and `assets/roofs` is never generated.

## Commands

| Command | |
| --- | --- |
| `npm start` | play and develop |
| `npm test` | tests for physics, damage, police, maps, camera and more; `UPDATE_PICTURES=1 npm test` renews the reference pictures of road markings |
| `npm run build` | type check and production build into `dist` |
| `npm run test:browser` | plays the build in Chrome without a window; `-- webkit` uses Safari's engine |
| `npm run bench` | measures the frame rate of the build in a Chrome window; `-- 12 roadyard` for 12 seconds on another map, `-- 12 munich straight` along a motorway into town at 300 km/h, `-- 12 munich pursuit` with five stars |
| `npm run check:maps` | checks all maps |
| `npm run city` | builds Hopfenstadt from its plan |
| `npm run map:picture -- hopfenstadt` | draws a whole map into `test-results` |
| `npm run art` | regenerates sprites |
