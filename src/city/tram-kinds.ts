import { PIXELS_PER_METRE as M } from '../core/units.ts';

/** The trams of a city in data/trams.json: metres, tonnes, km/h. */
export interface TramSheet {
  gauge: number;
  width: number;
  /** Trams with one cab need loops at the ends of their lines, those with two just go back. */
  cabs: number;
  top: number;
  livery: string;
  kinds: Record<string, { mass: number; livery?: string; parts: { length: number; gear: boolean; doors: number; pantograph?: boolean; coupler?: number }[] }>;
}

export interface TramPart {
  /** In px. `behind` is how far its middle lies behind the nose of the tram. */
  length: number;
  behind: number;
  /** In kg. */
  mass: number;
  /** Whether it stands on wheels of its own or hangs between its neighbours. */
  gear: boolean;
  /** Doors on each side that has some. */
  doors: number;
  pantograph: boolean;
  /** Whether a coupling and not a passage leads to the part behind it. */
  coupled: boolean;
}

export interface TramKind {
  id: string;
  livery: string;
  /** In px. */
  length: number;
  width: number;
  cabs: number;
  /** m/s. */
  top: number;
  parts: readonly TramPart[];
}

export function parseTrams({ width, cabs, top, livery, kinds }: TramSheet): ReadonlyMap<string, TramKind> {
  return new Map(Object.entries(kinds).map(([id, { mass, livery: own, parts }]) => {
    const whole = parts.reduce((sum, { length }) => sum + length, 0);
    let behind = 0;
    const list = parts.map(({ length, gear, doors, pantograph = false, coupler = 0 }): TramPart => {
      const part = { length: Math.round(length * M), behind: Math.round((behind + length / 2) * M), mass: (mass * 1000 * length) / whole, gear, doors, pantograph, coupled: coupler > 0 };
      behind += length + coupler;
      return part;
    });
    return [id, { id, livery: own ?? livery, length: Math.round(behind * M), width: Math.round(width * M), cabs, top: top / 3.6, parts: list }];
  }));
}
