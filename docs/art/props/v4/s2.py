"""Street, market, playground and sport."""
from relief import *
F = lambda p=10: dict(pad=p, kind='fixed')
def Lo(mass, anchor=0): return dict(pad=2, kind='loose', mass=mass, anchor=anchor)
# ================================================================ street
def bench(m, c, metal='steeld', back=True, w=38):
    m.box(2, 5, w - 4, 12, metal, 7); m.box(0, 5, w, 11, c, 10, 7, bevel=True); [m.pb(1, y, w - 2, 1, mix(c, 'black', .42)) for y in (8, 12)]
    m.box(0, 0, w, 4, mix(c, 'white', .16), 18, 10); [m.box(x, 0, 3, 16, metal, 19, 7) for x in (0, w - 3)]
for n, c in (('wood', 'wood'), ('green', 'green'), ('red', 'red'), ('blue', 'blue')): prop('street', f'bench_{n}', 38, 17, f'{n} bench with backrest', **Lo(60, 90))(lambda m, c=c: bench(m, c))
@prop('street', 'bench_stone', 40, 14, 'stone bench', **Lo(420))
def _(m): m.box(4, 2, 5, 10, 'stoned', 8); m.box(31, 2, 5, 10, 'stoned', 8); m.box(0, 0, 40, 14, 'stonel', 10, 7, ('noise', .06))
@prop('street', 'bench_double', 38, 30, 'double bench, back to back', **Lo(110, 90))
def _(m): m.box(0, 0, 38, 30, 'wood', 10, 7); [m.pb(1, y, 36, 1, mix('wood', 'black', .42)) for y in (3, 7, 22, 26)]; m.box(0, 12, 38, 6, 'woodl', 19, 10); m.pb(1, 14.5, 36, 1, 'woodd'); [m.box(x, 0, 3, 30, 'steeld', 12, 7) for x in (0, 35)]
@prop('street', 'bench_round', 72, 72, 'round bench around a tree', **F())
def _(m):
    m.ring(36, 36, 30, 5, 'wood', 6, b=6); q = np.arctan2(m.yy - 36, m.xx - 36); d = np.hypot(m.xx - 36, m.yy - 36); m.paint((np.floor(q / (6.2832 / 28)) != np.floor((q + .035) / (6.2832 / 28))) & (d > 25) & (d < 35), 'woodd'); m.cyl(36, 36, 22, 'soil', 2, t=('noise', .2)); m.cyl(36, 36, 6, 'brown', 20)
@prop('street', 'picnic_table', 44, 40, 'picnic table with fixed benches', **Lo(80))
def _(m):
    for x in (9, 32): m.box(x, 2, 3, 36, 'woodd', 7)
    m.box(0, 0, 44, 7, 'wood', 9, 7, ('ribh', 4)); m.box(0, 33, 44, 7, 'wood', 9, 7, ('ribh', 4)); m.box(0, 10, 44, 20, 'woodl', 15, 12, ('plankh', 5))
@prop('street', 'litter_bin_round', 16, 16, 'round litter bin', **Lo(30, 60))
def _(m): m.cyl(8, 8, 8, 'greend', 18); m.cyl(8, 8, 5, 'black', 19); m.ring(8, 8, 6.4, 1.2, 'green', 18)
@prop('street', 'litter_bin_square', 16, 16, 'square litter bin', **Lo(30, 60))
def _(m): m.box(0, 0, 16, 16, 'steeld', 20); m.box(2, 2, 12, 12, 'steel', 22); m.pb(4, 6, 8, 4, 'black')
@prop('street', 'litter_bin_full', 18, 18, 'overflowing litter bin', **Lo(35, 60))
def _(m): m.cyl(9, 9, 8, 'steeld', 17); m.cyl(9, 9, 6, 'black', 17); m.dome(7, 7, 4, 'white', 17, 4); m.box(9, 8, 5, 4, 'brown', 20); m.box(5, 10, 4, 4, 'red', 20); m.dome(12, 6, 2, 'bluel', 18, 2)
for n, c in (('black', '#3B3E44'), ('blue', 'blue'), ('yellow', 'yel'), ('brown', 'brown')):
    @prop('street', f'wheelie_bin_{n}', 13, 15, f'{n} wheelie bin', **Lo(18))
    def _(m, c=c): m.box(1, 0, 11, 3, 'black', 6); m.box(0, 1, 13, 14, c, 20, 4, r=1); m.box(1, 3, 11, 11, c, 22, 20, r=2); m.pb(4, 11, 5, 1, mix(c, 'black', .5))
@prop('street', 'dumpster_green', 40, 26, 'large bin with a lid', **Lo(180))
def _(m): m.box(0, 2, 40, 23, 'green', 22, 4); m.ramp(0, 3, 40, 20, 'greenl', 30, 24, 'y', b=22, t=('v', 13)); m.box(-1, 8, 3, 3, 'dark', 26); m.box(38, 8, 3, 3, 'dark', 26)
@prop('street', 'dumpster_open', 40, 26, 'open bin with rubbish bags', **Lo(200))
def _(m): m.tray(0, 1, 40, 24, 'blued', 24, 'black', 8, 2); [m.dome(x, y, r, c, 14, 7) for x, y, r, c in ((9, 9, 6, 'dark'), (20, 14, 7, 'black'), (31, 9, 6, 'dark'), (29, 18, 5, 'white'), (11, 19, 5, 'dark'))]
@prop('street', 'rubbish_bags', 34, 26, 'pile of rubbish bags', **Lo(25))
def _(m): [(m.lump(x, y, r, c, 0, 9, seed=i), m.dome(x - 1, y - 1, 1.6, c, 9, 2)) for i, (x, y, r, c) in enumerate(((9, 10, 8, 'dark'), (24, 8, 8, 'black'), (17, 18, 8, 'dark'), (28, 19, 6, 'blued')))]
@prop('street', 'bottle_bank', 64, 30, 'bottle bank with three containers', **F(12))
def _(m):
    for i, c in enumerate(('green', 'white', 'brown')): m.box(i * 21.5, 0, 21, 30, c, 34, 0, r=4); m.dome(i * 21.5 + 10.5, 15, 9, c, 34, 5, ry=12); m.pc(i * 21.5 + 10.5, 22, 3.4, 'black')
