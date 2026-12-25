"""Downloads the names of towns and districts for the map of the game, and where petrol stations are, into the cache folder. Streets and shops stay nameless."""
import os

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

from area import CACHE, bounds
from fetch import RELEASE

if __name__ == '__main__':
    x0, y0, x1, y1 = bounds()
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
    data = ds.dataset(f'{RELEASE}/theme=divisions/type=division/', filesystem=s3, format='parquet')
    box = (pc.field('bbox', 'xmin') < x1) & (pc.field('bbox', 'xmax') > x0) & (pc.field('bbox', 'ymin') < y1) & (pc.field('bbox', 'ymax') > y0)
    table = data.to_table(columns=['geometry', 'subtype', 'class', 'names', 'population'], filter=box)
    pq.write_table(table, os.path.join(CACHE, 'division.parquet'))
    print(table.num_rows)
    data = ds.dataset(f'{RELEASE}/theme=places/type=place/', filesystem=s3, format='parquet')
    fuel = pc.field('basic_category') == 'gas_station'
    table = data.to_table(columns={'geometry': pc.field('geometry'), 'confidence': pc.field('confidence')}, filter=box & fuel)
    pq.write_table(table, os.path.join(CACHE, 'fuel.parquet'))
    print(table.num_rows, 'petrol stations')
