"""Downloads the map data of a city from Overture Maps into its cache folder. Needs pyarrow."""
import os

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

from area import CACHE, bounds

RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0'
TABLES = {
    ('transportation', 'segment'): ['id', 'geometry', 'subtype', 'class', 'subclass', 'connectors', 'road_surface', 'road_flags', 'rail_flags', 'width_rules',
                                    'level_rules', 'access_restrictions', 'speed_limits', 'routes'],
    ('base', 'water'): ['geometry', 'subtype', 'class', 'level'],
    ('base', 'land'): ['geometry', 'subtype', 'class', 'level'],
    ('base', 'land_use'): ['geometry', 'subtype', 'class', 'level', 'surface'],
    ('base', 'infrastructure'): ['geometry', 'subtype', 'class', 'level', 'height', 'surface'],
    ('buildings', 'building'): ['geometry', 'subtype', 'class', 'height', 'num_floors', 'roof_shape', 'roof_material', 'roof_color', 'is_underground'],
}

if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True)
    x0, y0, x1, y1 = bounds()
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
    for (theme, kind), columns in TABLES.items():
        data = ds.dataset(f'{RELEASE}/theme={theme}/type={kind}/', filesystem=s3, format='parquet')
        box = (pc.field('bbox', 'xmin') < x1) & (pc.field('bbox', 'xmax') > x0) & (pc.field('bbox', 'ymin') < y1) & (pc.field('bbox', 'ymax') > y0)
        table = data.to_table(columns=columns, filter=box)
        pq.write_table(table, os.path.join(CACHE, f'{kind}.parquet'))
        print(kind, table.num_rows, flush=True)
