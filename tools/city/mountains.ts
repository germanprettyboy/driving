import type { Point } from '../../src/physics/polygon.ts';
import type { Pair } from './net.ts';

const shape = (pairs: readonly Pair[]): Point[] => pairs.map(([x, y]) => ({ x, y }));

/** Outlines of the massifs along the southern edge. The Autobahn leads through two of them, the pass road through a third. */
const OUTLINES: readonly (readonly Pair[])[] = [
  [[4180, 3290], [4330, 3205], [4560, 3172], [4800, 3182], [5000, 3232], [5125, 3330], [5150, 3440], [5090, 3580], [4960, 3700], [4800, 3752], [4620, 3745], [4480, 3700], [4330, 3650], [4205, 3560], [4150, 3430]],
  [[5330, 3330], [5480, 3252], [5680, 3262], [5830, 3335], [5870, 3450], [5800, 3600], [5680, 3690], [5520, 3700], [5390, 3620], [5312, 3480]],
  [[3300, 4299], [3380, 4100], [3520, 4025], [3680, 4030], [3780, 4110], [3900, 4170], [4080, 4155], [4220, 4080], [4400, 4070], [4540, 4150], [4700, 4230], [4760, 4299]],
  [[3760, 3725], [3835, 3890], [3830, 3965], [3690, 3955], [3688, 3850]],
  [[5560, 4299], [5670, 4205], [5820, 4165], [6000, 4210], [6150, 4140], [6300, 4120], [6500, 4130], [6700, 4050], [6900, 4000], [7060, 3900], [7199, 3850], [7199, 4299]],
  [[5900, 3630], [6100, 3605], [6200, 3685], [6120, 3800], [6020, 3930], [5960, 3915], [5880, 3790], [5862, 3695]],
  [[4560, 4030], [4620, 3950], [4690, 3850], [4800, 3800], [4890, 3850], [4880, 3950], [4800, 4060], [4720, 4125], [4620, 4100]],
];
export const MOUNTAINS: readonly Point[][] = OUTLINES.map(shape);

/** Where snow lies all year. */
export const SNOWFIELD: readonly Point[] = shape([
  [4920, 3800], [5080, 3760], [5290, 3770], [5480, 3730], [5700, 3740], [5830, 3850], [5850, 3990], [5720, 4120], [5640, 4180], [5540, 4299], [4830, 4299], [4790, 4180], [4850, 4040], [4910, 3930],
]);

/** Loose stones round the foot of a mountain. */
export function scree(outline: readonly Point[]): Point[] {
  const [cx, cy] = [outline.reduce((sum, p) => sum + p.x, 0) / outline.length, outline.reduce((sum, p) => sum + p.y, 0) / outline.length];
  return outline.map(({ x, y }, i) => {
    const away = Math.hypot(x - cx, y - cy);
    const more = 7 + ((i * 37) % 11);
    return { x: Math.min(Math.max(x + ((x - cx) / away) * more, 0), 7200), y: Math.min(Math.max(y + ((y - cy) / away) * more, 0), 4300) };
  });
}
