"""Farm, garden, plants, stones, walls and fences."""
from relief import *
from s2 import F, Lo, chair
R0 = random.Random
# ================================================================ farm
@prop('farm', 'hay_bale_round', 34, 30, 'round hay bale', **Lo(300))
def _(m): m.tube(0, 0, 34, 30, 'straw', 0, rise=28, t=('v', 5)); [m.pb(x, 0, 1, 30, 'cream') for x in (9, 24)]
@prop('farm', 'hay_bale_wrapped', 34, 30, 'silage bale in white foil', **Lo(500))
def _(m): m.tube(0, 0, 34, 30, 'white', 0, rise=28); m.pl(6, 1, 10, 28, c='stonel'); m.pl(22, 1, 18, 28, c='stonel')
@prop('farm', 'hay_bales_square', 66, 44, 'stack of square straw bales', **Lo(180))
def _(m): [m.box(i * 22, j * 22, 21.5, 21.5, 'straw', 16, 0, ('h', 4)) or m.pb(6 + i * 22, j * 22, 1, 21, 'woodd') or m.pb(15 + i * 22, j * 22, 1, 21, 'woodd') for i in range(3) for j in range(2)]; m.box(12, 11, 21.5, 21.5, mix('straw', 'white', .12), 32, 16, ('v', 4)); m.box(34, 11, 21.5, 21.5, mix('straw', 'white', .12), 32, 16, ('v', 4))
@prop('farm', 'hay_heap', 60, 54, 'heap of hay with a fork', **Lo(90))
def _(m): m.lump(30, 27, 28, 'straw', 0, 20, ry=25, t=('noise', .2)); R = R0(1); [m.bar(x, y, x + R.uniform(-7, 7), y + R.uniform(-7, 7), .6, R.choice(('cream', '#B4913E')), 18) for _ in range(40) for x, y in [(30 + R.uniform(-15, 15), 27 + R.uniform(-13, 13))]]; m.bar(28, 28, 50, 10, 1.4, 'woodd', 26, 22); [m.bar(28, 28, 23 + i * 2, 29 + i * 2.4, .8, 'steel', 24, 20) for i in range(3)]
@prop('farm', 'manure_heap', 80, 60, 'manure heap', **F(10))
def _(m): m.tray(0, 0, 80, 60, 'concrete', 16, 'soil', 2, 4); m.lump(40, 30, 32, 'brown', 2, 20, ry=22, t=('noise', .25)); R = R0(2); [m.bar(x, y, x + R.uniform(-5, 5), y + R.uniform(-4, 4), .6, 'straw', 20) for _ in range(26) for x, y in [(40 + R.uniform(-20, 20), 30 + R.uniform(-12, 12))]]
@prop('farm', 'water_trough', 56, 24, 'steel water trough', **Lo(110))
def _(m): m.tray(0, 0, 56, 24, 'steel', 13, 'water', 9, 3); m.pl(10, 9, 24, 9, c='#7CC4DC'); m.pl(28, 14, 40, 14, c='#7CC4DC')
@prop('farm', 'feed_trough', 80, 24, 'feed trough with grain', **Lo(90))
def _(m): m.tray(0, 0, 80, 24, 'wood', 12, 'straw', 7, 3, t=('noise', .2)); [m.box(x, 0, 2, 24, 'woodd', 13) for x in (26, 52)]
@prop('farm', 'feed_rack', 60, 60, 'round feed rack with hay', **Lo(160))
def _(m): m.lump(30, 30, 22, 'straw', 0, 18, t=('noise', .2)); m.ring(30, 30, 27, 1.6, 'steel', 26, b=24); [m.bar(30 + 27 * math.cos(a), 30 + 27 * math.sin(a), 30 + 19 * math.cos(a + .2), 30 + 19 * math.sin(a + .2), 1, 'steel', 25, 8) for a in np.arange(0, 6.2, .449)]
@prop('farm', 'well', 48, 48, 'stone well with a beam and bucket', **F(12))
def _(m):
    [m.lump(24 + 18 * math.cos(a), 24 + 18 * math.sin(a), 6, ('stone', 'stonel', 'stoned')[i % 3], 10, 6, seed=i, rough=.05) for i, a in enumerate(np.arange(0, 6.2, .449))]; m.add(m.mc(24, 24, 13.5), 2, '#16303C', 0, bevel=False); m.bar(1, 24, 47, 24, 2.6, 'wood', 42); m.bar(24, 24, 30, 24, 1, 'cream', 45); m.cyl(26, 32, 4.4, 'steel', 20, 12); m.pc(26, 32, 3, 'water')
def _(m): [m.bar(35, 35, x, y, 1.4, 'steel', 76, 2) for x, y in ((14, 14), (56, 14), (14, 56), (56, 56))]; m.bar(14, 14, 56, 14, .8, 'steel', 20) or m.bar(14, 56, 56, 56, .8, 'steel', 20) or m.bar(14, 14, 14, 56, .8, 'steel', 20) or m.bar(56, 14, 56, 56, .8, 'steel', 20); m.bar(17, 35, 62, 35, 1.4, 'steeld', 82); m.box(56, 34, 13, 2, 'red', 94, 70); m.box(14, 12, 3.4, 46, 'white', 100, 64, ('h', 4)); m.dome(20, 35, 3, 'red', 80, 5)
@prop('farm', 'scarecrow', 50, 34, 'scarecrow with a straw hat', **Lo(12, 60))
def _(m): m.bar(3, 17, 47, 17, 1.4, 'woodd', 28); m.bar(8, 17, 42, 17, 4, 'blue', 28); m.bar(4, 17, 8, 17, 3, 'straw', 28); m.bar(42, 17, 46, 17, 3, 'straw', 28); m.box(18, 11, 14, 13, 'red', 32, r=3, t=('grid', 4)); m.cyl(25, 17, 10, 'straw', 40, t=('noise', .12)); m.dome(25, 17, 5.4, 'straw', 40, 7); m.ring(25, 17, 5.4, .9, 'redd', 41)
@prop('farm', 'beehives', 74, 26, 'row of beehives', **Lo(80))
def _(m): [(m.box(i * 25, 0, 23, 24, c, 22), m.box(i * 25 - .5, -1 + 1, 24, 25, mix(c, 'white', .25), 26, 23), m.pb(i * 25 + 7, 24, 9, 2, 'dark'), m.lump(i * 25 + 12, 12, 4, 'stone', 26, 4, seed=i)) for i, c in enumerate(('yel', 'bluel', 'greenl'))]
@prop('farm', 'chicken_coop', 80, 56, 'chicken coop with a ramp', **F(16))
def _(m): m.ramp(60, 22, 20, 10, 'woodl', 16, 1, t=('v', 3)); m.gable(0, 0, 62, 56, 'red', 30, 12, t=('h', 5)); m.box(-0 + 28, 26, 6, 4, 'yel', 43)
@prop('farm', 'rabbit_hutch', 54, 26, 'rabbit hutch', **Lo(40))
def _(m): m.box(2, 14, 50, 12, 'woodd', 18); m.pb(20, 16, 30, 8, 'steel'); [m.pb(x, 16, 1, 8, 'dark') for x in range(22, 50, 4)]; m.ramp(0, 0, 54, 16, 'greend', 28, 24, 'y', b=20, t=('v', 9))
@prop('farm', 'dog_house', 40, 34, 'dog house', **Lo(35))
def _(m): m.gable(0, 0, 30, 34, 'red', 14, 12, d='y', t=('h', 5)); m.cyl(36, 24, 4, 'blue', 5); m.pc(36, 24, 2.6, 'water')
@prop('farm', 'milk_churns', 34, 20, 'three milk churns', **Lo(60))
def _(m): [(m.cyl(6.5 + i * 10.5, 10, 6, 'steel', 18), m.cyl(6.5 + i * 10.5, 10, 3.6, 'stonel', 23), m.bar(6.5 + i * 10.5 - 5, 10, 6.5 + i * 10.5 + 5, 10, .7, 'steeld', 19)) for i in range(3)]
@prop('farm', 'corn_crib', 90, 36, 'corn crib full of cobs', **F(12))
def _(m): m.tray(0, 0, 90, 36, 'wood', 30, 'yel', 24, 3, t=('noise', .2)); [m.box(x, 0, 2, 36, 'woodd', 32) for x in range(14, 88, 15)]; R = R0(4); [m.bar(x, y, x + 5, y + R.uniform(-2, 2), 1.5, 'yel', 26) for _ in range(40) for x, y in [(R.uniform(6, 78), R.uniform(6, 30))]]
def field(name, text, f, w=80, h=80):
    @prop('farm', 'field_' + name, w, h, text, kind='flat', outline=False)
    def _(m): m.box(0, 0, w, h, 'soil', 1, t=('ribh', 10), bevel=False); f(m)
