"""Vehicles that stand around, and trees. Vehicles point to the right."""
from relief import *

# ================================================================ vehicles
def wheels(m, L, W, xs, t=9):
    for x in xs: m.box(x, -1, 14, 3, 'black', 8); m.box(x, W - 2, 14, 3, 'black', 8)
def cab(m, x, W, c, l=30, z=46, glass=True):
    """Lorry cab whose nose is at x + l."""
    m.box(x, 1, l, W - 2, c, z - 6, 6, r=3); m.box(x + 1, 3, l - 9, W - 6, c, z, 6, r=2)
    if glass: m.pb(x + l - 8, 4, 5, W - 8, 'glass'); m.pb(x + l - 8, 4, 5, 3, 'white')
    m.box(x + l - 6, -3, 3, 4, 'dark', 34, 28); m.box(x + l - 6, W - 1, 3, 4, 'dark', 34, 28)
    m.pb(x + l - 2, 4, 2, 6, 'cream'); m.pb(x + l - 2, W - 10, 2, 6, 'cream')
def van(m, L, W, c, z=44):
    m.box(0, 1, L, W - 2, c, 20, 5, r=5); m.box(2, 3, L - 24, W - 6, c, z, 5, r=3)
    m.ramp(L - 24, 4, 11, W - 8, 'glass', z - 4, 26); m.pb(L - 23, 6, 9, 3, 'white')
    m.box(L - 22, -3, 3, 5, 'dark', 30, 24); m.box(L - 22, W - 2, 3, 5, 'dark', 30, 24)
    m.pb(L - 3, 5, 2, 6, 'cream'); m.pb(L - 3, W - 11, 2, 6, 'cream'); m.pb(1, 5, 1, 5, 'red'); m.pb(1, W - 10, 1, 5, 'red')
V = dict(pad=16, kind='fixed')
@prop('vehicles', 'city_bus', 236, 50, 'city bus', **V)
def _(m):
    m.box(0, 0, 236, 50, 'yel', 58, 6, r=4); m.box(6, 5, 218, 40, 'white', 61, 6, r=3); m.pb(230, 5, 4, 40, 'glass')
    for x in (34, 150): m.box(x, 15, 20, 20, 'stonel', 64)
    m.box(82, 12, 46, 26, 'steel', 67, t=('v', 5)); m.pb(196, 22, 16, 7, 'dark')
    for y in (-3, 48): m.box(228, y, 3, 5, 'dark', 48, 42)
@prop('vehicles', 'coach', 240, 50, 'travel coach', **V)
def _(m):
    m.box(0, 0, 240, 50, 'blued', 60, 6, r=6); m.box(7, 5, 216, 40, 'blue', 64, 6, r=4); m.pb(228, 6, 7, 38, 'glass'); m.pb(228, 6, 7, 4, 'white')
    for x in (26, 170): m.box(x, 15, 20, 20, 'glass', 67)
    m.box(92, 11, 40, 28, 'white', 70, t=('v', 4)); m.pb(60, 5, 6, 40, 'bluel'); m.pb(68, 5, 3, 40, 'white')
    for y in (-3, 48): m.box(233, y, 3, 5, 'dark', 52, 44)
@prop('vehicles', 'delivery_van', 112, 42, 'white delivery van', **V)
def _(m): van(m, 112, 42, 'white'); m.pb(4, 13, 80, 2, 'stonel'); m.pb(4, 27, 80, 2, 'stonel')
@prop('vehicles', 'post_van', 104, 40, 'yellow post van', **V)
def _(m): van(m, 104, 40, 'yel'); m.pb(26, 14, 26, 12, 'dark'); m.pb(28, 16, 22, 8, 'yel'); m.pl(28, 16, 39, 21, 49, 16, c='dark')
@prop('vehicles', 'ambulance', 124, 44, 'ambulance', **V)
def _(m):
    van(m, 124, 44, 'white', 50); m.pb(4, 4, 94, 4, 'orange'); m.pb(4, 36, 94, 4, 'orange'); m.pb(32, 10, 24, 24, 'green'); m.pb(36, 19, 16, 6, 'white'); m.pb(41, 14, 6, 16, 'white')
    m.box(84, 7, 6, 30, 'dark', 55); m.pb(84, 8, 6, 9, 'bluel'); m.pb(84, 27, 6, 9, 'bluel'); m.box(4, 10, 5, 7, 'bluel', 54); m.box(4, 27, 5, 7, 'bluel', 54)
@prop('vehicles', 'ice_cream_van', 108, 42, 'ice cream van', **V)
def _(m):
    van(m, 108, 42, 'pink'); m.box(6, 5, 70, 32, 'cream', 46, t=('stripe', 7, 'white')); m.cone(38, 21, 9, 'straw', 46, 14); m.dome(29, 21, 9, 'white', 54, 9); m.dome(24, 18, 3, 'red', 62, 4)
