"""Cuts all cities out of the planet file of OpenStreetMap, 90 GB, which passes by once and is never stored. Needs osmium-tool.

    python3 planet.py https://osm-planet-us-west-2.s3.us-west-2.amazonaws.com/planet/pbf/2026/planet-261214.osm.pbf

Writes <cache>/city.osm.pbf. The planet is under the Open Database License, (c) OpenStreetMap contributors. Its folder on S3 lists the files."""
import json
import math
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

from area import AREAS, NORTH, cache

PIECE, WORKERS = 32 << 20, 24
MARGIN = 700


def pieces(url):
    """The file in order, fetched by several connections at once: one alone would take hours."""
    size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=60).headers['Content-Length'])
    count = (size + PIECE - 1) // PIECE
    done, lock, state = {}, threading.Condition(), dict(next=0, out=0)

    def fetch(k):
        low, high = k * PIECE, min((k + 1) * PIECE, size) - 1
        for attempt in range(12):
            try:
                data = urllib.request.urlopen(urllib.request.Request(url, headers={'Range': f'bytes={low}-{high}'}), timeout=60).read()
                if len(data) == high - low + 1:
                    return data
            except OSError as error:
                print('piece', k, 'once more:', error, file=sys.stderr, flush=True)
            time.sleep(2 + attempt * 3)
        return None

    def work():
        while True:
            with lock:
                while state['next'] < count and state['next'] > state['out'] + WORKERS * 3:
                    lock.wait()
                k = state['next']
                if k >= count:
                    return
                state['next'] += 1
            data = fetch(k)
            with lock:
                done[k] = data
                lock.notify_all()
    for _ in range(WORKERS):
        threading.Thread(target=work, daemon=True).start()
    for k in range(count):
        with lock:
            while k not in done:
                lock.wait()
            data = done.pop(k)
            state['out'] = k
            lock.notify_all()
        if data is None:
            raise SystemExit(f'piece {k} did not arrive')
        yield data


def main():
    extracts = []
    for city, (lat, lon, left, top, right, bottom) in AREAS.items():
        east = 111320 * math.cos(math.radians(lat))
        os.makedirs(cache(city), exist_ok=True)
        extracts.append(dict(output=os.path.join(os.path.realpath(cache(city)), 'city.osm.pbf'), bbox=[
            lon + (left - MARGIN) / east, lat - (bottom + MARGIN) / NORTH, lon + (right + MARGIN) / east, lat - (top - MARGIN) / NORTH]))
    with tempfile.NamedTemporaryFile('w', suffix='.json') as config:
        json.dump(dict(directory='/', extracts=extracts), config)
        config.flush()
        # `simple` needs one pass; areas that reach over the edge are cut there.
        cutter = subprocess.Popen(['osmium', 'extract', '--overwrite', '-s', 'simple', '-c', config.name, '-F', 'pbf', '-'], stdin=subprocess.PIPE)
        started = time.time()
        for k, data in enumerate(pieces(sys.argv[1]), 1):
            cutter.stdin.write(data)
            if k % 300 == 0:
                print(round(k * PIECE / 1e9), 'GB after', round(time.time() - started), 's', flush=True)
        cutter.stdin.close()
        sys.exit(cutter.wait())


if __name__ == '__main__':
    main()