def rows(c, r, step=9, z=4, var=None):
    def f(m):
        R = R0(5)
        for j in range(8):
            for i in range(int(m.w / step)): m.dome(step / 2 + i * step + R.uniform(-.6, .6), 5 + j * 10, r * R.uniform(.85, 1.05), var if var and R.random() < .3 else c, 1, z)
    return f
def cab_(m): rows('#6E9C6A', 4.4, 10)(m); R = R0(5); [m.pc(5 + i * 10, 5 + j * 10, 1.8, '#B9D0A4') for i in range(8) for j in range(8)]
field('cabbage', 'cabbage field', cab_); field('lettuce', 'lettuce field', rows('greenl', 3.6, 8, 4, 'leafl')); field('potato', 'potato field', rows('leafd', 4.6, 8, 6, 'leaf'))
def wheat(m): m.box(0, 0, 80, 80, 'gold', 14, bevel=False, t=('ribh', 4)); R = R0(6); [m.pb(R.uniform(0, 79), R.uniform(0, 78), 1, 2, R.choice(('#F0D27A', '#B8882C', '#F7E3A0'))) for _ in range(500)]
field('wheat', 'ripe wheat field', wheat)
def corn(m): R = R0(7); [([m.bar(x, y, x + 5.4 * math.cos(q), y + 5.4 * math.sin(q), 1.1, ('leaf', 'leafl')[k % 2], 20, 12) for o in (R.uniform(0, 1.2),) for k, q in enumerate(np.arange(o, o + 6.2, 1.2566))], m.dome(x, y, 1.6, 'yel', 21, 2)) for j in range(8) for x, y in [(5 + i * 10 + (j % 2) * 5 - (75 if (j % 2 and i == 7) else 0) * 0, 5 + j * 10) for i in range(8)]]
field('corn', 'maize field', corn)
def sunf(m): R = R0(8); [(m.cyl(x, y, 4, 'yel', 20), m.cyl(x, y, 2.2, 'brown', 21)) for j in range(8) for x, y in [(5 + i * 10 + R.uniform(-1, 1), 5 + j * 10) for i in range(8)]]
field('sunflower', 'sunflower field', sunf)
def lav(m): [m.dome(3 + i * 5, 5 + j * 10, 3.6, ('purple', '#9A7CC4')[(i * 7 + j) % 3 == 0], 1, 6) for j in range(8) for i in range(16)]
field('lavender', 'lavender field', lav)
def vine(m): [m.bar(0, 10 + j * 20, 80, 10 + j * 20, 1, 'woodd', 18) for j in range(4)]; R = R0(9); [m.dome(2 + i * 4, 10 + j * 20 + R.uniform(-2, 2), R.uniform(3, 4.6), R.choice(('leaf', 'leafl', 'leafd')), 12, 7) for j in range(4) for i in range(20)]; [m.pc(R.uniform(2, 78), 10 + j * 20 + R.uniform(-4, 4), 1.2, 'purple') for j in range(4) for _ in range(10)]
field('vineyard', 'vineyard rows', vine)
field('ploughed', 'ploughed field', lambda m: None); field('strawberry', 'strawberry field', lambda m: (rows('leaf', 3.8, 8, 4, 'leafl')(m), [m.pc(R0(i).uniform(2, 78), 5 + (i % 8) * 10 + R0(i + 90).uniform(-4, 4), 1.2, 'red') for i in range(60)]))
# ================================================================ garden
@prop('garden', 'shed_brown', 76, 60, 'garden shed', **F(18))
def _(m): m.gable(0, 0, 76, 60, 'brown', 38, 14, t=('tile', 6)); m.pb(0, 29, 76, 2, 'woodl')
@prop('garden', 'shed_felt', 60, 50, 'small garden shed with a felt roof', **F(18))
def _(m): m.box(2, 2, 56, 46, 'blue', 34); m.ramp(0, 0, 60, 50, 'grey', 42, 36, 'y', b=34, t=('v', 15))
@prop('garden', 'greenhouse', 100, 64, 'greenhouse with tomato plants', **F(16))
def _(m):
    m.gable(0, 0, 100, 64, 'glass', 34, 16, t=('grid', 10)); R = R0(1); q = np.zeros(m.z.shape, bool)
    for x in range(8, 96, 7):
        for y in (12, 52): r = R.uniform(3, 4.6); k = m.mc(x + R.uniform(-1, 1), y + R.uniform(-3, 3), r); m.paint(k, mix('leaf', 'glass', .35)); R.random() < .5 and m.pc(x, y + R.uniform(-3, 3), 1.2, mix('red', 'glass', .2))
    m.pb(0, 31, 100, 2, 'white'); [m.pb(x, 0, 1, 64, 'white') for x in range(0, 100, 20)]; m.box(62, 34, 14, 12, 'glass', 50); m.pl(64, 44, 73, 36, c='white', t=2)
