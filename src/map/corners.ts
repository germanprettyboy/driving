import { clamp, smoothstep } from '../core/math.ts';
import type { Point } from '../physics/polygon.ts';
import { openingAt } from './flare.ts';
import { HOUSE_STRIP, KERB_STRIP } from './ground.ts';
import type { Arm, Corner, Junction, Road } from './types.ts';

/** Arms that meet at a flatter or sharper angle than this get no rounded corner, in radians. */
const FLATTEST = 2.9;
const SHARPEST = 0.35;
/** Sharp corners get a smaller radius, so that the curve starts at most this many radii from the corner. */
const LONGEST_TANGENT = 1.6;
const ARC_PIECES = 14;
/** Where a road goes on with another width, its kerb moves over this many times the difference. */
const JOINT_SLOPE = 5;
const JOINT_LENGTH = { min: 60, max: 400 } as const;
const JOINT_PIECES = 12;
/** Joint pieces cover the gutter of the narrow road, which would otherwise run on through the asphalt. */
const JOINT_OVERLAP = 8;
/** Corner pieces reach this far under the roads beside them, so that no gap shows. */
const OVERLAP = 2;

interface Side {
  arm: Arm;
  road: Road;
  /** Point on the centre line just outside the junction, and the direction away from it. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  s: number;
  half: number;
}

function sideOf(arm: Arm, road: Road): Side {
  const s = road.path.limit(arm.s + arm.direction * (arm.clear + 10));
  const { x, y, dx, dy } = road.path.at(s);
  return { arm, road, x, y, s, dx: dx * arm.direction, dy: dy * arm.direction, half: road.section.half + openingAt(road, s) };
}

/** Where the right edge of `a` and the left edge of `b` meet, both seen from the junction and `extra` further out. */
function meet(a: Side, b: Side, extraA: number, extraB: number): Point | null {
  const [ax, ay] = [a.x - a.dy * (a.half + extraA), a.y + a.dx * (a.half + extraA)];
  const [bx, by] = [b.x + b.dy * (b.half + extraB), b.y - b.dx * (b.half + extraB)];
  const cross = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(cross) < 1e-6) return null;
  const t = ((bx - ax) * b.dy - (by - ay) * b.dx) / cross;
  return { x: ax + a.dx * t, y: ay + a.dy * t };
}

/** Outline between two edges and an arc that touches both. `radius` belongs to the pavement side. */
function wedge(apex: Point, a: Side, b: Side, theta: number, radius: number): { centre: Point; outline: Point[]; tangent: number } {
  const tangent = radius / Math.tan(theta / 2);
  const reach = radius / Math.sin(theta / 2);
  const size = Math.hypot(a.dx + b.dx, a.dy + b.dy);
  const [mx, my] = [(a.dx + b.dx) / size, (a.dy + b.dy) / size];
  const centre = { x: apex.x + mx * reach, y: apex.y + my * reach };
  const from = Math.atan2(apex.y + a.dy * tangent - centre.y, apex.x + a.dx * tangent - centre.x);
  // The arc bulges towards the apex and turns by what the edges do not.
  const sweep = theta - Math.PI;
  const outline: Point[] = [
    { x: apex.x + b.dx * tangent - b.dy * OVERLAP, y: apex.y + b.dy * tangent + b.dx * OVERLAP },
    { x: apex.x - mx * OVERLAP * 1.5, y: apex.y - my * OVERLAP * 1.5 },
    { x: apex.x + a.dx * tangent + a.dy * OVERLAP, y: apex.y + a.dy * tangent - a.dx * OVERLAP },
  ];
  for (let i = 0; i <= ARC_PIECES; i++) {
    const angle = from + (sweep * i) / ARC_PIECES;
    outline.push({ x: centre.x + Math.cos(angle) * radius, y: centre.y + Math.sin(angle) * radius });
  }
  return { centre, outline, tangent };
}

