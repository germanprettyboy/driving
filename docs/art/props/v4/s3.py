"""Building site, industry, roof technology, farm, garden, plants, stones."""
from relief import *
from s2 import F, Lo, chair, awn
R0 = random.Random
# ================================================================ building site
def pal(m, z=3, x=0, y=0): m.box(x, y, 28, 20, 'woodd', z - 1); [m.box(x + i * 4.8, y, 3.9, 20, 'woodl' if i % 2 else 'wood', z) for i in range(6)]
@prop('site', 'pallet', 28, 20, 'pallet', **Lo(22))
def _(m): pal(m)
@prop('site', 'pallet_stack', 32, 24, 'stack of pallets', **Lo(120))
def _(m): pal(m, 8, 3, 3); pal(m, 18, 0, 1); pal(m, 26, 2, 0)
@prop('site', 'pallet_boxes', 28, 22, 'pallet of cardboard boxes', **Lo(110))
def _(m): pal(m, 3, 0, 1); [(m.box(x, y, 13, 10, '#C39A63', z), m.pb(x + 5.5, y, 2, 10, '#9E7544')) for x, y, z in ((0, 1, 16), (14, 1, 26), (0, 11, 26), (14, 11, 16))]
@prop('site', 'pallet_bricks', 28, 22, 'pallet of bricks', **Lo(900))
def _(m): pal(m, 3, 0, 1); m.box(1, 2, 26, 18, 'brick', 20, t=('brick', 7)); m.box(1, 2, 14, 18, 'brick', 25, t=('brick', 7))
@prop('site', 'pallet_blocks', 28, 22, 'pallet of concrete blocks', **Lo(900))
def _(m): pal(m, 3, 0, 1); [m.box(1 + i * 9, 2 + j * 9, 8.4, 8.4, 'concrete', 20 + (i + j) % 2 * 4) or m.pb(3 + i * 9, 4 + j * 9, 1.8, 4, 'dark') or m.pb(6 + i * 9, 4 + j * 9, 1.8, 4, 'dark') for i in range(3) for j in range(2)]
@prop('site', 'pallet_wrapped', 28, 22, 'pallet wrapped in foil', **Lo(400))
def _(m): pal(m, 3, 0, 1); m.box(1, 2, 26, 18, '#CFDDE2', 26, r=2); m.pl(4, 5, 24, 16, c='white', t=2); m.pl(4, 15, 15, 5, c='#AFC3CB')
@prop('site', 'cement_bags', 30, 24, 'cement bags', **Lo(700))
def _(m): [(m.box(i * 15, j * 8, 14.5, 7.6, 'stonel', 8 + (i * 2 + j) % 3 * 5, r=2), m.pb(4 + i * 15, 2.4 + j * 8, 7, 2.6, 'blue')) for i in range(2) for j in range(3)]
@prop('site', 'cement_mixer', 50, 34, 'concrete mixer, tilted drum', **Lo(170))
def _(m): m.box(6, 0, 5, 34, 'black', 9); m.box(0, 11, 22, 12, 'steeld', 16); m.lump; m.dome(32, 17, 16, 'orange', 14, 18); m.ring(35, 17, 10, 1.8, 'orange', 32, b=20); m.add(m.mc(35, 17, 9), 31.5, 'black', 20, bevel=False); m.pc(33, 19, 5, 'steeld'); m.bar(16, 5, 16, 29, 1.6, 'yel', 24)
def cont(name, c, W=122, H=49, open_=False):
    @prop('site', 'container_' + name, W, H, f'{name.replace("_", " ")} shipping container', **F(20))
    def _(m):
        m.box(0, 0, W, H, mix(c, 'black', .25), 50); m.box(2, 2, W - 4, H - 4, c, 52, t=('rib', 6)); [m.box(x, y, 5, 5, 'steeld', 54) for x in (0, W - 5) for y in (0, H - 5)]
for n, c in (('red', 'red'), ('blue', 'blue'), ('green', 'green'), ('orange', 'orange'), ('white', 'stonel'), ('rusty', 'rust')): cont(n, c)
cont('long_teal', 'teal', 244); cont('long_grey', 'grey', 244)
@prop('site', 'container_open', 122, 49, 'open-top container with scrap', **F(18))
def _(m): m.tray(0, 0, 122, 49, 'yel', 40, 'dark', 12, 4); R = R0(3); [m.box(R.uniform(6, 96), R.uniform(6, 34), R.uniform(8, 22), R.uniform(4, 10), R.choice(('rust', 'steel', 'steeld', 'brown', 'blued')), 14 + i * .8) for i in range(26)]; [m.bar(R.uniform(8, 60), R.uniform(8, 40), R.uniform(60, 112), R.uniform(8, 40), 1.4, 'rust', 36) for _ in range(4)]
def skip_(name, fill):
    @prop('site', 'skip_' + name, 104, 56, f'skip with {name}', **Lo(5200))
    def _(m):
        m.poly([(0, 8), (14, 0), (90, 0), (104, 8), (104, 48), (90, 56), (14, 56), (0, 48)], 'yel', 26); m.poly([(5, 11), (16, 4), (88, 4), (99, 11), (99, 45), (88, 52), (16, 52), (5, 45)], 'dark', 26.2, bevel=False); H = m.mp([(5, 11), (16, 4), (88, 4), (99, 11), (99, 45), (88, 52), (16, 52), (5, 45)]); m.hollow(H); m.add(H, 6, 'dark', 0, bevel=False); fill(m); [m.box(x, y, 5, 4, 'steel', 30) for x in (30, 70) for y in (-1, 53)]
