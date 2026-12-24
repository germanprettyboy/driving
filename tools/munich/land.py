"""What the land register says about every piece of ground: where streets end and gardens begin, exact to a few centimetres. Writes <cache>/land.pickle.

Bavaria: actual use per district, <cache>/register/tn_<district>/Nutzung.shp. Baden-Württemberg: land use, <cache>/register/ln_bw_shp.zip. Needs pyogrio."""
import glob
import os
import pickle
from collections import Counter

import numpy as np
import pyogrio
import shapely

import survey
from area import BOTTOM, CACHE, CITY, LEFT, RIGHT, TOP

FOLDER = os.path.join(CACHE, 'register')
DISTRICTS = ('09162', '09184', '09174', '09179', '09178', '09177', '09175', '09188')
# Words of the Bavarian register, the use first, then its description where that matters.
WORDS = {
    'Straßenverkehr': 'street', 'Straßenverkehr|Fußgängerzone': 'zone', 'Weg': 'way', 'Platz': 'square', 'Platz|Parkplatz': 'parking', 'Platz|Rastplatz': 'parking', 'Platz|Fußgängerzone': 'zone',
    'Bahnverkehr': 'rail', 'Wohnbaufläche': 'homes', 'Fläche gemischter Nutzung': 'homes', 'Industrie- und Gewerbefläche': 'works', 'Fläche besonderer funktionaler Prägung': 'public',
    'Sport-, Freizeit- und Erholungsfläche': 'green', 'Sport-, Freizeit- und Erholungsfläche|Sportanlage': 'sport', 'Sport-, Freizeit- und Erholungsfläche|Kleingarten': 'plots', 'Friedhof': 'graves',
    'Wald': 'forest', 'Gehölz': 'grove', 'Heide': 'heath', 'Moor': 'heath', 'Sumpf': 'heath', 'Landwirtschaft': 'field', 'Landwirtschaft|Grünland': 'meadow', 'Fließgewässer': 'river', 'Stehendes Gewässer': 'lake',
    'Unland/Vegetationslose Fläche': 'bare', 'Tagebau, Grube, Steinbruch': 'pit', 'Halde': 'pit', 'Flugverkehr': 'air', 'Hafenbecken': 'lake',
}
LAYERS = {
    '221100_ln_wohnnutzung': 'homes', '221210_ln_oeffentlicheeinrichtungen': 'public', '221220_ln_kulturundunterhaltung': 'public', '221310_ln_gewerblichedienstleistungen': 'works',
    '221320_ln_industrieundverarbeitendesgewerbe': 'works', '221330_ln_versorgungundentsorgung': 'works', '221340_ln_lagerung': 'works', '221350_ln_abbau': 'pit', '221410_ln_freiluftundnaherholung': 'green',
    '221420_ln_freizeitanlage': 'green', '221430_ln_sportanlage': 'sport', '221500_ln_bestattung': 'graves', '222100_ln_strassenundwegeverkehr': 'street', '222200_ln_bahnverkehr': 'rail',
    '222300_ln_flugverkehr': 'air', '222400_ln_schiffsverkehr': 'river', '223100_ln_landwirtschaft': 'field', '223200_ln_forstwirtschaft': 'forest', '225100_ln_ohnenutzung': 'none',
}


def tables():
    if CITY == 'munich':
        for district in DISTRICTS:
            _, table = pyogrio.read_arrow(os.path.join(FOLDER, f'tn_{district}', 'Nutzung.shp'))
            uses, more = table['nutzart'].to_pylist(), table['bez'].to_pylist()
            kinds = [WORDS.get(f'{use}|{word}', WORDS.get(use, 'none')) for use, word in zip(uses, more)]
            yield kinds, [word or '' for word in more], table['wkb_geometry']
        return
    corners = survey.to_grid([(x, y) for x in (LEFT - 100, RIGHT + 100) for y in (TOP - 100, BOTTOM + 100)])
    box = (*corners.min(axis=0), *corners.max(axis=0))
    for layer, kind in LAYERS.items():
        meta, table = pyogrio.read_arrow(f'/vsizip/{FOLDER}/ln_bw_shp.zip/{layer}.shp', bbox=box)
        words = [word or '' for word in table['fkt'].to_pylist()] if 'fkt' in table.column_names else [''] * table.num_rows
        yield [kind] * table.num_rows, words, table[meta['geometry_name'] or 'wkb_geometry']


def main():
    area = shapely.box(LEFT - 100, TOP - 100, RIGHT + 100, BOTTOM + 100)
    found = []
    for kinds, words, column in tables():
        shapes = shapely.from_wkb(column.to_numpy(zero_copy_only=False))
        shapes = shapely.transform(shapes, survey.from_grid)
        near = shapely.intersects(shapes, area)
        found += [(kind, word, shape) for kind, word, shape, keep in zip(kinds, words, shapes, near) if keep and shape is not None]
        print(len(found), flush=True)
    sizes = Counter()
    for kind, word, shape in found:
        sizes[f'{kind} {word}'] += shape.area / 1e6
    print({key: round(value, 2) for key, value in sizes.most_common(70)})
    with open(os.path.join(CACHE, 'land.pickle'), 'wb') as out:
        pickle.dump(found, out, protocol=5)


if __name__ == '__main__':
    main()