@prop('street', 'bottle_bank_igloo', 34, 34, 'round bottle bank', **F(12))
def _(m): m.dome(17, 17, 17, 'greenl', 0, 32, t=None); [m.pl(17, 17, 17 + 16 * math.cos(a), 17 + 16 * math.sin(a), c='green') for a in np.arange(0, 6.28, .785)]; m.pc(17, 26, 3, 'black'); m.pc(9, 13, 3, 'black'); m.pc(25, 13, 3, 'black'); m.ring(17, 17, 3, 1.3, 'steel', 33)
@prop('street', 'clothes_bank', 28, 26, 'used clothes container', **F(12))
def _(m): m.box(0, 0, 28, 26, 'white', 36); m.box(2, 2, 24, 22, 'orange', 38); m.box(5, 14, 18, 7, 'steeld', 40); m.pb(6, 5, 16, 5, 'white')
@prop('street', 'post_box', 18, 15, 'yellow post box', **Lo(45, 150))
def _(m): m.box(0, 0, 18, 15, 'yel', 24, r=2); m.box(1, 1, 16, 9, 'yel', 27, r=2); m.pb(3, 11, 12, 2, 'black'); m.pl(5, 3, 9, 6, 13, 3, c='black')
@prop('street', 'post_box_red', 17, 17, 'round red post box', **Lo(60, 150))
def _(m): m.cyl(8.5, 8.5, 8.5, 'red', 26); m.dome(8.5, 8.5, 7, 'red', 27, 4); m.pb(4, 13, 9, 2, 'black')
@prop('street', 'power_cabinet', 32, 15, 'grey power cabinet', **Lo(190, 220))
def _(m): m.box(0, 1, 32, 14, 'steel', 22); m.ramp(-1, 0, 34, 16, 'stonel', 26, 23, 'y', b=22); m.pb(15, 2, 1, 12, 'steeld')
@prop('street', 'phone_box_red', 24, 24, 'red telephone box', **Lo(320, 220))
def _(m): m.box(0, 0, 24, 24, 'red', 44, r=1); m.hip(2, 2, 20, 20, 'red', 46, 7); m.box(9, 9, 6, 6, 'gold', 54)
@prop('street', 'phone_booth', 26, 26, 'glass phone booth', **Lo(240, 180))
def _(m): m.box(0, 0, 26, 26, 'pink', 42); m.box(3, 3, 20, 20, 'steel', 44); m.pb(5, 5, 16, 16, 'glass'); m.pl(6, 19, 19, 7, c='white', t=2)
@prop('street', 'bus_shelter', 92, 36, 'bus shelter with a glass roof', **F(18))
def _(m):
    for x in (3, 86):
        for y in (3, 30): m.box(x, y, 3, 3, 'dark', 44)
    m.box(14, 6, 40, 9, 'wood', 10, 8); m.box(0, 0, 92, 36, 'steeld', 48, 45); [m.box(3 + i * 22, 3, 20, 30, 'glass', 48.5, 45) for i in range(4)]
    for i in range(4): m.pl(5 + i * 22, 28, 20 + i * 22, 8, c='#C9E8EE', t=2)
@prop('street', 'bus_shelter_green', 84, 34, 'bus shelter with a grass roof', **F(18))
def _(m): [m.box(x, 28, 3, 3, 'dark', 44) for x in (4, 77)]; m.box(0, 0, 84, 34, 'steeld', 48, 44); m.box(3, 3, 78, 28, 'leaf', 50, 46, ('dots', .12, 'leafl')); [m.pc(random.randint(6, 78), random.randint(6, 28), 1.3, random.choice(('yel', 'white', 'purple'))) for _ in range(16)]
@prop('street', 'advert_column', 34, 34, 'round advertising column', **F(16))
def _(m): m.cyl(17, 17, 15, 'stonel', 52); m.cyl(17, 17, 17, 'greend', 58, 52); m.cone(17, 17, 14, 'green', 58, 10); m.dome(17, 17, 3, 'gold', 66, 4)
@prop('street', 'advert_board', 60, 12, 'glass advert board', **F(16))
def _(m): m.box(6, 3, 4, 6, 'dark', 10); m.box(50, 3, 4, 6, 'dark', 10); m.box(0, 1, 60, 10, 'steeld', 46, 8); m.box(1, 4, 58, 3, 'white', 47, 8)
@prop('street', 'info_pillar', 16, 12, 'tourist information pillar', **Lo(120, 200))
def _(m): m.box(0, 0, 16, 12, 'blue', 38); m.pb(6, 2, 4, 2, 'white'); m.pb(6, 5, 4, 5, 'white')
@prop('street', 'parking_meter', 14, 14, 'parking ticket machine with a solar panel', **Lo(90, 200))
def _(m): m.box(1, 2, 12, 11, 'steeld', 30); m.ramp(0, 0, 14, 9, 'blued', 38, 32, 'y', b=30, t=('grid', 4)); m.pb(3, 10, 8, 2, 'white')
@prop('street', 'charging_station', 20, 14, 'electric car charger with a cable', **Lo(130, 220))
def _(m): m.box(2, 0, 16, 12, 'white', 32, r=2); m.pb(5, 3, 10, 4, 'greenl'); m.bar(5, 12, 10, 14, 1, 'black', 16); m.bar(10, 14, 16, 11, 1, 'black', 16)
@prop('street', 'hydrant_red', 20, 20, 'fire hydrant', **Lo(110, 260))
def _(m): m.cyl(10, 10, 9.4, 'steel', 3); m.box(0, 7, 20, 6, 'red', 11, 4); m.box(0, 6.5, 3, 7, 'yel', 12, 4); m.box(17, 6.5, 3, 7, 'yel', 12, 4); m.cyl(10, 10, 6.6, 'red', 15); m.ring(10, 10, 5.8, .8, mix('red', 'white', .3), 15); m.box(8, 8, 4, 4, 'yel', 20)
@prop('street', 'hydrant_yellow', 20, 20, 'yellow fire hydrant', **Lo(110, 260))
def _(m): m.cyl(10, 10, 9.4, 'steel', 3); m.box(0, 7, 20, 6, 'yel', 11, 4); m.box(0, 6.5, 3, 7, 'blue', 12, 4); m.box(17, 6.5, 3, 7, 'blue', 12, 4); m.cyl(10, 10, 6.6, 'yel', 15); m.ring(10, 10, 5.8, .8, mix('yel', 'white', .3), 15); m.box(8, 8, 4, 4, 'blue', 20)
def planter(m, w, h, c, cols, r=0, z=12):
    if r: m.cyl(w / 2, h / 2, w / 2, c, z); m.cyl(w / 2, h / 2, w / 2 - 3, 'soil', z + .5)
    else: m.tray(0, 0, w, h, c, z, 'soil', z - 3, 3)
    for i in range(int(w * h / 22)):
        x, y = random.uniform(5, w - 5), random.uniform(5, h - 5)
        if r and math.hypot(x - w / 2, y - h / 2) > w / 2 - 6: continue
        q = random.random() < .5 and cols; m.dome(x, y, random.uniform(2, 3), random.choice(cols) if q else random.choice(('leaf', 'leafl', 'leafd')), z - 1 + random.random() * 4, 3)
prop('street', 'planter_round', 38, 38, 'round planter with flowers', **Lo(420))(lambda m: planter(m, 38, 38, 'stonel', ('red', 'yel', 'white'), 1)); prop('street', 'planter_round_violet', 38, 38, 'round planter with violet flowers', **Lo(420))(lambda m: planter(m, 38, 38, 'dark', ('purple', 'pink', 'white'), 1))
prop('street', 'planter_long', 64, 22, 'long wooden planter', **Lo(260))(lambda m: planter(m, 64, 22, 'wood', ('red', 'pink', 'white'))); prop('street', 'planter_square', 32, 32, 'square concrete planter with yellow flowers', **Lo(380))(lambda m: planter(m, 32, 32, 'concrete', ('yel', 'orange')))
@prop('street', 'planter_boxwood', 28, 28, 'planter with a clipped box ball', **Lo(220))
def _(m): m.box(0, 0, 28, 28, 'dark', 14); m.pb(3, 3, 22, 22, 'soil'); m.crown(14, 14, 13, G, 16, 12, 40, b=14)
@prop('street', 'planter_palm', 34, 34, 'small potted palm', **Lo(160))
def _(m):
    m.cyl(17, 17, 9, 'brick', 12); m.pc(17, 17, 7, 'soil')
    for i in range(9): a = i * .698; x, y = 17 + 15 * math.cos(a), 17 + 15 * math.sin(a); m.poly([(17, 17), (17 + 8 * math.cos(a - .3), 17 + 8 * math.sin(a - .3)), (x, y), (17 + 8 * math.cos(a + .3), 17 + 8 * math.sin(a + .3))], ('leaf', 'leafl')[i % 2], 24 + i % 2, 20); m.bar(17, 17, x, y, .7, 'leafl', 26, 20)