@prop('garden', 'polytunnel', 160, 60, 'polytunnel', **F(14))
def _(m): m.tube(0, 0, 160, 60, '#D3E2E0', 0, rise=40); [m.pb(x, 0, 2, 60, 'steel') for x in range(0, 160, 26)]; m.pb(158, 0, 2, 60, 'steel'); m.pl(4, 18, 154, 18, c='white', t=2)
@prop('garden', 'grill_kettle', 24, 24, 'kettle grill with sausages', **Lo(20))
def _(m): [m.bar(12, 12, 12 + 11 * math.cos(a), 12 + 11 * math.sin(a), 1, 'steeld', 8, 0) for a in (.5, 2.6, 4.7)]; m.cyl(12, 12, 9.5, 'black', 17); m.add(m.mc(12, 12, 8), 17.4, '#4A2A20', 0, ('v', 2), bevel=False); [m.bar(7 + dx, 9 + dy, 12 + dx, 9 + dy, 1.4, '#B4522E', 19) for dx, dy in ((0, 0), (5, 3), (0, 6))]
@prop('garden', 'grill_gas', 44, 24, 'gas grill with side shelves', **Lo(60))
def _(m): m.box(0, 5, 44, 14, 'woodl', 17, 15); m.box(10, 1, 24, 22, 'steeld', 18); m.box(12, 9, 20, 12, 'black', 19, t=('v', 3)); m.tube(10, 1, 24, 9, 'redd', 20, rise=6); m.bar(15, 11, 29, 11, .8, 'steel', 26); [m.pc(15 + i * 7, 22, 1.2, 'stonel') for i in range(3)]
@prop('garden', 'pizza_oven', 44, 44, 'stone pizza oven', **F(14))
def _(m): m.box(0, 0, 44, 44, 'stone', 18, t=('brick', 8)); m.dome(22, 19, 18, 'brick', 18, 16, t=('brick', 6)); m.cyl(22, 9, 4, 'brick', 46); m.pc(22, 9, 2.6, 'black'); m.box(14, 36, 16, 8, 'stoned', 20); m.pb(16, 36, 12, 3, 'orange')
def bed(name, text, cols, w=80, h=30):
    @prop('garden', 'bed_' + name, w, h, text, **F(5))
    def _(m): m.tray(0, 0, w, h, 'wood', 9, 'soil', 6, 3); cols(m, w, h)
def b_let(m, w, h): [(m.dome(8 + i * 9, y, 4, c, 6, 4), m.pc(8 + i * 9, y, 1.6, 'cream' if c != 'purple' else '#A27CB8')) for i in range(8) for y, c in ((9, 'leafl'), (20, 'purple' if i % 2 else 'leafl'))]
def b_car(m, w, h): R = R0(2); [[m.bar(x, y, x + 3.4 * math.cos(a), y + 3.4 * math.sin(a), .7, 'leafl', 12, 8) for a in np.arange(R.random(), 6.3, 1.05)] or m.pc(x, y, 1.1, 'orange') for x in range(8, 76, 8) for y in (9, 21)]
def b_tom(m, w, h): R = R0(3); [(m.dome(x + R.uniform(-1, 1), y, R.uniform(4, 5.6), 'leaf', 12, 8), [m.dome(x + R.uniform(-4, 4), y + R.uniform(-4, 4), 1.6, 'red', 20, 1.5) for _ in range(3)]) for x in range(9, 76, 10) for y in (9, 21)]
def b_her(m, w, h): R = R0(4); [m.dome(R.uniform(7, 73), R.uniform(7, 23), R.uniform(2, 4), R.choice(('leaf', 'leafl', 'leafd', '#8BA58A', 'purple')), 7, 5) for _ in range(60)]
bed('salad', 'raised bed with lettuce', b_let); bed('carrots', 'raised bed with carrots', b_car); bed('tomatoes', 'raised bed with tomatoes', b_tom); bed('herbs', 'raised herb bed', b_her)
@prop('garden', 'compost', 34, 34, 'slatted compost bin', **Lo(200))
def _(m): m.tray(0, 0, 34, 34, 'wood', 22, 'soil', 14, 3); m.lump(17, 17, 13, 'brown', 14, 6, t=('noise', .25)); R = R0(5); [m.dome(R.uniform(7, 27), R.uniform(7, 27), R.uniform(1.5, 3), R.choice(('leaf', 'orange', 'leafl', 'redd', 'cream')), 18, 2) for _ in range(14)]
@prop('garden', 'rain_barrel', 24, 24, 'rain barrel', **Lo(220))
def _(m): m.cyl(12, 12, 12, 'greend', 26); m.add(m.mc(12, 12, 9.4), 26.4, 'water', 0, bevel=False); m.pl(7, 9, 13, 9, c='#A9DCEA'); m.ring(12, 12, 10.6, 1, 'green', 26)
@prop('garden', 'watering_can', 24, 12, 'watering can', **Lo(4))
def _(m): m.cyl(8, 6, 5.6, 'greenl', 10); m.pc(8, 6, 3.4, 'greend'); m.bar(12, 6, 21, 6, 1, 'greenl', 5, 12); m.cyl(21.5, 6, 2.3, 'greenl', 13); m.bar(3, 6, 12, 6, .9, 'green', 14)
@prop('garden', 'garden_hose', 36, 36, 'coiled garden hose', kind='flat')
def _(m): [m.ring(17, 17, r, 1.3, 'greenl' if r % 2 else 'green', 2) for r in (6, 9, 12, 15)]; m.bar(31, 20, 35, 32, 1.3, 'greenl', 2); m.bar(35, 32, 35, 35, 1.6, 'yel', 3)
@prop('garden', 'lawn_mower', 48, 26, 'red lawn mower', **Lo(30))
def _(m): m.bar(2, 3, 26, 5, 1, 'steel', 30, 8); m.bar(2, 21, 26, 19, 1, 'steel', 30, 8); m.bar(2, 3, 2, 21, 1.2, 'black', 30); [m.box(x, y, 8, 4, 'black', 8) for x in (23, 39) for y in (0, 20)]; m.box(22, 2, 25, 20, 'red', 10, r=4); m.cyl(35, 12, 6, 'dark', 16); m.dome(35, 12, 3, 'steel', 16, 3); m.box(10, 5, 13, 14, 'green', 12, r=2)
@prop('garden', 'garden_set', 70, 56, 'garden table with six chairs', **Lo(70))
def _(m): [(chair(m, x, 1, 't', 'greenl'), chair(m, x, 45, 'b', 'greenl')) for x in (12, 30, 48)]; m.box(4, 14, 62, 28, 'woodl', 15, 13, ('plankh', 5.6)); m.cyl(35, 28, 4.4, 'white', 18); [m.dome(35 + dx, 28 + dy, 1.7, c, 18, 2) for dx, dy, c in ((-1.5, -1, 'red'), (1.5, -1, 'yel'), (0, 1.6, 'greenl'))]; [m.cyl(x, y, 1.6, 'glass', 20) for x, y in ((14, 20), (52, 36), (54, 19), (18, 36))]
@prop('garden', 'hammock', 110, 46, 'hammock in a wooden frame', **F(14))
def _(m): m.bar(2, 23, 108, 23, 1.8, 'wood', 4); m.bar(22, 4, 22, 42, 1.8, 'wood', 3); m.bar(88, 4, 88, 42, 1.8, 'wood', 3); m.bar(2, 23, 4, 23, 2, 'wood', 26); m.bar(106, 23, 108, 23, 2, 'wood', 26); [m.bar(4, 23, 24, y, .5, 'cream', 26, 18) or m.bar(106, 23, 86, y, .5, 'cream', 26, 18) for y in (12, 18, 23, 28, 34)]; q = ((m.xx - 55) / 33) ** 2; k = (np.abs(m.yy - 23) < 13 - q * 3) & (np.abs(m.xx - 55) < 32); m.add(k, 8 + q * 9 + ((m.yy - 23) / 13) ** 2 * 5, 'red', 6, ('stripe', 7, 'cream'), slope=.5)
@prop('garden', 'pergola', 90, 74, 'pergola with climbing plants', **F(22))
def _(m): [m.box(x, y, 5, 5, 'woodd', 46) for x in (4, 81) for y in (5, 64)]; m.box(0, 5, 90, 5, 'wood', 50, 45); m.box(0, 64, 90, 5, 'wood', 50, 45); [m.box(x, 0, 4, 74, 'woodl', 54, 50) for x in range(3, 88, 11)]; R = R0(7); [m.dome(R.uniform(3, 52), R.uniform(3, 71), R.uniform(3, 5), R.choice(('leaf', 'leafl', 'leafd', 'leaf', 'purple')), 54, 4, b=50) for _ in range(56)]
@prop('garden', 'pavilion', 100, 100, 'octagonal garden pavilion', **F(24))
def _(m):
    q = np.arctan2(m.yy - 50, m.xx - 50) + math.pi / 8; k = np.floor(q / .7854); a = q - (k + .5) * .7854; d = np.hypot(m.xx - 50, m.yy - 50) * np.cos(a) / math.cos(math.pi / 8); m.add(d <= 49, 76 - d * .5, 'green', 48, bevel=False); m.paint((d <= 49) & (np.abs(np.abs(a) - .3927) * np.maximum(d, 8) < .8), 'greend'); m.paint((d <= 49) & (np.floor(d) % 8 == 0), 'greend'); m.dome(50, 50, 5, 'gold', 74, 8)
