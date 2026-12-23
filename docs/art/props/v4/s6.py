"""Families, part 1: nature, vehicles, market, street. Every entry is a sensible variant: another species, season, size, load, ware or livery."""
from relief import *
from relief import REG
import s1, s2, s3, s4, s5
from s1 import van, cab, wheels, tree, fir, palm, bare, T
from s2 import F, Lo, stall, parasol, crate, planter, chair, cups, bench, laid_bike, crates
from s4 import bush, patch, fbed, rock, heap, field, rows
R0 = random.Random
C = dict(red='red', orange='orange', yellow='yel', green='green', lime='greenl', teal='teal', blue='blue', sky='bluel', purple='purple', pink='pink', brown='brown', white='white', grey='grey', black='dark', cream='cream', navy='blued', wine='redd')
def sh(c, *t): return tuple(mix(c, 'black', .42 - i * .2) if i < 2 else mix(c, 'white', .2) for i in range(3))

# ================================================================ trees: species x season x size
SP = dict(ash=('#4F8236', 46), hornbeam=('#3F7A3A', 40), elm=('#47763A', 48), rowan=('#4E8A44', 28), hazel=('#5C9444', 24), aspen=('#7DA64E', 32), locust=('#6E9A48', 38), sycamore=('#4A7E3C', 50), pear=('#569048', 30), fig=('#4C8650', 32), mulberry=('#437A40', 36), tulip_tree=('#6A9A42', 46), ginkgo=('#84AC48', 34), catalpa=('#6FA652', 42), oak_red=('#4A7A34', 48), whitebeam=('#86A886', 32))
AUT = dict(ash='#D9B23C', hornbeam='#C9962F', elm='#C8A23A', rowan='#C5472B', hazel='#CDA83E', aspen='#E8BE3A', locust='#DDBB48', sycamore='#B8762E', pear='#A83A2C', fig='#CFAE44', mulberry='#D2B040', tulip_tree='#E3B62F', ginkgo='#F2CF3E', catalpa='#C6B552', oak_red='#A8372A', whitebeam='#B08A4A')
for i, (s, (c, r)) in enumerate(SP.items()):
    n = s.replace('_', ' '); a = AUT[s]
    for size, q in (('small', .5), ('medium', .75), ('large', 1)):
        rr = max(14, int(r * q)); tree(f'{s}_{size}', rr, sh(c), f'{size} {n}', seed=100 + i * 7 + int(q * 9)); tree(f'{s}_{size}_autumn', rr, sh(a), f'{size} {n} in autumn', seed=200 + i * 7 + int(q * 9))
    tree(f'{s}_snow', int(r * .8), ('#8FA3AE', '#D3DEE4', '#F6F9FA'), f'{n} under snow', seed=300 + i)
for i, (s, c, d) in enumerate((('cherry_white', '#EBDDD9', '#FFFFFF'), ('cherry_dark', '#C9587F', '#F0A8BE'), ('peach', '#EFA58E', '#FBD5C6'), ('jacaranda', '#8E78C4', '#B9A8E2'), ('hawthorn', '#5E9850', '#F6F2E8'), ('laburnum', '#6E9E48', '#F4D545'), ('crape_myrtle', '#C2477A', '#EE9ABF'), ('flame_tree', '#C23B22', '#F08A3C'))):
    for size, r in (('small', 20), ('medium', 30), ('large', 40)): tree(f'{s}_{size}', r, sh(c), f"{size} {s.replace('_', ' ')} in blossom", seed=400 + i * 5 + r, dots=d)
