# Plan: Greater Hopfenstadt

Each step ends with passing tests and a commit.

1. **Loading.** Profile `readMap`, index roads, junctions, buildings and props by place. Goal: five copies of the old city in under six seconds.
2. **Overpasses.** Road property `bridge`; junctions only at its ends (`map/junctions.ts`); `map/bridges.ts` derives deck, ramps, railings and
   walls; `Body.level` with collision masks in the solver; deck and upper actors as layers in `PixelStage`; `Terrain` links both ends. Shown on
   `maps/roadyard`.
3. **City plan.** New `tools/city`: skeleton of rings, avenues and Autobahn, streets per district, blocks along streets, river, bay, bridge,
   fields, villages. Tests in `tests/city.test.ts`.
4. **Props.** `tools/city/furnish.ts` with sets per district and themed places. A test asks for every kind in `data/props.json`.
5. **Trams.** `map/rails.ts` gives the geometry that `markings/roadside.ts` paints and `sim/trams.ts` drives on. Map layer `trams` with lines and
   stops. Picture, sound, police and tests.
6. **Drivers.** `ai/traffic.ts` with the pilots and streets of the police. Tests for rules, yielding, trams, population.
7. **Check** everything, renew README and CLAUDE.md, push.