@prop('vehicles', 'fire_engine', 176, 50, 'fire engine with ladder', **V)
def _(m):
    wheels(m, 176, 50, (22, 44, 140)); m.box(0, 1, 142, 48, 'red', 50, 6, r=2); cab(m, 142, 50, 'red', 34, 50)
    m.box(4, 5, 60, 40, 'steel', 53, t=('v', 6)); m.box(70, 6, 66, 38, 'redd', 52)
    for y in (18, 31): m.box(10, y, 128, 2, 'steel', 64, 60)
    for x in range(12, 138, 7): m.box(x, 18, 2, 15, 'steel', 63, 60)
    m.cyl(18, 25, 9, 'dark', 60); m.box(146, 6, 6, 38, 'dark', 57); m.pb(146, 7, 6, 12, 'bluel'); m.pb(146, 31, 6, 12, 'bluel'); m.pb(70, 6, 66, 2, 'white'); m.pb(70, 42, 66, 2, 'white')
@prop('vehicles', 'garbage_truck', 168, 50, 'garbage truck', **V)
def _(m):
    wheels(m, 168, 50, (26, 46, 134)); m.box(14, 1, 118, 48, 'orange', 56, 8, r=3, t=('v', 14)); m.box(0, 3, 24, 44, mix('orange', 'black', .25), 50, 8, r=3); m.box(2, 9, 7, 32, 'dark', 30)
    m.box(30, 8, 74, 6, 'steel', 60); m.box(30, 36, 74, 6, 'steel', 60); cab(m, 136, 50, 'orange'); m.box(140, 12, 5, 26, 'yel', 52)
@prop('vehicles', 'box_truck', 172, 50, 'box lorry', **V)
def _(m):
    wheels(m, 172, 50, (24, 134)); m.box(0, 0, 132, 50, 'white', 66, 10); m.pb(3, 3, 126, 44, 'stonel'); m.pb(5, 5, 122, 40, 'white')
    for x in range(26, 130, 25): m.pb(x, 5, 1, 40, 'stonel')
    m.box(132, 6, 4, 38, 'dark', 20); cab(m, 137, 50, 'blue', 35); m.ramp(138, 8, 16, 34, 'bluel', 62, 48)
@prop('vehicles', 'flatbed_pipes', 170, 50, 'flatbed lorry with pipes', **V)
def _(m):
    wheels(m, 170, 50, (20, 40, 134)); m.box(0, 1, 132, 48, 'wood', 22, 14, ('plank', 8))
    for i in range(5): m.tube(4, 4 + i * 8.4, 124, 8.4, 'steel', 22); m.pb(4, 7 + i * 8.4, 3, 3, 'black')
    for x in (34, 92): m.box(x, 1, 3, 48, 'orange', 32)
    m.box(128, 2, 4, 46, 'steeld', 40); cab(m, 136, 50, 'green', 34)
@prop('vehicles', 'log_truck', 190, 50, 'timber lorry', **V)
def _(m):
    wheels(m, 190, 50, (20, 40, 154)); m.box(0, 14, 154, 22, 'steeld', 16, 10)
    for i in range(4): m.tube(3 + i % 2 * 5, 3 + i * 11, 142, 11, 'brown', 18, t=('noise', .14))
    for i in range(3): m.tube(8 - i % 2 * 4, 8 + i * 11, 138, 11, mix('brown', 'woodl', .35), 28, t=('noise', .14))
    for x in (20, 74, 128): m.box(x, -1, 4, 4, 'red', 48); m.box(x, 47, 4, 4, 'red', 48)
    cab(m, 156, 50, 'red', 34)
@prop('vehicles', 'cement_truck', 172, 50, 'concrete mixer lorry', **V)
def _(m):
    wheels(m, 172, 50, (24, 46, 134)); m.box(0, 6, 136, 38, 'steeld', 18, 10); w = 'white'
    d = np.abs(m.yy - 25); x = m.xx; r = np.where(x < 40, 12 + (x - 14) * .4, np.where(x < 92, 22.4, 22.4 - (x - 92) * .32)); mk = (x > 14) & (x < 126) & (d < r); z = 20 + np.sqrt(np.maximum(r * r - d * d, 0)) * 1.3
    m.add(mk, z, w, 14, bevel=False); s = mk & (np.floor((x + d * .8 * np.sign(m.yy - 25)) / 14) % 2 == 0); m.paint(s, 'orange')
    m.box(2, 15, 16, 20, 'steel', 44); m.box(4, 19, 12, 12, 'black', 45); m.poly([(0, 20), (-6, 16), (-6, 34), (0, 30)], 'steel', 24, 18); cab(m, 138, 50, 'orange', 34)
@prop('vehicles', 'tank_truck', 184, 50, 'fuel tanker', **V)
def _(m):
    wheels(m, 184, 50, (18, 38, 146)); m.tube(0, 2, 144, 46, 'steel', 18, rise=40, b=12)
    for x in (2, 46, 96, 140): m.pb(x, 2, 3, 46, 'steeld')
    m.box(16, 20, 112, 10, 'steeld', 60, t=('v', 4))
    for x in (28, 70, 112): m.cyl(x, 25, 6, 'steel', 64); m.pc(x, 25, 2, 'dark')
    m.pb(50, 8, 44, 5, 'red'); cab(m, 148, 50, 'red', 36)
