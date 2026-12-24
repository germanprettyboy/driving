/** What a thing looks like when it gives light. */
export interface Lamp {
  /** 0xRRGGBB. */
  colour: number;
  /** How far its light reaches in px. */
  reach: number;
  /** 1 is a street lamp. */
  power: number;
  /** Trembles like a flame. */
  fire?: boolean;
}

const WARM = 0xffc888;
const WHITE = 0xe6efff;

/** Things that shine at night, by the beginning of their name; the first that fits counts. */
const LAMPS: readonly (readonly [names: string, lamp: Lamp])[] = [
  ['lamp', { colour: 0xffc27a, reach: 250, power: 1 }],
  ['campfire|drum_fire', { colour: 0xff8a34, reach: 210, power: 1.05, fire: true }],
  ['light_tower', { colour: WHITE, reach: 420, power: 1.5 }],
  ['lighthouse', { colour: 0xfff2c8, reach: 460, power: 1.5 }],
  ['xmas_stall', { colour: 0xffb14e, reach: 190, power: 0.95 }],
  ['flea_lamps', { colour: 0xffb860, reach: 130, power: 0.9 }],
  ['carousel_blue|carousel_teal', { colour: 0x7fc4ff, reach: 260, power: 1 }],
  ['carousel_pink|carousel_purple', { colour: 0xff8fe0, reach: 260, power: 1 }],
  ['carousel', { colour: 0xffca6a, reach: 260, power: 1 }],
  ['ferris_wheel', { colour: 0xff9ad0, reach: 330, power: 0.9 }],
  ['stage_small|stage_large', { colour: 0xc08aff, reach: 300, power: 1 }],
  ['circus_tent|tent_party', { colour: 0xffb45e, reach: 250, power: 0.6 }],
  ['kiosk|flower_kiosk|gate_booth', { colour: 0xffdba2, reach: 150, power: 0.85 }],
  ['bus_shelter|platform_shelter', { colour: 0xdfe9ff, reach: 150, power: 0.8 }],
  ['petrol_pump', { colour: 0xf2f5ff, reach: 230, power: 0.95 }],
  ['phone_booth|photo_booth', { colour: 0xe8f2ff, reach: 90, power: 0.75 }],
  ['vending', { colour: 0xbfe3ff, reach: 90, power: 0.8 }],
  ['ticket_machine|info_pillar', { colour: 0xa8d4ff, reach: 70, power: 0.65 }],
  ['advert_column|advert_board', { colour: 0xf4f1e6, reach: 90, power: 0.6 }],
  ['deck_light', { colour: WARM, reach: 120, power: 0.55 }],
  ['runway_lights', { colour: 0x7fb4ff, reach: 90, power: 0.8 }],
];

/** Things on roofs that glow from inside. */
const SKYLIGHTS = /^(skylight|greenhouse)/;
export const SKYLIGHT: Lamp = { colour: WARM, reach: 34, power: 0.9 };

export function lampOf(kind: string): Lamp | null {
  return LAMPS.find(([names]) => names.split('|').some((name) => kind.startsWith(name)))?.[1] ?? null;
}

export const isSkylight = (kind: string): boolean => SKYLIGHTS.test(kind);
