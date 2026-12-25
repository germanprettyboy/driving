"""Fetches the timetable of Germany's local transport and keeps the trips that touch one of the cities, in gtfs/g.db for timetable.py.

Source: https://download.gtfs.de/germany/nv_free/latest.zip (GTFS.de, data of DELFI e.V., CC BY 4.0), 290 MB. The free edition covers the next four weeks."""
import math
import os
import urllib.request
import zipfile

import duckdb

from area import AREAS, NORTH

URL = 'https://download.gtfs.de/germany/nv_free/latest.zip'
FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gtfs')
TABLES = ('stops', 'routes', 'trips', 'calendar', 'calendar_dates', 'agency')
MARGIN = 700


def main():
    os.makedirs(FOLDER, exist_ok=True)
    archive = os.path.join(FOLDER, 'latest.zip')
    if not os.path.exists(archive):
        urllib.request.urlretrieve(URL, archive + '.part')
        os.replace(archive + '.part', archive)
    with zipfile.ZipFile(archive) as packed:
        for name in (*TABLES, 'stop_times'):
            packed.extract(name + '.txt', FOLDER)
    base = duckdb.connect(os.path.join(FOLDER, 'g.db'))
    base.execute("set memory_limit='6GB'")
    for name in TABLES:
        base.execute(f"create or replace table {name} as select * from read_csv(?, all_varchar=true, header=true)", [os.path.join(FOLDER, name + '.txt')])
    inside = []
    for city, (lat, lon, left, top, right, bottom) in AREAS.items():
        east = 111320 * math.cos(math.radians(lat))
        inside.append(f"when stop_lon::double between {lon + (left - MARGIN) / east} and {lon + (right + MARGIN) / east} and stop_lat::double between {lat - (bottom + MARGIN) / NORTH} and {lat - (top - MARGIN) / NORTH} then '{city}'")
    base.execute(f"create or replace table near as select stop_id, stop_name, parent_station, stop_lat::double lat, stop_lon::double lon, case {' '.join(inside)} end city from stops where city is not null")
    base.execute("""create or replace table times as select t.trip_id, t.arrival_time, t.departure_time, t.stop_id, t.stop_sequence::int seq, near.city
        from read_csv(?, all_varchar=true, header=true) t join near using (stop_id)""", [os.path.join(FOLDER, 'stop_times.txt')])
    os.remove(os.path.join(FOLDER, 'stop_times.txt'))
    print(base.execute("""select city, route_type, count(distinct trip_id) from times join trips using (trip_id) join routes using (route_id) group by 1, 2 order by 1, 2""").fetchall())


if __name__ == '__main__':
    main()