@prop('vehicles', 'tow_truck', 142, 46, 'tow truck', **V)
def _(m):
    wheels(m, 142, 46, (20, 112)); m.box(0, 1, 104, 44, 'steeld', 24, 10, ('v', 8)); m.box(70, 6, 30, 34, 'yel', 34)
    m.bar(84, 23, 10, 23, 3.5, 'yel', 34, 58); m.bar(80, 12, 14, 21, 2, 'yel', 32, 54); m.bar(80, 34, 14, 25, 2, 'yel', 32, 54); m.bar(10, 23, 2, 23, 1, 'dark', 56, 20); m.box(-3, 16, 6, 14, 'dark', 20, 14)
    cab(m, 106, 46, 'yel', 36); m.box(112, 8, 5, 30, 'orange', 52)
@prop('vehicles', 'tipper_truck', 150, 50, 'tipper lorry with gravel', **V)
def _(m):
    wheels(m, 150, 50, (18, 38, 114)); m.tray(0, 0, 112, 50, 'yel', 44, 'stoned', 26, 4, 14)
    for i in range(26): m.lump(12 + random.random() * 88, 11 + random.random() * 28, random.uniform(5, 9), ('stone', 'stoned', 'stonel')[i % 3], 27, 8, seed=i)
    cab(m, 116, 50, 'yel', 34)
    m.box(108, 4, 12, 42, 'yel', 54, 48)
@prop('vehicles', 'trailer_curtain', 270, 51, 'parked lorry trailer', **V)
def _(m):
    wheels(m, 270, 51, (22, 44, 66)); m.box(0, 0, 270, 51, 'teal', 78, 20); m.pb(2, 2, 266, 47, mix('teal', 'white', .3))
    for x in range(14, 268, 18): m.pb(x, 2, 1, 47, 'teal')
    m.pb(2, 24, 266, 2, mix('teal', 'white', .5))
@prop('vehicles', 'trailer_flat_empty', 200, 50, 'empty flat trailer', **V)
def _(m): wheels(m, 200, 50, (20, 42)); m.box(0, 1, 200, 48, 'wood', 24, 16, ('plank', 9)); m.box(0, 0, 200, 3, 'steeld', 26); m.box(0, 47, 200, 3, 'steeld', 26); m.box(196, 1, 4, 48, 'red', 44)
@prop('vehicles', 'trailer_small', 74, 34, 'small car trailer', pad=8, kind='loose', mass=260)
def _(m):
    m.box(16, -1, 14, 4, 'black', 9); m.box(16, 31, 14, 4, 'black', 9); m.poly([(50, 4), (73, 15), (73, 19), (50, 30), (50, 26), (66, 17), (50, 8)], 'steel', 10, 6)
    m.tray(0, 2, 52, 30, 'steel', 18, 'steeld', 9, 3, 6, ('v', 6)); m.box(6, 9, 18, 14, 'wood', 20); m.box(27, 12, 14, 12, 'blue', 17)
@prop('vehicles', 'boat_trailer', 130, 44, 'motor boat on a trailer', **V)
def _(m):
    m.bar(80, 22, 129, 22, 2, 'steel', 8); m.box(30, 0, 14, 5, 'black', 10); m.box(30, 39, 14, 5, 'black', 10)
    m.poly([(4, 6), (70, 4), (96, 10), (112, 22), (96, 34), (70, 40), (4, 38)], 'cream', 18, 12); m.poly([(62, 4), (70, 4), (96, 10), (112, 22), (96, 34), (70, 40), (62, 40)], 'white', 28, 12); m.poly([(4, 6), (66, 4), (66, 9), (4, 11)], 'white', 28, 12); m.poly([(4, 38), (66, 40), (66, 35), (4, 33)], 'white', 28, 12)
    m.box(58, 9, 6, 26, 'glass', 38, 28); m.box(36, 11, 12, 9, 'red', 26); m.box(36, 24, 12, 9, 'red', 26); m.box(-2, 15, 12, 14, 'dark', 34); m.pp([(70, 8), (92, 14), (104, 22), (92, 30), (70, 36)], 'bluel'); m.pp([(74, 13), (90, 17), (98, 22), (90, 27), (74, 31)], 'white')
@prop('vehicles', 'tractor_green', 88, 48, 'farm tractor', **V)
def _(m):
    for y in (0, 36): m.tube(2, y, 38, 12, 'black', 14, t=('v', 4), rise=18)
    for y in (5, 34): m.tube(60, y, 22, 9, 'black', 10, t=('v', 4), rise=12)
    m.box(10, 14, 20, 20, 'dark', 22); m.box(36, 15, 50, 18, 'green', 34, 10, r=3); m.pb(42, 17, 38, 3, 'greenl'); m.box(84, 17, 4, 14, 'dark', 30); m.cyl(70, 20, 2, 'dark', 54)
    m.box(12, 10, 28, 28, 'green', 56, 30, r=3); m.box(16, 14, 20, 20, 'greenl', 58, r=2)