@prop('garden', 'pond', 110, 80, 'garden pond with water lilies and stones', **F(4))
def _(m):
    R = R0(8); th = np.arctan2(m.yy - 40, (m.xx - 55) * .72); d = np.hypot((m.xx - 55) / 48, (m.yy - 40) / 33) / (1 + .07 * np.sin(3 * th + 1)); m.add(d < 1, 1, 'water', 0, bevel=False); m.add(d < .66, 1.2, '#2F7E9F', 0, bevel=False)
    for i in range(26): a = i * .2417; e = 1 + .07 * math.sin(3 * a + 1); m.lump(55 + 48 * e * math.cos(a), 40 + 33 * e * math.sin(a), R.uniform(5, 7), R.choice(('stone', 'stonel', 'stoned')), 0, 6, seed=i)
    for x, y, r in ((36, 34, 6), (46, 44, 5), (70, 30, 5.6), (76, 46, 6), (42, 26, 4)): m.cyl(x, y, r, 'greenl', 2.4); m.pp([(x, y), (x + r + 1, y - 2), (x + r + 1, y + 2)], '#2F7E9F')
    m.dome(38, 33, 2.6, 'pink', 2, 4); m.dome(75, 45, 2.6, 'white', 2, 4); m.bar(56, 52, 61, 50, 1.4, 'orange', 1.4); m.bar(60, 38, 56, 35, 1.4, 'orange', 1.4)
@prop('garden', 'bird_bath', 24, 24, 'bird bath', **Lo(60))
def _(m): m.cyl(12, 12, 11.5, 'stonel', 18); m.add(m.mc(12, 12, 8.6), 18.3, '#7CC4DC', 0, bevel=False); m.ring(12, 12, 4, .6, '#B9E2EE', 18)
@prop('garden', 'sundial', 26, 26, 'sundial', **Lo(90))
def _(m): m.cyl(13, 13, 12, 'stoned', 10); m.cyl(13, 13, 9.5, 'stonel', 16); [m.pc(13 + 7.6 * math.cos(a), 13 + 7.6 * math.sin(a), .8, 'black') for a in np.arange(0, 6.2, .524)]; m.poly([(13, 14), (13, 12), (13 + 0, 6), (14, 6), (14, 14)], 'gold', 24)
@prop('garden', 'clothes_dryer', 66, 66, 'rotary clothes dryer with laundry', **Lo(18, 60))
def _(m):
    [m.bar(*p, .5, 'stonel', 36) for r in (30, 22, 14) for p in ((33, 33 - r, 33 + r, 33), (33 + r, 33, 33, 33 + r), (33, 33 + r, 33 - r, 33), (33 - r, 33, 33, 33 - r))]; [m.bar(33, 33, 33 + 31 * math.cos(a), 33 + 31 * math.sin(a), 1.1, 'steel', 38) for a in (0, 1.571, 3.142, 4.712)]
    for (x0, y0, x1, y1), c in (((38, 8, 46, 16), 'white'), ((50, 20, 58, 28), 'bluel'), ((56, 40, 48, 48), 'red'), ((24, 54, 16, 46), 'yel'), ((8, 28, 18, 18), 'white'), ((42, 46, 34, 54), 'pink')): m.bar(x0, y0, x1, y1, 1.9, c, 36, b=14)
    m.dome(33, 33, 3, 'steel', 38, 3)