def bike(m, x, y, c, basket=False, z=0):
    """A standing bicycle, 38 long, handlebar to the right."""
    m.box(x, y + 6.5, 14, 3, 'black', 13); m.box(x + 25, y + 6.5, 14, 3, 'black', 13); m.bar(x + 8, y + 8, x + 30, y + 8, 1.6, c, 16); m.poly([(x + 8, y + 5), (x + 12, y + 5.5), (x + 17, y + 7), (x + 17, y + 9), (x + 12, y + 10.5), (x + 8, y + 11)], 'brown', 20, 16); m.bar(x + 28, y + .5, x + 29, y + 15.5, 1, 'steel', 21); m.box(x + 26, y - .5, 5, 3, 'black', 22); m.box(x + 26, y + 13.5, 5, 3, 'black', 22); m.bar(x + 18, y + 3, x + 18, y + 13, 1, 'steeld', 6)
    if basket: m.box(x + 32, y + 3, 8, 10, 'woodl', 20, 14, ('grid', 3))
@prop('street', 'bike_rack', 52, 86, 'bicycle stand with four bicycles', **Lo(120, 120))
def _(m): [bike(m, 0, 2 + i * 21, c, i == 1) for i, c in enumerate(('red', 'blue', 'greenl', 'yel'))]; m.bar(46, 2, 46, 84, 2, 'steel', 12); [m.bar(34, 10 + i * 21 + d, 46, 10 + i * 21 + d, 1, 'steel', 12, 12) for i in range(4) for d in (-4, 4)]
@prop('street', 'bike_rack_empty', 20, 86, 'empty bicycle stand', **Lo(60, 120))
def _(m): m.bar(16, 2, 16, 84, 2, 'steel', 12); [m.bar(2, 10 + i * 21 + d, 16, 10 + i * 21 + d, 1, 'steel', 5, 12) for i in range(4) for d in (-4, 4)]
def laid_bike(m, c):
    for x in (9, 34): m.ring(x, 19, 7, 1.2, 'black', 2); [m.bar(x + 6 * math.cos(a), 19 + 6 * math.sin(a), x - 6 * math.cos(a), 19 - 6 * math.sin(a), .5, 'steel', 1) for a in (.3, 1.35, 2.4)]
    for t in ((9, 19, 20, 20), (9, 19, 16, 9), (16, 7, 20, 20), (16, 9, 30, 9), (20, 20, 30, 10), (29, 5, 34, 19)): m.bar(*t, 1.3, c, 4)
    m.bar(28, 5, 33, 1.5, 1.1, 'steel', 6); m.box(11, 4, 10, 4, 'brown', 6, r=1); m.cyl(20, 20, 3, 'steel', 6)
for n, c in (('red', 'red'), ('blue', 'blue'), ('green', 'green')): prop('street', f'bicycle_{n}', 44, 28, f'{n} bicycle lying on the ground', **Lo(14))(lambda m, c=c: laid_bike(m, c))
@prop('street', 'scooter_electric', 28, 12, 'electric kick scooter', **Lo(14))
def _(m): m.box(0, 4, 26, 4, 'greenl', 5, 3, r=2); m.box(-1, 4.5, 5, 3, 'black', 6); m.bar(24, 1, 24, 11, 1.1, 'black', 22); m.box(22, 4, 4, 4, 'dark', 20)
@prop('street', 'traffic_cabinet', 24, 14, 'traffic light control box', **Lo(130, 220))
def _(m): m.box(0, 0, 24, 14, 'steel', 26); m.box(2, 2, 20, 10, 'stonel', 28); m.pc(6, 7, 1.6, 'red'); m.pc(12, 7, 1.6, 'yel'); m.pc(18, 7, 1.6, 'greenl')
@prop('street', 'newspaper_boxes', 44, 15, 'three newspaper boxes', **Lo(60, 60))
def _(m): [(m.box(i * 15, 0, 14, 15, c, 22), m.ramp(i * 15 + 1, 7, 12, 7, 'glass', 23.5, 22.6, 'y', b=22)) for i, c in enumerate(('red', 'blue', 'white'))]
@prop('street', 'drinking_fountain', 22, 22, 'drinking water fountain', **Lo(260))
def _(m): m.cyl(11, 11, 11, 'greend', 18); m.cyl(11, 11, 8, 'water', 18.5); m.cyl(11, 11, 3, 'greend', 30); m.dome(11, 11, 3, 'gold', 30, 3); m.bar(11, 11, 17, 11, 1, 'gold', 26)
# Finished by subway_stairs.py, which replaces this one.
@prop('street', 'subway_stairs', 60, 110, 'stairs down to the underground', **F(8))
def _(m):
    m.tray(0, 0, 60, 110, 'stonel', 18, 'black', 0, 5); [m.box(5, 5 + i * 9, 50, 9, mix('stone', 'black', i * .085), 1) for i in range(11)]; m.box(29, 5, 2, 100, 'steel', 16, 12); m.box(0, 105, 60, 5, 'blue', 26); m.pb(24, 105, 12, 4, 'white')
@prop('street', 'elevator_glass', 44, 44, 'glass lift', **F(16))
def _(m): m.box(0, 0, 44, 44, 'steel', 56); m.box(4, 4, 36, 36, 'glass', 57); m.pl(8, 34, 30, 9, c='white', t=3); m.pb(21, 4, 2, 36, 'steel')
@prop('street', 'bollard_steel', 10, 10, 'steel bollard', **Lo(80, 380))
def _(m): m.cyl(5, 5, 4.5, 'steeld', 17); m.dome(5, 5, 4, 'steel', 17, 4)
@prop('street', 'bollard_stone', 14, 14, 'round stone bollard', **Lo(300, 425))
def _(m): m.cyl(7, 7, 7, 'stoned', 4); m.dome(7, 7, 6.4, 'stonel', 8, 7)
@prop('street', 'bollard_chain', 70, 10, 'three posts with chains', **F(6))
def _(m):
    for i in range(2):
        for k in range(9): q = k / 8; m.dome(5 + i * 30 + q * 30, 5, 1.5, 'steel', 14 - 7 * math.sin(math.pi * q), 1.5, b=6)
    [(m.cyl(x, 5, 4, 'dark', 17), m.dome(x, 5, 3.4, 'dark', 17, 4)) for x in (5, 35, 65)]