@prop('vehicles', 'tractor_red', 84, 46, 'old red tractor', **V)
def _(m):
    for y in (0, 34): m.tube(2, y, 34, 12, 'black', 12, t=('v', 4), rise=16)
    for y in (8, 31): m.tube(62, y, 18, 7, 'black', 8, t=('v', 4), rise=9)
    m.box(8, 13, 24, 20, 'red', 20); m.box(32, 15, 50, 16, 'red', 32, 10, r=3); m.pb(34, 22, 46, 2, 'redd'); m.box(10, 17, 14, 12, 'dark', 28, r=3); m.ring(31, 23, 5, 1, 'black', 36, 30); m.cyl(64, 18, 2, 'steel', 50)
@prop('vehicles', 'excavator', 134, 62, 'tracked excavator', **V)
def _(m):
    for y in (0, 48): m.box(0, y, 72, 14, 'dark', 14, 0, ('v', 4), r=3)
    m.box(-2, 10, 62, 42, 'yel', 36, 14, r=4); m.box(0, 13, 20, 36, 'dark', 38, 14, ('h', 4)); m.box(32, 12, 28, 18, 'yel', 54, 14, r=2); m.pb(52, 14, 6, 14, 'glass'); m.pb(35, 15, 13, 12, mix('yel', 'white', .3))
    m.bar(44, 40, 98, 40, 5, 'yel', 40, 66); m.bar(98, 40, 122, 40, 4, 'yel', 64, 20); m.bar(60, 40, 90, 40, 2, 'steel', 52, 68); m.box(116, 30, 16, 20, 'steeld', 16); [m.box(130, 31 + i * 5, 4, 3, 'stonel', 10) for i in range(4)]
@prop('vehicles', 'mini_digger', 84, 40, 'mini excavator', **V)
def _(m):
    for y in (0, 30): m.box(4, y, 42, 10, 'dark', 9, 0, ('v', 4), r=3)
    m.box(4, 7, 36, 26, 'orange', 22, 9, r=6); m.box(12, 9, 22, 20, 'orange', 44, 38, r=2); m.pb(15, 12, 16, 14, 'white'); m.bar(36, 24, 60, 24, 3, 'orange', 26, 42); m.bar(60, 24, 74, 24, 2.5, 'orange', 40, 14); m.box(70, 18, 11, 12, 'steeld', 11); m.box(48, 4, 4, 32, 'orange', 8)
@prop('vehicles', 'wheel_loader', 128, 54, 'wheel loader', **V)
def _(m):
    for x in (12, 66):
        for y in (0, 41): m.tube(x, y, 28, 13, 'black', 12, t=('v', 4), rise=15)
    m.box(0, 12, 44, 30, 'yel', 38, 12, r=3); m.box(2, 15, 14, 24, 'dark', 40, t=('h', 4)); m.box(38, 14, 24, 26, 'yel', 58, 30, r=2); m.pb(41, 17, 18, 20, 'white'); m.pb(57, 16, 4, 22, 'glass')
    m.box(62, 18, 20, 18, 'yel', 28, 12); m.bar(74, 16, 108, 16, 3, 'yel', 34, 16); m.bar(74, 38, 108, 38, 3, 'yel', 34, 16); m.box(106, 0, 20, 54, 'steeld', 24); m.box(110, 3, 15, 48, 'soil', 16, t=('noise', .2)); [m.box(125, 2 + i * 7.4, 4, 4, 'stonel', 8) for i in range(7)]
@prop('vehicles', 'road_roller', 100, 44, 'road roller', **V)
def _(m):
    m.tube(76, 3, 24, 38, 'steel', 8, d='y', rise=18); m.tube(2, 3, 24, 38, 'steel', 8, d='y', rise=18); m.box(14, 8, 70, 4, 'orange', 26); m.box(14, 32, 70, 4, 'orange', 26)
    m.box(20, 10, 58, 24, 'orange', 32, 10, r=2); m.box(24, 13, 14, 18, 'dark', 34, t=('h', 4)); m.box(40, 6, 28, 32, 'white', 58, 54, r=3); m.pb(43, 9, 22, 26, 'stonel')
@prop('vehicles', 'forklift', 74, 34, 'forklift truck', pad=12, kind='loose', mass=2400)
def _(m):
    for x in (4, 34):
        for y in (0, 27): m.box(x, y, 11, 7, 'black', 11)
    m.box(0, 4, 46, 26, 'yel', 24, 5, r=3); m.box(0, 6, 9, 22, 'dark', 26); m.box(12, 10, 12, 14, 'black', 28, r=2)
    for y in (6, 26): m.box(44, y, 4, 3, 'steeld', 48); m.box(48, y + 1, 26, 3, 'steel', 6, 2)
    m.box(44, 9, 3, 17, 'steeld', 47, 40); [m.box(x, 5, 2, 24, 'dark', 46, 43) for x in (10, 17, 24, 31, 38)]; [m.box(8, y, 34, 2, 'dark', 47, 43) for y in (5, 27)]