@prop('garden', 'clothes_line', 130, 24, 'clothes line with laundry', **F(14))
def _(m): m.bar(4, 2, 4, 22, 1.4, 'steel', 38); m.bar(126, 2, 126, 22, 1.4, 'steel', 38); [m.bar(4, y, 126, y, .5, 'stonel', 37) for y in (4, 12, 20)]; [m.bar(x, y, x + w, y, 1.8, c, 36, b=10) for x, y, w, c in ((12, 4, 20, 'white'), (38, 4, 14, 'red'), (62, 4, 24, 'bluel'), (92, 4, 20, 'white'), (16, 12, 12, 'yel'), (34, 12, 26, 'white'), (70, 12, 14, 'pink'), (22, 20, 28, 'greenl'), (62, 20, 12, 'white'), (84, 20, 30, 'purple'))]
@prop('garden', 'firewood_stack', 74, 26, 'stack of firewood with a cover', **Lo(500))
def _(m): [m.tube(i * 6.7, 1, 6.6, 24, R0(i).choice(('wood', 'woodl', '#B98350')), 16, d='y', rise=6) for i in range(11)]; m.ramp(0, 0, 50, 26, 'grey', 27, 24, 'y', b=22, t=('v', 10))
@prop('garden', 'chopping_block', 30, 26, 'chopping block with an axe', **Lo(70))
def _(m): m.cyl(12, 13, 10, 'brown', 14); m.cyl(12, 13, 8.6, 'woodl', 14.4); m.ring(12, 13, 5, .5, 'wood', 14.4); m.bar(11, 13, 28, 5, 1.3, 'red', 20, 17); m.poly([(8, 9), (13, 9), (13, 17), (7, 19)], 'steel', 22, 15)
def _(m): m.cyl(7, 7, 6, 'blue', 8); m.dome(7, 9.6, 3.6, 'white', 9, 3); m.cone(7, 6, 4.6, 'red', 12, 12)
@prop('garden', 'terracotta_pots', 48, 20, 'three terracotta pots with flowers', **Lo(24))
def _(m): [(m.cyl(8 + i * 16, 10, 7.4, 'orange', 11), m.pc(8 + i * 16, 10, 5.6, 'soil'), [m.dome(8 + i * 16 + 3.4 * math.cos(a), 10 + 3.4 * math.sin(a), 2.6, 'leaf' if k % 2 else c, 13, 3) for k, a in enumerate(np.arange(0, 6.2, 1.047))], m.dome(8 + i * 16, 10, 2.6, c, 15, 3)) for i, c in enumerate(('red', 'yel', 'purple'))]
# ================================================================ bushes, flowers, small plants
def bush(name, r, cols, text, dots=None, seed=1, n=None): prop('bushes', 'bush_' + name, 2 * r + 2, 2 * r + 2, text, **Lo(8, 60))(lambda m: m.crown(r + 1, r + 1, r, cols, 2, r * .8, n or int(r * 3) + 14, seed=seed, dots=dots, b=0))
bush('green', 18, G, 'round bush'); bush('dark', 21, ('#1F4A2D', '#2D5F3A', '#41794A'), 'dark bush', seed=2); bush('light', 16, ('#4B8636', '#66A446', '#97C864'), 'light bush', seed=3); bush('small', 11, G, 'small bush', seed=4); bush('large', 27, ('#2B5F33', '#3E7B3D', '#5F9C50'), 'large bush', seed=5)
bush('red_berries', 18, G, 'bush with red berries', 'red', 6); bush('roses_red', 17, ('#23512B', '#336B33', '#4C8842'), 'red rose bush', '#E0455A', 7); bush('roses_white', 17, ('#23512B', '#336B33', '#4C8842'), 'white rose bush', '#F6F1E6', 8); bush('hydrangea_blue', 18, ('leafd', '#7F98DC', '#A9BCEE'), 'blue hydrangea', None, 9); bush('hydrangea_pink', 18, ('leafd', '#D98AA8', '#F0B8CC'), 'pink hydrangea', None, 10)
bush('lavender', 14, ('#5B4A8A', '#7C66B0', '#A491D2'), 'lavender bush', None, 11); bush('oleander', 22, G, 'oleander in blossom', '#EFA2BC', 12); bush('rhododendron', 24, ('#23512B', '#A8487E', '#D279A8'), 'rhododendron in blossom', None, 13); bush('forsythia', 20, ('#8E7A20', '#E0C02E', '#F6E06A'), 'yellow forsythia', None, 14); bush('autumn', 19, ('#8A3A1E', '#C4602A', '#E3913E'), 'bush in autumn', None, 15); bush('snowy', 19, ('#8FA3AE', '#D3DEE4', '#F6F9FA'), 'bush under snow', None, 16); bush('dry', 17, ('#7A6A42', '#A08C5A', '#C2AE7A'), 'dry bush', None, 17)
def hedge(m, *boxes):
    R = R0(3)
    for x, y, w, h in boxes: m.box(x, y, w, h, 'leafd', 20, bevel=False)
    for x, y, w, h in boxes:
        for i in range(int(w * h / 13)): m.dome(R.uniform(x + 2.4, x + w - 2.4), R.uniform(y + 2.4, y + h - 2.4), R.uniform(2, 3.2), R.choice(('leaf', 'leaf', 'leafl', '#38703A')), 19, 3)
prop('bushes', 'hedge_long', 80, 20, 'trimmed hedge', **F(8))(lambda m: hedge(m, (0, 0, 80, 20))); prop('bushes', 'hedge_long_v', 20, 80, 'trimmed hedge, upright', **F(8))(lambda m: hedge(m, (0, 0, 20, 80))); prop('bushes', 'hedge_cube', 40, 40, 'square hedge', **F(8))(lambda m: hedge(m, (0, 0, 40, 40)))
@prop('bushes', 'topiary_ball', 28, 28, 'clipped ball', **Lo(40))
def _(m): m.dome(14, 14, 13.4, 'leaf', 0, 22, t=('noise', .12))
@prop('bushes', 'topiary_cone', 30, 30, 'clipped cone', **Lo(50))
def _(m): m.cone(15, 15, 14.4, 'leaf', 0, 40, t=('noise', .12))
@prop('bushes', 'topiary_spiral', 34, 34, 'clipped spiral', **Lo(60))
def _(m): m.cone(17, 17, 16, 'leafd', 0, 30); [m.dome(17 + r * math.cos(a), 17 + r * math.sin(a), 3.4, 'leafl', 34 * (1 - r / 16), 4) for a, r in [(i * .3, 14.5 * (1 - i / 58)) for i in range(56)]]
@prop('bushes', 'cactus_round', 26, 26, 'barrel cactus', **Lo(40))
def _(m): m.dome(13, 13, 12.4, 'green', 0, 14); q = np.arctan2(m.yy - 13, m.xx - 13); m.paint(m.mc(13, 13, 12) & (np.floor(q / .2618) % 2 == 0), 'greend'); [m.pc(13 + 8 * math.cos(a), 13 + 8 * math.sin(a), .7, 'cream') for a in np.arange(0, 6.2, .524)]; m.dome(13, 13, 2.6, 'pink', 13, 3)
def _(m): m.bar(6, 15, 34, 15, 3.6, 'green', 40, 44); m.dome(5, 15, 5, 'green', 48, 5); m.dome(35, 15, 5, 'green', 54, 5); m.dome(20, 15, 7.6, 'greenl', 70, 8); q = np.arctan2(m.yy - 15, m.xx - 20); m.paint(m.mc(20, 15, 7.4) & (np.floor(q / .393) % 2 == 0), 'green')
@prop('bushes', 'agave', 44, 44, 'agave', **Lo(30))
def _(m):
    for lay, (L_, z) in enumerate(((20, 6), (15, 14), (9, 20))):
        for i in range(9 - lay): a = i * 6.283 / (9 - lay) + lay * .4; x, y = 22 + L_ * math.cos(a), 22 + L_ * math.sin(a); w = L_ * .2; [m.poly([(22, 22), (22 + L_ * .5 * math.cos(a) - sg * w * math.sin(a), 22 + L_ * .5 * math.sin(a) + sg * w * math.cos(a)), (x, y)], c, z + 3, z, bevel=False) for sg, c in ((1, '#6C9A84'), (-1, '#94BCA6'))]