@prop('street', 'toilet_cabin', 64, 44, 'automatic public toilet', **F(18))
def _(m): m.box(0, 0, 64, 44, 'greend', 50, r=8); m.box(4, 4, 56, 36, 'stonel', 53, r=6); m.box(12, 14, 14, 14, 'glass', 55); m.box(38, 12, 14, 18, 'steel', 57, t=('v', 4))
@prop('street', 'kiosk', 84, 60, 'newspaper kiosk', **F(20))
def _(m): m.ramp(4, 50, 76, 16, 'red', 46, 38, 'y', b=36, t=('stripe', 8, 'white')); m.hip(0, 0, 84, 54, 'greend', 50, 12, t=('h', 5)); m.box(34, 22, 16, 10, 'gold', 66); m.pb(36, 24, 12, 6, 'dark')
@prop('street', 'flower_kiosk', 70, 70, 'round flower kiosk', **F(20))
def _(m):
    m.cone(35, 30, 28, 'teal', 44, 20); [m.pl(35, 30, 35 + 27 * math.cos(a), 30 + 27 * math.sin(a), c=mix('teal', 'black', .3)) for a in np.arange(0, 6.28, .523)]; m.dome(35, 30, 4, 'gold', 62, 5)
    for i in range(7): x = 8 + i * 9; m.cyl(x, 63, 4.5, 'steeld', 10); [m.dome(x + dx, 63 + dy, 2.2, ('red', 'yel', 'pink', 'white', 'purple', 'orange', 'red')[i], 13, 3) for dx, dy in ((-2, -1), (2, -1), (0, 2))]
# ================================================================ market
def awn(m, x, y, w, h, c, c2='white', z=44, s=8): m.ramp(x, y, w, h, c, z + 5, z - 1, 'y', b=z - 5, t=('stripe', s, c2))
def stall(name, text, c, goods, c2='white'):
    @prop('market', 'stall_' + name, 80, 56, text, pad=16, kind='loose', mass=240, anchor=80, shadow=False)
    def _(m):
        m.box(0, 34, 80, 22, 'wood', 18, 12, ('plankh', 7)); m.box(2, 50, 76, 5, 'woodd', 20)
        goods(m); awn(m, 0, 0, 80, 36, c, c2); [m.box(x, 34, 2, 2, 'woodl', 42) for x in (0, 78)]
def crates(cols, r=2.6):
    def f(m):
        for i in range(4):
            c = cols[i % len(cols)]; m.tray(1 + i * 19.8, 37, 18.5, 14, 'woodl', 23, 'woodd', 19, 1.5)
            for a in range(4):
                for b in range(2): m.dome(4.6 + i * 19.8 + a * 3.8, 41 + b * 5 + a % 2, r, c, 20, 3.4)
    return f
stall('fruit', 'fruit stall', 'red', crates(('red', 'orange', 'yel', 'greenl'))); stall('vegetables', 'vegetable stall', 'green', crates(('greenl', 'red', 'orange', 'purple')))
def bread(m): [m.bar(5 + i * 9, 41, 9 + i * 9, 41, 3, ('#C98A46', '#B4743A')[i % 2], 19) for i in range(8)]; [m.bar(4 + i * 14, 48, 13 + i * 14, 48, 2, '#D9A05C', 20) for i in range(5)]
stall('bread', 'bread stall', 'orange', bread)
def cheese(m): [(m.cyl(9 + i * 15, 43, 6, c, 24), m.pp([(9 + i * 15, 43), (15 + i * 15, 40), (15 + i * 15, 46)], 'cream')) for i, c in enumerate(('yel', '#E9C96A', 'orange', 'cream', 'yel'))]
stall('cheese', 'cheese stall', 'yel', cheese)
def fish(m): m.pb(2, 36, 76, 14, '#DCEBF0'); [(m.bar(5 + i * 11, 39 + i % 2 * 6, 12 + i * 11, 41 + i % 2 * 6, 1.8, ('steel', 'bluel', '#E09A84')[i % 3], 19), m.poly([(13 + i * 11, 41 + i % 2 * 6), (16 + i * 11, 38 + i % 2 * 6), (16 + i * 11, 44 + i % 2 * 6)], 'steel', 20)) for i in range(6)]
stall('fish', 'fish stall', 'blue', fish)
def flowers(m): [(m.cyl(6 + i * 9.7, 43, 4.4, 'steeld', 22), [m.dome(6 + i * 9.7 + dx, 43 + dy, 2.2, c, 25, 3) for dx, dy in ((-2, -2), (2, -2), (-2, 2), (2, 2), (0, 0))]) for i, c in enumerate(('red', 'yel', 'pink', 'white', 'purple', 'orange', 'red', 'yel'))]
stall('flowers', 'flower stall', 'pink', flowers)
def clothes(m): [m.box(2 + i * 11, 37, 9.5, 12, c, 21) or m.pb(2 + i * 11, 42, 9.5, 1, 'black') for i, c in enumerate(('red', 'blue', 'white', 'greenl', 'dark', 'yel', 'purple'))]
stall('clothes', 'clothes stall', 'purple', clothes)
def books(m): [m.box(3 + i * 4.7, 37 + (i % 3 == 0), 4, 11, c, 21 + i % 2) for i, c in enumerate(('red', 'blue', 'green', 'brown', 'yel', 'dark', 'teal', 'white') * 2)]
stall('books', 'second-hand book stall', 'teal', books)
def pottery(m): [(m.cyl(8 + i * 12.8, 43, 5, c, 26), m.pc(8 + i * 12.8, 43, 3, 'black')) for i, c in enumerate(('brick', 'blue', 'stonel', 'brick', 'teal', 'brown'))]
stall('pottery', 'pottery stall', 'brown', pottery, 'cream')
def spices(m): [(m.cyl(7 + i * 11, 40 + i % 2 * 6, 4.6, 'woodd', 22), m.cone(7 + i * 11, 40 + i % 2 * 6, 4, c, 22, 4)) for i, c in enumerate(('red', 'yel', 'orange', 'brown', 'greenl', '#B8862E', 'redd'))]
stall('spices', 'spice stall', 'gold', spices, 'red')
def parasol(name, c1, c2, r=28, n=8):
    @prop('market', 'parasol_' + name, 2 * r, 2 * r, f'parasol {name}', pad=2, kind='loose', mass=18, shadow=False)
    def _(m):
        q = np.arctan2(m.yy - r, m.xx - r) + math.pi / n; k = np.floor(q / (6.2832 / n)); a = (q - (k + .5) * 6.2832 / n); d = np.hypot(m.xx - r, m.yy - r) * np.cos(a) / math.cos(math.pi / n); mk = d <= r - 1
        m.add(mk, 56 - d * .42, c1, 46, bevel=False); m.paint(mk & (k % 2 == 0), c2); m.paint(mk & (np.abs(np.abs(a) - math.pi / n) * d < .7), mix(c1, 'black', .35)); m.dome(r, r, 2.5, 'white', 56, 4)