@prop('vehicles', 'combine_harvester', 176, 116, 'combine harvester', **V)
def _(m):
    for y in (22, 82): m.tube(84, y, 32, 14, 'black', 14, t=('v', 4), rise=18)
    for y in (30, 78): m.tube(8, y, 22, 10, 'black', 9, t=('v', 4), rise=11)
    m.box(4, 34, 116, 48, 'green', 58, 20, r=4); m.tray(40, 38, 46, 40, 'greend', 66, 'straw', 59, 3, 20, ('noise', .15)); m.box(6, 40, 26, 36, 'dark', 60, t=('v', 4)); m.box(112, 40, 28, 36, 'green', 62, 20, r=3); m.pb(131, 42, 7, 32, 'glass')
    m.box(140, 48, 12, 20, 'green', 26, 10); m.box(150, 0, 14, 116, 'yel', 20); m.tube(160, 2, 14, 112, 'red', 8, d='y', rise=9); [m.box(160, 4 + i * 12, 15, 2, 'yel', 20) for i in range(10)]; m.bar(40, 34, 96, 26, 4, 'greenl', 64)
@prop('vehicles', 'golf_cart', 52, 28, 'golf cart', pad=12, kind='loose', mass=420)
def _(m):
    for x in (4, 36):
        for y in (0, 23): m.box(x, y, 10, 5, 'black', 9)
    m.box(0, 2, 52, 24, 'white', 14, 4, r=5); m.box(2, 5, 10, 18, 'brown', 20); m.box(12, 2, 28, 24, 'cream', 38, 35, r=3); m.pb(15, 5, 22, 18, 'white'); m.dome(5, 10, 3, 'red', 20, 3); m.dome(5, 17, 3, 'bluel', 20, 3)
@prop('vehicles', 'quad_bike', 40, 26, 'quad bike', pad=8, kind='loose', mass=280)
def _(m):
    for x in (0, 28):
        for y in (0, 18): m.tube(x, y, 12, 8, 'black', 4, rise=8, t=('v', 3))
    m.box(4, 9, 32, 8, 'red', 16, 5, r=3); m.box(3, 5, 9, 16, 'red', 14, 10, r=2); m.box(28, 5, 9, 16, 'red', 14, 10, r=2); m.box(10, 10, 12, 6, 'black', 20, r=2); m.bar(26, 3, 26, 23, 1.2, 'dark', 22)
@prop('vehicles', 'scooter_red', 34, 16, 'motor scooter', pad=6, kind='loose', mass=95)
def _(m): m.box(0, 6, 9, 4, 'black', 8); m.box(26, 6, 8, 4, 'black', 8); m.box(2, 4, 15, 8, 'red', 14, 4, r=3); m.box(3, 5, 12, 6, 'brown', 17, r=2); m.box(16, 5, 8, 6, 'dark', 7); m.box(23, 3, 5, 10, 'red', 18, 4, r=2); m.bar(24, 1, 24, 15, 1, 'dark', 21); m.dome(27, 8, 2, 'white', 18, 2)
@prop('vehicles', 'motorbike_blue', 42, 18, 'motorcycle', pad=6, kind='loose', mass=190)
def _(m): m.tube(0, 6, 13, 6, 'black', 5, rise=7); m.tube(29, 6, 13, 6, 'black', 5, rise=7); m.box(8, 7, 24, 4, 'steel', 9); m.box(5, 6, 13, 6, 'brown', 16, r=2); m.box(17, 5, 11, 8, 'blued', 18, r=3); m.pb(20, 6, 6, 2, 'bluel'); m.bar(29, 1, 27, 9, 1, 'steel', 20); m.bar(29, 17, 27, 9, 1, 'steel', 20); m.dome(32, 9, 3, 'white', 15, 3); m.bar(6, 14, 20, 14, 1.4, 'steel', 6)
@prop('vehicles', 'car_wreck', 88, 38, 'burnt-out car', pad=10, kind='loose', mass=800)
def _(m):
    m.box(0, 1, 88, 36, 'rust', 16, 0, ('noise', .3), r=6); m.box(20, 4, 40, 30, 'rust', 24, 0, ('noise', .3), r=4); m.pb(26, 7, 28, 24, 'black'); m.box(38, 5, 4, 28, 'rust', 25, 22); m.box(62, 7, 22, 24, 'black', 15, t=('noise', .4)); m.box(66, 11, 12, 14, 'steeld', 18, t=('noise', .3)); m.pb(3, 6, 12, 26, 'brown')