@prop('bushes', 'fern', 46, 46, 'fern', **Lo(5))
def _(m):
    for i in range(12):
        a = i * .5236 + .1; [m.bar(22.5 + d * math.cos(a), 22.5 + d * math.sin(a), 22.5 + (d + 3) * math.cos(a) - sg * w * math.sin(a), 22.5 + (d + 3) * math.sin(a) + sg * w * math.cos(a), .9, ('leaf', 'leafl')[i % 2], 12 - d * .3) for d in range(4, 20, 3) for sg in (-1, 1) for w in [4.6 * math.sin(math.pi * (d + 3) / 26)]]; m.bar(23, 23, 23 + 21 * math.cos(a), 23 + 21 * math.sin(a), .7, 'leafd', 13, 6)
def _(m): R = R0(4); [(m.bar(x, y, x + R.uniform(-6, 6), y + R.uniform(-6, 6), .8, R.choice(('leaf', 'leafl', '#A3B05A')), 8, 24), R.random() < .4 and m.bar(x, y, x + 3, y - 2, 1.4, 'brown', 26)) for _ in range(60) for x, y in [(R.uniform(8, 42), R.uniform(8, 26))]]
@prop('bushes', 'grass_tuft', 26, 26, 'grass tuft', kind='flat', shadow=False)
def _(m): R = R0(5); [m.bar(13, 13, 13 + R.uniform(7, 12) * math.cos(a), 13 + R.uniform(7, 12) * math.sin(a), .8, R.choice(('leaf', 'leafl', '#8FB85C')), 8, 2) for a in np.arange(0, 6.28, .26)]
@prop('bushes', 'grass_dry', 28, 28, 'dry grass tuft', kind='flat', shadow=False)
def _(m): R = R0(6); [m.bar(14, 14, 14 + R.uniform(7, 13) * math.cos(a), 14 + R.uniform(7, 13) * math.sin(a), .8, R.choice(('straw', 'cream', '#B4913E')), 8, 2) for a in np.arange(0, 6.28, .26)]
def patch(name, text, cols, w=44, h=36, n=70, base=('leaf', 'leafd', 'leafl'), big=1.7):
    @prop('bushes', 'patch_' + name, w, h, text, kind='flat', shadow=False)
    def _(m):
        R = R0(zlib.crc32(name.encode()))
        def P(): a, d = R.uniform(0, 6.28), math.sqrt(R.random()); return w / 2 + (w / 2 - 4) * d * math.cos(a), h / 2 + (h / 2 - 4) * d * math.sin(a)
        for _ in range(int(w * h / 16)): x, y = P(); m.dome(x, y, R.uniform(2, 3), R.choice(base), 1, 2)
        for _ in range(n if cols else 0): x, y = P(); c = R.choice(cols); m.cyl(x, y, big, c, 5, 3); m.pc(x, y, .6, 'yel' if c != 'yel' else 'orange')
patch('poppies', 'poppies', ('red', '#D8483C'), n=28, big=2.2); patch('daisies', 'daisies', ('white',), n=44); patch('dandelions', 'dandelions', ('yel',), n=32); patch('cornflowers', 'cornflowers', ('#5B7FD6', '#7B9AE6'), n=38); patch('tulips', 'mixed tulips', ('red', 'yel', 'pink', 'white', 'purple'), 60, 40, 60, big=2.2); patch('clover', 'clover patch', None, base=('#3C7A40', '#56954C', '#2F6636'))
def fbed(name, text, w, h, cols, ring=False):
    @prop('bushes', 'flowerbed_' + name, w, h, text, kind='flat')
    def _(m):
        R = R0(zlib.crc32(name.encode())); ok = lambda x, y: (math.hypot(x - w / 2, y - h / 2) < w / 2 - 8) if ring else (7 < x < w - 7 and 7 < y < h - 7)
        if ring: m.cyl(w / 2, h / 2, w / 2, 'soil', 2); [m.lump(w / 2 + (w / 2 - 3.4) * math.cos(a), w / 2 + (w / 2 - 3.4) * math.sin(a), 4, R.choice(('stone', 'stonel', 'stoned')), 2, 4, rough=.04) for a in np.arange(0, 6.28, 7 / w * 2)]
        else: m.tray(0, 0, w, h, 'stonel', 6, 'soil', 2, 4)
        for _ in range(int(w * h / 16)):
            x, y = R.uniform(0, w), R.uniform(0, h)
            if ok(x, y): m.dome(x, y, R.uniform(2, 3), R.choice(('leaf', 'leafd', 'leafl')), 3, 3)
        for _ in range(int(w * h / 150)):
            cx, cy, c = R.uniform(0, w), R.uniform(0, h), R.choice(cols)
            for _ in range(8):
                x, y = R.gauss(cx, 4), R.gauss(cy, 4)
                if ok(x, y): m.cyl(x, y, 1.9, c, 8, 5); m.pc(x, y, .6, 'yel' if c != 'yel' else 'orange')
