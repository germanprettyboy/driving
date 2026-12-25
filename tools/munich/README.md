# How the cities are made

Python programs that turn open data into the files in `public/munich` and `public/heidelberg`. The game never runs them; they are only needed to change the cities.
What comes from which source, how exact it is and what is guessed is written in [docs/real-cities.md](../../docs/real-cities.md).

```
apt install osmium-tool
pip install numpy scipy shapely pillow pyarrow duckdb osmium pyogrio contourpy laspy lazrs
cd tools/munich
```

Put `CITY=heidelberg` in front of any of these for the other city. Everything downloaded or worked out lies in `cache/` or `cache-heidelberg/` and `gtfs/` (not in Git; about 40 GB for both cities).

```
python3 planet.py <url of the planet file>   # both cities out of OpenStreetMap; 90 GB pass by, a quarter of an hour with a fast line
python3 gtfs.py             # the timetable of local transport, for both cities
python3 fetch.py            # land use, water and small things from Overture Maps
python3 places.py           # names of towns and districts for the map, and where petrol stations are
python3 osm.py              # sorts the extract of OpenStreetMap
python3 roofs.py            # the 3D buildings of the survey
python3 photo.py            # aerial photos, only to measure on them
python3 land.py             # the land register (download it first, see there)
python3 laser.py            # Munich: heights from the laser scan; 110 GB pass by, an hour and a half. Needs a first houses.py
python3 measured.py         # Heidelberg: its height models
python3 trees.py            # every single tree
python3 houses.py           # houses with roofs, checked against the heights, and their materials and colours
python3 city.py             # Munich: what the city itself publishes (parking, building sites, containers)
python3 network.py          # streets, junctions, tracks, as the map has them
python3 sharp.py            # photos with 20 cm per pixel along every street, to read the paint on the road
python3 strokes.py          # every white line that the photos show; "judge" repeats only the judging, "colour" only the search for red and green lanes
python3 arrows.py           # every arrow on the ground, as signposts for the lanes
python3 network.py          # once more, now that lines and arrows tell where the lanes are; "paint" repeats only the second half: arrows, turn lanes and what follows from them
python3 marking.py          # which strokes are lines of a street, which are crossings, islands, cycle lanes
python3 junctions.py        # every line that the rules want, crossings, stop lines, red strips for bicycles, and which single strokes make sense
python3 boats.py            # boats at jetties and banks
python3 timetable.py        # every tram of a working day, public/<city>/trams.json
python3 trains.py           # every train, trains.json
python3 buses.py            # every bus, buses.json
python3 bake.py             # all packs, about an hour on four cores
python3 repaint.py old.pickle   # after another run of junctions.py: new lines for finished packs in minutes; old.pickle is the junctions.pickle they were baked with
python3 bake.py 0,-1 3,2    # only these packs, counted in steps of 2 km from the middle of the city
python3 atlas.py            # map.bin and map.json: what the player sees after pressing M, and spots to start from
python3 weather.py          # the weather of the past year, weather.json
npm run ways                # the streets for the way to the marker
python3 gallery.py out --page   # a page with all arrangements
node ../munich-picture.ts out.png 500 -1000 150 150 1   # draws 150 x 150 m, 500 m east and 1000 m north of the middle
```

To try something out, set `PACKS=/some/folder`: all programs that make files for the game write there, `munich-picture.ts` and `tests/city-lab.ts` read from there. Packs, `index.json`, `trams.json`,
`trains.json` and `buses.json` belong together: they speak of streets and tracks by their number, so after another run of `network.py` everything from `marking.py` on has to be made again.

A third city needs a line in `area.py`, one in `CITIES` in `src/config.ts`, a `README.md` like the others in its folder, and a survey that publishes what `survey.py`, `roofs.py`, `photo.py`, `land.py` and
`measured.py` read.

