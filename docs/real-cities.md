# How real the two cities are

Munich (34 x 30 km) and Heidelberg (20 x 20 km) are built from open data at their real size, 20 pixels per metre. This document says what comes from where, how exact it is, what is guessed and what differs on
purpose. How to run the programs is written in [tools/munich/README.md](../tools/munich/README.md).

Two rules held everywhere:

- **Measured beats known, known beats guessed.** If a photo or a laser scan shows something, that counts. If not, the map counts, then the rules by which German roads are built, then what is usual for such a street.
- **No picture of the real world is in the game.** Photos and heights are only measured: colours, edges, lines, heights. Everything on the screen is drawn by the game. Google Maps and Google Earth may be looked at but not
  copied from, so nothing comes from there; the photos of the survey offices are open and sharper.

## Sources

| Source | Used for | Licence |
| --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), 14 December 2026 | streets, lanes, paths, rails, bridges, street furniture, land use, some houses | ODbL 1.0 |
| [Overture Maps](https://overturemaps.org), 2026-12-16.0 | land use, water, petrol stations, names of districts for the map | ODbL, CDLA Permissive 2.0, Apache 2.0 |
| [Bayerische Vermessungsverwaltung](https://geodaten.bayern.de/opengeodata/) | Munich: 3D buildings, laser scan (about 20 points per m²), terrain, aerial photo of 2024 (20 cm per pixel), single trees, land register | CC BY 4.0 |
| [LGL Baden-Württemberg](https://opengeodata.lgl-bw.de) | Heidelberg: 3D buildings, highest laser point per m², terrain, aerial photo (20 cm per pixel), land register | dl-de/by-2-0 |
| [Landeshauptstadt München](https://opendata.muenchen.de) | every parking place at the kerb, cycle tracks and lanes, building sites, containers, charging points, a second aerial photo taken while the trees are bare | dl-de/by-2-0 |
| [GTFS.de](https://gtfs.de), 19 December 2026 | timetables of trams, underground, buses and trains | CC BY 4.0 |
| [Deutscher Wetterdienst](https://opendata.dwd.de) | the weather of the past year, hour by hour | CC BY 4.0 |
| Schmidt and Thomas 1996, quoted in the [manual of SUMO](https://sumo.dlr.de/docs/Demand/Importing_O/D_Matrices.html) | how traffic rises and falls over a working day | curve only |
| German Wikipedia, articles on the vehicles and networks | sizes, weights, speeds and fleets of trams, trains and buses | facts only |
| RAA, RAL, RASt 06, RMS, StVO | widths of roads and lanes, road markings | rules only |

The licences ask for the names on the title screen and in the `README.md` files. They have to stay.

## Streets

**Lanes and widths.** The number of lanes comes from the map (known for all motorways, 95 of 100 km of main streets, 15 of 100 km of side streets) and is checked against the photo where the road is wide enough. On motorways,
trunk roads and all streets with more than one lane for a direction `lanes.py` finds the white lines and moves the road onto them. It does not trust single strokes: it looks for the rhythm of dashes and gaps along the whole street, and
arrows on the ground tell on which side of a line a lane lies. Widths in the middle of all places measured, and in brackets the range of eight out of ten:

| Road | Lanes for a direction | km of it, Munich and Heidelberg | Width of a lane |
| --- | --- | --- | --- |
| Motorway | 2 | 113 and 83 | 3.80 m (3.70 to 3.90) |
| | 3 | 138 and 19 | 3.70 m (3.60 to 3.85) |
| | 4 | 58 and 2 | 3.65 m (3.60 to 3.85) |
| | 5 to 7 | 21 and 0 | 3.70 m (3.50 to 3.80) |
| Ramp | 1 | 74 and 27 | 4.55 m (4.10 to 5.15) |
| | 2 | 55 and 12 | 3.60 m (3.55 to 3.80) |
| Trunk road | 2 | 50 and 23 | 3.35 m in Munich, 3.50 m in Heidelberg |
| Main street | 1 for each direction | 310 and 205 | 3.25 to 3.50 m |
| | 2 | 238 and 30 | 3.25 m (3.00 to 3.60) |

Hard shoulders are up to 3.60 m wide, and there is none where the photo shows none. All lanes of a piece of street share one width in the game; lines of unequal lanes are painted where they really lie.

**Kerbs.** A kerb is a step of about 12 cm. The height model with 1 m between its points cannot show the step, but it shows the gutter: the place where the ground stops falling and begins to rise. `gutter.py` takes cross sections every
metre and puts them on top of each other along a street, until the step stands out from the noise. Checked against the raw laser points of 122 streets in Munich, half of the kerbs found lie within 0.2 m, three of four within 0.4 m,
nine of ten within about 1 m. A second check does not depend on heights at all: the lines along which the City of Munich counts parking places lie 0.08 m (median) from our kerbs, half of them between -0.34 and +0.36 m.
Country roads have no kerb. There `verge.py` looks for the edge between asphalt and grass on the photo.

**Curves.** A map has a point every 10 to 30 m, a real curve has none. `curves.py` lays smooth curves through the points; between two of them the road swings out by 8 cm (median), 36 cm (nine of ten) and up to 1.5 m.

**Arrows on lanes** are read from the photo, twice: with stencils of all nine kinds of arrows, and with a small neural network that has learned from the sure cases (see below). For Munich both photos are read, which finds
one arrow in six more than one photo alone. What cars, trees or shade hide is filled in by the rules, and those were measured first: the first arrow has its tip 5.3 m in front of the stop line (half of all between 5.1 and 5.5 m), the next
one follows after 20.0 m, and all lanes of an approach have theirs side by side within 0.2 m.

**White lines.** `strokes.py` looks at every street for bright strokes of the right width. Most of them are no paint: edges of cars, kerbs, rails, shadows. A second small network says how much each one looks like paint, and its answer and the
contrast count together.

Map and rules decide *that* a line runs along a street, the photo decides *where* it lies and which pattern it has. `rows.py` reads each line as a whole, from junction to junction: lines between lanes, in the middle, at both edges and beside
cycle lanes. So a line has no holes where a car or a tree hides it, and follows the street instead of slanting piece by piece. Edges are open where side streets lead off.

Which patterns there are was asked of the photos, as the rules leave a choice and painters take it. Metres of dash and of gap, most frequent first: motorways 6 and 12, 6 and 6 where a lane ends or leaves; country
roads 4 and 8, 4 and 2 as a warning; streets in towns 3 and 6, 3 and 1.5 as a warning, 3 and 3 before junctions; cycle lanes 1 and 1. Where a line shows another pattern than usual, it gets that one.

Streets in towns seldom have lines at the edge, and bright kerbs look like them. There the photo alone decides, by how much brighter the line is than the asphalt and than what lies behind it, by its width (painted lines look 0.32 to 0.52 m wide on
the photo, kerbs 0.5 to 0.8 m) and by the second network. On 129 pieces of street that were judged by eye this was right on 127.

**The rules decide what is painted, the photo decides where.** That is `rulebook.py`. Read from the photos alone, 14 to 37 % of the lines in the middle of bigger streets in Heidelberg were missing, because a tree hid them or paint was worn. So every line
that the German rules for markings (RMS, ERA, StVO) want is painted from one junction to the next, whatever the photo shows. The photo may move a line, choose among the patterns that the rules allow and say where a stroke begins; it cannot take a line
away. Broken lines consist of whole strokes in one even rhythm, and turn solid in front of a stop line. The price: where a real street has worn off its paint, the game paints it. Free are only small streets and zones with a speed limit of 30 km/h: a
line in the middle that no rule asks for is painted along the whole street if the photo shows most of it, or not at all.

Lanes for bicycles are as wide as the rules want them, 1.85 m with a solid line and 1.50 m with a broken one, and the photo may change that by 0.2 to 0.3 m. Read from the photos alone they were between 0.65 and over 3 m wide.

**Junctions** (`junctions.py`, `across.py`). Lines end at the stop line, nothing runs through a crossing, a crossing at traffic lights has two broken lines, a zebra crossing whole stripes from kerb to kerb and never at traffic lights or over two lanes that
lead the same way. Each approach has one stop line, about 1.25 m in front of the crossing, and none in the middle of a junction or where a ramp has a lane of its own. A red strip for bicycles is whole, ends where people cross on foot, and has broken lines
on both sides. Where fast roads part or meet, the wedge between them gets its slanted bars, as far as the photo shows asphalt.

**Loose lines** (`loose.py`) are what else the photos show: lines that lead through a junction, borders of hatched areas. Their strokes are put together by their rhythm, and led on to the next line, kerb or crossing if that lies straight ahead. Short
ones that begin and end nowhere are left out, and so are gutters, tram rails that shine in the sun, and what runs askew to every street. Hatched areas are painted, but drivers do not yet steer around them.

**Cycle tracks and lanes.** Munich publishes its own, about half a metre exact; they replace those of the map. Which lanes have a red or pale green surface is measured on the photo, but only on and beside streets, as roofs and tennis courts are red too. Bricks
give themselves away by their brown, cars by their shine. For Heidelberg the map and the photo have to do: its [geoportal](https://geoweb.heidelberg.de/geoportal/) allows private use only, and its portal for open data had no valid certificate on
25 December 2026.

**Parked cars** stand where the city counts places (Munich) or where the map says that parking is allowed, as many as the photo shows at that kerb, but none within 15 m of a bus stop, on crossings and in front of drives.

**Does all this lead somewhere?** `flow.py` follows every street in both directions. Streets that lead nowhere in a direction are marked, and drivers leave them alone: 11,876 pieces with 476 km in Munich, 5,172 with 247 km in Heidelberg. Nearly
all of them are ordinary dead ends; 55 and 23 are one-way streets that end in rest areas or car parks.

## Buildings

About 607,000 buildings in Munich and 228,000 in Heidelberg, nearly all from the 3D models of the survey offices: real outline, real height, real shape of the roof. The models are simple, so each roof is compared with the measured heights: where it does
not fit, planes are fitted to the laser points. In Heidelberg nine of ten squares of 1 m² of a roof were off by up to 0.35 m (median house) in the model of the office and are off by up to 0.25 m now.

Dormers, chimneys, stair heads, machines and solar panels are not in any model. `bumps.py` finds them as what stands out of the roof planes. Colours of roofs are measured on the photo, material follows from slope, colour and
texture. Walls are not visible from above, so their colour does not matter.

## Bridges, tunnels, hills

Outlines of bridges come from the map, their railings, arches, trusses, pylons and cables are drawn by kind and measured where they can be seen from above. Cars drive over and under them.
Boats and jetties are found on the photo (`boats.py`): about two thirds of the boats, with their length, width and direction. Large passenger ships are missing.

The ground has its real height: streets rise and fall, cars are slower uphill, and slopes are shaded. Streets with a speed limit of 80 km/h or more are capped at 8 %, others at 25 %, because
the height model shows cuttings and bridge ramps as cliffs. In the far south-west corner of Munich (1.5 km²) the numbers for heights run full at 655.35 m; the ground is level there.

## Trams, trains and buses

The timetable is that of Tuesday, 12 January 2027. Each trip is laid onto the tracks or streets that lead past its stops, and as many vehicles as needed serve one trip after another. Trains run as numbers through the whole city and become real within 390 m of the
player. They keep off each other at platforms and whistle for whoever stands on the rails. Level crossings have gates, half gates or only lights, as the map knows them. It does not say where the posts stand; that follows
from the rails and the street and was compared with photos (`gates.py`). They close about 19 seconds before a train and 15 seconds before a tram gets there.

- **Known:** lines, stops, times, tracks, streets, lengths, widths, weights and doors of the vehicles.
- **Likely, not known:** which platform a train uses if the timetable does not say so, which tram, train or bus serves which trip, and which type runs on which line. Shares follow the size of the fleets and what is said about the lines
  (`data/trams.json`, `data/trains.json`, `data/buses.json`).
- **Left out:** buses against a one-way street take another way; replacement services; the funicular.

## Green, water, ground

About 4.4 million trees in Munich and 1.5 million in Heidelberg stand where the survey found a crown, with its height and width. Hedges are measured in height and width, bushes fill the scrub. Rows of vines follow the
direction that the photo shows. Colours of meadows, fields, water, sports grounds, gravel and pavement are measured, field by field, and moved a little towards the palette of the game.
East of Heidelberg a corner of 2.7 km² lies in Hesse, where the photo of Baden-Württemberg is white; there map and heights have to do.

## Weather, light, traffic

The weather of the past year from the stations nearest to both cities: rain, snow, cloud, wind and fog, hour by hour. The menu entry "weather: a year ago today" shows the day that lies one year back, at the hour of the game; without it showers come and go by chance. Traffic follows the curve of a working day: thin at night, thick at half past seven
and at five. That curve comes from counts in German towns, not from Munich itself, whose counts are not open.

## The two small neural networks

Both run only while the cities are built, never in the game. They need nothing but numpy and are small enough to lie in the repository. The one for arrows has learned from the photo of Munich, the one for lines from those of both cities.

| | Arrows (`arrow-net.npz`) | White lines (`line-net.npz`) |
| --- | --- | --- |
| Sees | 9.6 x 3.6 m of road, 48 x 36 points, brightness above the asphalt around it | 8 x 3.6 m along a stroke, 40 x 24 points, each colour against the asphalt around it, and how light it is there |
| Learned numbers | 82,177 | 29,961 |
| Learned from | 6,399 arrows that the stencils were sure of, 27,875 places without one | 89,675 strokes |
| Tested on squares that it never saw | 97 of 100 sure arrows right, 0.8 of 100 bare places taken for an arrow | keeps 91 to 97 of 100 lines, 100 of 100 zebra crossings, 90 to 96 of 100 stop lines; lets 4 to 7 of 100 other strokes pass, and one kerb in four |

Its weak spot are bright kerbs. The rules catch most of them, since a line of a street does not run where the kerb is.

## What is guessed

- Lanes and widths of small streets where neither map nor heights say anything.
- Phases of traffic lights, and which of two equal streets has right of way when no sign is mapped.
- Which vehicle serves which trip, see above.
- Lines that only the rules know: they are right for a street of that kind, but the real one may differ.
- What stands on squares, in yards and gardens: tables, stalls, playthings come from 292 arrangements that are fitted in by the use of the ground. Only what somebody has mapped stands in its true place: benches, lamps, hydrants,
  bins, shelters, columns, post boxes, bicycle stands and so on.
- Road works on motorways are missing: their interface names no licence.

## What differs on purpose

- Shadows are shorter than real ones, always from the north-west, as in most drawn maps.
- Asphalt is darker than on the photo, so that lines and cars stand out.
- Crowns, roofs and bridges open up around the car of the player.
- Speeds are real, but tyres and brakes grip 2.2 times as hard (`force` in `data/vehicles.json`).
- Names of streets, shops, stops and people are left out.

## How to check it

`node tools/munich-picture.ts out.png <x> <y> <w> <h>` draws any place, in metres east and south of the middle of the city. Put it beside the photo of the same place from the survey office. `tests/city-check.ts` counts what is in the packs, `npm test` drives through them.
