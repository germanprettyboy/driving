/** Half the thickness of the stem of a tree in px, from its height in m. */
export function stemOf(height: number): number {
  return Math.min(4 + height * 0.3, 11);
}
