"""Harbour, railway, airfield, police and military, winter, festival, cemetery, beach, ground details."""
from relief import *
from s2 import F, Lo, chair
R0 = random.Random
# ================================================================ harbour (bow to the right)
def hull(L, W, stern=.78, bow=.62):
    m = W / 2; top = [(0, m - m * stern), (L * bow * .5, m - m * .97), (L * bow, m - m * .98), (L * .84, m - m * .66), (L * .95, m - m * .28), (L - 1, m)]; return top + [(x, W - y) for x, y in top[::-1][1:]]
def inset(p, L, W, d): return [(L / 2 + (x - L / 2) * (1 - 2 * d / L), W / 2 + (y - W / 2) * (1 - 2 * d / W)) for x, y in p]
def boat(m, L, W, c, deck, z=14, zd=7, k=3, **q): p = hull(L, W, **q); m.poly(p, c, z); i = inset(p, L, W, k); m.hollow(m.mp(i)); m.poly(i, deck, zd, bevel=False); return p
B = dict(pad=8, kind='water')
@prop('harbour', 'boat_rowing', 84, 32, 'rowing boat with oars', **B)
def _(m): boat(m, 84, 32, 'wood', 'woodd', 12, 3); [m.box(x, 4 + q, 7, 24 - 2 * q, 'woodl', 9, 7) for x, q in ((10, 1), (30, 0), (52, 2))]; [m.bar(16, y, 62, y2, 1.1, 'cream', 12) or m.bar(60, y2, 68, y2 + (y2 - 16) * .1, 2.2, 'cream', 12) for y, y2 in ((10, 12), (22, 20))]
@prop('harbour', 'boat_rowing_blue', 84, 32, 'blue rowing boat', **B)
def _(m): boat(m, 84, 32, 'blue', 'white', 12, 3); [m.box(x, 4 + q, 7, 24 - 2 * q, 'wood', 9, 7) for x, q in ((10, 1), (30, 0), (52, 2))]; m.dome(24, 16, 4, 'orange', 4, 5)
@prop('harbour', 'boat_motor', 124, 46, 'motor boat', **B)
def _(m): m.box(-3, 17, 12, 12, 'black', 20, r=2); boat(m, 124, 46, 'white', 'woodl', 18, 8, 3); m.poly([(70, 3), (77, 1), (104, 8), (118, 20), (122, 23), (118, 26), (104, 38), (77, 45), (70, 43)], 'white', 20, 14); m.pp([(84, 8), (102, 14), (112, 23), (102, 32), (84, 38)], 'blue'); m.pp([(87, 12), (100, 17), (107, 23), (100, 29), (87, 34)], 'white'); m.box(66, 7, 6, 32, 'glass', 30, 20); [m.box(46, y, 13, 11, 'red', 20, r=2) for y in (9, 26)]; m.box(12, 8, 9, 30, 'red', 16, r=2); m.ring(63, 14, 3, .7, 'black', 24)
@prop('harbour', 'boat_speed', 130, 38, 'red speedboat', **B)
def _(m): m.box(-3, 12, 12, 14, 'dark', 20, r=2); p = hull(130, 38, .82, .55); m.poly(p, 'red', 18); m.pp([(0, 17), (124, 18), (124, 20), (0, 21)], 'white'); m.box(26, 7, 30, 24, 'black', 18.5, r=5, bevel=False); [m.box(x, y, 11, 9, 'cream', 21, r=2) for x in (29, 43) for y in (9, 20)]; m.ramp(56, 7, 8, 24, 'glass', 30, 19, b=16)
@prop('harbour', 'boat_sailing', 150, 48, 'sailing yacht with rolled sail', **B)
def _(m): p = hull(150, 48, .6, .5); m.poly(p, 'white', 16); m.poly(inset(p, 150, 48, 3), 'woodl', 17, t=('plankh', 4)); m.box(8, 13, 32, 22, 'woodd', 17.2, r=3, bevel=False); m.box(48, 13, 48, 22, 'white', 26, r=5); [m.pb(x, y, 9, 2, 'glass') for x in (54, 68, 80) for y in (14, 32)]; m.bar(16, 24, 92, 24, 3, 'cream', 40); [m.pb(x, 20, 1.4, 8, 'blue') for x in range(24, 90, 12)]; m.cyl(94, 24, 2.6, 'steel', 90); m.bar(94, 24, 148, 24, .8, 'steel', 60, 18); m.ring(18, 24, 4, .8, 'steel', 26)
@prop('harbour', 'boat_catamaran', 140, 80, 'catamaran', **B)
def _(m): [m.poly([(0, y + 3), (90, y), (124, y + 4), (139, y + 9), (124, y + 14), (90, y + 18), (0, y + 15)], 'white', 14) for y in (0, 62)]; m.box(18, 10, 62, 60, 'white', 18, 10, r=4); m.box(34, 18, 36, 44, 'stonel', 28, r=6); m.pb(64, 22, 4, 36, 'glass'); m.add(m.mb(80, 16, 36, 48), 12, 'steel', 10, ('grid', 4), bevel=False); m.bar(24, 40, 82, 40, 3, 'bluel', 44); m.cyl(84, 40, 3, 'steel', 90); m.box(22, 24, 9, 32, 'bluel', 21)
@prop('harbour', 'boat_fishing', 170, 60, 'fishing boat with nets', **B)
def _(m): boat(m, 170, 60, 'blue', 'wood', 20, 10, 4, stern=.86); m.pl; m.box(88, 13, 34, 34, 'white', 44, 10, r=3); m.pb(116, 16, 4, 28, 'glass'); m.box(96, 24, 12, 12, 'steel', 48); m.bar(76, 30, 18, 30, 2, 'yel', 52, 60); m.cyl(78, 30, 4, 'yel', 66); m.lump(40, 26, 19, 'greend', 10, 9, ry=15, t=('grid', 3)); [m.dome(x, y, 2.6, 'orange', 18, 3) for x, y in ((30, 20), (44, 34), (52, 20), (36, 38))]; [m.box(x, 40, 13, 10, c, 18) for x, c in ((58, 'orange'), (72, 'bluel'))]; m.box(8, 14, 6, 32, 'steel', 24)
@prop('harbour', 'boat_barge', 240, 60, 'river barge with open hold', **B)
def _(m): m.poly([(0, 8), (12, 1), (210, 1), (228, 12), (239, 24), (239, 36), (228, 48), (210, 59), (12, 59), (0, 52)], 'greend', 14); m.box(14, 9, 38, 42, 'white', 36, r=3); m.pb(46, 12, 4, 36, 'glass'); m.box(20, 18, 14, 24, 'stonel', 40); m.tray(60, 7, 144, 46, 'steeld', 22, 'sand', 14.5, 4, 0, ('noise', .1)); [m.lump(82 + i * 34, 30, 19, 'sand', 14, 13, ry=17, seed=i, t=('noise', .06)) for i in range(4)]; [m.cyl(x, y, 3, 'steel', 20) for x in (6, 218) for y in (14, 46)]; m.bar(214, 30, 230, 30, 1.6, 'steel', 18)
@prop('harbour', 'boat_kayak_yellow', 84, 16, 'yellow kayak', **B)
def _(m): m.poly([(0, 8), (22, 1), (62, 1), (83, 8), (62, 15), (22, 15)], 'yel', 8); m.cyl(40, 8, 9, 'black', 8.4, ry=5, bevel=False); m.pp([(56, 4), (76, 8), (56, 12)], 'orange'); m.bar(48, -0 + 1, 52, 15, .9, 'steel', 14)
@prop('harbour', 'boat_canoe', 96, 24, 'red canoe with two seats and a paddle', **B)
def _(m): p = [(0, 12), (12, 5), (36, 1), (60, 1), (84, 5), (95, 12), (84, 19), (60, 23), (36, 23), (12, 19)]; m.poly(p, 'red', 11); i = inset(p, 96, 24, 2.4); m.hollow(m.mp(i)); m.poly(i, 'woodl', 3, bevel=False, t=('plank', 6)); m.box(20, 5, 5, 14, 'woodd', 9); m.box(68, 5, 5, 14, 'woodd', 9); m.bar(32, 9, 58, 14, 1, 'cream', 10); m.bar(58, 14, 64, 15, 2.2, 'cream', 10)
@prop('harbour', 'boat_pedal', 72, 46, 'pedal boat', **B)
def _(m): [m.poly([(0, y + 2), (58, y), (71, y + 6), (58, y + 12), (0, y + 10)], 'red', 12) for y in (0, 34)]; m.box(8, 8, 46, 30, 'white', 14); [m.box(x, y, 11, 11, 'bluel', 20, r=2) for x in (12, 30) for y in (11, 24)]; m.box(46, 14, 5, 18, 'steeld', 18)
@prop('harbour', 'boat_dinghy', 78, 38, 'rubber dinghy with outboard motor', **B)
def _(m): m.box(-3, 14, 11, 10, 'black', 18, r=2); m.box(6, 8, 50, 22, 'steeld', 5); m.bar(4, 6, 52, 6, 5, 'dark', 8); m.bar(4, 32, 52, 32, 5, 'dark', 8); m.bar(52, 6, 72, 19, 5, 'dark', 8, 11); m.bar(52, 32, 72, 19, 5, 'dark', 8, 11); m.box(26, 9, 7, 20, 'woodl', 13); [m.pc(x, y, 1.2, 'yel') for x in (16, 40) for y in (6, 32)]
@prop('harbour', 'boat_jetski', 50, 20, 'jet ski', **B)
def _(m): m.poly([(0, 4), (30, 2), (44, 6), (49, 10), (44, 14), (30, 18), (0, 16)], 'greenl', 9); m.pp([(28, 5), (42, 8), (46, 10), (42, 12), (28, 15)], 'white'); m.box(5, 7, 20, 6, 'black', 14, r=2); m.bar(29, 4, 29, 16, 1.2, 'black', 18); m.box(26, 7, 6, 6, 'greend', 16, r=2)
@prop('harbour', 'jetty_long', 140, 40, 'wooden jetty', **F(8))
def _(m): m.box(0, 4, 140, 32, 'wood', 14, 10, ('plank', 6)); [m.cyl(x, y, 5, 'woodd', 24) or m.pc(x, y, 3.4, 'wood') for x in (8, 50, 92, 134) for y in (4, 36)]
@prop('harbour', 'jetty_end', 60, 60, 'jetty platform with a ladder', **F(8))
def _(m): m.box(0, 0, 60, 60, 'wood', 14, 10, ('plank', 6)); [m.cyl(x, y, 5, 'woodd', 24) or m.pc(x, y, 3.4, 'wood') for x in (5, 55) for y in (5, 55)]; m.bar(58, 24, 63, 24, 1.2, 'steel', 20); m.bar(58, 36, 63, 36, 1.2, 'steel', 20)
@prop('harbour', 'pontoon', 100, 44, 'floating pontoon with cleats', **F(6))
def _(m): m.box(0, 0, 100, 44, 'concrete', 12); m.box(4, 4, 92, 36, 'stonel', 13, t=('v', 23)); [m.bar(x - 4, y, x + 4, y, 1.4, 'steeld', 17) for x in (14, 50, 86) for y in (4, 40)]
@prop('harbour', 'bollard_mooring', 26, 26, 'mooring bollard with a rope', **F(6))
def _(m): m.cyl(13, 13, 10, 'dark', 3); m.cyl(13, 13, 6, 'dark', 13); m.cyl(13, 13, 8, 'steeld', 17, 13); m.ring(13, 13, 10.4, 1.7, 'straw', 5); m.ring(13, 13, 10.4, .6, 'cream', 7); m.pc(13, 13, 3, 'dark')
@prop('harbour', 'buoy_red', 26, 26, 'red buoy with a lamp', **B)
def _(m): m.cyl(13, 13, 12.6, 'red', 6); m.ring(13, 13, 11, 1.6, 'white', 6); m.cone(13, 13, 8, 'red', 7, 22); m.dome(13, 13, 2.6, 'yel', 26, 4, lum=.3)
@prop('harbour', 'buoy_green', 26, 26, 'green buoy with a lamp', **B)
def _(m): m.cyl(13, 13, 12.6, 'green', 6); m.ring(13, 13, 11, 1.6, 'white', 6); m.cone(13, 13, 8, 'green', 7, 22); m.dome(13, 13, 2.6, 'white', 26, 4, lum=.3)
@prop('harbour', 'life_ring', 26, 26, 'life ring', **Lo(3))
def _(m): m.ring(13, 13, 9, 3.6, 'red', 3); q = np.arctan2(m.yy - 13, m.xx - 13); m.paint((np.floor((q + .39) / .7854) % 2 == 0), 'white')
@prop('harbour', 'lobster_pots', 60, 44, 'lobster pots and buoys', **Lo(60))
def _(m): [(m.tube(x, y, 26, 17, 'wood', 0, rise=14, t=('grid', 3)), m.pb(x, y, 2, 17, 'woodd'), m.pb(x + 24, y, 2, 17, 'woodd')) for x, y in ((0, 0), (30, 3), (14, 22))]; m.dome(50, 32, 5, 'orange', 0, 8); m.dome(48, 24, 4, 'yel', 0, 7)
@prop('harbour', 'nets_pile', 60, 48, 'pile of fishing nets', **Lo(120))
def _(m): m.lump(30, 24, 28, 'teal', 0, 14, ry=22, t=('grid', 3)); m.lump(38, 28, 15, 'greend', 8, 12, t=('grid', 3)); [m.dome(x, y, 3, 'orange', 15, 4) for x, y in ((16, 18), (26, 34), (44, 20), (46, 36), (30, 14))]
@prop('harbour', 'rope_coil', 26, 26, 'coil of rope', **Lo(14))
def _(m): [m.ring(13, 13, r, 1.3, 'straw' if i % 2 else 'cream', 6 - i) for i, r in enumerate((3, 5.4, 7.8, 10.2))]
@prop('harbour', 'anchor', 44, 36, 'old anchor', **Lo(400))
def _(m): m.bar(6, 18, 38, 18, 2.2, 'dark', 5); m.ring(4.6, 18, 3, 1.2, 'dark', 5); m.bar(12, 9, 12, 27, 1.8, 'brown', 6); a = [(38 + 0 - 14 * (1 - math.cos(q)), 18 + 15 * math.sin(q)) for q in np.arange(-1.25, 1.3, .25)]; [m.bar(*a[i], *a[i + 1], 2.2, 'dark', 5) for i in range(len(a) - 1)]; [m.poly([(a[k][0] - 6, a[k][1] + s * 1), (a[k][0] + 3, a[k][1] + s * 5), (a[k][0] + 4, a[k][1] - s * 4)], 'dark', 8) for k, s in ((0, -1), (-1, 1))]
@prop('harbour', 'lighthouse', 90, 90, 'lighthouse from above', **F(28))
def _(m): m.cyl(45, 45, 44, 'stone', 6, t=('noise', .08)); m.cone(45, 45, 32, 'white', 30, 20); m.ring(45, 45, 26, 3, 'red', 40); m.cyl(45, 45, 22, 'white', 66); m.ring(45, 45, 20.5, 1.1, 'red', 76, b=74); m.cyl(45, 45, 13, 'glass', 78, lum=.15); m.cone(45, 45, 11, 'red', 82, 14, b=80); m.dome(45, 45, 2.6, 'gold', 95, 3)
@prop('harbour', 'harbour_crane', 180, 90, 'harbour crane', **F(28))
def _(m): [m.box(x, y, 40, 8, 'dark', 8) for x in (6, 54) for y in (6, 76)]; [m.box(x, 6, 8, 78, 'yel', 44, 34) for x in (18, 74)]; m.box(18, 40, 64, 10, 'yel', 46, 36); m.box(22, 28, 44, 34, 'yel', 66, 44, r=3); m.box(24, 32, 14, 26, 'dark', 68, t=('h', 4)); m.box(54, 28, 14, 14, 'glass', 72); m.bar(60, 38, 176, 43, 2, 'yel', 74, 84); m.bar(60, 54, 176, 47, 2, 'yel', 74, 84); [m.bar(66 + i * 12, 38.6 + i * .5, 72 + i * 12, 53 - i * .6, .9, 'yel', 78 + i * .8) or m.bar(72 + i * 12, 53 - i * .6, 78 + i * 12, 39 + i * .5, .9, 'yel', 78 + i * .8) for i in range(8)]; m.box(166, 38, 12, 14, 'steeld', 40, 30)
# ================================================================ railway
@prop('rail', 'buffer_stop', 34, 48, 'buffer stop', **F(8))
def _(m): m.box(0, 4, 16, 40, 'concrete', 18); m.box(14, 0, 7, 48, 'red', 24, 12, ('ribh', 12)); [m.cyl(26, y, 5.4, 'dark', 20) or m.bar(20, y, 26, y, 3, 'steeld', 20) for y in (12, 36)]
@prop('rail', 'level_crossing_gate', 110, 18, 'level crossing barrier with counterweight', **F(12))
def _(m): m.box(8, 2, 14, 14, 'steel', 24); m.box(0, 6, 10, 6, 'dark', 26, 18); m.box(18, 7, 90, 4, 'white', 24, 20, ('stripe', 10, 'red')); m.dome(60, 9, 2.4, 'red', 24, 3, lum=.3); m.dome(100, 9, 2.4, 'red', 24, 3, lum=.3)
@prop('rail', 'platform_shelter', 180, 50, 'station platform roof', **F(22))
def _(m): [m.box(x, 22, 6, 6, 'greend', 60) for x in (16, 87, 158)]; m.ramp(0, 0, 180, 25, 'teal', 70, 64, 'y', b=62, t=('v', 12)); m.ramp(0, 25, 180, 25, 'teal', 64, 70, 'y', b=62, t=('v', 12)); m.box(0, 23.5, 180, 3, 'steeld', 65)
@prop('rail', 'platform_bench', 60, 24, 'platform bench with a roof edge lamp', **Lo(90, 160))
def _(m): [m.box(1 + i * 15, 8, 13, 13, 'blue', 10, r=2) for i in range(4)]; [m.box(1 + i * 15, 4, 13, 4, 'blued', 20, r=1) for i in range(4)]; m.box(0, 20, 60, 2, 'steel', 6)
@prop('rail', 'ticket_machine', 22, 18, 'ticket machine', **Lo(240, 240))
def _(m): m.box(0, 0, 22, 18, 'red', 38, r=1); m.box(3, 2, 16, 8, 'stonel', 40); m.box(4, 14, 14, 4, 'glass', 32, lum=.1)
@prop('rail', 'sleepers_stack', 70, 46, 'stack of railway sleepers', **Lo(2200))
def _(m): [m.box(1, 1 + i * 9, 68, 8, 'brown', 8, t=('noise', .16)) for i in range(5)]; [m.box(6 + i * 12, 3, 8, 40, mix('brown', 'black', .15), 16, 8, ('noise', .16)) for i in range(5)]; [m.box(2, 6 + i * 13, 66, 8, 'brown', 24, 16, ('noise', .16)) for i in range(3)]
@prop('rail', 'rails_stack', 160, 26, 'stack of spare rails', **Lo(4000))
def _(m): [m.box(x, 0, 6, 26, 'wood', 4) for x in (20, 134)]; [(m.box(i % 2 * 4, 1 + i * 5, 154, 4, 'rust', 10), m.pb(i % 2 * 4, 2.4 + i * 5, 154, 1.2, 'steel')) for i in range(5)]
@prop('rail', 'handcar', 58, 40, 'railway handcar', **Lo(420))
def _(m): [m.box(x, y, 12, 5, 'dark', 9) for x in (6, 40) for y in (0, 35)]; m.box(0, 5, 58, 30, 'wood', 14, 8, ('plank', 7)); m.box(26, 15, 6, 10, 'steeld', 34); m.bar(8, 20, 50, 20, 1.6, 'red', 38); m.bar(8, 12, 8, 28, 1.3, 'dark', 38); m.bar(50, 12, 50, 28, 1.3, 'dark', 38)
def wagon(name, L, text, f):
    @prop('rail', 'wagon_' + name, L, 58, text, **F(24))
    def _(m): [m.box(x, 12, 6, 34, 'dark', 12) for x in (0, L - 6)]; [m.cyl(x, y, 4, 'steel', 20) for x in (1, L - 1) for y in (15, 43)]; f(m, L)