for n, a, b in (('red', 'red', 'white'), ('green', 'green', 'greenl'), ('cream', 'cream', 'white'), ('blue', 'blue', 'white'), ('yellow', 'yel', 'white'), ('orange', 'orange', 'cream'), ('black', 'dark', 'steeld')): parasol(n, a, b)
parasol('beach_rainbow', 'red', 'yel', 26, 8)
@prop('market', 'parasol_square', 60, 60, 'large square parasol', pad=2, kind='loose', mass=30, shadow=False)
def _(m): m.hip(0, 0, 60, 60, 'cream', 46, 12, b=44); m.pl(0, 0, 60, 60, c='#C6B78E'); m.pl(60, 0, 0, 60, c='#C6B78E'); m.dome(30, 30, 3, 'white', 58, 4)
def chair(m, x, y, side, c='wood', z=9):
    m.box(x, y, 10, 10, c, z, z - 2, r=1); q = {'t': (x, y - 1, 10, 2), 'b': (x, y + 9, 10, 2), 'l': (x - 1, y, 2, 10), 'r': (x + 9, y, 2, 10)}[side]; m.box(*q, mix(c, 'black', .2), z + 9, z)
def cups(m, *p): [(m.cyl(x, y, 2.3, 'white', 17), m.pc(x, y, 1.3, 'brown')) for x, y in p]
@prop('market', 'cafe_set_round', 48, 48, 'round cafe table with four chairs', **Lo(35))
def _(m): chair(m, 19, 1, 't'); chair(m, 19, 37, 'b'); chair(m, 1, 19, 'l'); chair(m, 37, 19, 'r'); m.cyl(24, 24, 12, 'white', 15, 13); cups(m, (20, 20), (28, 27))
@prop('market', 'cafe_set_square', 22, 48, 'small cafe table with two chairs', **Lo(22))
def _(m): chair(m, 6, 1, 't', 'red'); chair(m, 6, 37, 'b', 'red'); m.box(2, 15, 18, 18, 'steel', 15, 13); cups(m, (8, 20), (14, 28))
@prop('market', 'cafe_set_bistro', 46, 22, 'bistro table with two green chairs', **Lo(20))
def _(m): chair(m, 1, 6, 'l', 'green'); chair(m, 35, 6, 'r', 'green'); m.cyl(23, 11, 9, 'stonel', 15, 13); cups(m, (23, 8)); m.cyl(25, 14, 1.6, 'greenl', 22)
@prop('market', 'restaurant_table', 60, 50, 'set restaurant table for six', **Lo(50))
def _(m):
    for x in (8, 25, 42): chair(m, x, 1, 't', 'brown'); chair(m, x, 39, 'b', 'brown')
    m.box(4, 13, 52, 24, 'white', 15, 11); m.pb(4, 23, 52, 4, 'red')
    for x in (13, 30, 47):
        for y in (17, 33): m.cyl(x, y, 2.8, 'stonel', 16); m.pc(x, y, 1.6, 'white')
    m.dome(30, 25, 2, 'yel', 16, 5)
@prop('market', 'beer_table', 54, 44, 'beer garden table with benches', **Lo(70))
def _(m):
    for y in (0, 36): m.box(0, y, 54, 8, 'wood', 9, 7, ('ribh', 4))
    m.box(0, 12, 54, 20, 'woodl', 16, 14, ('plankh', 5)); [(m.cyl(x, y, 2.6, 'yel', 22), m.pc(x, y, 1.8, 'white')) for x, y in ((9, 17), (23, 26), (38, 17), (46, 27))]
@prop('market', 'standing_table', 20, 20, 'high table with a white cloth', **Lo(18))
def _(m): m.cyl(10, 10, 9.5, 'white', 22); [m.pl(10, 10, 10 + 9 * math.cos(a), 10 + 9 * math.sin(a), c='stonel') for a in np.arange(.4, 6.6, 1.05)]; m.cyl(10, 10, 6, 'white', 23); m.cyl(8, 9, 1.5, 'glass', 29); m.cyl(12, 11, 1.5, 'yel', 29)
@prop('market', 'barrel_table', 22, 22, 'wine barrel as a table', **Lo(60))
def _(m): m.cyl(11, 11, 11, 'woodd', 20); m.cyl(11, 11, 9.5, 'wood', 21, t=('plank', 5)); m.ring(11, 11, 10, .9, 'steeld', 20); m.cyl(8, 9, 1.5, 'redd', 28); m.cyl(14, 12, 1.5, 'redd', 28)
def crate(name, c, text, r=2.8, z=5):
    @prop('market', 'crate_' + name, 28, 20, text, **Lo(14))
    def _(m):
        m.tray(0, 0, 28, 20, 'woodl', 11, 'woodd', 3, 2)
        for a in range(5):
            for b in range(3): m.dome(5 + a * 4.5, 5.2 + b * 4.8, r, c, z, r + 1)
for n, c, t in (('apples', 'red', 'crate of red apples'), ('green_apples', 'greenl', 'crate of green apples'), ('oranges', 'orange', 'crate of oranges'), ('lemons', '#F1D93E', 'crate of lemons'), ('aubergines', '#5A3A6E', 'crate of aubergines'), ('potatoes', '#B58D5A', 'crate of potatoes')): crate(n, c, t)
@prop('market', 'crate_bottles', 28, 20, 'crate of beer bottles', **Lo(20))
def _(m): m.tray(0, 0, 28, 20, 'yel', 12, 'black', 2, 2); [(m.cyl(5 + a * 4.5, 5.2 + b * 4.8, 1.9, 'brown', 14), m.pc(5 + a * 4.5, 5.2 + b * 4.8, 1, 'steel')) for a in range(5) for b in range(3)]
@prop('market', 'crate_fish', 28, 20, 'crate of fish on ice', **Lo(16))
def _(m): m.tray(0, 0, 28, 20, 'white', 10, '#DCEBF0', 5, 2); [m.bar(5, 5 + i * 5, 21, 6 + i * 5, 1.8, ('steel', 'bluel', 'steel')[i], 6) for i in range(3)]; [m.pc(6, 5 + i * 5, .8, 'black') for i in range(3)]
@prop('market', 'gelato_cart', 52, 34, 'ice cream cart with a striped roof', **Lo(130))
def _(m): m.box(10, -1, 13, 36, 'dark', 13); m.box(3, 3, 42, 28, 'white', 20); m.bar(45, 9, 51, 9, 1, 'steel', 18); m.bar(45, 25, 51, 25, 1, 'steel', 18); m.gable(2, 1, 44, 32, 'pink', 40, 8, b=38, t=('stripe', 6, 'white'))
@prop('market', 'hotdog_cart', 50, 32, 'hot dog cart with a parasol', **Lo(120))
def _(m): m.box(6, -1, 12, 34, 'dark', 12); m.box(0, 3, 46, 26, 'steel', 20); [m.bar(6, 7 + i * 4, 16, 7 + i * 4, 1.5, '#B4522E', 21) for i in range(5)]; m.box(38, 5, 4, 4, 'red', 26); m.box(38, 11, 4, 4, 'yel', 26); m.cone(28, 16, 15, 'red', 46, 8, b=44); [m.pp([(28, 16), (28 + 15 * math.cos(a), 16 + 15 * math.sin(a)), (28 + 15 * math.cos(a + .52), 16 + 15 * math.sin(a + .52))], 'yel') for a in np.arange(0, 6.2, 1.047)]
@prop('market', 'fountain', 124, 124, 'round fountain with a jet', **F(8))
def _(m):
    m.cyl(62, 62, 62, 'stonel', 10); m.cyl(62, 62, 60, 'stone', 12); m.add(m.mc(62, 62, 53), 13, 'water', 0, bevel=False); [m.ring(62, 62, r, .8, '#7CC4DC', 13) for r in (46, 36, 28)]; m.cyl(62, 62, 24, 'stonel', 26); m.add(m.mc(62, 62, 20), 26.5, '#5FB0CC', 12, bevel=False); m.cyl(62, 62, 9, 'stonel', 40); m.add(m.mc(62, 62, 6.5), 40.5, '#8FD0E2', 20, bevel=False); m.dome(62, 62, 3, 'white', 40, 14)
    R = random.Random(4); [m.pc(62 + r * math.cos(a), 62 + r * math.sin(a), 1.1, 'white') for r, n in ((14, 14), (31, 26)) for a in [R.uniform(0, 6.28) for _ in range(n)]]
