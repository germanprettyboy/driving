# Munich at full scale

The owner was not happy with the level of detail of a made-up city and asked for real street networks, then for all of Munich at
full scale without cutting anything off. This replaced an earlier design with rings, a bay and mountains, which is in the Git history. The old Hopfenstadt
stays as a small map.

## What the player gets

- Munich and its surroundings inside the A99, 34 x 30 km at 20 px per metre, north up: every street, path, house, tree, tram track,
  railway line, park, lake and bridge that the map data knows. Fields, forests and villages lie around it.
- Streets with kerbs, pavements, cycle paths, crossings, stop lines, arrows, parked cars. Houses with roofs of their real shape.
- Bridges that one drives over and under, road tunnels that one drives into.
- Trams on their real tracks, traffic on the real lanes, police everywhere.
- All sprites are used, each where such a thing stands in the real city.

## How it works

Loading everything at once is impossible (1,000 km², 2,300 km of streets, 450,000 houses), so the city is streamed.

1. `tools/munich/*.py` (Python with shapely, only for making the map) turns open map data into packs in `public/munich`. A pack
   covers 2 x 2 km and holds 16 tiles of 500 m. A tile holds finished flat geometry: carriageways, pavements, paths, water, parks,
   paint, roofs, props, parked cars, lanes with junctions, tram tracks.
2. `src/city/tile.ts` reads a tile, `src/city/build.ts` works out what the simulation needs (surface grid, walls, costs for the
   police), `src/city/draw.ts` draws pictures of 500 x 500 px pixel by pixel: ground, roofs with tree crowns, shadows. All of that
   is plain computing without a browser, so tests run it in Node.
3. `src/city/worker.ts` does 2 in the background. The frame only takes over finished tiles and pictures.
4. `src/city/city.ts` keeps the tiles around the player in the `World`: walls, props, parked cars, lanes come and go with them.

Levels: 1 is up on a bridge, 0 the ground, -1 in a tunnel. A tile knows per square metre whether there is a deck or a tunnel, and where
one drives onto it. Who comes over such a way in changes level, everybody else stays where he is.

## Not included

The bay, the mountains and their tunnel of the older plan: Munich has none. Their code (`map/mountains.ts`) stays usable for maps.

## Rights

The data comes from Overture Maps, mostly OpenStreetMap, under the ODbL. The packs are a derived database under the same licence.
Credit goes into README, `public/munich/README.md` and the title screen. Names of streets and shops stay out of it.