@prop('vehicles', 'car_covered', 92, 42, 'car under a tarpaulin', pad=10, kind='loose', mass=1100)
def _(m): m.box(0, 0, 92, 42, 'bluel', 5, r=9); m.box(3, 3, 86, 36, 'bluel', 17, r=8); m.box(18, 6, 46, 30, 'bluel', 27, r=9); [m.pl(x, 3, x + 6, 39, c=mix('bluel', 'blued', .45)) for x in (12, 40, 70)]
@prop('vehicles', 'food_truck', 126, 46, 'food truck with open awning', **V)
def _(m):
    m.ramp(12, 40, 66, 20, 'red', 44, 36, 'y', b=34, t=('stripe', 8, 'white')); van(m, 126, 44, 'teal', 50); m.box(14, 9, 20, 24, 'steel', 56, t=('v', 4)); m.cyl(52, 14, 5, 'steeld', 58); m.box(64, 10, 22, 22, 'white', 52); m.pc(75, 21, 7, 'yel'); m.pc(75, 21, 3, 'red')
@prop('vehicles', 'camper_van', 128, 46, 'motorhome', **V)
def _(m):
    van(m, 128, 46, 'cream', 54); m.pb(4, 5, 98, 2, 'brown'); m.pb(4, 39, 98, 2, 'brown'); m.box(16, 14, 18, 18, 'glass', 58); m.box(46, 11, 28, 12, 'blued', 57, t=('grid', 5)); m.box(80, 14, 12, 14, 'white', 60, t=('v', 4)); m.box(-4, 9, 6, 28, 'dark', 20)
@prop('vehicles', 'horse_trailer', 100, 42, 'horse trailer', **V)
def _(m): m.box(22, -1, 34, 4, 'black', 11); m.box(22, 39, 34, 4, 'black', 11); m.poly([(76, 10), (99, 19), (99, 23), (76, 32)], 'steeld', 10); m.box(0, 2, 80, 38, 'white', 50, 8, r=6); m.pb(4, 19, 72, 4, 'greend'); m.box(18, 9, 12, 8, 'glass', 53); m.box(46, 9, 12, 8, 'glass', 53); m.pb(1, 8, 2, 26, 'greend')
@prop('vehicles', 'farm_trailer_hay', 124, 52, 'farm trailer with hay bales', **V)
def _(m):
    wheels(m, 124, 52, (20, 40)); m.bar(100, 26, 123, 26, 2, 'steeld', 10); m.tray(0, 1, 104, 50, 'red', 24, 'wood', 18, 3, 14, ('plank', 7))
    for i in range(4):
        for j in range(2): m.box(6 + i * 23, 5 + j * 21, 22, 20, 'straw', 40, 20, ('h', 4)); m.pb(12 + i * 23, 5 + j * 21, 1, 20, 'red'); m.pb(21 + i * 23, 5 + j * 21, 1, 20, 'red')
    for i in range(3): m.box(17 + i * 23, 15, 22, 20, mix('straw', 'white', .15), 58, 40, ('h', 4))
@prop('vehicles', 'plough', 60, 50, 'plough', pad=8, kind='loose', mass=700)
def _(m):
    m.bar(4, 6, 54, 44, 2.5, 'red', 18)
    for i in range(4): x, y = 10 + i * 13, 11 + i * 10; m.bar(x, y, x - 9, y + 5, 2, 'red', 16, 6); m.poly([(x - 14, y + 3), (x - 4, y + 1), (x - 6, y + 11)], 'steel', 6)
    m.box(50, 36, 10, 10, 'dark', 20)

# ================================================================ trees: crowns, drawn above everything
T = dict(kind='tree', pad=0, shadow=False)
G = ('leafd', 'leaf', 'leafl')
def tree(name, r, cols, text, **k):
    s = r * 2 + 2; pr = prop('trees', 'tree_' + name, s, s, text, **T)
    pr(lambda m: m.crown(r + 1, r + 1, r * .96, cols, 40, **k))