@prop('market', 'fountain_square', 110, 80, 'rectangular fountain with three jets', **F(8))
def _(m): m.tray(0, 0, 110, 80, 'stonel', 13, 'water', 8, 7); [(m.ring(27 + i * 28, 40, r, .8, '#7CC4DC', 8), m.ring(27 + i * 28, 40, 6, .8, '#A9DCEA', 8), m.dome(27 + i * 28, 40, 3.5, 'white', 8, 16)) for i in range(3) for r in (12,)]
@prop('market', 'obelisk', 64, 64, 'obelisk on steps', **F(24))
def _(m): [m.box(i * 6, i * 6, 64 - i * 12, 64 - i * 12, 'stonel', 5 + i * 5) for i in range(4)]; m.hip(23, 23, 18, 18, 'cream', 58, 14); m.box(30, 30, 4, 4, 'gold', 74)
@prop('market', 'monument_rider', 84, 56, 'statue of a rider on a plinth', **F(20))
def _(m):
    m.box(0, 0, 84, 56, 'stone', 8); m.box(8, 8, 68, 40, 'stonel', 24); c = 'copper'; m.tube(20, 20, 40, 16, c, 34, rise=10, b=24); m.bar(58, 28, 70, 28, 5, c, 48, 54); m.bar(70, 28, 77, 28, 3, c, 52, 46); m.bar(20, 28, 12, 31, 2, c, 40, 30); m.bar(38, 18, 38, 38, 5, c, 54); m.dome(38, 28, 5, c, 58, 7); m.bar(40, 36, 52, 40, 2, c, 54); [m.bar(x, 21 + dy, x + 4, 19 + dy * 1.2, 2, c, 34, 26) for x in (26, 52) for dy in (0, 14)]
@prop('market', 'stage_small', 170, 100, 'open-air stage with speakers', **F(20))
def _(m):
    m.box(0, 12, 170, 88, 'woodd', 16, t=('plank', 10)); m.box(60, 100 - 1, 50, 10, 'steeld', 8); m.box(4, 0, 162, 44, 'dark', 70, 64); [m.box(6, y, 158, 2, 'steel', 72, 64) for y in (2, 20, 40)]; [m.bar(8 + i * 14, 3, 15 + i * 14, 41, 1, 'steel', 71) for i in range(11)]
    for x in (3, 145): m.box(x, 76, 22, 20, 'black', 50); m.pc(x + 7, 86, 4, 'steeld'); m.pc(x + 16, 86, 3, 'steeld')
    m.cyl(84, 62, 8, 'red', 26); m.cyl(98, 60, 5, 'white', 28); m.cyl(72, 60, 5, 'white', 28); m.bar(84, 84, 84, 84, 1.5, 'steel', 34); [m.dome(20 + i * 26, 40, 3, c, 72, 3, lum=.3) for i, c in enumerate(('red', 'yel', 'bluel', 'greenl', 'pink', 'yel'))]
# ================================================================ playground and sport
@prop('play', 'swing_set', 88, 48, 'double swing: the seats are below the beam, one swung forward, one back', **F(18))
def _(m):
    for x in (5, 83):
        for y in (3, 45): m.bar(x, 24, x, y, 2, 'blue', 42, 1)
    for x, dy in ((22, -10), (52, 9)):
        for o in (2, 14): m.bar(x + o, 24, x + o, 24 + dy, .9, 'steel', 42, 12)
        m.box(x, 24 + dy - 4, 17, 8, 'yel', 12, 9, r=2)
    m.bar(3, 24, 85, 24, 3, 'red', 43)
@prop('play', 'swing_nest', 70, 60, 'nest swing', **F(18))
def _(m):
    for x in (4, 66):
        for y in (4, 56): m.bar(x, 30, x, y, 2.4, 'wood', 44, 1)
    m.ring(35, 36, 14, 2, 'red', 10, b=8); m.add(m.mc(35, 36, 12), 9, 'dark', 8, ('grid', 3)); [m.bar(x, 30, 35 + (x - 35) * .75, 36 + d, .8, 'steel', 44, 13) for x in (22, 48) for d in (-7, 7)]; m.bar(2, 30, 68, 30, 3, 'wood', 45)
def slide(m, c, L=100, spiral=False):
    d = mix(c, 'black', .22); [m.bar(1, y, 16, y, 1.6, 'steel', 1, 36) for y in (6, 24)]; [m.bar(2 + i * 3.4, 6, 2 + i * 3.4, 24, 1, 'steel', 3 + i * 7) for i in range(5)]
    m.box(14, 3, 24, 24, 'wood', 34, 30, ('plank', 5)); [m.box(x, y, 3, 3, 'woodd', 54) for x in (14, 35) for y in (3, 24)]; m.bar(16, 4, 36, 4, 1.2, 'woodl', 50); m.bar(16, 26, 36, 26, 1.2, 'woodl', 50)
    w = L - 54; [m.ramp(38 + w * i / 6, 9, w / 6 + 1, 12, mix(c, 'white', .04 + .05 * i), 34 - 28 * i / 6, 34 - 28 * (i + 1) / 6, b=0) for i in range(6)]; m.box(L - 16, 9, 15, 12, mix(c, 'white', .34), 6)
    for y in (6, 21): m.ramp(38, y, w, 3, d, 42, 12, b=0); m.box(L - 16, y, 15, 3, d, 12)
    m.pb(L - 4, 9, 3, 12, 'white')
prop('play', 'slide_red', 100, 30, 'slide with ladder, platform and side rails', **F(16))(lambda m: slide(m, 'red')); prop('play', 'slide_blue', 116, 30, 'long blue slide', **F(16))(lambda m: slide(m, 'blue', 116))
@prop('play', 'climbing_tower', 120, 84, 'play tower with roof, bridge and slide', **F(20))
def _(m):
    m.ramp(34, 60, 12, 24, 'red', 32, 5, 'y'); m.box(32, 58, 2, 24, 'redd', 26); m.box(46, 58, 2, 24, 'redd', 26); m.box(40, 24, 44, 14, 'woodl', 30, 26, ('plank', 4)); m.bar(40, 24, 84, 24, 1.2, 'woodd', 42); m.bar(40, 38, 84, 38, 1.2, 'woodd', 42)
    m.box(80, 14, 36, 36, 'wood', 32, 28, ('plank', 6)); [m.box(x, y, 4, 4, 'woodd', 50) for x in (80, 112) for y in (14, 46)]; [m.bar(118, 18 + i * 7, 118, 22 + i * 7, 1, 'steel', 4 + i * 7) for i in range(4)]
    m.hip(2, 6, 48, 52, 'green', 58, 20, b=54, t=('h', 5)); m.dome(26, 32, 3, 'yel', 78, 4)
