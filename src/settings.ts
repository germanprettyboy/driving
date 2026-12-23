import type { Spawn } from './map/types.ts';

/** What the player has chosen and finds again next time. */
export interface Settings {
  /** The driver cannot be hurt. */
  god: boolean;
  /** Every new start is somewhere else. */
  random: boolean;
  /** A start picked on the map, for the map with this name. */
  start: { map: string; place: Omit<Spawn, 'vehicle'> } | null;
}

const KEY = 'driving-settings';

/** Browsers may refuse to remember anything, then every visit begins afresh. */
export function loadSettings(): Settings {
  const settings: Settings = { god: false, random: false, start: null };
  try {
    const { god, random, start } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    settings.god = god === true;
    settings.random = random === true;
    if (typeof start?.map === 'string' && [start.place?.x, start.place?.y, start.place?.angle].every(Number.isFinite)) settings.start = start;
  } catch {
    // As if nothing had been remembered.
  }
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Not remembered, nothing else is lost.
  }
}