| File | |
| --- | --- |
| `area.py`, `survey.py` | borders, sizes, degrees to metres; grids and downloads of the two surveys |
| `planet.py`, `osm.py`, `fetch.py`, `places.py`, `gtfs.py` | OpenStreetMap, Overture Maps, timetables |
| `roofs.py`, `photo.py`, `land.py`, `laser.py`, `measured.py`, `trees.py` | what the surveys publish: 3D buildings, photos, land register, heights, trees. `measured.py` also finds the planes of a roof in measured heights |
| `houses.py` | every building: walls and roof, material and colour of each face |
| `bumps.py`, `rooftops.py` | what stands on roofs: dormers, chimneys, stair heads, machines, solar panels |
| `network.py` | streets: lanes, width, level, who has right of way, phases of traffic lights; uses the next three |
| `curves.py`, `kerb.py` | true curves between mapped points; how full a kerb is with parked cars |
| `lanes.py`, `comb.py` | where the lanes lie: `comb.py` recognises the rhythm of dashes and gaps along a street, `lanes.py` finds the lanes that explain all lines and arrows best |
| `gutter.py`, `verge.py` | kerbs, found in the height model as the gutter that runs along them; edges of country roads, where asphalt ends on the photo |
| `city.py` | what the City of Munich publishes: every parking place, building sites, containers, charging points |
| `sharp.py` | photos with 20 cm per pixel, as squares of 200 m along the streets; for Munich two flights, one of them without leaves |
| `arrows.py`, `reader.py` | arrows on lanes: read with stencils and with a small neural network (`arrow-net.npz`), gaps filled by the rules of road marking |
| `strokes.py`, `judge.py` | every white stroke on the photos; a second network (`line-net.npz`) says how much each looks like paint |
| `marking.py`, `rows.py`, `cycle.py` | puts strokes together to lines of a street; reads each line from junction to junction as a whole, so that none has holes or slants; cycle tracks and lanes, red and green surfaces |
| `junctions.py`, `across.py` | the rules for road markings at junctions and crossings; reads across a street where broken lines and stop lines lie; red strips with straight borders |
| `rulebook.py`, `loose.py` | paints every line that the rules want, without holes and in an even rhythm; puts the other strokes together, leads them on or leaves them out |
| `repaint.py` | changes lines, red strips and places to wait in finished packs |
| `fast.py`, `fast.c` | the slowest steps of reading photos in C, compiled on first use; without a compiler NumPy does the same |
| `workers.py` | spreads long work over the cores; what is done stays done if a program is stopped or a worker dies |
| `hatch.py` | finds hatched areas between the directions of a road; only to count them so far |
| `boats.py` | boats at jetties and banks, as the photo shows them |
| `flow.py` | which streets lead nowhere, so that no driver is sent into them |
| `hills.py` | heights of the ground for slopes and shading |
| `streets.py` | draws the streets of a pack: asphalt, pavements, paint, crossings, parked cars |
| `tracks.py`, `timetable.py` | tram tracks between switches, and which tram runs over them when |
| `trains.py`, `buses.py` | the same for trains on their tracks and platforms and for buses in the streets |
| `gates.py` | level crossings: where gates and lights stand, part of `trains.json` |
| `weather.py` | hour by hour from the weather service |
| `overhead.py` | wires, masts, gantries with signs, power lines |
| `ground.py`, `vines.py`, `hedges.py` | colours of the ground, rows of vines, hedges and bushes, all measured |
| `mapped.py` | benches, lamps, stops and so on at the very place where somebody mapped them |
| `bake.py` | puts a pack together and writes it |
| `furnish.py` | which arrangements stand where: `USES` gives each kind of ground its own, `SELDOM` holds what hardly any place asks for |
| `arrangements.py`, `plan.py` | 292 arrangements of tables, trees, stalls and so on, each with its use, its ground and whether it leans on a wall; tools to lay them out |
| `scenery.py` | finds room for an arrangement in the city, turned to the walls or paths around it |
| `atlas.py` | the map for the player; `src/chart` draws it |
| `stream.py` | file format, read by `src/city/tile.ts` |

Names of streets, shops, stops and people are not taken over. The result is under the ODbL, see `public/munich/README.md`.