@prop('play', 'climbing_dome', 76, 76, 'climbing dome of steel bars', **F(12))
def _(m):
    P0 = lambda r, a: (38 + r * math.cos(a), 38 + r * math.sin(a)); Z = lambda r: 34 * math.sqrt(max(0, 1 - (r / 37) ** 2)) + 1
    for i in range(8):
        a = i * .785
        for r0, r1 in ((35, 27), (27, 15), (15, 0)): m.bar(*P0(r0, a), *P0(r1, a), 1.4, 'red', Z(r0), Z(r1)); m.bar(*P0(r0, a), *P0(r0, a + .785), 1.3, 'blue' if r0 > 20 else 'yel', Z(r0))
        m.bar(*P0(35, a), *P0(27, a + .39), 1, 'steel', Z(35), Z(27)); m.bar(*P0(35, a + .785), *P0(27, a + .39), 1, 'steel', Z(35), Z(27))
    m.dome(38, 38, 3, 'yel', 34, 3)
@prop('play', 'seesaw', 78, 16, 'seesaw, right end down', **F(10))
def _(m): m.box(34, 0, 10, 16, 'steeld', 9); m.bar(4, 8, 74, 8, 2.8, 'yel', 20, 5); m.box(3, 2, 11, 12, 'red', 24, 18, r=2); m.box(64, 2, 11, 12, 'red', 10, 4, r=2); m.bar(18, 2, 18, 14, 1, 'steel', 27); m.bar(60, 2, 60, 14, 1, 'steel', 15)
@prop('play', 'merry_go_round', 56, 56, 'playground roundabout with bars', **F(8))
def _(m):
    m.cyl(28, 28, 27, 'red', 6); q = np.floor((np.arctan2(m.yy - 28, m.xx - 28) + 3.1416) / .7854)
    for k, c in enumerate(('red', 'yel', 'blue', 'greenl')): m.paint(m.mc(28, 28, 25) & (q % 4 == k), c)
    [m.bar(28, 28, 28 + 23 * math.cos(a), 28 + 23 * math.sin(a), 1.2, 'steel', 20) for a in np.arange(0, 6.2, 1.571)]; m.ring(28, 28, 22, 1.2, 'steel', 20, b=18); m.cyl(28, 28, 5, 'steel', 22)
@prop('play', 'sandpit', 88, 88, 'sandpit with toys and a sand castle', kind='flat')
def _(m):
    m.tray(0, 0, 88, 88, 'wood', 8, 'sand', 3, 6, t=('noise', .06)); [m.lump(22 + dx, 26 + dy, 8, 'sand', 2, 7, seed=i) for i, (dx, dy) in enumerate(((0, 0), (9, 5)))]; [(m.cyl(56 + dx, 26 + dy, 4.5, '#D2B476', 12), m.pc(56 + dx, 26 + dy, 2, '#A98D55')) for dx, dy in ((0, 0), (14, 0), (0, 14), (14, 14))]; m.box(56, 26, 14, 14, '#D2B476', 8); m.cyl(28, 60, 6, 'red', 12); m.pc(28, 60, 4, 'redd'); m.bar(42, 66, 54, 60, 1.2, 'woodl', 5); m.box(53, 56, 7, 6, 'blue', 5, r=2); m.dome(68, 66, 6, 'bluel', 3, 8); m.pp([(68, 66), (63, 62), (66, 60)], 'white')
@prop('play', 'trampoline', 70, 70, 'round trampoline', **F(10))
def _(m): m.cyl(35, 35, 34, 'blue', 16, 10); m.add(m.mc(35, 35, 28), 15.5, 'dark', 12, ('grid', 4), bevel=False) or None; m.z[m.mc(35, 35, 27)] = 14; m.c[m.mc(35, 35, 27)] = rgb('#3B3F46'); m.f[m.mc(35, 35, 27)] = 1; [m.cyl(35 + 34 * math.cos(a), 35 + 34 * math.sin(a), 2, 'steel', 34) for a in np.arange(0, 6.2, 1.047)]; m.pl(35, 28, 35, 42, c='bluel'); m.pl(28, 35, 42, 35, c='bluel')
@prop('play', 'trampoline_ground', 40, 40, 'trampoline sunk into the ground', kind='flat')
def _(m): m.box(0, 0, 40, 40, 'greenl', 3, r=3); m.box(6, 6, 28, 28, 'black', 4, t=('grid', 3))
@prop('play', 'balance_beams', 90, 40, 'balance beams and stepping stumps', **F(8))
def _(m): m.bar(4, 34, 46, 28, 3, 'wood', 8); m.bar(46, 28, 70, 8, 3, 'woodl', 8); [(m.cyl(x, y, 5, 'woodd', 10 + i * 2), m.pc(x, y, 3.6, 'woodl')) for i, (x, y) in enumerate(((10, 8), (24, 12), (37, 7), (84, 20), (82, 34)))]
@prop('play', 'play_train', 96, 28, 'wooden play train', **F(12))
def _(m):
    [(m.box(x, 0, 9, 28, 'black', 8)) for x in (6, 20, 42, 56, 74, 86)]; m.tube(2, 6, 24, 16, 'red', 10, rise=10); m.cyl(8, 14, 3, 'dark', 32); m.box(22, 4, 14, 20, 'blue', 32, r=1); m.tray(40, 4, 26, 20, 'yel', 16, 'wood', 8, 2); m.tray(70, 4, 24, 20, 'greenl', 16, 'wood', 8, 2); m.box(36, 12, 4, 4, 'dark', 8); m.box(66, 12, 4, 4, 'dark', 8)
@prop('play', 'table_tennis', 60, 36, 'table tennis table', **Lo(110))
def _(m): m.box(6, 6, 48, 24, 'dark', 10); m.box(0, 0, 60, 36, 'blue', 15, 12); m.pb(1, 1, 58, 1, 'white'); m.pb(1, 34, 58, 1, 'white'); m.pb(1, 1, 1, 34, 'white'); m.pb(58, 1, 1, 34, 'white'); m.pb(1, 17.4, 58, 1, 'white'); m.box(29, -2, 2, 40, 'white', 19)
@prop('play', 'football_goal', 34, 112, 'football goal, open to the left', **Lo(70, 60))
def _(m):
    for i in range(10): x = 4 + i * 3; m.pl; m.bar(x, 2, x, 110, .5, 'stonel', 46 - i * 4.6)
    for y in range(4, 111, 5): m.bar(3, y, 32, y, .5, 'stonel', 47, 3)
    m.bar(2, 2, 2, 110, 2, 'white', 48); m.bar(2, 2, 32, 2, 1.4, 'steel', 46, 3); m.bar(2, 110, 32, 110, 1.4, 'steel', 46, 3); m.bar(32, 2, 32, 110, 1.4, 'steel', 2)
