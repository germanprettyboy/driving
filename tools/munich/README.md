# How the city is made

Python programs that turn open map data into the files in `public/munich`. The game never runs them; they are only needed to change the map.

```
pip install numpy shapely pillow pyarrow
cd tools/munich
python3 fetch.py            # downloads about 300 MB from Overture Maps into cache/ (not in Git)
python3 bake.py             # makes all 255 packs, about 13 minutes on four cores
python3 bake.py 0,-1 3,2    # only these packs, counted in steps of 2 km from the middle of the city
node ../munich-picture.ts out.png 500 -1000 150 150 1   # draws 150 x 150 m, 500 m east and 1000 m north of the middle
```

| File | |
| --- | --- |
| `area.py` | borders, sizes, degrees to metres |
| `fetch.py` | download; the release is named here |
| `network.py` | streets: lanes, width, level, kerbs, who has right of way, phases of traffic lights |
| `tracks.py` | tram tracks and stops |
| `bake.py` | geometry of a pack: land, carriageways, corners, pavements, paint, roofs, bridges, tunnels, parked cars |
| `furnish.py` | which things stand where. `SELDOM` holds those that hardly any place asks for |
| `stream.py` | file format, read by `src/city/tile.ts` |

What the data does not say is made up from chance that is the same on every run: colours and styles of roofs, which things stand in a garden, parked cars at kerbs.
Names of streets, shops and people are not taken over. The result is under the ODbL, see `public/munich/README.md`.