tree('oak_a', 50, G, 'large oak'); tree('oak_b', 56, ('#27562F', '#3B7238', '#5C9246'), 'very large old oak', seed=5)
tree('beech', 46, ('#35702F', '#4F8F3B', '#7DB450'), 'beech', seed=2, n=80); tree('linden_a', 42, ('#4B8636', '#66A446', '#97C864'), 'lime tree', seed=3)
tree('plane', 52, ('#54702E', '#758F3E', '#A6B75E'), 'plane tree', seed=4); tree('maple_a', 40, ('#336B2B', '#4C8A35', '#77AD48'), 'maple', seed=6)
tree('birch', 32, ('#5E8E3A', '#83B04E', '#B2D274'), 'birch', seed=7, n=60); tree('alder', 34, ('#2C5E3C', '#437C4A', '#669C5C'), 'alder', seed=8)
tree('young_a', 21, G, 'young tree', seed=9); tree('young_b', 17, ('#4B8636', '#66A446', '#97C864'), 'small young tree', seed=10); tree('street', 27, ('#31692F', '#4A8839', '#72A94C'), 'street tree', seed=11)
tree('chestnut', 46, ('#23512B', '#336B33', '#4C8842'), 'horse chestnut with white blossom', seed=12, dots='#F2EFDF'); tree('chestnut_red', 44, ('#23512B', '#336B33', '#4C8842'), 'horse chestnut with red blossom', seed=13, dots='#D8566A')
tree('cherry', 36, ('#C06C92', '#DE93B2', '#F4C6D6'), 'cherry tree in blossom', seed=14, dots='#FBE8EE'); tree('magnolia', 30, ('#B98AA6', '#D9B2C6', '#F3DCE6'), 'magnolia in blossom', seed=15); tree('almond', 28, ('#CFB7B4', '#E9D6D2', '#FBF1EE'), 'white blossoming fruit tree', seed=16)
tree('apple', 32, G, 'apple tree with fruit', seed=17, dots='#D2382F'); tree('orange', 30, ('#23582F', '#357538', '#549347'), 'orange tree with fruit', seed=18, dots='#F0912C'); tree('lemon', 29, ('#3A6E2E', '#558C3A', '#7DAE50'), 'lemon tree with fruit', seed=19, dots='#F2D83E'); tree('plum', 28, ('#4B2A44', '#6A3C5C', '#8C5878'), 'purple-leaved plum', seed=20)
tree('autumn_orange', 44, ('#9C4C1C', '#CC7027', '#EBA146'), 'orange autumn tree', seed=21); tree('autumn_yellow', 40, ('#A67E1C', '#D3A92D', '#F1D45E'), 'yellow autumn tree', seed=22); tree('autumn_red', 42, ('#74211E', '#A53229', '#D0593F'), 'red autumn tree', seed=23); tree('autumn_brown', 40, ('#5E4022', '#83592F', '#AC7D47'), 'brown autumn tree', seed=24); tree('autumn_mixed', 46, ('#5C7030', '#B98A2D', '#DDB24A'), 'tree turning yellow', seed=25)
tree('olive', 32, ('#5B6F58', '#7D9174', '#A8B898'), 'olive tree', seed=26); tree('willow', 44, ('#5F8038', '#86A64E', '#B4CC74'), 'willow', seed=27, n=130); tree('walnut', 48, ('#3E6B2C', '#588939', '#83AC50'), 'walnut', seed=28); tree('eucalyptus', 36, ('#587A6C', '#7A9C8A', '#A6C0AE'), 'eucalyptus', seed=29); tree('snowy', 42, ('#8FA3AE', '#D3DEE4', '#F6F9FA'), 'tree under snow', seed=30); tree('poplar', 19, ('#2F6630', '#48863B', '#70A84C'), 'poplar', seed=31, z=0) if 0 else tree('poplar', 19, ('#2F6630', '#48863B', '#70A84C'), 'poplar', seed=31)

def fir(name, r, cols, text, tiers=6, n=11, snow=None, seed=1):
    s = r * 2 + 2; c = r + 1
    @prop('trees', 'tree_' + name, s, s, text, **T)
    def _(m):
        R = random.Random(seed)
        for k in range(tiers):
            q = 1 - k / tiers; z = 20 + k * 11; off = R.random() * 6; cnt = max(6, n - k)
            for i in range(cnt):
                a = off + (i + R.uniform(-.2, .2)) * 6.283 / cnt; L = (r - 1) * q * R.uniform(.88, 1); w = 1.6 + L * .13
                x, y = c + L * math.cos(a), c + L * math.sin(a); m.bar(c, c, c + (x - c) * .82, c + (y - c) * .82, w, cols[1 if i % 2 else 0] if k < tiers - 2 else cols[2], z + 10, z - 2, b=z - 6); m.bar(c, c, x, y, w * .5, cols[1], z + 9, z - 3, b=z - 6)
                if snow: m.bar(c + (x - c) * .3, c + (y - c) * .3, c + (x - c) * .85, c + (y - c) * .85, w * .62, snow, z + 9, z + 1, b=z)
        m.dome(c, c, 2.5, snow or cols[2], 20 + tiers * 11, 4)