def rubble(m): R = R0(5); [m.lump(R.uniform(15, 89), R.uniform(12, 44), R.uniform(5, 10), R.choice(('stone', 'brick', 'stonel', 'concrete', 'brick')), 10, 9, seed=i) for i in range(34)]
def planks(m): R = R0(6); [m.box(R.uniform(8, 40), R.uniform(7, 44), R.uniform(30, 52), 4, R.choice(('wood', 'woodl', 'woodd')), 10 + i) for i in range(15)]
def green_(m): R = R0(7); [m.dome(R.uniform(13, 91), R.uniform(11, 45), R.uniform(3, 6), R.choice(('leaf', 'leafl', 'leafd', 'brown')), 12, 7) for i in range(70)]
def soil_(m): m.lump(52, 28, 42, 'soil', 8, 22, ry=21, t=('noise', .16))
skip_('rubble', rubble); skip_('planks', planks); skip_('garden_waste', green_); skip_('soil', soil_)
@prop('site', 'pipes_concrete', 96, 50, 'stack of concrete pipes', **Lo(2600))
def _(m): [(m.tube(0, i * 16.5, 96, 16.5, 'concrete', 0, rise=16), m.box(0, i * 16.5 + 1, 5, 14.5, 'stonel', 15)) for i in range(3)]; [m.tube(3, 8 + i * 16.5, 90, 16.5, 'stonel', 14, rise=16, b=10) for i in range(2)]
@prop('site', 'pipes_blue', 110, 34, 'bundle of blue plastic pipes', **Lo(260))
def _(m): [m.tube(0, i * 6.7, 110, 6.7, 'bluel', 4, rise=5) for i in range(5)]; [m.tube(2, 3.3 + i * 6.7, 106, 6.7, 'blue', 10, rise=5, b=8) for i in range(4)]; [m.box(x, 0, 2, 34, 'dark', 18) for x in (22, 86)]
@prop('site', 'steel_beams', 130, 34, 'stack of steel girders', **Lo(2400))
def _(m): [(m.box(i % 2 * 4, i * 8.5, 126, 8, 'rust', 10 + i % 2 * 4), m.pb(i % 2 * 4, i * 8.5 + 3, 126, 2, mix('rust', 'black', .4))) for i in range(4)]; [m.box(x, -1, 5, 36, 'wood', 4) for x in (20, 100)]
@prop('site', 'rebar', 120, 26, 'bundle of reinforcing steel', **Lo(900))
def _(m): R = R0(8); [m.bar(2 + R.uniform(0, 5), 3 + i * 1.7, 116 + R.uniform(-5, 3), 3 + i * 1.7 + R.uniform(-1, 1), .9, R.choice(('rust', 'brown', 'steeld')), 5 + i % 3) for i in range(13)]; [m.box(x, 1, 2, 24, 'steel', 10) for x in (24, 60, 96)]
@prop('site', 'planks_stack', 110, 36, 'stack of planks', **Lo(900))
def _(m): [m.box(x, 0, 5, 36, 'woodd', 4) for x in (12, 92)]; [m.box(i % 3 * 2, 1 + i * 6.8, 106, 6.4, ('wood', 'woodl')[i % 2], 16 + (i * 7) % 3 * 2) for i in range(5)]
@prop('site', 'cable_drum', 40, 40, 'cable drum lying flat', **Lo(140))
def _(m): m.cyl(20, 20, 20, 'woodd', 6); m.cyl(20, 20, 14, 'black', 18); m.cyl(20, 20, 20, 'wood', 24, 20, ('plank', 6)); m.cyl(20, 20, 5, 'woodl', 25); m.pc(20, 20, 2.6, 'black')
@prop('site', 'cable_drum_standing', 26, 46, 'cable drum standing upright', **Lo(260))
def _(m): m.tube(5, 5, 16, 36, 'orange', 4, d='x', rise=34, t=('v', 2)); m.tube(0, 0, 5, 46, 'wood', 0, d='x', rise=46); m.tube(21, 0, 5, 46, 'wood', 0, d='x', rise=46)
@prop('site', 'barrier_red', 48, 12, 'red and white road barrier', **Lo(16))
def _(m): m.box(5, 0, 4, 12, 'dark', 4); m.box(39, 0, 4, 12, 'dark', 4); m.box(0, 4, 48, 4, 'red', 20, 12, ('stripe', 8, 'white')); m.dome(7, 6, 2.6, 'yel', 20, 4); m.dome(41, 6, 2.6, 'yel', 20, 4)
@prop('site', 'barrier_water_red', 44, 18, 'red water-filled barrier', **Lo(300))
def _(m): m.box(0, 0, 44, 18, 'red', 7, r=2); m.box(1, 5, 42, 8, 'red', 20, r=2); m.pc(22, 9, 2, 'dark'); m.box(8, 2, 5, 14, 'redd', 12); m.box(31, 2, 5, 14, 'redd', 12)
@prop('site', 'barrier_water_white', 44, 18, 'white water-filled barrier', **Lo(300))
def _(m): m.box(0, 0, 44, 18, 'white', 7, r=2); m.box(1, 5, 42, 8, 'white', 20, r=2); m.pc(22, 9, 2, 'dark'); m.box(8, 2, 5, 14, 'stonel', 12); m.box(31, 2, 5, 14, 'stonel', 12)
@prop('site', 'concrete_barrier', 64, 18, 'concrete barrier', **Lo(1500))
def _(m): m.gable(0, 0, 64, 18, 'concrete', 4, 6); m.box(0, 5, 64, 8, 'concrete', 20); m.pb(0, 6, 64, 2, 'stonel')
@prop('site', 'barrel_beacon', 18, 18, 'orange traffic drum with a warning lamp', **Lo(20))
def _(m): m.cyl(9, 9, 9, 'dark', 3); m.cyl(9, 9, 7.4, 'orange', 22); m.ring(9, 9, 5.4, 1, 'white', 22); m.dome(9, 9, 2.8, 'yel', 23, 5, lum=.2)
@prop('site', 'cones_stack', 18, 18, 'stack of traffic cones', **Lo(14))
def _(m): m.box(1, 1, 16, 16, 'orange', 10, r=1); m.box(2, 2, 14, 14, 'orange', 14, r=1); m.cone(9, 9, 6, 'orange', 14, 20); m.ring(9, 9, 3.6, 1, 'white', 22)
@prop('site', 'portable_toilet', 30, 30, 'portable toilet', **Lo(90))
def _(m): m.box(0, 0, 30, 30, 'blue', 48); m.hip(3, 3, 24, 24, 'white', 48.5, 5); m.cyl(24, 6, 2, 'dark', 58)
@prop('site', 'site_office', 124, 52, 'site office', **F(20))
def _(m): m.box(0, 0, 124, 52, 'steeld', 54); m.box(2, 2, 120, 48, 'white', 56, t=('v', 8)); m.box(86, 14, 24, 22, 'stonel', 66); m.cyl(98, 25, 8, 'steeld', 67); m.pl(91, 25, 105, 25, c='steel'); m.pl(98, 18, 98, 32, c='steel'); m.box(-0, 0, 5, 5, 'steeld', 58); m.box(119, 0, 5, 5, 'steeld', 58); m.box(0, 47, 5, 5, 'steeld', 58); m.box(119, 47, 5, 5, 'steeld', 58); m.box(20, 14, 18, 14, 'glass', 58)
@prop('site', 'generator', 60, 32, 'diesel generator on a trailer', **Lo(900))
def _(m): m.box(8, -1, 12, 34, 'black', 10); m.bar(48, 16, 59, 16, 1.5, 'steel', 8); m.box(0, 2, 50, 28, 'yel', 28, 8, r=2); m.box(5, 6, 16, 20, 'dark', 29, t=('v', 3)); m.cyl(38, 10, 3, 'steeld', 38); m.pc(38, 10, 1.6, 'black'); m.box(28, 16, 14, 9, 'steel', 30)
@prop('site', 'light_tower', 60, 44, 'mobile floodlight tower', **F(20))
def _(m): [m.bar(24, 22, x, y, 1.6, 'steel', 6, 2) for x, y in ((3, 3), (3, 41), (45, 3), (45, 41))]; m.box(12, 11, 26, 22, 'yel', 24, 6); m.bar(38, 22, 58, 22, 1.4, 'steel', 7); m.box(20, 14, 4, 16, 'steeld', 74, 70); [m.box(x, y, 8, 7, 'white', 74, 66, lum=.25) for x in (12, 24) for y in (13, 24)]
@prop('site', 'scaffold', 120, 26, 'scaffolding with planks', **F(26))
def _(m): [m.bar(x, 3, x, 23, 1.2, 'steel', 74) for x in (3, 41, 79, 117)]; m.box(1, 5, 118, 16, 'wood', 72, 69, ('plankh', 5.4)); m.bar(1, 3, 119, 3, 1.2, 'steel', 86); m.bar(1, 23, 119, 23, 1.2, 'steel', 86); [m.dome(x, y, 2, 'orange', 86, 2) for x in (3, 41, 79, 117) for y in (3, 23)]
@prop('site', 'ladder', 100, 14, 'ladder lying on the ground', **Lo(12))
def _(m): m.bar(1, 2, 99, 2, 1.4, 'steel', 3); m.bar(1, 12, 99, 12, 1.4, 'steel', 3); [m.bar(6 + i * 8, 2, 6 + i * 8, 12, 1, 'steel', 3) for i in range(12)]
@prop('site', 'wheelbarrow', 44, 22, 'wheelbarrow with sand', **Lo(25))
def _(m): m.bar(1, 3, 34, 8, 1.2, 'woodd', 12, 8); m.bar(1, 19, 34, 14, 1.2, 'woodd', 12, 8); m.box(33, 9, 11, 4, 'black', 11); m.poly([(9, 1), (31, 3), (34, 7), (34, 15), (31, 19), (9, 21)], 'green', 17); m.poly([(12, 4), (29, 5.5), (31, 8), (31, 14), (29, 16.5), (12, 18)], 'greend', 17.2, bevel=False); m.lump(21, 11, 9, 'sand', 12, 8, ry=6)
@prop('site', 'tool_box', 24, 14, 'red tool box', **Lo(18))
def _(m): m.box(0, 0, 24, 14, 'red', 12, r=1); m.pb(0, 6.5, 24, 1, 'redd'); m.bar(6, 7, 18, 7, 1.2, 'dark', 15)
@prop('site', 'paint_buckets', 30, 24, 'paint buckets', **Lo(24))
def _(m): [(m.cyl(x, y, 6, 'steel', 12), m.pc(x, y, 4.6, c)) for x, y, c in ((7, 8, 'red'), (20, 7, 'bluel'), (14, 17, 'yel'))]; m.bar(22, 17, 29, 21, 1.3, 'woodl', 2); m.box(19, 15, 4, 5, 'black', 3)
@prop('site', 'tyres_stack', 44, 42, 'stacks of old tyres', **Lo(60))
def _(m): [(m.ring(x, y, 7, 4, 'black', z), m.add(m.mc(x, y, 3.6), z - 6, 'black', 0, bevel=False), m.ring(x, y, 7, .7, 'steeld', z + 3.4)) for x, y, z in ((11, 11, 16), (33, 12, 26), (21, 31, 8))]
@prop('site', 'tyre', 24, 24, 'old tyre', **Lo(9))
def _(m): m.ring(12, 12, 8, 4, 'black', 3); m.ring(12, 12, 8, .8, 'steeld', 6.6)
@prop('site', 'tyre_wall', 100, 24, 'wall of red and white tyres', **Lo(160))
def _(m): [(m.ring(12 + i * 19, 12, 8, 4, ('red', 'white')[i % 2], 16), m.add(m.mc(12 + i * 19, 12, 4.4), 6, 'black', 0, bevel=False)) for i in range(5)]
@prop('site', 'crane_base', 90, 90, 'foot of a tower crane', **F(26))
def _(m): m.box(0, 0, 90, 90, 'concrete', 8, t=('noise', .05)); [m.box(x, y, 24, 24, 'stoned', 18) for x in (5, 61) for y in (5, 61)]; m.bar(16, 16, 74, 74, 3, 'yel', 24); m.bar(74, 16, 16, 74, 3, 'yel', 24); m.tray(33, 33, 24, 24, 'yel', 90, 'black', 30, 3, 26); m.bar(34, 34, 56, 56, 1.4, 'yel', 88); m.bar(56, 34, 34, 56, 1.4, 'yel', 88)
@prop('site', 'manhole_open', 60, 44, 'open manhole with a fence and lid', **Lo(60, 60))
def _(m): m.ring(22, 22, 14, 2, 'orange', 18, b=16); [m.cyl(22 + 14 * math.cos(a), 22 + 14 * math.sin(a), 1.6, 'steel', 20) for a in np.arange(.4, 6.3, 1.047)]; m.cyl(22, 22, 9, 'steeld', 1); m.cyl(22, 22, 7.4, 'black', 1.2, bevel=False); m.cyl(49, 32, 9, 'steel', 4, t=('grid', 4))
# ================================================================ industry
def cyl_tank(name, r, c, text, band=None, stair=True):
    @prop('industry', name, 2 * r, 2 * r, text, **F(26))
    def _(m):
        m.cyl(r, r, r, mix(c, 'black', .2), 66); m.cone(r, r, r - 2, c, 66, 8); [m.pl(r, r, r + (r - 3) * math.cos(a), r + (r - 3) * math.sin(a), c=mix(c, 'black', .25)) for a in np.arange(.2, 6.3, .5236)]
        m.ring(r, r, r - 1.5, .9, 'steel', 74, b=60)
        if band: m.ring(r, r, r * .6, 1.6, band, 70)
        m.cyl(r, r, 5, 'steeld', 78); m.box(r + r * .4, r - 8, r * .5, 8, 'steel', 76, 70, ('v', 3))