fbed('round', 'round flower bed', 84, 84, ('red', 'yel', 'white', 'pink'), True); fbed('round_blue', 'round flower bed in blue and white', 70, 70, ('#6F8BDC', 'white', 'purple'), True); fbed('long', 'long flower bed', 100, 32, ('purple', 'yel', 'white')); fbed('long_red', 'long bed with red and yellow flowers', 100, 32, ('red', 'yel', 'orange')); fbed('square', 'square rose bed', 60, 60, ('#D8344A', '#F0A0B4', 'white'))
# ================================================================ stones and wood
def rock(name, w, h, c, text, z=16, mass=900, seed=1, moss=False, n=9):
    @prop('nature', 'rock_' + name, w, h, text, **(Lo(mass) if mass else F(8)))
    def _(m):
        m.lump(w / 2, h / 2, w / 2 - 1, c, 0, z, n, .08, ry=h / 2 - 1, t=('noise', .1), seed=seed); m.lump(w * .43, h * .42, w * .28, mix(c, 'white', .12), z * .5, z * .66, 5, .12, ry=h * .26, seed=seed + 3)
        if moss: R = R0(seed); [m.dome(w * .4 + R.uniform(-w * .18, w * .18), h * .42 + R.uniform(-h * .16, h * .16), R.uniform(2, 3.6), R.choice(('#5E8040', '#7A9C50')), z * .92, 2) for _ in range(16)]
rock('large', 70, 58, 'stone', 'large grey rock', 30, 0, 1); rock('grey', 40, 34, 'stone', 'grey rock', 16, 900, 2); rock('small', 22, 18, 'stonel', 'small stone', 8, 60, 3); rock('dark', 46, 38, 'stoned', 'dark rock', 20, 1200, 4); rock('mossy', 50, 42, 'stone', 'mossy rock', 20, 1300, 5, True); rock('sand', 48, 38, 'sand', 'sandstone', 16, 1000, 6); rock('red', 54, 44, 'rust', 'red desert rock', 22, 1400, 7); rock('snowy', 46, 38, '#DCE5EA', 'snow-covered rock', 18, 1000, 8)
@prop('nature', 'rocks_group', 74, 60, 'group of rocks', **F(8))
def _(m): [m.lump(x, y, r, c, 0, r * .8, seed=i, t=('noise', .1)) for i, (x, y, r, c) in enumerate(((26, 24, 20, 'stone'), (54, 20, 13, 'stonel'), (48, 42, 15, 'stoned'), (20, 48, 9, 'stonel'), (68, 46, 5, 'stone')))]
@prop('nature', 'stump', 36, 36, 'tree stump with roots', **F(4))
def _(m): [m.bar(18, 18, 18 + 16 * math.cos(a), 18 + 16 * math.sin(a), 3, 'brown', 6, 0) for a in (.3, 1.5, 2.6, 3.9, 5.2)]; m.cyl(18, 18, 12, 'brown', 14); m.cyl(18, 18, 10, 'woodl', 14.5); [m.ring(18, 18, r, .5, 'wood', 14.4) for r in (3, 5.4, 7.8)]
def log(m, y, L, r, c='brown', x=0, z=0): m.tube(x, y, L, 2 * r, c, z, rise=2 * r, t=('noise', .16)); m.box(x + L - 2, y + 1, 2, 2 * r - 2, 'woodl', z + 2 * r)
@prop('nature', 'log', 100, 20, 'felled tree trunk', **Lo(340))
def _(m): log(m, 1, 98, 9); m.bar(60, 4, 68, 0, 2, 'brown', 14)
@prop('nature', 'log_birch', 90, 16, 'birch trunk', **Lo(240))
def _(m): m.tube(0, 1, 90, 14, 'white', 0, rise=14); R = R0(3); [m.pb(R.uniform(3, 84), R.uniform(3, 12), R.uniform(2, 6), 1, 'dark') for _ in range(24)]; m.box(88, 2, 2, 12, 'woodl', 14)
@prop('nature', 'log_pile', 120, 66, 'pile of felled trunks', **Lo(3200))
def _(m): [log(m, i * 16, 112 + i % 2 * 5, 8, ('brown', '#7D5A3C')[i % 2]) for i in range(4)]; [log(m, 8 + i * 16, 110, 8, ('#7D5A3C', 'brown')[i % 2], 4, 13) for i in range(3)]; [m.box(x, -1, 4, 3, 'woodd', 30) or m.box(x, 63, 4, 3, 'woodd', 30) for x in (20, 90)]
@prop('nature', 'tree_fallen', 170, 90, 'fallen tree with its crown', **F(10))
def _(m): m.bar(6, 46, 110, 44, 6, 'brown', 8); [m.bar(8, 46, 2 + 6 * math.cos(a), 46 + 20 * math.sin(a), 2, 'brown', 9) for a in np.arange(-1.5, 1.6, .5)]; m.lump(8, 46, 10, 'soil', 0, 14, ry=17); m.crown(128, 45, 38, ('leafd', 'leaf', 'leafl'), 6, 20, 90, seed=3, b=0)
@prop('nature', 'branches', 50, 40, 'pile of branches', **Lo(30))
def _(m): R = R0(6); [m.bar(x, y, x + 20 * math.cos(a), y + 15 * math.sin(a), R.uniform(.8, 1.8), R.choice(('brown', 'woodd', '#8A6848')), 3 + i * .5) for i in range(22) for a in [R.uniform(0, 6.28)] for x, y in [(25 + R.uniform(-5, 5), 20 + R.uniform(-4, 4))]]
def heap(name, c, text, w=80, h=66, n=.12):
    @prop('nature', 'heap_' + name, w, h, text, **F(8))
    def _(m): m.lump(w / 2, h / 2, w / 2 - 2, c, 0, 26, 7, .1, ry=h / 2 - 2, t=('noise', n)); R = R0(7); [m.lump(w / 2 + R.uniform(-w * .22, w * .22), h / 2 + R.uniform(-h * .2, h * .2), R.uniform(2, 3.6), mix(c, 'white', R.uniform(-.0, .2)), 12, 8, seed=i) for i in range(16)]
heap('soil', 'soil', 'heap of soil', n=.18); heap('sand', 'sand', 'heap of sand', n=.05); heap('gravel', 'stone', 'heap of gravel', n=.3); heap('snow', '#E4ECF0', 'heap of snow', n=.04); heap('leaves', '#B9702C', 'heap of autumn leaves', 60, 50, .3)
@prop('nature', 'pebbles', 44, 34, 'scattered pebbles', kind='flat')
def _(m): R = R0(8); [m.dome(R.uniform(4, 40), R.uniform(4, 30), R.uniform(1.4, 3.2), R.choice(('stone', 'stonel', 'stoned', 'sand')), 0, 2) for _ in range(34)]
# ================================================================ walls and fences: 4 m pieces, edge to edge
def seg(name, text, d, f, w=80, **k):
    for v in (0, 1):
        def g(m, v=v):
            if not v: f(m, lambda x, y, a, b, *q, **kk: m.box(x, y, a, b, *q, **kk), lambda x0, y0, x1, y1, *q, **kk: m.bar(x0, y0, x1, y1, *q, **kk), 0)
            else: f(m, lambda x, y, a, b, *q, **kk: m.box(y, x, b, a, *q, **kk), lambda x0, y0, x1, y1, *q, **kk: m.bar(y0, x0, y1, x1, *q, **kk), 1)
        prop('fences', name + ('_v' if v else ''), *((w, d) if not v else (d, w)), text + (', upright' if v else ''), **{**F(8), **k})(g)
