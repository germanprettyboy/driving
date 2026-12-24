# Map data of the city

The files `*.bin`, `*.json` and `ways.bin` are made by `tools/munich` (see there); do not edit them by hand. Each pack holds 2 x 2 km in 16 tiles.
`art.bin` holds the pictures of the things in all cities and belongs to the game.

They are a database made from several open sources; what comes from where is written in [docs/real-cities.md](../../docs/real-cities.md):

| Source | What it gives | Licence, and how it wants to be named |
| --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), December 2026 | streets, lanes, rails, paths, bridges, land use, street furniture, some houses | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/): © OpenStreetMap contributors |
| [Overture Maps](https://overturemaps.org), release 2026-12-16.0 | land use, water, small things (nearly all from OpenStreetMap), names of towns and districts, positions of petrol stations | ODbL, CDLA Permissive 2.0 and Apache 2.0: Overture Maps Foundation |
| [Bayerische Vermessungsverwaltung](https://geodaten.bayern.de/opengeodata/) | houses with their roofs, laser scan, terrain, aerial photos, trees, land register | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de |
| Timetables of [GTFS.de](https://gtfs.de), 19 December 2026 | when which tram runs where | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): DELFI e.V., GTFS.de |

All of them were changed: cut into tiles, simplified, combined with each other. No aerial photo is part of the files, only colours, lines and areas that were measured on them.

© OpenStreetMap contributors, Overture Maps Foundation. This database is made available under the
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Whoever passes it on, changed or not, has to name all these sources and keep the licences.
The program code and the pictures of the game are not part of it.
