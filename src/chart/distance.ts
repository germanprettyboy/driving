/** "350 m", "1.2 km", "14 km". */
export function distance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${metres < 9950 && metres % 1000 !== 0 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000)} km`;
}