/** Joins the edges of two roads that go straight on into each other but differ in width. */
function widthChange(a: Side, b: Side): Corner | null {
  const back = ({ half, road }: Side): number => half + road.pavement + road.section.bay;
  const isNarrower = a.half === b.half ? back(a) < back(b) : a.half < b.half;
  const [narrow, wide] = isNarrower ? [a, b] : [b, a];
  const kerbed = narrow.road.pavement > 0 && wide.road.pavement > 0;
  const difference = Math.max(wide.half - narrow.half, kerbed ? back(wide) - back(narrow) : 0);
  if (difference < 1) return null;
  const { path } = narrow.road;
  const { s, direction } = narrow.arm;
  const length = Math.min(clamp(difference * JOINT_SLOPE, JOINT_LENGTH.min, JOINT_LENGTH.max), path.length / 2);
  // Seen from the junction, the first side has the gap on its right.
  const side = ((narrow === a ? 1 : -1) * direction) as 1 | -1;
  const line = (from: number, to: number): Point[] => Array.from({ length: JOINT_PIECES + 1 }, (_, i) => {
    const share = i / JOINT_PIECES;
    return path.beside(s + direction * length * share, side * (from + (to - from) * smoothstep(0, 1, share)));
  });
  const along = (inset: number): Point[] => line(wide.half - inset, narrow.half - inset);
  const inner = line(narrow.half - JOINT_OVERLAP, narrow.half - JOINT_OVERLAP).reverse();
  return {
    owner: narrow.arm.road, surface: narrow.road.surface,
    kerbed,
    shape: (inset) => [...inner, ...along(inset)],
    curve: along,
    roads: [a.arm.road, b.arm.road],
    pavement: kerbed ? [...inner, ...line(back(wide), back(narrow))] : null,
    joint: {
      slabs: kerbed ? [...along(-KERB_STRIP), ...line(back(wide) - HOUSE_STRIP, back(narrow) - HOUSE_STRIP).reverse()] : [],
      road: narrow.arm.road, side,
      from: Math.min(s, s + direction * length), to: Math.max(s, s + direction * length),
    },
  };
}

/** Rounds the kerbs between neighbouring arms, and tells the arms how far the curves reach. */
export function roundJunction(junction: Junction, roads: ReadonlyMap<number, Road>): Corner[] {
  const sides = junction.arms.map((arm) => sideOf(arm, roads.get(arm.road) as Road))
    .sort((a, b) => Math.atan2(a.dy, a.dx) - Math.atan2(b.dy, b.dx));
  const corners: Corner[] = [];
  sides.forEach((a, i) => {
    const b = sides[(i + 1) % sides.length];
    if (a === b) return;
    const theta = (Math.atan2(b.dy, b.dx) - Math.atan2(a.dy, a.dx) + Math.PI * 4) % (Math.PI * 2);
    if (theta > FLATTEST) {
      const joint = theta < Math.PI * 2 - FLATTEST ? widthChange(a, b) : null;
      if (joint) corners.push(joint);
      return;
    }
    if (theta < SHARPEST) return;
    const wanted = Math.min(a.road.spec.kerbRadius, b.road.spec.kerbRadius);
    const radius = Math.min(wanted, wanted * LONGEST_TANGENT * Math.tan(theta / 2));
    const apex = meet(a, b, 0, 0);
    if (!apex || radius < 20) return;
    const { centre, tangent } = wedge(apex, a, b, theta, radius);
    const shape = (inset: number): Point[] => {
      const share = (radius + inset) / radius;
      const moved = { x: centre.x + (apex.x - centre.x) * share, y: centre.y + (apex.y - centre.y) * share };
      return wedge(moved, a, b, theta, radius + inset).outline;
    };
    const curve = (inset: number): Point[] => shape(inset).slice(3);
    // Beside a country road the pavement of the street runs out along the curve.
    const kerbed = (a.road.pavement > 0 || b.road.pavement > 0) && a.road.spec.rank > 0 && b.road.spec.rank > 0;
    const [paveA, paveB] = [a, b].map(({ road }) => road.pavement + road.section.bay);
    const outer = kerbed ? meet(a, b, paveA, paveB) : null;
    const outerRadius = radius - Math.max(paveA, paveB);
    const { road: owner } = a.road.spec.rank <= b.road.spec.rank ? a : b;
    corners.push({
      owner: owner.id, surface: owner.surface,
      kerbed, shape, curve,
      roads: [a.arm.road, b.arm.road],
      pavement: outer && outerRadius >= 20 ? wedge(outer, a, b, theta, outerRadius).outline : null,
    });
    // The centre of the arc lies beside each arm, `tangent` beyond the corner.
    for (const [side, sign] of [[a, 1], [b, -1]] as const) {
      const along = (apex.x - side.x) * side.dx + (apex.y - side.y) * side.dy + tangent;
      side.arm.corners.push({ side: (side.arm.direction * sign) as 1 | -1, s: side.s + side.arm.direction * along, radius });
    }
  });
  return corners;
}

/** Distance of the kerb from the line of the road, curves at the junction included. */
export function kerbAt(road: Road, arm: Arm, s: number, side: 1 | -1): number {
  const edge = road.section.half + openingAt(road, s);
  const corner = arm.corners.find((c) => c.side === side);
  if (!corner) return edge;
  const inside = Math.min((corner.s - s) * arm.direction, corner.radius);
  return inside <= 0 ? edge : edge + corner.radius - Math.sqrt(corner.radius ** 2 - inside ** 2);
}
