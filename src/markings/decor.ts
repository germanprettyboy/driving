import { createRng } from '../core/rng.ts';
import { PIXELS_PER_METRE as M } from '../core/units.ts';
import type { Road } from '../map/types.ts';
import type { Point } from '../physics/polygon.ts';
import { edgeOf, type Layout } from './layout.ts';
import { LAYER, roadFrame, type Painter } from './paint.ts';

/** Manhole covers are 62.5 cm wide inside their frame. */
const COVER = 6.2;
const COVER_FRAME = 7.5;
/** Drain grates of 50 by 30 cm lie in the gutter. */
const DRAIN = { along: 5, across: 3, fromKerb: 3 } as const;

/** Repaired patches, cracks, manhole covers and drains. The same map always looks the same. */
export function paintDecor(road: Road, layout: Layout, painter: Painter): void {
  if (road.surface !== 'asphalt') return;
  const { patchEvery, crackEvery, coverEvery, drainEvery } = painter.spec.decor[road.spec.profile];
  const random = createRng(road.id * 7919 + 13);
  const { path, section } = road;
  const reach = section.half - 0.5 * M;
  const scatter = (every: number, place: (s: number, offset: number) => void): void => {
    if (every === 0) return;
    for (let s = random() * every * M; s < path.length - 2 * M; s += (0.5 + random()) * every * M) {
      const offset = (random() * 2 - 1) * reach;
      if (Math.abs(offset) > section.medianHalf + M / 2) place(s, offset);
    }
  };

  scatter(patchEvery, (s, offset) => {
    const width = (0.8 + random() * 1.4) * M;
    const inner = Math.max(offset - width / 2, -section.half);
    painter.band(road, s, s + (1.5 + random() * 4) * M, inner, Math.min(inner + width, section.half), 'patch', LAYER.damage, 0.04);
  });

  scatter(crackEvery, (s, offset) => {
    const line: Point[] = [];
    let [along, across] = [s, offset];
    const lengthwise = random() < 0.5;
    for (let i = 0; i < 5 + random() * 10; i++) {
      if (Math.abs(across) > reach) break;
      line.push(path.beside(along, across));
      along += (lengthwise ? 6 + random() * 8 : random() * 9 - 4.5);
      across += (lengthwise ? random() * 9 - 4.5 : 6 + random() * 8);
    }
    painter.stroke(line, 1.2, 'crack', LAYER.damage);
  });

  // Manholes lie in the middle of a lane.
  scatter(coverEvery, (s, offset) => {
    if (section.lanes.length === 0) return;
    const lane = section.lanes.reduce((a, b) => (Math.abs(b.offset - offset) < Math.abs(a.offset - offset) ? b : a));
    const frame = roadFrame(road, s, lane.offset + (random() - 0.5) * 0.6 * M, 1);
    const disc = (radius: number): Point[] => Array.from({ length: 20 }, (_, i) => {
      const angle = (i / 20) * Math.PI * 2;
      return frame(Math.cos(angle) * radius, Math.sin(angle) * radius);
    });
    painter.add(disc(COVER_FRAME), 'rail', LAYER.cover);
    painter.add(disc(COVER), 'cover', LAYER.cover);
    for (const at of [-3, 0, 3]) painter.add([frame(-4, at - 0.6), frame(4, at - 0.6), frame(4, at + 0.6), frame(-4, at + 0.6)], 'rail', LAYER.cover);
  });

  if (drainEvery === 0 || road.pavement === 0) return;
  for (const side of [1, -1] as const) {
    for (const { from, to } of layout.stretches(road, edgeOf(side))) {
      const count = Math.floor((to - from) / (drainEvery * M));
      for (let i = 0; i < count; i++) {
        const frame = roadFrame(road, from + ((i + 0.5) * (to - from)) / count, side * (section.half - DRAIN.fromKerb), 1);
        const box = (r0: number, f0: number, r1: number, f1: number): Point[] => [frame(r0, f0), frame(r1, f0), frame(r1, f1), frame(r0, f1)];
        painter.add(box(-DRAIN.across, -DRAIN.along, DRAIN.across, DRAIN.along), 'cover', LAYER.cover);
        for (const at of [-3.5, -1.5, 0.5, 2.5]) painter.add(box(-DRAIN.across + 1, at, DRAIN.across - 1, at + 1), 'rail', LAYER.cover);
      }
    }
  }
}