cyl_tank('tank_white', 48, 'white', 'white storage tank', 'red'); cyl_tank('tank_green', 40, 'greenl', 'green storage tank'); cyl_tank('tank_steel', 56, 'steel', 'large steel storage tank', 'blue')
@prop('industry', 'silo_steel', 64, 64, 'steel silo with a cone roof', **F(26))
def _(m): m.cyl(32, 32, 32, 'steeld', 70); m.cone(32, 32, 31, 'steel', 70, 20); [m.pl(32, 32, 32 + 30 * math.cos(a), 32 + 30 * math.sin(a), c='steeld') for a in np.arange(0, 6.2, .393)]; m.cyl(32, 32, 6, 'stonel', 90); m.bar(32, 32, 62, 32, 2, 'yel', 92, 74)
@prop('industry', 'silos_double', 120, 60, 'two silos with a catwalk', **F(26))
def _(m): [(m.cyl(x, 30, 29, 'stonel', 72), m.dome(x, 30, 27, 'white', 72, 9)) for x in (30, 90)]; m.box(26, 26, 68, 8, 'steeld', 86, 82, ('v', 4)); m.bar(26, 26, 94, 26, .9, 'yel', 92); m.bar(26, 34, 94, 34, .9, 'yel', 92)
@prop('industry', 'gas_tank', 110, 40, 'lying gas tank', **F(16))
def _(m): [m.box(x, 0, 10, 40, 'concrete', 8) for x in (20, 80)]; m.tube(12, 2, 86, 36, 'white', 6, rise=34, b=6); m.dome(13, 20, 12, 'white', 6, 34, ry=18, b=6); m.dome(97, 20, 12, 'white', 6, 34, ry=18, b=6); m.pb(30, 5, 50, 4, 'red'); m.cyl(55, 20, 5, 'steeld', 46)
@prop('industry', 'gas_bottles', 40, 28, 'gas bottles in a cage', **Lo(260))
def _(m): m.box(0, 0, 40, 28, 'concrete', 3); [(m.cyl(8 + i * 12, 8 + j * 12, 5, ('red', 'bluel', 'greenl')[(i + j) % 3], 26), m.dome(8 + i * 12, 8 + j * 12, 4.4, ('red', 'bluel', 'greenl')[(i + j) % 3], 26, 4), m.cyl(8 + i * 12, 8 + j * 12, 1.6, 'gold', 33)) for i in range(3) for j in range(2)]; [m.bar(*q, .8, 'steel', 34) for q in ((1, 1, 39, 1), (1, 27, 39, 27), (1, 1, 1, 27), (39, 1, 39, 27))]
def drum(name, c, text, dirty=False, z=22):
    @prop('industry', 'drum_' + name, 24, 24, text, **Lo(110))
    def _(m): m.cyl(12, 12, 12, c, z); m.cyl(12, 12, 10, mix(c, 'black', .12), z - 1 + 1.2); m.ring(12, 12, 11, .9, c, z); m.pc(7, 9, 2, 'black'); m.pc(16, 15, 1.3, 'black'); dirty and m.pp([(4, 16), (12, 12), (18, 18), (10, 21)], 'black')
