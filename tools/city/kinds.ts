import { CATALOG } from '../project.ts';
import type { Site } from './site.ts';

const ALL = Object.keys(CATALOG.props);

const known = new Map<string, string[]>();

/** All props whose names begin with one of these words, in any variant. `-word` leaves some out again, `=word` means just this one. */
export function kinds(words: string): string[] {
  const before = known.get(words);
  if (before) return before;
  const list = words.split(' ');
  const matching = (word: string): string[] => {
    const found = ALL.filter((kind) => kind === word || kind.startsWith(`${word}_`));
    if (found.length === 0) throw new Error(`No prop is called ${word}`);
    return found;
  };
  const without = new Set(list.filter((word) => word.startsWith('-')).flatMap((word) => matching(word.slice(1))));
  const found = new Set(list.flatMap((word) => (word.startsWith('=') ? [word.slice(1)] : word.startsWith('-') ? [] : matching(word))));
  const result = [...found].filter((kind) => !without.has(kind));
  known.set(words, result);
  return result;
}

/** One of the props that were used least so far, so that every one gets its turn. */
export function pick(site: Site, from: readonly string[]): string {
  let least = Infinity;
  let best: string[] = [];
  for (const kind of from) {
    const count = site.used.get(kind) ?? 0;
    if (count < least) [least, best] = [count, []];
    if (count === least) best.push(kind);
  }
  return best[Math.floor(site.random() * best.length)];
}

const TREES = ALL.filter((kind) => kind === 'tree' || kind.startsWith('tree_'));
const has = (words: string) => (kind: string): boolean => words.split(' ').some((word) => kind.includes(word));
const without = (list: readonly string[], ...taken: (readonly string[])[]): string[] => list.filter((kind) => !taken.some((other) => other.includes(kind)));

const ODD = TREES.filter(has('fallen'));
export const SNOWY = without(TREES.filter(has('snow')), ODD);
export const AUTUMN = without(TREES.filter(has('autumn')), SNOWY, ODD);
export const PALMS = TREES.filter(has('palm'));
export const BARE = TREES.filter(has('bare dead'));
export const CONIFERS = without(TREES.filter(has('pine cedar douglas juniper thuja yew spruce fir_ larch christmas')), SNOWY, AUTUMN);
export const FRUIT = without(TREES.filter(has('apple plum pear cherry peach orange lemon olive almond fig mulberry walnut')), SNOWY, AUTUMN);
export const BLOSSOM = without(TREES.filter(has('magnolia jacaranda hawthorn laburnum crape flame tulip')), SNOWY, AUTUMN, FRUIT);
export const BROAD = without(TREES, ODD, SNOWY, AUTUMN, PALMS, BARE, CONIFERS, FRUIT, BLOSSOM);
