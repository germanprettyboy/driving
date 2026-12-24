/** Ways to see the world. The number is what the shader calls it. `plain` leaves out everything that moves by itself. */
export const LOOKS = { natural: 0, cinema: 1, neon: 2, noir: 3, comic: 4, tube: 5, plain: 6 } as const;
export type Look = keyof typeof LOOKS;

export const LOOK_NAMES: Readonly<Record<Look, string>> = {
  natural: 'natural', cinema: 'cinema', neon: 'neon', noir: 'film noir', comic: 'comic', tube: 'old tube', plain: 'plain',
};