for n, c, t in (('blue', 'blue', 'blue oil drum'), ('red', 'red', 'red oil drum'), ('green', 'green', 'green oil drum'), ('yellow', 'yel', 'yellow oil drum')): drum(n, c, t)
drum('rusty', 'rust', 'rusty oil drum', True)
@prop('industry', 'drum_fire', 26, 26, 'burning drum', **Lo(80))
def _(m): m.cyl(13, 13, 12, 'rust', 22); m.cyl(13, 13, 9.5, 'black', 22.2, bevel=False); [m.lump(13, 13, r, c, z, 3, n=7, rough=.2, seed=i, lum=.4, slope=.2) for i, (r, c, z) in enumerate(((8.6, '#D8432C', 23), (6, 'orange', 27), (3.4, '#FBD85A', 31)))]
@prop('industry', 'drums_pallet', 50, 50, 'four drums on a pallet', **Lo(460))
def _(m): [m.box(1 + i * 7, 0, 6, 50, 'wood', 4) for i in range(7)]; [(m.cyl(x, y, 11.5, c, 26), m.ring(x, y, 10.4, .9, c, 26), m.pc(x - 4, y - 3, 1.6, 'black')) for x, y, c in ((13, 13, 'blue'), (37, 13, 'blue'), (13, 37, 'blue'), (37, 37, 'orange'))]
@prop('industry', 'drums_fallen', 60, 44, 'fallen drums with a puddle of oil', **Lo(200))
def _(m): m.ground(m.mc(38, 30, 20, 11), '#17161A', 210); m.tube(2, 4, 32, 20, 'yel', 0, rise=20); [m.pb(x, 4, 2, 20, 'yel') for x in (12, 23)]; m.box(2, 5, 2, 18, 'dark', 12); m.cyl(48, 13, 11, 'green', 22); m.ring(48, 13, 10, .9, 'green', 22)
@prop('industry', 'ibc_tank', 44, 36, 'plastic liquid tank in a cage', **Lo(700))
def _(m): m.box(0, 0, 44, 36, 'woodd', 4); m.box(2, 2, 40, 32, '#DDE8EA', 34, r=3); [m.bar(x, 1, x, 35, .8, 'steel', 35) for x in (2, 15, 28, 42)]; [m.bar(2, y, 42, y, .8, 'steel', 35) for y in (1, 12, 24, 35)]; m.cyl(22, 18, 5, 'red', 37)
@prop('industry', 'transformer', 80, 60, 'electricity transformer behind insulators', **F(16))
def _(m): m.box(0, 0, 80, 60, 'concrete', 5); m.box(16, 10, 48, 40, 'steel', 36); [m.box(x, 14, 4, 32, 'steeld', 32) for x in (4, 9, 67, 72)]; [(m.cyl(x, 20, 5, 'brown', 42), m.cyl(x, 20, 3.6, 'brick', 50), m.cyl(x, 20, 2, 'steel', 56)) for x in (26, 40, 54)]; m.tube(22, 34, 36, 10, 'steel', 40, rise=7, b=36)
@prop('industry', 'pipe_straight', 100, 14, 'pipeline section', **F(8))
def _(m): m.tube(0, 1, 100, 12, 'steel', 8, rise=10, b=6); [m.box(x, 0, 4, 14, 'steeld', 20, 6) for x in (0, 48, 96)]; [m.box(x, 2, 6, 10, 'concrete', 7) for x in (22, 72)]
@prop('industry', 'pipe_corner', 60, 60, 'pipeline bend', **F(8))
def _(m): d = np.hypot(m.xx - 60, m.yy - 60); m.add((np.abs(d - 52) < 6) & (m.xx < 60) & (m.yy < 60), 8 + np.sqrt(np.maximum(36 - (d - 52) ** 2, 0)) * 1.6, 'steel', 6, bevel=False); m.box(56, 1, 4, 14, 'steeld', 20, 6); m.box(1, 56, 14, 4, 'steeld', 20, 6)
@prop('industry', 'pipe_valve', 60, 34, 'pipeline with a red valve wheel', **F(10))
def _(m): m.tube(0, 11, 60, 12, 'steel', 8, rise=10, b=6); m.box(0, 10, 4, 14, 'steeld', 20, 6); m.box(56, 10, 4, 14, 'steeld', 20, 6); m.box(22, 8, 16, 18, 'steeld', 22, 6); m.ring(30, 17, 10, 1.5, 'red', 34, b=32); [m.bar(30, 17, 30 + 10 * math.cos(a), 17 + 10 * math.sin(a), 1, 'red', 34) for a in np.arange(.5, 6.5, 1.571)]; m.dome(30, 17, 2.4, 'steel', 34, 3)
@prop('industry', 'conveyor', 150, 28, 'conveyor belt with coal', **F(18))
def _(m): [m.box(x, 0, 5, 28, 'steeld', 6 + x * .28) for x in (10, 70, 130)]; m.ramp(0, 3, 150, 22, 'yel', 10, 50, b=4); m.ramp(2, 6, 146, 16, 'black', 11, 51, b=4, t=('v', 9)); R = R0(4); [m.lump(x, 14 + R.uniform(-4, 4), R.uniform(3, 5), 'dark', 11 + x * .27, 5, seed=x) for x in range(8, 144, 6)]
@prop('industry', 'heap_coal', 90, 74, 'heap of coal', **F(12))
def _(m): m.lump(45, 37, 43, 'black', 0, 30, ry=35, t=('noise', .3)); R = R0(9); [m.lump(45 + R.uniform(-24, 24), 37 + R.uniform(-18, 18), R.uniform(2, 5), 'dark', 14, 12, seed=i) for i in range(40)]
@prop('industry', 'scrap_heap', 110, 80, 'heap of scrap metal', **F(14))
def _(m):
    R = R0(11); m.lump(55, 40, 50, 'rust', 0, 14, ry=36, t=('noise', .3))
    for i in range(60):
        a, d = R.uniform(0, 6.28), R.uniform(0, 1) ** .6; x, y = 55 + 42 * d * math.cos(a), 40 + 28 * d * math.sin(a); c = R.choice(('rust', 'steel', 'steeld', 'brown', 'blued', 'redd', 'grey')); z = 30 * (1 - d) + 8
        (m.bar(x, y, x + R.uniform(-14, 14), y + R.uniform(-10, 10), R.uniform(1, 2.4), c, z) if i % 3 else m.box(x - 6, y - 4, R.uniform(8, 16), R.uniform(5, 11), c, z))
    m.ring(38, 32, 7, 3.4, 'black', 34); m.box(60, 36, 22, 14, 'redd', 38, r=2); m.pb(64, 39, 14, 8, 'black')