wagon('box', 210, 'closed goods wagon', lambda m, L: (m.tube(6, 2, L - 12, 54, 'brown', 58, rise=12, b=14), [m.pb(x, 2, 1.4, 54, mix('brown', 'black', .35)) for x in range(26, L - 10, 20)], [m.cyl(x, 29, 5, 'steeld', 74) for x in (60, 105, 150)]))
def coalw(m, L): m.tray(6, 2, L - 12, 54, 'steeld', 48, 'black', 30, 3, 14); m.lump(L / 2, 29, L / 2 - 14, 'black', 28, 18, ry=23, t=('noise', .3)); R = R0(3); [m.lump(R.uniform(24, L - 24), R.uniform(12, 46), R.uniform(2, 5), 'dark', 38, 6, seed=i) for i in range(50)]
wagon('coal', 200, 'open wagon with coal', coalw)
wagon('tank', 200, 'tank wagon', lambda m, L: (m.box(6, 8, L - 12, 42, 'steeld', 18), m.tube(12, 4, L - 24, 50, 'white', 20, rise=42, b=16), [m.pb(x, 4, 2, 50, 'stoned') for x in (14, L // 2 - 30, L // 2 + 30, L - 16)], m.box(L / 2 - 20, 22, 40, 14, 'steel', 66, t=('v', 4)), m.cyl(L / 2, 29, 6, 'steeld', 70), m.pb(30, 12, 36, 5, 'orange')))
wagon('flat_containers', 270, 'container wagon', lambda m, L: (m.box(6, 8, L - 12, 42, 'steeld', 20), [m.box(x, 4, 122, 49, c, 70, 20, ('rib', 6)) for x, c in ((11, 'blue'), (137, 'orange'))]))
# ================================================================ airfield
@prop('air', 'plane_small', 170, 200, 'small propeller plane', **F(18))
def _(m):
    m.box(74, 0, 34, 200, 'white', 40, 34, r=8); m.pb(76, 0, 30, 14, 'red'); m.pb(76, 186, 30, 14, 'red'); m.pb(76, 62, 3, 12, 'steel'); m.box(10, 68, 20, 64, 'white', 34, 30, r=6); m.poly([(6, 98), (30, 99), (30, 101), (6, 102)], 'red', 62, 34); m.poly([(4, 95), (60, 88), (120, 85), (140, 90), (150, 97), (150, 103), (140, 110), (120, 115), (60, 112), (4, 105)], 'white', 44, 24); m.pp([(30, 98), (146, 97), (146, 103), (30, 102)], 'red'); m.poly([(92, 88), (106, 87), (118, 90), (118, 110), (106, 113), (92, 112)], 'glass', 52, 44); m.pb(98, 90, 3, 20, 'white'); m.cyl(151, 100, 4, 'dark', 40); m.bar(153, 80, 153, 120, 1.4, 'dark', 40)
@prop('air', 'helicopter', 190, 150, 'helicopter', **F(20))
def _(m):
    m.bar(24, 75, 84, 75, 4, 'red', 38, 34); m.bar(16, 60, 16, 90, 1.4, 'dark', 46); m.box(12, 66, 9, 18, 'red', 40, r=2); [m.bar(74, y, 150, y, 2, 'steel', 6) for y in (50, 100)]; [m.bar(x, 50, x, 100, 1.4, 'steel', 8, 8) for x in (90, 128)]; m.dome(116, 75, 38, 'red', 14, 36, ry=21, b=10); m.pp([(128, 57), (142, 61), (152, 70), (153, 75), (152, 80), (142, 89), (128, 93)], 'glass'); m.pl(128, 75, 153, 75, c='redd', t=2); m.box(92, 66, 26, 18, 'redd', 54, r=4); m.cyl(105, 75, 4, 'steel', 66); [m.bar(105, 75, 105 + 84 * math.cos(a), 75 + 84 * math.sin(a), 2.4, 'dark', 68) for a in (.45, .45 + math.pi, .45 + math.pi / 2, .45 - math.pi / 2)]
@prop('air', 'windsock', 60, 30, 'wind sock', **F(18))
def _(m): m.cyl(8, 15, 5, 'concrete', 4); m.cyl(8, 15, 2, 'white', 56); [m.bar(12 + i * 9, 15 + i * 1.2, 20 + i * 9, 15 + (i + 1) * 1.2, 6 - i * .7, ('orange', 'white')[i % 2], 52 - i * 2) for i in range(5)]
@prop('air', 'airstairs', 76, 34, 'mobile aircraft stairs', **F(14))
def _(m): [m.box(x, y, 10, 5, 'black', 9) for x in (8, 54) for y in (0, 29)]; [m.box(4 + i * 6, 5, 6, 24, 'steel', 6 + i * 5) for i in range(9)]; m.box(58, 3, 16, 28, 'steel', 54, t=('grid', 4)); m.ramp(2, 3, 56, 2, 'yel', 24, 66); m.ramp(2, 29, 56, 2, 'yel', 24, 66)
# ================================================================ police and military
def bags(m, pts, z=16, c='#B9A272'): [m.bar(x - 6 * math.cos(a), y - 6 * math.sin(a), x + 6 * math.cos(a), y + 6 * math.sin(a), 4.2, mix(c, 'black', R0(i).uniform(0, .16)), z - (i % 2) * 2, b=0) for i, (x, y, a) in enumerate(pts)]
@prop('guard', 'sandbags_wall', 90, 22, 'wall of sandbags', **F(6))
def _(m): bags(m, [(11 + i * 17, 7, 0) for i in range(5)] + [(11 + i * 17, 15, 0) for i in range(5)], 9); bags(m, [(19 + i * 17, 11, 0) for i in range(4)], 17)
@prop('guard', 'sandbags_nest', 84, 84, 'round sandbag position', **F(6))
def _(m): bags(m, [(42 + 34 * math.cos(a), 42 + 34 * math.sin(a), a + 1.571) for a in np.arange(.6, 5.9, .6)], 9); bags(m, [(42 + 33 * math.cos(a), 42 + 33 * math.sin(a), a + 1.571) for a in np.arange(.9, 5.6, .6)], 17)
@prop('guard', 'tent_olive', 130, 90, 'large army tent', **F(18))
def _(m): m.gable(4, 4, 122, 82, 'olive', 20, 28, t=('camo', 1, '#565C36', '#7F8655')); m.pb(4, 44, 122, 2, '#4C5230'); [m.bar(x, y, x2, y2, .6, 'cream', 14, 1) for x, y, x2, y2 in ((20, 6, 18, 0), (64, 6, 64, 0), (108, 6, 110, 0), (20, 84, 18, 90), (64, 84, 64, 90), (108, 84, 110, 90))]
@prop('guard', 'tent_medical', 100, 80, 'white first aid tent', **F(18))
def _(m): m.gable(2, 2, 96, 76, 'white', 20, 24); m.pb(34, 24, 32, 32, 'green'); m.pb(39, 36, 22, 8, 'white'); m.pb(46, 29, 8, 22, 'white')
@prop('guard', 'camo_net', 130, 110, 'camouflage net on poles', **F(18))
def _(m): R = R0(3); d = np.minimum(np.minimum(m.xx, 130 - m.xx), np.minimum(m.yy, 110 - m.yy)); k = (d > 3 + 3 * np.sin(m.xx * .35) * np.cos(m.yy * .31)) & (R0 is not None); m.add(k, 22 + np.minimum(d, 28) * .5 + 3 * np.sin(m.xx * .11) * np.sin(m.yy * .12), 'olive', 20, ('camo', 1, '#4F5A34', '#8C8A5A'), bevel=False); [m.dome(x, y, 3, '#4F5A34', 36, 4) for x in (30, 100) for y in (28, 82)]
@prop('guard', 'watchtower', 70, 70, 'wooden watchtower with a searchlight', **F(28))
def _(m): [m.bar(x, y, 35 + (x - 35) * .55, 35 + (y - 35) * .55, 2, 'woodd', 2, 60) for x in (3, 67) for y in (3, 67)]; m.box(10, 10, 50, 50, 'wood', 64, 58, ('plank', 6)); m.hip(14, 14, 42, 42, 'greend', 88, 12, b=84, t=('h', 5)); m.cyl(60, 24, 5, 'white', 74, 64, lum=.25)
@prop('guard', 'spike_strip', 110, 14, 'police spike strip', **Lo(12))
def _(m): m.box(0, 4, 110, 6, 'black', 2); [m.cone(4 + i * 7.3, 7, 2.6, 'steel', 2, 6) for i in range(15)]
@prop('guard', 'police_barrier', 52, 16, 'police crowd barrier', **Lo(18))
def _(m): m.box(4, 0, 4, 16, 'steeld', 4); m.box(44, 0, 4, 16, 'steeld', 4); m.bar(1, 8, 51, 8, 1.3, 'steel', 24); [m.bar(4 + i * 4, 8, 4 + i * 4, 8, .8, 'steel', 23) for i in range(12)]; m.box(14, 6.4, 24, 3, 'blue', 24, 12); m.pb(20, 7, 12, 1.6, 'white')
@prop('guard', 'tank_trap', 40, 40, 'steel anti-tank obstacle', **F(8))
def _(m): m.bar(4, 6, 36, 34, 3, 'rust', 2, 26); m.bar(36, 6, 4, 34, 3, 'rust', 2, 26); m.bar(20, 2, 20, 38, 3, 'rust', 24, 2)
@prop('guard', 'concrete_block', 40, 40, 'concrete road block', **Lo(3800))
def _(m): m.hip(0, 0, 40, 40, 'concrete', 6, 22, t=('noise', .05)); m.box(10, 10, 20, 20, 'stonel', 26); m.bar(15, 20, 25, 20, 1.2, 'rust', 29)
@prop('guard', 'crates_military', 60, 46, 'stack of military crates', **Lo(320))
def _(m): [(m.box(x, y, 28, 20, 'olive', z, t=('plankh', 6)), m.pb(x + 4, y, 2, 20, 'dark'), m.pb(x + 22, y, 2, 20, 'dark')) for x, y, z in ((0, 0, 14), (31, 1, 14), (1, 24, 14), (31, 24, 14), (12, 10, 28))]; m.pb(22, 17, 8, 5, 'white')
@prop('guard', 'jerrycans', 40, 22, 'three jerrycans', **Lo(50))
def _(m): [(m.box(i * 13.4, 0, 12, 22, c, 16, r=2), m.pl(i * 13.4 + 2, 3, i * 13.4 + 9, 18, c=mix(c, 'black', .35)), m.bar(i * 13.4 + 6, 5, i * 13.4 + 6, 14, 1, 'dark', 19)) for i, c in enumerate(('olive', 'olive', 'red'))]
@prop('guard', 'army_truck', 160, 52, 'army lorry with a canvas cover', **F(16))
def _(m):
    for x in (18, 42, 126): m.box(x, -1, 16, 4, 'black', 10); m.box(x, 49, 16, 4, 'black', 10)
    m.tube(0, 1, 108, 50, 'olive', 40, rise=16, b=14, t=('camo', 1, '#4F5A34', '#8C8A5A')); [m.pb(x, 1, 1.4, 50, '#454A2C') for x in (2, 28, 54, 80, 104)]; m.box(112, 2, 28, 48, 'olive', 46, 8, r=3, t=('camo', 1, '#4F5A34', '#8C8A5A')); m.pb(134, 5, 5, 42, 'glass'); m.box(140, 6, 19, 40, 'olive', 28, 8, r=3); [m.pb(144, y, 11, 1, '#454A2C') for y in (18, 22, 26, 30, 34)]
@prop('guard', 'tank', 180, 90, 'battle tank', **F(16))
def _(m):
    for y in (0, 70): m.box(2, y, 130, 20, 'dark', 20, 0, ('v', 5), r=6); m.box(6, y + (2 if y else 0), 122, 14, 'olive', 24, 20, ('camo', 1, '#4F5A34', '#8C8A5A'))
    m.poly([(0, 18), (112, 18), (134, 26), (134, 64), (112, 72), (0, 72)], 'olive', 30, 8, ('camo', 1, '#4F5A34', '#8C8A5A')); m.box(4, 28, 26, 34, 'dark', 31, t=('h', 4)); m.bar(90, 45, 178, 45, 3, 'olive', 44); m.bar(170, 45, 178, 45, 4.2, 'dark', 44); m.poly([(40, 30), (76, 24), (98, 34), (98, 56), (76, 66), (40, 60)], 'olive', 50, 30, ('camo', 1, '#4F5A34', '#8C8A5A')); m.cyl(60, 38, 7, '#565C36', 56); m.cyl(60, 54, 5, '#565C36', 54); m.bar(60, 38, 76, 34, 1.3, 'dark', 60); m.bar(44, 58, 44, 58, 1, 'dark', 80)
# ================================================================ winter
@prop('winter', 'snowman', 34, 34, 'snowman with scarf and hat', **Lo(80))
def _(m): m.dome(17, 17, 16, '#EDF2F5', 0, 24); m.ring(17, 18, 8.4, 2, 'red', 24); m.bar(23, 22, 28, 29, 2, 'red', 22, 14); m.dome(17, 17, 8, '#F6F9FA', 24, 10); m.cyl(17, 16, 7.4, 'black', 36); m.cyl(17, 16, 4.8, 'black', 44); m.cone(17, 24.6, 1.8, 'orange', 32, 3); m.bar(3, 16, 8, 17, 1, 'brown', 18); m.bar(26, 16, 32, 14, 1, 'brown', 18)
@prop('winter', 'sledge', 46, 22, 'wooden sledge', **Lo(6))
def _(m): m.bar(2, 3, 44, 3, 1.4, 'steel', 3); m.bar(2, 19, 44, 19, 1.4, 'steel', 3); [m.box(4, 2.6 + i * 4.6, 36, 3.6, 'woodl', 9, 7) for i in range(4)]; m.bar(42, 3, 42, 19, 1.3, 'wood', 8); m.bar(42, 11, 45, 8, .7, 'red', 6)
@prop('winter', 'igloo', 84, 64, 'igloo', **F(12))
def _(m): m.tube(52, 18, 32, 28, '#E2EBF0', 0, rise=22); m.dome(32, 32, 31, '#EDF3F6', 0, 32); d = np.hypot(m.xx - 32, m.yy - 32); q = np.arctan2(m.yy - 32, m.xx - 32); r = np.floor(d / 7); m.paint((d < 31) & ((np.floor(d) % 7 == 0) | (np.abs(np.sin((q + r * .5) * (3 + r * 1.5))) * d < .8)), '#B4C6D0')
def xmas(name, text, c, goods):
    @prop('winter', 'xmas_stall_' + name, 86, 62, text, **F(16))
    def _(m):
        m.box(2, 46, 82, 15, 'wood', 18, t=('plankh', 5)); goods(m); m.gable(0, 0, 86, 48, 'woodd', 36, 14, b=33, t=('h', 6)); R = R0(4)
        k = m.mb(0, 0, 86, 48) & (np.abs(m.yy - 24) < 15 + 3 * np.sin(m.xx * .3) + 2 * np.sin(m.xx * .8)); m.paint(k, '#EEF3F6'); [m.dome(3 + i * 8, 46.4, 1.7, ('yel', 'red', 'greenl', 'bluel')[i % 4], 44, 3, lum=.35) for i in range(11)]
xmas('gluhwein', 'Christmas stall with mulled wine', 'red', lambda m: (m.cyl(14, 54, 6, 'steel', 26), m.pc(14, 54, 4.4, 'redd'), [(m.cyl(28 + i * 7, 54 + i % 2 * 3 - 1, 2.6, 'red', 22), m.pc(28 + i * 7, 54 + i % 2 * 3 - 1, 1.5, 'redd')) for i in range(7)]))
def hearts(m):
    m.box(2, 46, 82, 16, 'white', 18.5)
    for i in range(6): x = 10 + i * 13; m.cyl(x - 2.2, 53, 3, 'red', 21, bevel=False); m.cyl(x + 2.2, 53, 3, 'red', 21, bevel=False); m.poly([(x - 5, 54), (x + 5, 54), (x, 59)], 'red', 21, bevel=False); m.pb(x - 2, 53, 4, 1, 'white')
xmas('gingerbread', 'Christmas stall with gingerbread hearts', 'brown', hearts)
xmas('baubles', 'Christmas stall with baubles', 'gold', lambda m: [m.dome(7 + i * 6, 51 + j * 6, 2.6, ('red', 'gold', 'bluel', 'steel', 'greenl')[(i + j * 2) % 5], 18, 3) for i in range(13) for j in range(2)])
@prop('winter', 'presents', 44, 34, 'pile of presents', **Lo(8))
def _(m): [(m.box(x, y, w, h, c, z), m.pb(x + w / 2 - 1, y, 2.4, h, r), m.pb(x, y + h / 2 - 1, w, 2.4, r), m.dome(x + w / 2, y + h / 2, 2, r, z, 3)) for x, y, w, h, c, r, z in ((0, 2, 18, 16, 'red', 'gold', 12), (20, 0, 14, 14, 'green', 'white', 10), (4, 20, 16, 13, 'blue', 'cream', 9), (23, 17, 20, 16, 'gold', 'red', 14))]
@prop('winter', 'advent_wreath', 60, 60, 'large advent wreath with four candles', **F(8))
def _(m): R = R0(5); [m.dome(30 + R.uniform(20, 26) * math.cos(a), 30 + R.uniform(20, 26) * math.sin(a), R.uniform(3, 4.6), R.choice(('leafd', 'leaf', '#23512B')), 4, 5) for a in np.arange(0, 6.28, .11)]; [m.dome(30 + 23 * math.cos(a), 30 + 23 * math.sin(a), 1.8, 'red', 10, 2) for a in np.arange(.4, 6.6, .785)]; [(m.cyl(30 + 23 * math.cos(a), 30 + 23 * math.sin(a), 4.4, 'red', 26), m.dome(30 + 23 * math.cos(a), 30 + 23 * math.sin(a), 1.8, 'yel', 27, 5, lum=.4)) for a in (0, 1.571, 3.142, 4.712)]
@prop('winter', 'ice_rink', 200, 120, 'ice rink with a wooden border', kind='fixed', pad=4)
def _(m): m.box(0, 0, 200, 120, 'wood', 18, r=26); q = m.mb(5, 5, 190, 110, 22); m.hollow(q); m.add(q, 2, '#D5E8F0', 0, bevel=False); R = R0(6); [m.pl(*[v for k in range(9) for v in (x + 16 * math.cos(a + k * .25) * s, y + 12 * math.sin(a + k * .25))], c='#B2D0DE') for _ in range(14) for x, y, a, s in [(R.uniform(34, 166), R.uniform(28, 92), R.uniform(0, 6), R.choice((-1, 1)))]]; m.pl(100, 6, 100, 114, c='#C7DCE6', t=1)
@prop('winter', 'grit_box', 40, 26, 'yellow grit box', **Lo(260))
def _(m): m.box(0, 2, 40, 24, 'yel', 18); m.ramp(-0, 0, 40, 25, 'yel', 26, 20, 'y', b=18); m.pb(12, 10, 16, 5, 'black')
# ================================================================ festival
@prop('festival', 'carousel', 150, 150, 'merry-go-round roof', **F(28))
def _(m):
    d = np.hypot(m.xx - 75, m.yy - 75); m.cyl(75, 75, 74, 'wood', 10); q = np.floor((np.arctan2(m.yy - 75, m.xx - 75) + math.pi) / (math.pi / 8)); m.add(d <= 68, 60 + (1 - d / 68) * 26, 'red', 54, bevel=False); m.paint((d <= 68) & (q % 2 == 0), 'cream'); m.ring(75, 75, 67, 2, 'gold', 61); [m.dome(75 + 67 * math.cos(a), 75 + 67 * math.sin(a), 2.4, 'yel', 62, 3, lum=.35) for a in np.arange(0, 6.28, .3927)]; m.cone(75, 75, 9, 'gold', 84, 12)
@prop('festival', 'bumper_car_red', 40, 28, 'red bumper car', **Lo(180))
def _(m): m.box(0, 0, 40, 28, 'black', 8, r=10); m.box(3, 3, 34, 22, 'red', 14, r=8); m.box(8, 7, 16, 14, 'dark', 15, r=3); m.box(6, 7, 5, 14, 'brown', 20, r=2); m.ring(25, 14, 3.4, .8, 'black', 18); m.pp([(29, 8), (35, 12), (35, 16), (29, 20)], 'white')
@prop('festival', 'bumper_car_blue', 40, 28, 'blue bumper car', **Lo(180))
def _(m): m.box(0, 0, 40, 28, 'black', 8, r=10); m.box(3, 3, 34, 22, 'blue', 14, r=8); m.box(8, 7, 16, 14, 'dark', 15, r=3); m.box(6, 7, 5, 14, 'brown', 20, r=2); m.ring(25, 14, 3.4, .8, 'black', 18); m.pp([(29, 8), (35, 12), (35, 16), (29, 20)], 'yel')
def bigtop(name, c1, c2, r=90, text='circus tent'):
    @prop('festival', name, 2 * r, 2 * r, text, **F(28))
    def _(m): d = np.hypot(m.xx - r, m.yy - r); q = np.floor((np.arctan2(m.yy - r, m.xx - r) + math.pi) / (math.pi / 10)); m.add(d <= r - 3, 34 + 50 * np.maximum(0, 1 - d / (r - 3)) ** 1.5, c1, 0, bevel=False); m.paint((d <= r - 3) & (q % 2 == 0), c2); [m.bar(r + (r - 5) * math.cos(a), r + (r - 5) * math.sin(a), r + (r - 0.6) * math.cos(a), r + (r - .6) * math.sin(a), .8, 'cream', 26, 1) for a in np.arange(0, 6.28, .314)]; m.ring(r, r, r * .42, 1.2, c2, 56); m.dome(r, r, 5, 'gold', 82, 8)
bigtop('circus_tent', 'red', 'white'); bigtop('tent_round_blue', 'blue', 'yel', 56, 'round blue and yellow tent')
@prop('festival', 'tent_party', 110, 80, 'white party tent', **F(20))
def _(m): m.hip(0, 0, 110, 80, 'white', 44, 26, b=42); [m.pl(*p, c='stonel') for p in ((0, 0, 40, 40), (110, 0, 70, 40), (0, 80, 40, 40), (110, 80, 70, 40), (40, 40, 70, 40))]; [m.box(x, y, 3, 3, 'steel', 46) for x in (0, 107) for y in (0, 77)]
def camptent(name, c):
    @prop('festival', 'tent_' + name, 58, 44, f'{name} camping tent', **Lo(9))
    def _(m): m.gable(2, 2, 48, 40, c, 4, 22, d='x'); m.poly([(50, 3), (57, 22), (50, 41)], mix(c, 'black', .35), 6); m.pb(2, 21, 48, 1.6, mix(c, 'white', .4)); m.pp([(50, 10), (55, 22), (50, 34)], 'black'); [m.bar(x, y, x2, y2, .5, 'cream', 8, 1) for x, y, x2, y2 in ((8, 3, 5, -1), (44, 3, 47, -1), (8, 41, 5, 45), (44, 41, 47, 45))]
for n, c in (('orange', 'orange'), ('green', 'green'), ('blue', 'blue')): camptent(n, c)
@prop('festival', 'tent_dome', 64, 64, 'dome tent', **Lo(10))
def _(m):
    a = np.arctan2(m.yy - 32, m.xx - 32); k = np.floor((a + math.pi / 6) / (math.pi / 3)); q = a + math.pi / 6 - (k + .5) * math.pi / 3; d = np.hypot(m.xx - 32, m.yy - 32) * np.cos(q) / math.cos(math.pi / 6); on = d <= 31
    m.add(on, 30 - (d / 31) ** 2 * 26, 'teal', 0, bevel=False); m.paint(on & (np.abs(np.abs(q) - math.pi / 6) * d < 1.3), mix('teal', 'white', .55)); m.box(28, 28, 8, 8, mix('teal', 'black', .25), 31, r=3)
    m.pp([(47, 24), (59, 28), (59, 36), (47, 40)], mix('teal', 'black', .5)); m.pl(48, 32, 59, 32, c='cream'); [m.bar(32 + 27 * math.cos(t), 32 + 27 * math.sin(t), 32 + 32 * math.cos(t), 32 + 32 * math.sin(t), .5, 'cream', 5, 0) for t in np.arange(.524, 6.3, 1.047)]
@prop('festival', 'campfire', 44, 44, 'campfire in a ring of stones', **Lo(40))
def _(m): m.cyl(22, 22, 15, 'black', 1); [m.lump(22 + 17 * math.cos(a), 22 + 17 * math.sin(a), 5, ('stone', 'stoned', 'stonel')[i % 3], 0, 6, seed=i, rough=.06) for i, a in enumerate(np.arange(0, 6.2, .5236))]; [m.bar(22 + 11 * math.cos(a), 22 + 11 * math.sin(a), 22 - 3 * math.cos(a), 22 - 3 * math.sin(a), 2.4, 'brown', 4, 9) for a in (.3, 1.6, 2.8, 4.1, 5.3)]; [m.lump(22, 22, r, c, z, 3, 7, .2, seed=i + 4, lum=.4, slope=.2) for i, (r, c, z) in enumerate(((9, '#D8432C', 13), (6.4, 'orange', 17), (3.6, '#FBD85A', 21)))]
@prop('festival', 'log_seats', 70, 70, 'log seats around a fire place', **F(6))
def _(m): [m.bar(35 + 27 * math.cos(a) - 12 * math.sin(a), 35 + 27 * math.sin(a) + 12 * math.cos(a), 35 + 27 * math.cos(a) + 12 * math.sin(a), 35 + 27 * math.sin(a) - 12 * math.cos(a), 5, 'brown', 5) for a in (.785, 2.356, 3.927, 5.498)]; m.cyl(35, 35, 9, 'black', 1); [m.lump(35 + 10 * math.cos(a), 35 + 10 * math.sin(a), 3.2, 'stone', 0, 4, seed=i) for i, a in enumerate(np.arange(0, 6.2, .628))]
# ================================================================ cemetery and park
def grave(name, text, stone, f=None, w=34, h=62):
    @prop('cemetery', 'grave_' + name, w, h, text, **F(8))
    def _(m): m.tray(0, 8, w, h - 8, 'stonel', 5, 'soil', 3, 3); (f or (lambda m: 0))(m); stone(m, w)
fl = lambda *c: (lambda m: [m.dome(R0(i).uniform(6, 28), R0(i + 70).uniform(16, 56), R0(i + 9).uniform(2, 3), R0(i + 5).choice(('leaf', 'leafd', 'leafl') + c + c), 3, 3) for i in range(46)])
grave('flowers', 'grave with flowers', lambda m, w: m.box(4, 0, w - 8, 7, 'stone', 28), fl('red', 'white')); grave('dark', 'grave with a black stone', lambda m, w: (m.box(3, 0, w - 6, 7, 'dark', 30), m.pb(8, 2, w - 16, 1.4, 'gold')), fl('purple', 'yel'))
grave('slab', 'grave slab', lambda m, w: (m.box(3, 11, w - 6, 48, 'stoned', 8), m.pb(w / 2 - 1.5, 18, 3, 26, 'gold'), m.pb(w / 2 - 7, 25, 14, 3, 'gold'))); grave('cross', 'grave with a wooden cross', lambda m, w: (m.box(w / 2 - 11, 2, 22, 3, 'woodd', 34, 26), m.box(w / 2 - 2, 1, 4, 5, 'woodd', 44)), lambda m: m.lump(17, 36, 12, 'soil', 3, 6, ry=22, t=('noise', .2)))
@prop('cemetery', 'mausoleum', 90, 110, 'small mausoleum', **F(22))
def _(m): m.box(0, 0, 90, 110, 'stone', 8); m.gable(6, 6, 78, 90, 'stonel', 56, 14, d='y', t=('h', 12)); [m.cyl(x, 100, 5, 'stonel', 50) for x in (14, 34, 56, 76)]; m.box(6, 93, 78, 5, 'stone', 71)
@prop('cemetery', 'angel_statue', 44, 36, 'angel statue', **F(14))
def _(m): m.box(6, 4, 32, 28, 'stone', 12); m.box(11, 9, 22, 18, 'stonel', 20); [m.poly([(22, 14), (22 + s * 9, 8), (22 + s * 20, 10), (22 + s * 16, 17), (22 + s * 8, 20)], 'white', 44, 30) for s in (-1, 1)]; m.dome(22, 18, 6, 'white', 40, 10, ry=5); m.dome(22, 19, 3.4, 'white', 50, 5)
@prop('cemetery', 'chess_table', 56, 34, 'stone chess table with two stools', **F(6))
def _(m): m.cyl(6, 17, 6, 'stonel', 10); m.cyl(50, 17, 6, 'stonel', 10); m.box(14, 3, 28, 28, 'stone', 16); m.box(16, 5, 24, 24, 'white', 16.6, t=('check', 3, 'black'), bevel=False); [m.dome(17.4 + i * 3, 6.6 + (i % 3) * 3, 1.2, 'cream', 17, 3) or m.dome(17.4 + i * 3, 27.4 - (i % 2) * 3, 1.2, 'redd', 17, 3) for i in range(0, 8, 2)]
@prop('cemetery', 'chess_giant', 150, 150, 'giant chess board with pieces', kind='flat')
def _(m): m.box(0, 0, 150, 150, 'stone', 1); m.box(7, 7, 136, 136, 'stonel', 1.5); q = (np.floor((m.xx - 7) / 17) + np.floor((m.yy - 7) / 17)) % 2 == 1; m.paint(m.mb(7, 7, 136, 136) & q, 'dark'); [(m.cyl(7 + 17 * a + 8.5, 7 + 17 * b + 8.5, 5.4, c, 10), m.dome(7 + 17 * a + 8.5, 7 + 17 * b + 8.5, 3.4, mix(c, 'white', .2), 14, 9)) for a, b, c in ((0, 1, 'black'), (2, 1, 'black'), (3, 0, 'black'), (4, 3, 'black'), (6, 1, 'black'), (5, 0, 'black'), (1, 6, 'cream'), (3, 4, 'cream'), (4, 7, 'cream'), (5, 6, 'cream'), (7, 6, 'cream'), (2, 5, 'cream'))]
# ================================================================ beach
@prop('beach', 'sandcastle', 50, 50, 'sand castle', kind='flat')
def _(m): c = '#D9BE84'; m.lump(25, 25, 24, 'sand', 0, 4, rough=.06); m.box(10, 10, 30, 30, c, 12); m.box(15, 15, 20, 20, 'sand', 6) if 0 else m.pb(15, 15, 20, 20, '#B99C62'); [(m.cyl(x, y, 6, c, 18), m.cone(x, y, 5, c, 18, 8)) for x in (10, 40) for y in (10, 40)]; m.cyl(25, 25, 6, c, 24); m.cone(25, 25, 5, c, 24, 9); m.poly([(25, 25), (33, 22), (25, 20)], 'red', 40, 38)
@prop('beach', 'beach_ball', 18, 18, 'beach ball', **Lo(1))
def _(m): m.dome(9, 9, 8.6, 'white', 0, 16); q = np.floor((np.arctan2(m.yy - 9, m.xx - 9) + math.pi) / 1.0472); [m.paint(m.mc(9, 9, 8.6) & (q == k), c) for k, c in ((0, 'red'), (2, 'yel'), (4, 'bluel'))]; m.pc(9, 9, 1.8, 'white')
def surf(name, c1, c2): 
    @prop('beach', 'surfboard_' + name, 76, 18, f'{name} surfboard', **Lo(5))
    def _(m): m.add(((m.xx - 36) / 38) ** 2 + ((m.yy - 9) / 8.6) ** 2 <= 1, 4, c1, 1); m.pp([(0, 8), (74, 8), (74, 10), (0, 10)], c2); m.pp([(52, 0), (60, 0), (60, 18), (52, 18)], c2)
surf('yellow', 'yel', 'red'); surf('blue', 'bluel', 'white'); surf('white', 'white', 'teal')
@prop('beach', 'surfboards_rack', 60, 84, 'rack with four surfboards', **Lo(60, 90))
def _(m): m.bar(10, 2, 10, 82, 1.8, 'wood', 14); m.bar(48, 2, 48, 82, 1.8, 'wood', 14); [(m.add(((m.xx - 29) / 30) ** 2 + ((m.yy - 11 - i * 20) / 7.6) ** 2 <= 1, 20, c, 16), m.pp([(0, 10 + i * 20), (60, 10 + i * 20), (60, 12 + i * 20), (0, 12 + i * 20)], d)) for i, (c, d) in enumerate((('red', 'white'), ('yel', 'blue'), ('white', 'teal'), ('greenl', 'white')))]
@prop('beach', 'lifeguard_tower', 90, 70, 'lifeguard tower with a ramp', **F(22))
def _(m): m.ramp(56, 24, 34, 20, 'woodl', 36, 2, t=('v', 5)); m.box(0, 4, 60, 62, 'wood', 38, 32, ('plank', 6)); m.gable(4, 8, 44, 54, 'red', 66, 10, b=64, t=('h', 6)); m.pc(26, 35, 8, 'white'); m.pc(26, 35, 5.6, 'red'); m.pc(26, 35, 3, 'white')
@prop('beach', 'beach_hut_blue', 60, 56, 'striped beach hut', **F(16))
def _(m): m.gable(0, 0, 60, 50, 'bluel', 40, 14, d='y', t=('stripeh', 6, 'white')); m.box(8, 50, 44, 6, 'woodl', 8, t=('v', 5))
@prop('beach', 'beach_hut_red', 60, 56, 'red striped beach hut', **F(16))
def _(m): m.gable(0, 0, 60, 50, 'red', 40, 14, d='y', t=('stripeh', 6, 'white')); m.box(8, 50, 44, 6, 'woodl', 8, t=('v', 5))
@prop('beach', 'beach_basket', 48, 44, 'wicker beach chair', **Lo(70))
def _(m): m.box(0, 0, 48, 24, 'woodl', 36, r=4, t=('grid', 4)); m.pb(3, 18, 42, 5, 'cream'); m.box(2, 24, 44, 19, 'bluel', 12, r=2, t=('stripe', 6, 'white')); m.box(0, 22, 4, 21, 'woodl', 18); m.box(44, 22, 4, 21, 'woodl', 18)
@prop('beach', 'beach_bar', 110, 80, 'beach bar with a straw roof', **F(24))
def _(m): m.box(6, 66, 98, 12, 'wood', 22, t=('plankh', 4)); [(m.cyl(16 + i * 16, 72, 2, c, 30)) for i, c in enumerate(('red', 'yel', 'greenl', 'orange', 'pink', 'bluel'))]; m.hip(0, 0, 110, 68, 'straw', 46, 22, b=44, t=('noise', .16)); R = R0(6); [m.pl(x, y, x + (x - 55) * .12, y + (y - 34) * .16, c='#A98638') for _ in range(110) for x, y in [(R.uniform(4, 106), R.uniform(3, 64))]]
@prop('beach', 'cooler', 28, 18, 'open cool box with drinks', **Lo(12))
def _(m): m.tray(0, 4, 28, 14, 'bluel', 12, '#DCEBF0', 6, 2); [m.cyl(5.6 + i * 5.6, 11, 2, c, 12) for i, c in enumerate(('red', 'greenl', 'orange', 'red'))]; m.ramp(0, 0, 28, 4, 'white', 22, 13, 'y')
@prop('beach', 'seashells', 40, 30, 'shells and a starfish', kind='flat')
def _(m): R = R0(7); [m.poly([(12 + 9 * math.cos(a), 13 + 9 * math.sin(a)), (12 + 3 * math.cos(a + .63), 13 + 3 * math.sin(a + .63)), (12, 13), (12 + 3 * math.cos(a - .63), 13 + 3 * math.sin(a - .63))], 'orange', 3) for a in np.arange(.2, 6.3, 1.2566)]; [(m.dome(x, y, r, c, 0, 3), [m.pl(x, y + r - 1, x + dx, y - r + 1, c=mix(c, 'black', .25)) for dx in (-2, 0, 2)]) for x, y, r, c in ((28, 9, 4, 'pink'), (33, 20, 3.4, 'cream'), (22, 24, 3.6, 'white'))]
def towel(name, text, c, f=None, w=44, h=24, t=None):
    @prop('beach', name, w, h, text, kind='flat', shadow=False)
    def _(m): m.box(0, 0, w, h, c, 1, t=t); [m.pb(x, y, 1, 1, 'white') for x in (0, w - 1) for y in range(1, h, 2)]; f and f(m)
towel('towel_blue_stripes', 'blue striped towel', 'bluel', t=('stripe', 5, 'white')); towel('towel_red_stripes', 'red striped towel', 'red', t=('stripe', 5, 'white')); towel('towel_rainbow', 'rainbow towel', 'red', lambda m: [m.pb(1 + i * 7, 1, 7, 22, c) for i, c in enumerate(('red', 'orange', 'yel', 'greenl', 'bluel', 'purple'))])
towel('towel_sun', 'yellow towel with a sun', 'yel', lambda m: ([m.pl(22, 12, 22 + 9 * math.cos(a), 12 + 9 * math.sin(a), c='orange', t=2) for a in np.arange(0, 6.2, .785)], m.pc(22, 12, 5, 'red'))); towel('towel_anchor', 'blue towel with an anchor', 'blue', lambda m: (m.pb(14, 11, 16, 2, 'white'), m.pb(17, 8, 2, 8, 'white'), m.pc(13, 12, 2.4, 'white'), m.pc(13, 12, 1, 'blue'), m.pp([(28, 5), (32, 8), (33, 12), (32, 16), (28, 19), (30, 15), (30, 9)], 'white')))
towel('towel_melon', 'watermelon towel', 'greenl', lambda m: (m.pb(3, 3, 38, 18, 'white'), m.pb(5, 5, 34, 14, 'red'), [m.pb(x, y, 1, 2, 'black') for x, y in ((9, 8), (15, 13), (20, 7), (25, 14), (31, 9), (35, 14))]))
towel('picnic_blanket', 'chequered picnic blanket with a basket', 'red', lambda m: (m.box(8, 8, 20, 14, 'woodl', 10, t=('grid', 3)), m.bar(18, 8, 18, 22, 1, 'wood', 15), m.cyl(44, 16, 6, 'white', 2), m.dome(43, 15, 2, 'red', 2, 2), m.dome(46, 17, 2, 'greenl', 2, 2), m.box(40, 34, 10, 6, 'woodl', 4, r=2), m.cyl(20, 38, 2, 'greend', 12)), 60, 50, ('check', 5, 'white'))
# ================================================================ ground details: flat, no collision
D = dict(kind='flat', shadow=False)
def disc(name, text, f, r=11, outline=True):
    @prop('ground', name, 2 * r, 2 * r, text, **D)
    def _(m): m.cyl(r, r, r, 'steeld', 1); m.cyl(r, r, r - 1.6, 'rust' if 0 else '#767C80', 1.2, bevel=False); f(m, r)
disc('manhole_grid', 'manhole cover with a grid', lambda m, r: [m.pb(x, 2, 1, 2 * r - 4, 'steeld') or m.pb(2, x, 2 * r - 4, 1, 'steeld') for x in range(4, 2 * r - 3, 3)] and m.paint(~m.mc(r, r, r - 2) & (m.z > 0), 'steeld')); disc('manhole_rings', 'manhole cover with rings', lambda m, r: [m.ring(r, r, q, .6, 'steeld', 1) for q in (3, 6, 8.6)]); disc('manhole_star', 'manhole cover with a star', lambda m, r: [m.pp([(r + 8 * math.cos(a), r + 8 * math.sin(a)), (r + 3 * math.cos(a + .52), r + 3 * math.sin(a + .52)), (r, r), (r + 3 * math.cos(a - .52), r + 3 * math.sin(a - .52))], 'steeld') for a in np.arange(0, 6.2, 1.047)]); disc('manhole_studs', 'manhole cover with studs', lambda m, r: [m.pc(r + q * math.cos(a), r + q * math.sin(a), 1.1, 'stonel') for q, n in ((0, 1), (4, 6), (8, 12)) for a in np.arange(0, 6.2, 6.2832 / n)])
@prop('ground', 'drain_grate', 22, 16, 'street drain', **D)
def _(m): m.box(0, 0, 22, 16, 'steeld', 1); [m.pb(3 + i * 3.4, 3, 1.8, 10, 'black') for i in range(5)]
@prop('ground', 'drain_long', 60, 8, 'long drainage channel', **D)
def _(m): m.box(0, 0, 60, 8, 'steeld', 1); [m.pb(2 + i * 3, 2, 1.6, 4, 'black') for i in range(19)]
@prop('ground', 'steel_plate', 60, 44, 'steel road plate', **D)
def _(m): m.box(0, 0, 60, 44, 'grey', 1); [m.pl(4 + i * 7 + (j % 2) * 3, 5 + j * 6, 7 + i * 7 + (j % 2) * 3, 7 + j * 6 - (j % 2) * 4 + 2, c='steel') for i in range(7) for j in range(6)]; [m.pc(x, y, 1.6, 'dark') for x in (4, 56) for y in (4, 40)]
def wavy(cx, cy, rx, ry, seed, rough=.18): R = R0(seed); f = [(q, R.uniform(0, 6.28), R.uniform(.3, 1)) for q in (2, 3, 4, 5)]; return [(cx + rx * (1 - rough + sum(rough / 3 * k * math.cos(q * a + p) for q, p, k in f)) * math.cos(a), cy + ry * (1 - rough + sum(rough / 3 * k * math.cos(q * a + p) for q, p, k in f)) * math.sin(a)) for a in np.arange(0, 6.283, .1)]
def spill(name, text, w, h, layers, extra=None, a=200, seed=1):
    @prop('ground', name, w, h, text, **D)
    def _(m):
        base = wavy(w / 2, h / 2, w / 2 - 1, h / 2 - 1, seed)
        for c, s, dx, dy in layers: m.ground(m.mp([(w / 2 + dx + (x - w / 2) * s, h / 2 + dy + (y - h / 2) * s) for x, y in base]), c, a)
        extra and extra(m)
def shine(m): w, h = m.w, m.h; q = m.pad; im = Image.new('1', (m.W, m.H)); d = ImageDraw.Draw(im); [d.line([q + w * (.28 + .1 * k), q + h * (.64 - .15 * k), q + w * (.56 + .06 * k), q + h * (.5 - .15 * k)], fill=1, width=2 if k < 2 else 1) for k in range(3)]; m.ground(np.array(im) & (m.dec[..., 3] > 0), '#B4CBD6', 215)
PU = [('#2E343C', 1, 0, 0), ('#526879', .88, 0, 0), ('#6C8799', .64, 2, 1)]
spill('puddle_big', 'large puddle', 110, 70, PU, shine, 215, 2); spill('puddle_medium', 'puddle', 70, 46, PU, shine, 215, 3); spill('puddle_little', 'small puddle', 40, 26, PU, shine, 215, 4)
spill('oil_big', 'oil stain', 60, 44, [('#1C1B1F', 1, 0, 0), ('#3A3350', .62, -2, -1), ('#2F4654', .42, -3, -2), ('#4C5A3E', .22, -4, -2)], None, 190, 5); spill('oil_small', 'small oil stain', 28, 22, [('#1C1B1F', 1, 0, 0), ('#3A3350', .5, -1, -1)], None, 180, 6)
spill('mud', 'mud patch', 90, 60, [('#4A3524', 1, 0, 0), ('#5E4530', .8, 0, 0), ('#6E533A', .5, -2, -2)], None, 225, 7); spill('paint_white', 'spilled white paint', 50, 36, [('#D8D6CC', 1, 0, 0), ('#F2F0E8', .8, -1, -1)], None, 235, 8); spill('ice_patch', 'icy patch', 80, 54, [('#9FBECB', 1, 0, 0), ('#C4DCE5', .84, 0, 0), ('#DDECF1', .5, -3, -2)], shine, 205, 9); spill('scorch', 'scorch mark', 80, 70, [('#2A2724', 1, 0, 0), ('#1B1918', .72, 0, 0), ('#0F0E0E', .4, 0, 0)], None, 165, 10)
def scat(name, text, w, h, f, n, **k):
    @prop('ground', name, w, h, text, **{**D, **k})
    def _(m): R = R0(zlib.crc32(name.encode())); [f(m, R, R.uniform(5, w - 5), R.uniform(5, h - 5)) for _ in range(n)]
def leaf(cs): return lambda m, R, x, y: (lambda a, c: (m.poly([(x - 3.4 * math.cos(a), y - 3.4 * math.sin(a)), (x - 1.6 * math.sin(a), y + 1.6 * math.cos(a)), (x + 3.4 * math.cos(a), y + 3.4 * math.sin(a)), (x + 1.6 * math.sin(a), y - 1.6 * math.cos(a))], c, 1), m.pl(x - 2.4 * math.cos(a), y - 2.4 * math.sin(a), x + 2.4 * math.cos(a), y + 2.4 * math.sin(a), c=mix(c, 'black', .3))))(R.uniform(0, 6.28), R.choice(cs))
scat('leaves_autumn', 'scattered autumn leaves', 70, 56, leaf(('#C4682A', '#A8431F', '#D99A34', '#8A5A2A')), 30); scat('leaves_fresh', 'scattered green leaves', 56, 44, leaf(('leaf', 'leafl', '#7FA84A')), 20); scat('petals', 'fallen cherry petals', 70, 56, lambda m, R, x, y: m.cyl(x, y, R.uniform(1, 1.8), R.choice(('#F4C6D6', '#E8A6BE', '#FBE8EE')), 1, bevel=False), 60, outline=False)
def trash(m, R, x, y):
    k = R.randrange(5); a = R.uniform(0, 3)
    if k == 0: m.poly([(x - 4, y - 3), (x + 3, y - 4), (x + 4, y + 3), (x - 3, y + 4)], 'white', 1); m.pb(x - 2, y - 1, 4, 1, 'stone')
    elif k == 1: m.bar(x - 2, y, x + 2, y + 1, 1.7, R.choice(('red', 'bluel', 'greenl', 'yel')), 2); m.pc(x + 3, y + 1.4, 1.2, 'steel')
    elif k == 2: m.bar(x - 4, y, x + 2, y - 2, 1.6, R.choice(('green', 'brown')), 2); m.bar(x + 2, y - 2, x + 5, y - 3, .8, R.choice(('green', 'brown')), 2)
    elif k == 3: m.box(x - 3, y - 2, 7, 5, 'woodl', 3); m.pb(x - 3, y, 7, 1, 'woodd')
    else: m.cyl(x, y, 2.6, 'white', 3); m.pc(x, y, 1.6, 'brown')
scat('litter', 'scattered litter', 70, 54, trash, 14); scat('newspapers', 'windblown newspapers', 60, 46, lambda m, R, x, y: (lambda s: (m.poly([(x - 7, y - 4 + s), (x + 6, y - 5 - s), (x + 7, y + 4 - s), (x - 6, y + 5 + s)], 'white', 1), [m.pl(x - 4, y - 2 + i * 2, x + 4, y - 2 + i * 2, c='stone') for i in range(3)]))(R.uniform(-2, 2)), 6); scat('glass_shards', 'broken glass', 40, 32, lambda m, R, x, y: m.poly([(x, y - R.uniform(1, 3)), (x + R.uniform(1, 3), y + 1), (x - 1, y + R.uniform(1, 3))], R.choice(('glass', '#C9E8EE', 'white')), 1, bevel=False), 26, outline=False); scat('rubble', 'scattered rubble', 64, 50, lambda m, R, x, y: m.lump(x, y, R.uniform(1.4, 4.4), R.choice(('stone', 'concrete', 'brick', 'stoned')), 0, 3, seed=R.randrange(99)), 34)
@prop('ground', 'crack_long', 90, 40, 'long crack in the road', **D)
def _(m):
    R = R0(3)
    def go(x, y, a, n, w):
        for i in range(n):
            x1, y1 = x + 6 * math.cos(a), y + 6 * math.sin(a); im = Image.new('1', (m.W, m.H)); ImageDraw.Draw(im).line([v + m.pad for v in (x, y, x1, y1)], fill=1, width=w); m.ground(np.array(im), '#17171A', 215); x, y = x1, y1; a += R.uniform(-.6, .6); a *= .9
            if R.random() < .3 and w > 1: go(x, y, a + R.choice((-1, 1)) * R.uniform(.6, 1.1), 3, 1)
    go(4, 20, .1, 14, 2)
@prop('ground', 'asphalt_patch', 70, 48, 'repaired patch of asphalt', **D)
def _(m): m.ground(m.mb(0, 0, 70, 48), '#1D1E21', 235); m.ground(m.mb(2, 2, 66, 44), '#34363A', 235); R = R0(4); [m.ground(m.mb(R.uniform(3, 64), R.uniform(3, 43), 2, 2), R.choice(('#3E4045', '#2B2D30')), 235) for _ in range(90)]
@prop('ground', 'tyre_marks', 160, 44, 'curved skid marks', **D)
def _(m): d = np.hypot(m.xx - 20, m.yy - 330); [m.ground((np.abs(d - r) < 2.6) & (m.xx > 6 + k) & (m.xx < 156 - k) & (np.floor(m.xx + m.yy) % 5 > 0), '#17171A', 150) for r, k in ((322, 0), (300, 8))]
def chalk(name, text, w, h, f):
    @prop('ground', 'chalk_' + name, w, h, text, **D)
    def _(m):
        im = Image.new('RGBA', (m.W, m.H)); d = ImageDraw.Draw(im); f(d, m.pad); a = np.array(im); R = np.random.default_rng(3); k = (a[..., 3] > 0) & (R.random(a.shape[:2]) > .1)
        for c in {tuple(v) for v in a[k][:, :3]}: m.ground(k & (a[..., :3] == c).all(2), '#%02X%02X%02X' % c, 220)
def hop(d, p):
    y = p
    for i, two in enumerate((0, 0, 1, 0, 1, 0)):
        xs = (p + 1, p + 20) if two else (p + 10.5,)
        for x in xs: d.rectangle([x, y, x + 18, y + 18], outline=('#F2EFE6', '#F0B4C4', '#A9D4EA')[i % 3])
        y += 18
    d.arc([p + 6, y - 4, p + 34, y + 20], 180, 360, fill='#F4DC7A')
chalk('hopscotch', 'chalk hopscotch', 42, 124, hop); chalk('sun', 'chalk sun', 46, 46, lambda d, p: (d.ellipse([p + 13, p + 13, p + 33, p + 33], outline='#F4DC7A', width=2), [d.line([p + 23 + 13 * math.cos(a), p + 23 + 13 * math.sin(a), p + 23 + 21 * math.cos(a), p + 23 + 21 * math.sin(a)], fill='#F4DC7A', width=2) for a in np.arange(0, 6.2, .785)], d.arc([p + 17, p + 17, p + 29, p + 29], 20, 160, fill='#F0B4C4', width=1), d.point([(p + 20, p + 20), (p + 26, p + 20)], fill='#F0B4C4')))