fir('spruce_a', 40, ('#1C4631', '#2A6040', '#458556'), 'large spruce'); fir('spruce_b', 31, ('#1F4B33', '#2F6844', '#4B8C5A'), 'spruce', 5, 10, seed=2); fir('spruce_small', 20, ('#1F4B33', '#2F6844', '#4B8C5A'), 'small spruce', 4, 9, seed=3)
fir('fir_blue_a', 34, ('#38596A', '#527A8A', '#86AAB6'), 'silver spruce', 5, 11, seed=4); fir('larch', 32, ('#577A2E', '#7A9E40', '#A8C466'), 'larch', 5, 13, seed=5); fir('larch_autumn', 32, ('#9C7420', '#C89A30', '#E8C45A'), 'larch in autumn', 5, 13, seed=6); fir('fir_snow_a', 36, ('#1E4634', '#2F6248', '#F1F5F7'), 'snowy spruce', 5, 11, '#EEF3F6', seed=7)
@prop('trees', 'tree_christmas', 70, 70, 'Christmas tree with lights', **T)
def _(m):
    R = random.Random(8); c = 35
    for k in range(6):
        q = 1 - k / 6
        for i in range(12 - k): a = k + i * 6.283 / (12 - k); L = 26 * q; m.bar(c, c, c + L * math.cos(a), c + L * math.sin(a), 2 + L * .13, ('#1C4631', '#2A6040')[i % 2], 30 + k * 11, 18 + k * 11, b=14 + k * 11)
    for i in range(34): q = i / 34; a = i * .82; r = 28 * (1 - q); m.dome(c + r * math.cos(a), c + r * math.sin(a), 2, ('red', 'yel', 'bluel', 'white')[i % 4], 26 + q * 66, 3, lum=.3)
    for i in range(5): a = i * 1.2566 - 1.57; m.poly([(c + 7 * math.cos(a), c + 7 * math.sin(a)), (c + 3 * math.cos(a + .63), c + 3 * math.sin(a + .63)), (c, c), (c + 3 * math.cos(a - .63), c + 3 * math.sin(a - .63))], 'gold', 104, 100)
def palm(name, r, n, cols, text, wide=5.5, nuts=None, seed=1, curl=.5):
    s = r * 2 + 2; c = r + 1
    @prop('trees', 'tree_' + name, s, s, text, **T)
    def _(m):
        R = random.Random(seed)
        for lay in (0, 1):
            for i in range(n):
                a = (i + lay * .5) * 6.283 / n + R.uniform(-.12, .12); LL = (r - 3) * (1 - lay * .3); cu = R.choice((-1, 1)) * curl; spine = []
                for k in range(11):
                    q = k / 10; t = a + cu * q * q; spine.append((c + LL * q * math.cos(t), c + LL * q * math.sin(t), t + cu * q * .8, wide * math.sin(math.pi * min(1, q * .82 + .16)) ** .7 if k < 10 else 0))
                z = 60 + lay * 12 + i % 2
                for sg in (-1, 1):   # one half of the leaf faces the light, the other does not
                    pts = [(x, y) for x, y, t, w in spine]; rim = []
                    for k, (x, y, t, w) in enumerate(spine): rim += [(x - sg * w * math.sin(t), y + sg * w * math.cos(t)), (x - sg * w * .45 * math.sin(t) + 2 * math.cos(t), y + sg * w * .45 * math.cos(t) + 2 * math.sin(t))] if 1 < k < 10 else [(x - sg * w * math.sin(t), y + sg * w * math.cos(t))]
                    lit = -sg * (-math.sin(a)) * .7 - sg * math.cos(a) * .7
                    m.poly(pts + rim[::-1], cols[1] if lit < 0 else cols[0], z, z - 10, bevel=False)
                for k in range(10): m.bar(*spine[k][:2], *spine[k + 1][:2], .8, cols[2], z + 1, b=z - 5)
        if nuts: [m.dome(c + 5 * math.cos(q * 2.1), c + 5 * math.sin(q * 2.1), 3, nuts, 74, 3) for q in range(3)]
        m.dome(c, c, 3, 'wood', 76, 3)
palm('palm_date', 42, 10, ('#4A7C38', '#5E9444', '#A3BE68'), 'date palm', 6); palm('palm_coconut', 46, 8, ('#3C7A36', '#55983F', '#9CC466'), 'coconut palm', 8, 'brown', 2, .7); palm('palm_small', 28, 8, ('#437C3A', '#5B9846', '#A0C46A'), 'small palm', 5, None, 3)
def bare(name, r, cols, text, seed, snow=False):
    s = r * 2 + 2; c = r + 1
    @prop('trees', 'tree_' + name, s, s, text, **T)
    def _(m):
        R = random.Random(seed); out = []
        def grow(x, y, a, L, w, z):
            if L < 3.5 or math.hypot(x - c, y - c) > r - 3: return
            x1, y1 = x + L * math.cos(a), y + L * math.sin(a); out.append((x, y, x1, y1, w, z))
            for q in (-1, 1): grow(x1, y1, a + q * R.uniform(.25, .6), L * R.uniform(.66, .82), max(.8, w * .68), z - 2)
        for i in range(7): grow(c, c, i * .9 + R.uniform(-.2, .2), r * .3, r * .075 + .6, 70)
        for x, y, x1, y1, w, z in out: m.bar(x, y, x1, y1, w, cols, z, b=z - 4)
        if snow: [m.bar(x - .7, y - .7, x1 - .7, y1 - .7, max(.7, w * .5), '#F1F5F7', z + 2, b=z) for x, y, x1, y1, w, z in out]
bare('bare_a', 44, '#7A5C44', 'bare winter tree', 1); bare('bare_b', 34, '#6E5A4C', 'small bare tree', 2); bare('bare_snow', 42, '#6A5444', 'bare tree with snow', 3, True); bare('dead', 36, '#A39A8C', 'dead grey tree', 5)
