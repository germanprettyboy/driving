"""The weather of a whole year as it was measured, hour by hour, written to public/<city>/weather.json: `python3 weather.py`.

Source: Germany's weather service, https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/ (Deutscher Wetterdienst, CC BY 4.0). Munich has a station in the city. That of
Heidelberg was given up in 2012: rain is measured on its fields in the west, everything else in the next city, 17 km away."""
import io
import json
import math
import os
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from area import CACHE, CITY, LAT, LON, OUT

SOURCE = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/'
STATIONS = dict(munich=dict(rain='03379', rest='03379'), heidelberg=dict(rain='15514', rest='05906'))[CITY]
FILES = dict(cloud=('hourly/cloudiness', 'N', 'V_N'), rain=('hourly/precipitation', 'RR', 'R1'), form=('hourly/precipitation', 'RR', 'WRTR'), sight=('hourly/visibility', 'VV', 'V_VV'),
             warmth=('hourly/air_temperature', 'TU', 'TT_TU'), wind=('hourly/wind', 'FF', 'F'), cover=('daily/kl', 'KL', 'SHK_TAG'))
DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'
HERE = ZoneInfo('Europe/Berlin')


def series(name):
    """What a station measured: {hour in local time: value}, without what is missing. Days count from their first hour."""
    folder, letters, column = FILES[name]
    station = STATIONS['rain' if name == 'rain' else 'rest']
    file = os.path.join(CACHE, 'weather', f'{letters}_{station}.zip')
    if not os.path.exists(file):
        os.makedirs(os.path.dirname(file), exist_ok=True)
        when = 'tageswerte' if folder.startswith('daily') else 'stundenwerte'
        with urllib.request.urlopen(f'{SOURCE}{folder}/recent/{when}_{letters}_{station}_akt.zip', timeout=60) as answer, open(file, 'wb') as out:
            out.write(answer.read())
    with zipfile.ZipFile(file) as packed:
        product = next(item for item in packed.namelist() if item.startswith('produkt'))
        lines = io.TextIOWrapper(packed.open(product), 'latin1').read().splitlines()
    names = [word.strip() for word in lines[0].split(';')]
    at, date = names.index(column), names.index('MESS_DATUM')
    found = {}
    for line in lines[1:]:
        words = line.split(';')
        value = float(words[at])
        if value > -99:
            text = words[date].strip()
            found[datetime.strptime(text, '%Y%m%d') if len(text) == 8 else datetime.strptime(text, '%Y%m%d%H').replace(tzinfo=timezone.utc).astimezone(HERE).replace(tzinfo=None)] = value
    return found


def main():
    data = {name: series(name) for name in FILES}
    last = max(data['rain']).replace(hour=0)
    first = last - timedelta(days=365)
    hours = [first + timedelta(hours=k) for k in range(365 * 24)]

    def steady(name, usual):
        """Hour by hour, with gaps of up to a few hours filled by what came before."""
        result, value, age = [], usual, 99
        for hour in hours:
            if hour in data[name]:
                value, age = data[name][hour], 0
            else:
                age += 1
            result.append(value if age < 7 else usual)
        return result
    cloud = [min(max(round(v), 0), 8) if v >= 0 else 8 for v in steady('cloud', 5)]
    rain = [max(v, 0) for v in steady('rain', 0)]
    form, warmth = steady('form', 0), steady('warmth', 10)
    # Frozen: as the gauge says, 7 is solid and 8 both, or by the cold where it does not say.
    snow = [wet > 0 and (white in (7, 8) or white != 6 and warm < 0.8) for wet, white, warm in zip(rain, form, warmth)]
    # Snow on the ground is measured every morning.
    cover = [max(data['cover'].get(first + timedelta(days=k), 0), 0) for k in range(365)]
    code = lambda values: ''.join(DIGITS[min(max(round(v), 0), 35)] for v in values)
    text = json.dumps(dict(
        about='Made by tools/munich/weather.py from measurements of Deutscher Wetterdienst (CC BY 4.0). One character per hour of local time, 0 to z for 0 to 35.',
        first=first.strftime('%Y-%m-%d'),
        latitude=LAT,
        longitude=LON,
        cloud=code(cloud),
        # mm = (value / 6)², m = 50 * 10^(value / 7), °C = value * 2 - 20.
        rain=code(6 * math.sqrt(v) for v in rain),
        sight=code(7 * math.log10(max(v, 50) / 50) for v in steady('sight', 30000)),
        wind=code(steady('wind', 2)),
        warmth=code((v + 20) / 2 for v in warmth),
        snow=''.join('1' if white else '0' for white in snow),
        # Centimetres in the morning, day by day.
        cover=code(cover),
    ), separators=(',', ':'), ensure_ascii=False)
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'weather.json'), 'w') as out:
        out.write(text)
    wet = sum(v > 0 for v in rain)
    print('from', first.date(), 'on:', round(sum(rain)), 'mm of rain in', wet, 'hours,', sum(snow), 'of them snow;', 'snow lies on', sum(v > 0 for v in cover), 'days; eighths of cloud', round(sum(cloud) / len(cloud), 1),
          'fog in', sum(v < 1000 for v in steady('sight', 30000)), 'hours;', min(warmth), 'to', max(warmth), 'degrees;', len(text), 'bytes')


if __name__ == '__main__':
    main()