@prop('play', 'basketball_hoop', 40, 44, 'basketball hoop on an arm', **Lo(130, 120))
def _(m): m.box(13, 0, 14, 10, 'steeld', 6); m.bar(20, 5, 20, 18, 2.2, 'steel', 54, 60); m.box(1, 17, 38, 3, 'white', 78, 52); m.ring(20, 30, 8, 1.4, 'orange', 60, b=58); [m.bar(20 + 7 * math.cos(a), 30 + 7 * math.sin(a), 20 + 4 * math.cos(a), 30 + 4 * math.sin(a), .6, 'white', 58, 50) for a in np.arange(0, 6.2, .785)]
@prop('play', 'volleyball_net', 14, 180, 'volleyball net', **F(16))
def _(m): m.box(0, 0, 14, 10, 'steeld', 4); m.box(0, 170, 14, 10, 'steeld', 4); m.box(6, 6, 2, 168, 'white', 48, 28, ('h', 4)); m.cyl(7, 5, 3, 'blue', 52); m.cyl(7, 175, 3, 'blue', 52)
@prop('play', 'tennis_net', 12, 220, 'tennis net', **F(8))
def _(m): m.box(5, 4, 2, 212, 'dark', 17, t=('h', 3)); m.box(4.5, 4, 3, 212, 'white', 19, 17); m.cyl(6, 4, 3, 'greend', 21); m.cyl(6, 216, 3, 'greend', 21); m.pb(4, 109, 4, 2, 'white')
@prop('play', 'umpire_chair', 22, 26, 'tennis umpire chair', **Lo(30))
def _(m): [m.bar(x, 2, x, 24, 1.3, 'white', 4, 36) for x in (3, 19)]; [m.bar(3, 5 + i * 5, 19, 5 + i * 5, 1, 'steel', 8 + i * 8) for i in range(3)]; m.box(3, 12, 16, 12, 'green', 38, 34); m.box(3, 22, 16, 3, 'greend', 48)
@prop('play', 'skate_quarter', 60, 80, 'quarter pipe', **F(12))
def _(m): m.box(0, 0, 16, 80, 'concrete', 36); [m.ramp(16 + i * 7, 0, 7.2, 80, mix('concrete', 'white', .1), 36 * (1 - i / 6) ** 2, 36 * (1 - (i + 1) / 6) ** 2 + .3) for i in range(6)]; m.box(14.5, 0, 2.5, 80, 'steel', 37); m.pl(26, 50, 34, 42, 40, 54, 48, 44, c='red', t=3); m.pl(28, 58, 38, 60, 46, 56, c='bluel', t=2)
@prop('play', 'skate_funbox', 110, 50, 'skate box with two ramps and a rail', **F(10))
def _(m): m.ramp(0, 0, 32, 50, 'concrete', 1, 18); m.box(32, 0, 46, 50, 'concrete', 18); m.ramp(78, 0, 32, 50, 'concrete', 18, 1); m.bar(28, 38, 82, 38, 1.6, 'steel', 26); [m.cyl(x, 38, 1.4, 'steeld', 26) for x in (32, 78)]; m.box(32, 0, 2, 50, 'steel', 18.5); m.box(76, 0, 2, 50, 'steel', 18.5); m.pl(40, 22, 46, 10, 52, 20, 58, 8, 64, 20, 70, 12, c='#3E8FA8', t=3); m.pl(41, 26, 70, 25, c='orange', t=1)
@prop('play', 'skate_rail', 70, 10, 'grind rail', **F(6))
def _(m): m.box(4, 1, 6, 8, 'steeld', 2); m.box(60, 1, 6, 8, 'steeld', 2); m.bar(2, 5, 68, 5, 1.8, 'yel', 10)
@prop('play', 'pool', 170, 100, 'swimming pool with steps and a ladder', kind='fixed', pad=2)
def _(m):
    m.tray(0, 0, 170, 100, 'stonel', 8, 'water', 1, 9); [m.box(9, 9, 30 - i * 9, 30 - i * 9, c, 2 + i) for i, c in enumerate(('#5DADC9', '#7CC4DC', '#A5DBE8'))]; R = random.Random(2)
    for _ in range(18): x, y = R.randint(44, 140), R.randint(16, 84); m.pl(x, y, x + 5, y + 2, x + 11, y, x + 15, y + 1, c='#7CC4DC')
    [m.bar(150, y, 166, y, 1.4, 'steel', 14) for y in (42, 54)]; [m.bar(152 + 0 * i, 42, 152, 54, 1, 'steel', 4) for i in range(1)]; m.box(76, 0, 18, 24, 'white', 14, 11, r=2); m.pb(78, 2, 14, 20, 'bluel')
@prop('play', 'pool_round', 90, 90, 'round garden pool with a ladder', **F(8))
def _(m): m.cyl(45, 45, 44, 'white', 20); m.hollow(m.mc(45, 45, 39)); m.add(m.mc(45, 45, 39), 14, 'water', 0, bevel=False); [m.ring(45, 45, r, .7, '#7CC4DC', 14) for r in (30, 18)]; m.f[m.mc(45, 45, 39) & ~m.mc(48, 48, 38)] *= .75; [m.bar(x, 78, x, 89, 1.2, 'steel', 24) for x in (38, 50)]; [m.bar(38, y, 50, y, 1, 'steel', 22) for y in (81, 86)]; m.dome(34, 36, 6, 'red', 14, 6); m.pp([(34, 36), (30, 31), (36, 31)], 'white')
@prop('play', 'pool_kids', 48, 48, 'inflatable paddling pool', **Lo(40))
def _(m): m.ring(24, 24, 20, 4, 'yel', 5); m.ring(24, 24, 20, 2.4, 'red', 8); m.add(m.mc(24, 24, 16.5), 3, '#6CC0DC', 0, bevel=False); m.dome(18, 20, 3, 'yel', 3, 4); m.dome(20.5, 19, 1.8, 'yel', 6, 2); m.pc(22, 19, .8, 'orange')
def lounger(m, c, c2='white'):
    m.box(0, 1, 44, 16, 'white', 7, 5, r=1); m.ramp(0, 1, 14, 16, 'white', 17, 8, b=5); m.box(13, 3, 30, 12, c, 8.5, 6, ('stripe', 5, c2)); m.ramp(1, 3, 12, 12, c, 18.5, 9.5, b=5, t=('stripe', 5, c2))
for n, c in (('blue', 'bluel'), ('red', 'red'), ('yellow', 'yel')): prop('play', f'lounger_{n}', 44, 18, f'sun lounger with a {n} towel', **Lo(9))(lambda m, c=c: lounger(m, c))
@prop('play', 'bouncy_castle', 110, 110, 'bouncy castle', **F(18))
def _(m):
    m.box(6, 6, 98, 98, 'yel', 14, r=4, t=('ribh', 10)); m.box(6, 2, 98, 12, 'red', 40, r=5); m.box(2, 6, 12, 90, 'blue', 34, r=5); m.box(96, 6, 12, 90, 'blue', 34, r=5); [(m.cyl(x, y, 10, 'red', 48), m.cone(x, y, 10, 'yel', 48, 18)) for x in (11, 99) for y in (11, 95)]
