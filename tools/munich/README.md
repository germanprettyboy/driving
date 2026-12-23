# How the city is made

Python programs that turn open map data into the files in `public/munich` and `public/heidelberg`. The game never runs them; they are only needed to change the map.

```
pip install numpy shapely pillow pyarrow
cd tools/munich
python3 fetch.py            # downloads about 300 MB from Overture Maps into cache/ (not in Git)
python3 bake.py             # makes all 255 packs, about 13 minutes on four cores
python3 bake.py 0,-1 3,2    # only these packs, counted in steps of 2 km from the middle of the city
python3 network.py          # works out streets, junctions and tracks
python3 places.py           # names of towns and districts for the map, and where petrol stations are
python3 atlas.py            # map.bin and map.json: what the player sees after pressing M, and spots to start from
python3 gallery.py out --page   # a page with all arrangements
node ../munich-picture.ts out.png 500 -1000 150 150 1   # draws 150 x 150 m, 500 m east and 1000 m north of the middle
```

Put `CITY=heidelberg` in front of any of these for the other city. A third one needs a line in `area.py`, one in `CITIES` in `src/config.ts` and a copy of `public/munich/README.md`.

| File | |
| --- | --- |
| `area.py` | borders, sizes, degrees to metres |
| `fetch.py` | download; the release is named here |
| `network.py` | streets: lanes, width, level, kerbs, who has right of way, phases of traffic lights |
| `tracks.py` | tram tracks and stops |
| `bake.py` | geometry of a pack: land, carriageways, corners, pavements, paint, roofs, bridges, tunnels, parked cars |
| `furnish.py` | which things stand where: `USES` gives each kind of ground its arrangements, `SELDOM` holds what hardly any place asks for |
| `arrangements.py`, `plan.py` | 292 arrangements of tables, trees, stalls and so on, each with its use, its ground and whether it leans on a wall; tools to lay them out |
| `scenery.py` | finds room for an arrangement in the city, turned to the walls or paths around it |
| `atlas.py`, `places.py` | the map for the player; `src/chart` draws it |
| `stream.py` | file format, read by `src/city/tile.ts` |

What the data does not say is made up from chance that is the same on every run: colours and styles of roofs, which things stand in a garden, parked cars at kerbs.
Names of streets, shops and people are not taken over. The result is under the ODbL, see `public/munich/README.md`.