@prop('industry', 'car_cubes', 60, 46, 'crushed car cubes', **Lo(2600))
def _(m): [m.box(x, y, 28, 22, c, z, t=('noise', .34)) for x, y, c, z in ((0, 0, 'blued', 20), (31, 1, 'redd', 22), (1, 24, 'steel', 18), (30, 24, 'greend', 24))]; m.box(16, 12, 28, 22, 'rust', 42, 22, ('noise', .34))
@prop('industry', 'cooling_tower', 150, 150, 'cooling tower', **F(28))
def _(m): d = np.hypot(m.xx - 75, m.yy - 75); m.add((d <= 75) & (d > 49), 80 - np.maximum(d - 52, 0) * 1.2, 'concrete', 0, bevel=False); m.ring(75, 75, 52, 3, 'stonel', 82); m.add(d < 49, 40 - (49 - d) * .4, 'stoned', 0, bevel=False, slope=.3); q = d < 38; m.add(q, 26, '#D8E2E6', 0, ('noise', .06), bevel=False)
@prop('industry', 'chimney_round', 44, 44, 'factory chimney with red rings', **F(30))
def _(m): m.cone(22, 22, 22, 'brick', 40, 60); m.ring(22, 22, 13, 2, 'white', 66); m.ring(22, 22, 9, 2, 'red', 84); m.cyl(22, 22, 7, 'white', 100); m.cyl(22, 22, 4.4, 'black', 100.2, bevel=False)
@prop('industry', 'pump_unit', 70, 40, 'water pump with motor', **F(8))
def _(m): m.box(0, 0, 70, 40, 'concrete', 4); m.tube(6, 12, 26, 18, 'blue', 6, rise=18, t=('v', 4)); m.box(32, 17, 8, 8, 'steel', 16); m.cyl(50, 21, 13, 'blue', 20); m.cyl(50, 21, 8, 'blued', 22); m.bar(50, 8, 50, -1 + 2, 4, 'steel', 14); m.bar(58, 21, 69, 21, 4, 'steel', 12)
@prop('industry', 'weighbridge', 200, 64, 'lorry weighbridge', kind='flat')
def _(m): m.box(0, 0, 200, 64, 'concrete', 1); m.box(6, 6, 188, 52, 'steeld', 2, t=('grid', 6)); m.pb(6, 6, 188, 3, 'yel'); m.pb(6, 55, 188, 3, 'yel')
@prop('industry', 'loading_dock', 90, 60, 'loading dock with rubber buffers', **F(6))
def _(m): m.box(0, 0, 90, 60, 'concrete', 24, t=('noise', .04)); m.box(0, 52, 90, 4, 'yel', 24.5, t=('diag', 5, 'black')); m.box(22, 20, 46, 32, 'steel', 25, t=('grid', 6)); m.box(10, 56, 10, 5, 'black', 22); m.box(70, 56, 10, 5, 'black', 22)
# ================================================================ things on roofs
@prop('roofkit', 'ac_unit', 40, 32, 'air conditioner with one fan', **F(8))
def _(m): m.box(0, 0, 40, 32, 'stonel', 18); m.cyl(16, 16, 12, 'steeld', 19); [m.poly([(16, 16), (16 + 11 * math.cos(a), 16 + 11 * math.sin(a)), (16 + 11 * math.cos(a + .7), 16 + 11 * math.sin(a + .7))], 'steel', 19.6) for a in np.arange(0, 6.2, 1.571)]; m.dome(16, 16, 3, 'stonel', 20, 2); m.pb(32, 4, 5, 24, 'steel')
@prop('roofkit', 'ac_unit_double', 70, 36, 'air conditioner with two fans', **F(8))
def _(m): m.box(0, 0, 70, 36, 'stonel', 20); [(m.cyl(x, 18, 14, 'steeld', 21), [m.poly([(x, 18), (x + 13 * math.cos(a), 18 + 13 * math.sin(a)), (x + 13 * math.cos(a + .7), 18 + 13 * math.sin(a + .7))], 'steel', 21.6) for a in np.arange(0, 6.2, 1.257)], m.dome(x, 18, 3, 'stonel', 22, 2)) for x in (18, 52)]
@prop('roofkit', 'vent_pipe', 14, 14, 'vent pipe with a cap', **F(8))
def _(m): m.cyl(7, 7, 5, 'steeld', 14); m.cone(7, 7, 7, 'steel', 16, 5, b=14)
@prop('roofkit', 'vent_turbine', 22, 22, 'turbine ventilator', **F(8))
def _(m): m.cyl(11, 11, 8, 'steeld', 10); m.dome(11, 11, 10.5, 'steel', 12, 10); [m.pl(11, 11, 11 + 10 * math.cos(a), 11 + 10 * math.sin(a), c='steeld') for a in np.arange(0, 6.2, .524)]
@prop('roofkit', 'duct', 90, 40, 'ventilation duct with a bend', **F(8))
def _(m): m.box(0, 2, 70, 16, 'steel', 18, 4, ('v', 14)); m.box(54, 2, 16, 38, 'steel', 18, 4, ('h', 12)); m.box(66, 20, 24, 18, 'stonel', 24); m.pb(69, 23, 18, 12, 'dark')
@prop('roofkit', 'solar_panel', 52, 34, 'tilted solar panel', **F(8))
def _(m): m.box(2, 28, 48, 5, 'steeld', 8); m.ramp(0, 0, 52, 32, 'blued', 20, 5, 'y', b=3, t=('grid', 8)); m.pl(5, 27, 22, 5, c='bluel', t=2)
@prop('roofkit', 'solar_row', 160, 36, 'row of solar panels', **F(8))
def _(m): [m.ramp(i * 40, 0, 38.5, 34, 'blued', 20, 5, 'y', b=3, t=('grid', 8)) for i in range(4)]; [m.pl(4 + i * 40, 28, 18 + i * 40, 6, c='bluel', t=2) for i in range(4)]
@prop('roofkit', 'satellite_dish', 34, 34, 'satellite dish', **F(10))
def _(m): d = np.hypot((m.xx - 17), (m.yy - 17)); m.add(d <= 16, 14 + d * .5, 'white', 8, bevel=False); m.ring(17, 17, 15.4, .9, 'stonel', 22); m.bar(17, 32, 17, 17, 1, 'steeld', 20, 30); m.dome(17, 17, 2.8, 'dark', 28, 4)
@prop('roofkit', 'satellite_large', 90, 90, 'large satellite dish on a base', **F(14))
def _(m): d = np.hypot((m.xx - 45), (m.yy - 45)); m.box(20, 20, 50, 50, 'steeld', 12); m.add(d <= 44, 24 + (d / 44) ** 2 * 16, 'white', 20, bevel=False); [m.pl(45, 45, 45 + 42 * math.cos(a), 45 + 42 * math.sin(a), c='stonel') for a in np.arange(0, 6.2, .524)]; [m.bar(45 + 38 * math.cos(a), 45 + 38 * math.sin(a), 45, 45, 1.2, 'steel', 40, 62) for a in (.5, 2.6, 4.7)]; m.cyl(45, 45, 5, 'red', 66)
@prop('roofkit', 'antenna_mast', 60, 60, 'antenna mast with guy ropes', **F(26))
def _(m): [m.bar(30, 30, x, y, .7, 'steel', 60, 2) for x, y in ((2, 2), (58, 2), (2, 58), (58, 58))]; m.box(26, 26, 8, 8, 'steeld', 8); m.cyl(30, 30, 2.4, 'red', 92); [m.bar(30 - 9, 30 + dy, 30 + 9, 30 + dy, .8, 'steel', 88) for dy in (-7, 0, 7)]; m.bar(30, 20, 30, 40, .9, 'steel', 89)
@prop('roofkit', 'cell_tower', 70, 70, 'mobile phone mast', **F(28))
def _(m): m.box(6, 6, 58, 58, 'concrete', 4); m.tray(23, 23, 24, 24, 'steel', 80, 'dark', 10, 2, 6); m.bar(24, 24, 46, 46, 1.2, 'steel', 80); m.bar(46, 24, 24, 46, 1.2, 'steel', 80); m.ring(35, 35, 18, 1.2, 'steel', 92, b=90); [m.box(35 + 20 * math.cos(a) - 4, 35 + 20 * math.sin(a) - 4, 8, 8, 'white', 98, 86) for a in (-1.57, .52, 2.62)]; m.dome(35, 35, 3, 'red', 100, 4)
@prop('roofkit', 'skylight_dome', 32, 32, 'domed skylight', **F(8))
def _(m): m.box(0, 0, 32, 32, 'stonel', 8); m.box(3, 3, 26, 26, 'glass', 9); m.dome(16, 16, 13, 'glass', 8, 9); m.pl(9, 15, 15, 8, c='white', t=2)
@prop('roofkit', 'skylight_pyramid', 44, 44, 'glass pyramid', **F(10))
def _(m): m.box(0, 0, 44, 44, 'steeld', 8); m.hip(2, 2, 40, 40, 'glass', 8, 18, t=('grid', 8)); m.pl(2, 2, 42, 42, c='white'); m.pl(42, 2, 2, 42, c='white')
@prop('roofkit', 'skylight_long', 120, 30, 'long glass skylight', **F(10))
def _(m): m.box(0, 0, 120, 30, 'steeld', 8); m.gable(2, 2, 116, 26, 'glass', 8, 12, t=('v', 10)); m.pb(2, 14, 116, 1.6, 'white')
@prop('roofkit', 'chimney_brick', 24, 18, 'brick chimney with two pots', **F(12))
def _(m): m.box(0, 0, 24, 18, 'brick', 22, t=('brick', 6)); m.box(1, 1, 22, 16, 'concrete', 25, 22); [(m.cyl(x, 9, 4, 'orange', 32), m.pc(x, 9, 2.2, 'black')) for x in (7, 17)]
@prop('roofkit', 'water_tank_wood', 70, 70, 'wooden water tank on legs', **F(26))
def _(m): [m.box(x, y, 6, 6, 'steeld', 40) for x in (8, 56) for y in (8, 56)]; m.cyl(35, 35, 32, 'woodd', 74, 40); m.cone(35, 35, 34, 'wood', 74, 18, b=72); [m.pl(35, 35, 35 + 33 * math.cos(a), 35 + 33 * math.sin(a), c='woodd') for a in np.arange(0, 6.2, .3927)]; m.dome(35, 35, 3, 'steel', 91, 3)
@prop('roofkit', 'stair_head', 64, 48, 'stairwell exit on a flat roof', **F(18))
def _(m): m.box(0, 0, 64, 48, 'concrete', 48); m.box(3, 3, 58, 42, 'stoned', 46.5, bevel=False) if 0 else m.pb(3, 3, 58, 42, 'stone'); m.box(22, 48, 20, 4, 'steeld', 30); m.box(40, 10, 12, 12, 'steel', 54); m.cyl(14, 12, 3, 'steeld', 58)
@prop('roofkit', 'helipad', 200, 200, 'helicopter landing pad', kind='flat')
def _(m): m.cyl(100, 100, 100, 'stoned', 4); m.cyl(100, 100, 96, 'asphalt', 5, t=('noise', .05)); m.paint(m.mc(100, 100, 84) & ~m.mc(100, 100, 77), 'yel'); [m.pb(*q, 'white') for q in ((68, 58, 12, 84), (120, 58, 12, 84), (78, 94, 44, 12))]; [m.dome(100 + 93 * math.cos(a), 100 + 93 * math.sin(a), 3, 'red', 5, 3, lum=.3) for a in np.arange(0, 6.2, .524)]
@prop('roofkit', 'roof_garden_bed', 80, 34, 'raised bed on a roof terrace', **F(6))
def _(m): m.tray(0, 0, 80, 34, 'woodd', 12, 'soil', 9, 3); R = R0(12); [m.dome(R.uniform(7, 73), R.uniform(7, 27), R.uniform(2.5, 5), R.choice(('leaf', 'leafl', 'leafd', 'purple', 'leaf')), 10, 6) for _ in range(44)]
@prop('roofkit', 'jacuzzi', 48, 48, 'hot tub', **F(10))
def _(m): m.box(0, 0, 48, 48, 'wood', 18, t=('plankh', 5), r=3); m.box(4, 4, 40, 40, 'white', 19, r=6); m.add(m.mb(9, 9, 30, 30, 6), 19.2, '#6CC0DC', 0, bevel=False); R = R0(3); [m.pc(R.uniform(13, 35), R.uniform(13, 35), R.uniform(1, 2), 'white') for _ in range(18)]
