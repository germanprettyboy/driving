/** Colours of a pitched roof from bright to dark. The slope that faces up uses the brightest, the one that faces right the darkest. */
export interface Covering {
  title: string;
  kind: 'tiles' | 'slates' | 'seams';
  ramp: readonly [string, string, string, string, string, string, string];
}

/** Colours of a flat roof. */
export interface Deck {
  title: string;
  field: string;
  /** Top of the raised edge. */
  parapet: string;
  light: string;
  shade: string;
  outline: string;
}

/** Taken from the approved roofs, so that old and new ones fit together. */
export const COVERINGS = {
  RED_TILES: { title: 'red clay tiles', kind: 'tiles', ramp: ['#d96f59', '#c75948', '#b95043', '#a64338', '#923228', '#872c23', '#6b211b'] },
  ORANGE_TILES: { title: 'orange clay tiles', kind: 'tiles', ramp: ['#eb8c52', '#d87744', '#cd6c3b', '#c26234', '#b05730', '#9b431f', '#7a3316'] },
  BROWN_TILES: { title: 'brown clay tiles', kind: 'tiles', ramp: ['#c38159', '#b97752', '#a96b4b', '#98593a', '#844a2e', '#774128', '#5a3020'] },
  SLATE: { title: 'blue-grey slate', kind: 'slates', ramp: ['#7f90a1', '#6a7a8a', '#596877', '#4e5e6b', '#424f5a', '#3a4652', '#2a343e'] },
  COPPER: { title: 'green copper sheet', kind: 'seams', ramp: ['#9ac4a8', '#7aa88b', '#6f9c81', '#5f8a73', '#4f7561', '#446655', '#2f493c'] },
  ZINC: { title: 'grey zinc sheet', kind: 'seams', ramp: ['#b9c3c9', '#a3aeb5', '#939ea6', '#828d95', '#6d777f', '#5b646b', '#3c4349'] },
  BLUE_SHEET: { title: 'blue metal sheet', kind: 'seams', ramp: ['#8fabc0', '#71899e', '#637b90', '#546c80', '#475c6d', '#3a4c5d', '#2b3946'] },
} as const satisfies Record<string, Covering>;

export const DECKS = {
  CONCRETE: { title: 'warm grey concrete', field: '#bebaaf', parapet: '#cecbc0', light: '#e3e2d8', shade: '#98958c', outline: '#42474a' },
  WHITE: { title: 'white membrane', field: '#e6e6e4', parapet: '#f8f8f5', light: '#ffffff', shade: '#b2b6b9', outline: '#5b5f62' },
  GRAVEL: { title: 'light grey gravel', field: '#c9c8c0', parapet: '#dcdcd6', light: '#eeeeea', shade: '#a0a19c', outline: '#575b5e' },
  DARK: { title: 'dark bitumen', field: '#727a80', parapet: '#9aa1a6', light: '#b4babe', shade: '#596167', outline: '#343a3f' },
  BLUE_EDGE: { title: 'light grey roof with a blue edge', field: '#c9ccce', parapet: '#3f6ea5', light: '#6b96c8', shade: '#9fa5a9', outline: '#27415f' },
  RED_EDGE: { title: 'light grey roof with a red edge', field: '#c9c8c4', parapet: '#b2423a', light: '#d96f59', shade: '#a09f9a', outline: '#5e1f1a' },
  BLUE: { title: 'blue membrane', field: '#546c80', parapet: '#71899e', light: '#8fabc0', shade: '#43586a', outline: '#2b3946' },
} as const satisfies Record<string, Deck>;

export type CoveringName = keyof typeof COVERINGS;
export type DeckName = keyof typeof DECKS;

/** Colours of everything that stands on a roof. */
export const PAINT = {
  outline: '#343a3f',
  brickOutline: '#5a3f31', brick: '#c4a68c', brickLight: '#dcc3ab', hole: '#3b2a22',
  metalLight: '#e3e6e8', metal: '#b2b6b9', metalDark: '#808589',
  glassLight: '#a0d2d4', glass: '#77aeb8', glassDark: '#4f737d',
  wood: '#c38f5e', woodDark: '#9e6a40',
  paving: '#d5cebf', pavingLine: '#b9b09e',
  lawn: '#6d9a4b', lawnLight: '#83b05c',
  leafDark: '#33552b', leaf: '#4b7a3b', leafLight: '#6f9f52',
  asphalt: '#5b6066', white: '#f4f4f0', yellow: '#f0cf62', red: '#c8392f',
} as const;
