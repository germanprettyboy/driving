import type { Spawn } from './map/types.ts';
import { LOOKS, type Look } from './render/looks.ts';
import { TIMES, WEATHERS, type TimeChoice, type Weather } from './sim/daylight.ts';

/** What the player has chosen and finds again next time. */
export interface Settings {
  /** Neither the driver nor the car can be hurt. */
  god: boolean;
  /** Every new start is somewhere else. */
  random: boolean;
  /** The real city that opens next time, see `CITIES`. */
  city: string | null;
  /** A start picked on the map, for the map with this name. */
  start: { map: string; place: Omit<Spawn, 'vehicle'> } | null;
  time: TimeChoice;
  weather: Weather;
  look: Look;
  minimap: boolean;
  /** The same for a small screen that is played with fingers, where the map lies over a good part of the street. */
  smallMinimap: boolean;
  /** Controls for fingers: a stick that points to where the car goes, or a steering wheel with pedals, and which thumb has it. */
  steering: 'stick' | 'wheel';
  thumb: 'right' | 'left';
}

const KEY = 'driving-settings';

/** Browsers may refuse to remember anything, then every visit begins afresh. */
export function loadSettings(): Settings {
  const settings: Settings = { god: false, random: false, city: null, start: null, time: 'passing', weather: 'changing', look: 'natural', minimap: true, smallMinimap: false, steering: 'stick', thumb: 'right' };
  try {
    const { god, random, city, start, time, weather, look, minimap, smallMinimap, steering, thumb } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    settings.god = god === true;
    settings.random = random === true;
    if (typeof city === 'string') settings.city = city;
    if (typeof start?.map === 'string' && [start.place?.x, start.place?.y, start.place?.angle].every(Number.isFinite)) settings.start = start;
    if (time && Object.hasOwn(TIMES, time)) settings.time = time;
    if (weather && WEATHERS.includes(weather)) settings.weather = weather;
    if (look && Object.hasOwn(LOOKS, look)) settings.look = look;
    settings.minimap = minimap !== false;
    settings.smallMinimap = smallMinimap === true;
    if (steering === 'wheel') settings.steering = steering;
    if (thumb === 'left') settings.thumb = thumb;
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