for i, (s, c) in enumerate((('pine', '#4A7350'), ('cedar', '#4F7F72'), ('douglas', '#2F6845'), ('juniper', '#5A8478'), ('thuja', '#4C8040'), ('yew', '#24502F'))):
    for size, r in (('small', 18), ('medium', 29), ('large', 41)):
        fir(f'{s}_{size}', r, sh(c), f'{size} {s}', 3 + r // 12, 8 + r // 9, seed=500 + i * 9 + r); fir(f'{s}_{size}_snow', r, (mix(c, 'black', .4), c, '#F1F5F7'), f'{size} {s} with snow', 3 + r // 12, 8 + r // 9, '#EEF3F6', seed=500 + i * 9 + r)
for i, (s, n, r, w, cu, col) in enumerate((('royal', 10, 44, 6.5, .4, '#4F8E3E'), ('washingtonia', 14, 34, 5, .25, '#5E9444'), ('queen', 9, 40, 7, .9, '#6FA24C'), ('dwarf', 8, 22, 4.5, .4, '#5C9A48'), ('dry', 9, 36, 5, .7, '#A8934E'))): palm(f'palm_{s}', r, n, (mix(col, 'black', .22), col, mix(col, 'white', .4)), f'{s} palm', w, 'brown' if s == 'queen' else None, 20 + i, cu)
for i in range(10): bare(f'bare_{"cdefghijkl"[i]}', 24 + i * 3, ('#7A5C44', '#6E5A4C', '#8A7462')[i % 3], f'bare tree, shape {i + 3}', 30 + i, i % 3 == 2)

# ================================================================ bushes, patches, beds, planters
BU = dict(azalea=('leafd', '#E05A8A'), camellia=('#23512B', '#D8344A'), hibiscus=('leafd', '#E8503A'), weigela=('leaf', '#E48AA8'), viburnum=('leafd', '#F2EEE2'), buddleia=('leaf', '#8A6CC0'), jasmine=('#336B33', '#FBF6E4'), gorse=('#3E6B30', '#F1CE34'), elder=('leaf', '#F0EBD8'), firethorn=('#23512B', '#F0862C'), holly=('#1F4A2D', '#D0302A'), blueberry=('leafl', '#4A5FA8'))
for i, (s, (c, d)) in enumerate(BU.items()):
    for size, r in (('small', 12), ('medium', 18), ('large', 25)): bush(f'{s}_{size}', r, sh(c), f'{size} {s} bush', d, 600 + i * 5 + r)
PL = dict(roses=('#D8344A', '#F0A0B4'), violets=('#6A4AA8', '#9A7CD0'), lilies=('#F6F1E6', '#F2C8D6'), sunflowers=('#EDBB2E', '#F6D35A'), asters=('#8A7CC8', '#C8B8EA'), marigolds=('#EE8A24', '#F6B63E'), bluebells=('#4F6CC8', '#7F98E4'), heather=('#A85C98', '#C98ABB'), crocuses=('#8858B8', '#F0C83A'), snowdrops=('#F8F8F4', '#E6EEE2'), geraniums=('#D83A3A', '#EC7060'), anemones=('#4A62C0', '#D84A6A', '#F6F1E6'))
for s, cs in PL.items():
    for k, (w, h, n) in enumerate(((26, 22, 14), (44, 36, 34), (70, 48, 66))): patch(f'{s}_{("small", "medium", "large")[k]}', f'{("small", "medium", "large")[k]} patch of {s}', cs, w, h, n, big=1.9)
SC = dict(red_white=('red', 'white'), blue_white=('#5F7BDC', 'white'), purple_yellow=('purple', 'yel'), pink=('pink', '#F6CBD8', '#C0487A'), orange=('orange', 'yel'), white=('white', '#EDE6CF'), mixed=('red', 'yel', 'white', 'purple', 'pink'), sunset=('red', 'orange', '#F4B6A0'))
for s, cs in SC.items():
    n = s.replace('_', ' and '); fbed(f'round_small_{s}', f'small round flower bed, {n}', 52, 52, cs, True); fbed(f'round_large_{s}', f'large round flower bed, {n}', 110, 110, cs, True); fbed(f'strip_{s}', f'narrow flower bed, {n}', 120, 26, cs); fbed(f'strip_{s}_v', f'narrow flower bed, {n}, upright', 26, 120, cs); fbed(f'square_{s}', f'square flower bed, {n}', 48, 48, cs)
    for p, c, r, w, h in (('stone', 'stonel', 1, 34, 34), ('dark', 'dark', 1, 30, 30), ('wood', 'wood', 0, 48, 22), ('brick', 'brick', 0, 36, 36)): prop('street', f'planter_{p}_{s}', w, h, f'{p} planter with flowers, {n}', **Lo(260))(lambda m, w=w, h=h, c=c, cs=cs, r=r: planter(m, w, h, c, cs, r))

# ================================================================ rocks and heaps
for i, (s, c) in enumerate((('granite', '#A09C98'), ('basalt', '#5E5E64'), ('limestone', '#CFC9B4'), ('slate', '#6C7884'), ('marble', '#E2DFDA'), ('clay', '#A86A4A'))):
    for k, (size, w, h, z, mass) in enumerate((('tiny', 14, 12, 6, 20), ('small', 26, 22, 10, 180), ('medium', 44, 38, 18, 1000), ('large', 68, 56, 28, 0), ('flat', 58, 40, 8, 1100))): rock(f'{s}_{size}', w, h, c, f'{size} {s} rock', z, mass, 700 + i * 9 + k)
for s, c, n in (('coal_small', '#2B2C30', .3), ('compost', '#4A3626', .22), ('salt', '#F2F2EE', .04), ('bark', '#8A5A38', .3), ('red_sand', '#C4764A', .06), ('chippings', '#C9BFA6', .3), ('grain', '#DDB65A', .16), ('sawdust', '#D9B98A', .1), ('ash', '#8E8E8C', .12), ('turf', '#5E7E3C', .25)):
    heap(s, c, f"heap of {s.replace('_', ' ').replace(' small', '')}", 56, 46, n); heap(s + '_big', c, f"big heap of {s.replace('_', ' ').replace(' small', '')}", 100, 80, n)

# ================================================================ fields
CR = dict(carrots=('#6FA552', 2.8, 8), beetroot=('#7A3A52', 3.6, 8), onions=('#8FB88A', 2.2, 5), spinach=('#2F6A38', 3.8, 8), cauliflower=('#E6E4D0', 3.6, 10), red_cabbage=('#7A5A94', 4.2, 10), beans=('#4E8C40', 4, 8), peas=('#7AB04E', 3.8, 8), tobacco=('#8FA850', 4.6, 10), tea=('#3A6E36', 5, 8), peppers=('#4A8A3E', 3.8, 10), courgette=('#5E9A48', 4.8, 10))
for s, (c, r, st) in CR.items(): field(s, f"{s.replace('_', ' ')} field", rows(c, r, st, 4, mix(c, 'white', .2)))
field('seedlings', 'field of seedlings', rows('leafl', 1.6, 8, 2, 'leaf')); field('seedlings_dense', 'dense field of seedlings', rows('leafl', 2.1, 5, 3, 'leaf'))
def cereal(c, d, e): return lambda m: (m.box(0, 0, 80, 80, c, 14, bevel=False, t=('ribh', 4)), [m.pb(R.uniform(0, 79), R.uniform(0, 78), 1, 2, R.choice((d, e))) for R in (R0(6),) for _ in range(460)])
for s, c, d, e in (('barley', '#D8C27A', '#F0E2A8', '#B49A50'), ('rye', '#B9A878', '#D8CCA0', '#8E7E52'), ('green_wheat', '#7FA850', '#A2C872', '#5C8438'), ('rapeseed', '#E6D032', '#F8EC7A', '#A8B43A'), ('rice', '#8FBF5A', '#B8DC84', '#5E9048'), ('hay', '#A9B45C', '#CDD488', '#7E8A40'), ('stubble', '#C9A868', '#E8D09A', '#7A5A3A'), ('meadow', '#5E8E42', '#86B45E', '#457234')): field(s, f"{s.replace('_', ' ')} field", cereal(c, d, e))

# ================================================================ vehicles
V = dict(pad=16, kind='fixed'); VC = ('red', 'orange', 'green', 'teal', 'blue', 'sky', 'purple', 'grey', 'black', 'cream')
for n in VC:
    c = C[n]
    prop('vehicles', f'van_{n}', 108, 41, f'{n} van', **V)(lambda m, c=c: (van(m, 108, 41, c), m.pb(4, 8, 78, 1, mix(c, 'black', .22)), m.pb(4, 32, 78, 1, mix(c, 'black', .22)), [m.pb(x, 9, 1, 23, mix(c, 'black', .12)) for x in (22, 40, 58, 76)], m.box(12, 16, 7, 9, 'dark', 46)))
    def rack(m, c=c): van(m, 116, 42, c); [m.box(x, 4, 2, 34, 'steel', 52, 48) for x in (10, 42, 74)]; [m.bar(4, y, 90, y, 1.2, 'woodl', 54) for y in (12, 20)]; [m.bar(8 + i * 8, 12, 8 + i * 8, 20, .8, 'woodl', 54) for i in range(11)]; m.tube(6, 27, 78, 6, 'orange', 52, rise=4, b=50)
    prop('vehicles', f'van_ladder_{n}', 116, 42, f'{n} tradesman van with ladder and pipes on the roof', **V)(rack)
    def boxt(m, c=c): wheels(m, 150, 48, (22, 114)); m.box(0, 0, 112, 48, c, 62, 10); m.box(3, 3, 106, 42, mix(c, 'white', .14), 63); [m.pb(x, 3, 1, 42, c) for x in range(24, 108, 21)]; m.box(112, 6, 4, 36, 'dark', 20); cab(m, 117, 48, 'white', 33)
    prop('vehicles', f'box_truck_{n}', 150, 48, f'white lorry with {n} box', **V)(boxt)
    def semi(m, c=c): [m.tube(x, y, 17, 11, 'black', 6, rise=12, t=('v', 4)) for x in (6, 25) for y in (0, 39)]; m.box(58, -1, 14, 3, 'black', 8); m.box(58, 48, 14, 3, 'black', 8); m.box(0, 9, 60, 32, 'steeld', 16, 8); m.cyl(20, 25, 9, 'dark', 20); m.box(52, 6, 6, 38, 'steel', 44); cab(m, 56, 50, c, 34, 54); m.ramp(58, 8, 14, 34, mix(c, 'white', .2), 70, 56)
    prop('vehicles', f'tractor_unit_{n}', 90, 50, f'{n} tractor unit without trailer', **V)(semi)
    def camp(m, c=c): m.poly([(92, 12), (112, 21), (112, 25), (92, 34)], 'steeld', 9); m.box(0, 0, 98, 46, 'white', 46, 6, r=7); m.pb(5, 5, 86, 3, c); m.pb(5, 38, 86, 3, c); m.box(12, 15, 16, 16, 'glass', 49); m.box(58, 14, 18, 18, 'stonel', 50, t=('v', 4)); m.cyl(42, 12, 3, 'steel', 50)
    prop('vehicles', f'caravan_{n}', 114, 46, f'caravan with {n} stripes', **V)(camp)
    prop('vehicles', f'scooter_{n}', 34, 16, f'{n} motor scooter', pad=6, kind='loose', mass=95)(lambda m, c=c: (m.box(0, 6, 9, 4, 'black', 8), m.box(26, 6, 8, 4, 'black', 8), m.box(2, 4, 15, 8, c, 14, 4, r=3), m.box(3, 5, 12, 6, 'brown', 17, r=2), m.box(16, 5, 8, 6, 'dark', 7), m.box(23, 3, 5, 10, c, 18, 4, r=2), m.bar(24, 1, 24, 15, 1, 'dark', 21), m.dome(27, 8, 2, 'white', 18, 2)))
    prop('vehicles', f'motorcycle_{n}', 42, 18, f'{n} motorcycle', pad=6, kind='loose', mass=190)(lambda m, c=c: (m.tube(0, 6, 13, 6, 'black', 5, rise=7), m.tube(29, 6, 13, 6, 'black', 5, rise=7), m.box(8, 7, 24, 4, 'steel', 9), m.box(4, 6, 14, 6, 'black', 16, r=2), m.box(17, 4.5, 11, 9, c, 18, r=3), m.pb(20, 6, 6, 2, mix(c, 'white', .4)), m.bar(29, 1, 27, 9, 1, 'steel', 20), m.bar(29, 17, 27, 9, 1, 'steel', 20), m.dome(32, 9, 3, c, 15, 3), m.bar(6, 14, 20, 14, 1.4, 'steel', 6)))
    if n not in ('red', 'blue', 'green'): prop('street', f'bicycle_{n}', 44, 28, f'{n} bicycle lying on the ground', **Lo(14))(lambda m, c=c: laid_bike(m, c))
for n, c, d in (('red_white', 'red', 'white'), ('blue_white', 'blue', 'white'), ('green_cream', 'green', 'cream'), ('orange_grey', 'orange', 'grey'), ('teal_white', 'teal', 'white'), ('purple_white', 'purple', 'white')):
    def bus(m, c=c, d=d, L=236): m.box(0, 0, L, 50, c, 58, 6, r=4); m.box(6, 5, L - 18, 40, d, 61, 6, r=3); m.pb(L - 6, 5, 4, 40, 'glass'); [m.box(x, 15, 20, 20, mix(d, 'black', .14), 64) for x in (34, L - 86)]; m.box(L // 2 - 36, 12, 46, 26, 'steel', 67, t=('v', 5)); [m.box(L - 8, y, 3, 5, 'dark', 48, 42) for y in (-3, 48)]; m.pb(8, 23, 20, 4, c)
    prop('vehicles', f'bus_{n}', 236, 50, f"bus in {n.replace('_', ' and ')}", **V)(bus); prop('vehicles', f'minibus_{n}', 150, 46, f"minibus in {n.replace('_', ' and ')}", **V)(lambda m, c=c, d=d: (van(m, 150, 46, d, 50), m.pb(4, 5, 122, 4, c), m.pb(4, 37, 122, 4, c), m.box(30, 14, 18, 18, 'glass', 54), m.box(74, 12, 30, 22, 'steel', 56, t=('v', 4))))
def L_boxes(m): R = R0(1); [m.box(4 + i * 20.4, 5 + j * 20, 18.6, 18, '#C39A63', 34 + R.randint(0, 2) * 6) or m.pb(12 + i * 20.4, 5 + j * 20, 2, 18, '#9E7544') for i in range(6) for j in range(2)]
def L_bricks(m): [m.box(6 + i * 31, 6, 28, 38, 'brick', 38, 22, ('brick', 7)) for i in range(4)]
def L_drums(m): [m.cyl(12.5 + i * 17, 14 + j * 22, 8, ('blue', 'orange', 'green')[(i + j) % 3], 40) or m.pc(9.5 + i * 17, 12 + j * 22, 1.4, 'black') for i in range(7) for j in range(2)]
def L_steel(m): [m.box(4, 5 + i * 8.2, 122, 7.4, 'rust', 28) or m.pb(4, 7.6 + i * 8.2, 122, 2, '#5E3424') for i in range(5)]
def L_car(m): m.box(22, 7, 88, 36, 'red', 34, 24, r=8); m.box(42, 10, 40, 30, 'red', 44, r=6); m.pb(76, 11, 7, 28, 'glass'); m.pb(40, 11, 5, 28, 'glass')
def L_tanks(m): [m.tube(8 + i * 58, 6, 54, 38, 'white', 24, rise=26) for i in range(2)]
def L_hay(m): [m.tube(4 + i * 31, 5 + j * 20, 29, 19, 'straw', 24, rise=20, t=('v', 5)) for i in range(4) for j in range(2)]
def L_machine(m): m.box(16, 9, 60, 32, 'yel', 44, 22, r=2); m.box(24, 14, 20, 22, 'dark', 46, t=('v', 3)); m.cyl(62, 25, 8, 'steel', 56); m.box(88, 14, 30, 22, 'greend', 38)
def L_tarp(m): m.gable(3, 3, 124, 44, 'bluel', 34, 9, b=22); [m.pb(x, 3, 1.5, 44, 'orange') for x in (24, 60, 98)]
def L_empty(m): pass
for s, f in (('boxes', L_boxes), ('bricks', L_bricks), ('drums', L_drums), ('steel', L_steel), ('car', L_car), ('tanks', L_tanks), ('hay', L_hay), ('machine', L_machine), ('tarp', L_tarp), ('empty', L_empty)):
    for n in ('red', 'blue', 'white'):
        def flat(m, f=f, c=C[n]): wheels(m, 168, 50, (20, 40, 132)); m.box(0, 1, 130, 48, 'wood', 22, 14, ('plank', 8)); f(m); m.box(127, 2, 4, 46, 'steeld', 40); cab(m, 134, 50, c, 34)
        prop('vehicles', f'flatbed_{s}_{n}', 168, 50, f'{n} flatbed lorry, ' + ('empty' if s == 'empty' else f'carrying {s}'), **V)(flat)
def digger(m, c, w=134):
    for y in (0, 48): m.box(0, y, 72, 14, 'dark', 14, 0, ('v', 4), r=3)
    m.box(-2, 10, 62, 42, c, 36, 14, r=4); m.box(0, 13, 20, 36, 'dark', 38, 14, ('h', 4)); m.box(32, 12, 28, 18, c, 54, 14, r=2); m.pb(52, 14, 6, 14, 'glass'); m.pb(35, 15, 13, 12, mix(c, 'white', .3))
def T_drill(m, c): m.bar(44, 40, 104, 40, 5, c, 40, 60); m.cyl(116, 40, 8, 'steel', 50); [m.ring(116, 40, r, .8, 'steeld', 50) for r in (3, 6)]
def T_grab(m, c): m.bar(44, 40, 108, 40, 5, c, 40, 62); [m.bar(112, 40, 112 + 14 * math.cos(a), 40 + 14 * math.sin(a), 2.6, 'steeld', 40, 14) for a in np.arange(.3, 6.4, 1.2566)]; m.cyl(112, 40, 6, 'steel', 44)
def T_breaker(m, c): m.bar(44, 40, 98, 40, 5, c, 40, 64); m.bar(98, 40, 114, 40, 3.6, 'dark', 60, 30); m.bar(114, 40, 131, 40, 1.8, 'steel', 30, 4)
def T_wide(m, c): m.bar(44, 40, 98, 40, 5, c, 40, 66); m.bar(98, 40, 118, 40, 4, c, 64, 20); m.box(114, 18, 16, 44, 'steeld', 14)
for s, f in (('drill', T_drill), ('grab', T_grab), ('breaker', T_breaker), ('wide_bucket', T_wide)):
    for n in ('yellow', 'orange', 'sky'): prop('vehicles', f'digger_{s}_{n}', 134, 64, f"{n} digger with {s.replace('_', ' ')}", **V)(lambda m, f=f, c=C[n]: (digger(m, c), f(m, c)))

# ================================================================ market
def g_small(cs, r=2.4): return lambda m: [m.dome(5 + i * 5.8, 38 + j * 5, r, cs[(i + j * 2) % len(cs)], 18, 3) for i in range(13) for j in range(3)]
def g_jars(cs): return lambda m: [(m.cyl(6 + i * 8.5, 40 + j * 8, 3.2, 'glass', 24), m.pc(6 + i * 8.5, 40 + j * 8, 2.2, cs[(i + j) % len(cs)])) for i in range(9) for j in range(2)]
def g_cards(cs): return lambda m: [m.box(3 + i * 9.6, 37 + j * 7, 8, 5.6, cs[(i * 2 + j) % len(cs)], 20) for i in range(8) for j in range(2)]
def g_plants(m): [(m.box(3 + i * 9.6, 38, 8, 10, 'brick', 20), m.dome(7 + i * 9.6, 43, 4.2, ('leaf', 'leafl', 'leafd')[i % 3], 22, 5)) for i in range(8)]
def g_meat(m): m.pb(2, 36, 76, 14, 'white'); [m.bar(5 + i * 12, 40, 11 + i * 12, 40, 2.4, ('#B4403A', '#D98A80', '#8E2F2A')[i % 3], 19) or m.bar(5 + i * 12, 47, 12 + i * 12, 47, 1.6, '#A84E34', 19) for i in range(6)]
def g_cakes(m): [(m.cyl(9 + i * 15.4, 43, 6, c, 22), m.pc(9 + i * 15.4, 43, 4.6, d), m.dome(9 + i * 15.4, 43, 1.4, 'red', 22, 2)) for i, (c, d) in enumerate((('brown', '#8E5A3A'), ('cream', 'white'), ('pink', '#F4C4D2'), ('yel', '#F6E09A'), ('brown', 'white')))]
def g_toys(m): R = R0(3); [(m.box(4 + i * 9, 38 + i % 2 * 5, 6, 6, ('red', 'yel', 'blue', 'greenl')[i % 4], 24) if i % 3 else m.dome(7 + i * 9, 41 + i % 2 * 4, 3.4, ('bluel', 'orange', 'pink')[i // 3 % 3], 18, 6)) for i in range(8)]
def g_hats(m): [(m.cyl(8 + i * 12.8, 43, 5.8, c, 19), m.dome(8 + i * 12.8, 43, 3.4, c, 19, 5)) for i, c in enumerate(('straw', 'red', 'dark', 'cream', 'blue', 'brown'))]
def g_rugs(m): [m.bar(5 + i * 12.6, 38, 5 + i * 12.6, 48, 4, c, 18) or m.pb(3 + i * 12.6, 41, 4, 1, 'cream') for i, c in enumerate(('red', 'blued', 'teal', 'orange', 'redd', 'purple', 'green')) if i < 6]
def g_shoes(m): [m.bar(6 + i * 9, 40 + d, 9 + i * 9, 40 + d, 1.8, c, 19) for i, c in enumerate(('dark', 'brown', 'red', 'white', 'blue', 'dark', 'pink', 'brown')) for d in (0, 5)]
GO = dict(berries=(g_small(('red', '#4A3F8A', '#B0243A')), 'berry'), olives=(g_small(('#5E6E34', '#3A2C40', '#8A9A4A'), 2), 'olive'), nuts=(g_small(('brown', 'woodl', 'wood'), 2), 'nut'), eggs=(g_small(('cream', '#D9A982', 'white')), 'egg'), honey=(g_jars(('orange', 'gold')), 'honey'), jam=(g_jars(('red', 'purple', 'orange')), 'jam'), postcards=(g_cards(('bluel', 'greenl', 'cream', 'orange')), 'postcard'), records=(g_cards(('dark', 'red', 'yel', 'teal')), 'record'), plants=(g_plants, 'plant'), meat=(g_meat, 'butcher'), cakes=(g_cakes, 'cake'), toys=(g_toys, 'toy'), hats=(g_hats, 'hat'), rugs=(g_rugs, 'rug'), shoes=(g_shoes, 'shoe'))
AW = (('red', 'red', 'white'), ('green', 'green', 'cream'), ('blue', 'blue', 'white'), ('yellow', 'yel', 'white'))
for i, (s, (f, t)) in enumerate(GO.items()):
    for n, a, b in AW: stall(f'{s}_{n}', f'{t} stall with {n} awning', a, f, b)
for i, (n, c) in enumerate(C.items()):
    if n not in ('red', 'green', 'cream', 'blue', 'yellow', 'orange', 'black'): parasol(n, c, 'white')
    parasol(f'{n}_plain', c, mix(c, 'white', .14), 30, 8); parasol(f'{n}_small', c, 'cream', 20, 6)
    prop('market', f'parasol_square_{n}', 60, 60, f'square {n} parasol', pad=2, kind='loose', mass=30, shadow=False)(lambda m, c=c: (m.hip(0, 0, 60, 60, c, 46, 12, b=44), m.pl(0, 0, 60, 60, c=mix(c, 'black', .25)), m.pl(60, 0, 0, 60, c=mix(c, 'black', .25)), m.dome(30, 30, 3, 'white', 58, 4)))
for n in ('red', 'blue', 'green', 'yellow', 'white', 'black', 'teal', 'orange'):
    c = C[n]
    prop('market', f'cafe_round_{n}', 48, 48, f'round cafe table, four {n} chairs', **Lo(35))(lambda m, c=c: (chair(m, 19, 1, 't', c), chair(m, 19, 37, 'b', c), chair(m, 1, 19, 'l', c), chair(m, 37, 19, 'r', c), m.cyl(24, 24, 12, 'stonel', 15, 13), cups(m, (20, 21), (28, 26))))
    prop('market', f'cafe_two_{n}', 46, 22, f'small table, two {n} chairs', **Lo(20))(lambda m, c=c: (chair(m, 1, 6, 'l', c), chair(m, 35, 6, 'r', c), m.box(14, 3, 18, 16, 'woodl', 15, 13), cups(m, (19, 8), (27, 14))))
    prop('market', f'dining_{n}', 78, 52, f'long table, eight {n} chairs', **Lo(60))(lambda m, c=c: ([chair(m, x, 1, 't', c) or chair(m, x, 41, 'b', c) for x in (6, 24, 42, 60)], m.box(2, 14, 74, 24, 'wood', 15, 12, ('plankh', 6)), [m.cyl(x, y, 2.8, 'white', 16) for x in (11, 29, 47, 65) for y in (19, 33)]))
for n, c, t in (('tomatoes', '#D8402E', 'tomatoes'), ('peppers', '#E8B028', 'yellow peppers'), ('carrots', '#EC8230', 'carrots'), ('cabbages', '#8FBF7A', 'cabbages'), ('plums', '#6A3A7A', 'plums'), ('pears', '#C4CC5A', 'pears'), ('peaches', '#F2A470', 'peaches'), ('onions', '#C98A54', 'onions'), ('beetroot', '#7A2A48', 'beetroot'), ('limes', '#7CC04A', 'limes'), ('coconuts', '#6E4A34', 'coconuts'), ('mushrooms', '#E2D6C2', 'mushrooms'), ('eggs', '#EFE0C6', 'eggs'), ('melons', '#5E9A4C', 'melons'), ('cherries', '#A81E30', 'cherries'), ('avocados', '#3E5A34', 'avocados')): crate(n, c, f'crate of {t}', 3.6 if n == 'melons' else 2 if n in ('cherries', 'limes') else 2.8)
# ================================================================ street furniture in other colours
for n in ('yellow', 'orange', 'teal', 'white', 'black', 'purple', 'grey', 'brown'):
    c = C[n]; prop('street', f'bench_{n}', 38, 17, f'{n} bench with backrest', **Lo(60, 90))(lambda m, c=c: bench(m, c))
    prop('street', f'bench_long_{n}', 64, 17, f'long {n} bench', **Lo(90, 90))(lambda m, c=c: bench(m, c, w=64))
    prop('street', f'bin_round_{n}', 16, 16, f'round {n} litter bin', **Lo(30, 60))(lambda m, c=c: (m.cyl(8, 8, 8, mix(c, 'black', .25), 18), m.cyl(8, 8, 5, 'black', 19), m.ring(8, 8, 6.4, 1.2, c, 18)))
    prop('street', f'dumpster_{n}', 40, 26, f'{n} large bin with a lid', **Lo(180))(lambda m, c=c: (m.box(0, 2, 40, 23, c, 22, 4), m.ramp(0, 3, 40, 20, mix(c, 'white', .16), 30, 24, 'y', b=22, t=('v', 13)), m.box(-1, 8, 3, 3, 'dark', 26), m.box(38, 8, 3, 3, 'dark', 26)))
    prop('street', f'bollard_{n}', 12, 12, f'{n} bollard', **Lo(60, 300))(lambda m, c=c: (m.cyl(6, 6, 5.6, c, 17), m.ring(6, 6, 4, .9, 'white', 17), m.dome(6, 6, 3, c, 18, 3)))