O = dict(outline=True)
seg('fence_picket', 'white picket fence', 8, lambda m, b, r, v: (b(0, 3, 80, 1.6, 'stonel', 12, 8), [b(x + 1, 1, 6, 3, 'white', 20) for x in range(0, 80, 8)], [b(x, 1, 6, 6, 'white', 24) for x in (17, 57)]))
seg('fence_planks', 'wooden board fence', 8, lambda m, b, r, v: (b(0, 2, 80, 4, 'wood', 34, 0, (('plank', 7) if not v else ('plankh', 7))), [b(x, 0, 6, 8, 'woodd', 38) for x in (17, 57)]))
seg('fence_ranch', 'ranch fence with two rails', 10, lambda m, b, r, v: ([r(0, 5, 80, 5, 1.8, 'woodl', z) for z in (12, 22)], [b(x, 1, 7, 7, 'wood', 26) for x in (4, 44)]))
seg('fence_iron', 'wrought iron fence on a stone base', 12, lambda m, b, r, v: (b(0, 1, 80, 10, 'stonel', 8), r(0, 6, 80, 6, 1, 'black', 28), [b(x, 5, 2, 2, 'black', 34, 8) for x in range(3, 80, 6)], [b(x, 0, 12, 12, 'stone', 36) for x in (34,)]))
seg('fence_mesh', 'green mesh fence', 8, lambda m, b, r, v: (r(0, 4, 80, 4, .8, 'greend', 30), [b(x, 3, 1.4, 2, 'greenl', 30, 0) for x in range(0, 80, 3)], [b(x, 1, 5, 5, 'greend', 33) for x in (18, 58)]))
def barbed(m, b, r, v):
    b(0, 6, 80, 2, 'steeld', 36); [b(x, 4, 6, 6, 'steel', 40) for x in (17, 57)]
    for i in range(-1, 10):
        for k in range(12): a = k * .5236; a2 = a + .5236; r(i * 9 + 7 * math.cos(a) + 4 + k * .7, 7 + 5.4 * math.sin(a), i * 9 + 7 * math.cos(a2) + 4 + (k + 1) * .7, 7 + 5.4 * math.sin(a2), .5, 'steel', 44)
seg('fence_razor', 'security fence with razor wire', 14, barbed)
seg('wall_capped', 'wall with a stone cap', 14, lambda m, b, r, v: (b(0, 1, 80, 12, 'brick', 34), b(0, 0, 80, 14, 'stonel', 37, 34), [b(x, 0, 1, 14, 'stone', 37.2) for x in range(0, 80, 16)]))
seg('wall_brick', 'brick wall', 12, lambda m, b, r, v: b(0, 0, 80, 12, 'brick', 34, 0, ('brick', 9) if not v else ('brick', 6)))
seg('wall_concrete', 'concrete wall', 12, lambda m, b, r, v: (b(0, 1, 80, 10, 'concrete', 36), [b(x, 0, 6, 12, 'stoned', 38) for x in (0, 40)]))
seg('wall_hedge_stone', 'garden wall with plants on top', 16, lambda m, b, r, v: (b(0, 0, 80, 16, 'stone', 16, 0, ('noise', .14)), [m.dome(*(q if not v else q[::-1]), rr, c, 16, 4) for q, rr, c in [((R0(i).uniform(4, 76), R0(i + 50).uniform(4, 12)), R0(i + 9).uniform(2, 3.6), ('leaf', 'leafl', 'leafd', 'pink')[i % 4]) for i in range(34)]]))
def stonew(m, b, r, v): R = R0(4); b(0, 1, 80, 14, 'stoned', 14); [m.lump(*((x, y) if not v else (y, x)), R.uniform(3.6, 5), R.choice(('stone', 'stonel', '#B7A98C', 'stoned')), 12, 6, rough=.05, seed=i) for i, (x, y) in enumerate([(4 + i * 8 + (j % 2) * 4 - (4 if i == 9 and j % 2 else 0), 4 + j * 8) for i in range(10) for j in range(2)])]
seg('wall_dry_stone', 'dry stone wall', 16, stonew)
seg('gate_garden', 'wooden garden gate', 10, lambda m, b, r, v: (b(0, 0, 9, 10, 'woodd', 28), b(41, 0, 9, 10, 'woodd', 28), b(9, 4, 32, 2, 'wood', 18, 6), [b(9 + i * 5.4, 2.5, 4.6, 5, 'woodl', 20) for i in range(6)]), 50, kind='loose', mass=25, anchor=80)
seg('gate_steel', 'sliding steel gate', 14, lambda m, b, r, v: (b(0, 0, 14, 14, 'stonel', 40), b(106, 0, 14, 14, 'stonel', 40), b(14, 5, 92, 4, 'steel', 34, 4), [b(x, 5, 2, 4, 'steeld', 35, 4) for x in range(18, 104, 8)], b(4, 4, 6, 6, 'yel', 44)), 120)
@prop('fences', 'gate_boom', 120, 22, 'barrier with a red and white boom', kind='fixed', pad=10)
def _(m): m.box(0, 1, 20, 20, 'yel', 24, r=2); m.box(14, 9, 104, 4, 'red', 24, 20, ('stripe', 9, 'white')); m.box(112, 7, 5, 8, 'steeld', 20)
@prop('fences', 'gate_booth', 50, 50, 'gatekeeper booth', **F(18))
def _(m): m.box(3, 3, 44, 44, 'glass', 40); m.box(0, 0, 50, 50, 'steeld', 48, 42); m.box(3, 3, 44, 44, '#5F7F8C', 49, t=('h', 6)); m.box(12, 12, 14, 12, 'steel', 56); m.pc(19, 18, 4, 'dark')
@prop('fences', 'arch_roses', 64, 24, 'rose arch', **F(16))
def _(m): [m.box(x, y, 3, 3, 'white', 44) for x in (2, 59) for y in (2, 19)]; [m.bar(3, y, 61, y, 1.2, 'white', 52) for y in (3, 20)]; R = R0(5); [m.dome(R.uniform(4, 60), R.uniform(3, 21), R.uniform(2.6, 4), R.choice(('leaf', 'leafl', 'leafd')), 50, 4) for _ in range(46)]; [m.dome(R.uniform(5, 59), R.uniform(4, 20), 1.9, R.choice(('red', '#E8788C')), 54, 2) for _ in range(20)]
