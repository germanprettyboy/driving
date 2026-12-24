import { clamp, lerp, smoothstep } from '../core/math.ts';
import type { Air, WeatherLog } from './weather-log.ts';

type Tone = readonly [red: number, green: number, blue: number];

/** Light and weather at one moment. Colours are factors, 1 for the full light of noon. */
export interface Sky {
  /** Light on the ground, and on roofs, which no lamp reaches. */
  ground: Tone;
  roofs: Tone;
  /** How dark the shadows are. */
  shade: number;
  /** 0 by day, 1 when every lamp burns. */
  dark: number;
  /** Mist, 0 to 1. */
  mist: number;
  /** Sunshine that clouds can take away, 0 to 1. */
  sun: number;
  /** Falling rain, and how wet the streets are; both 0 to 1. */
  rain: number;
  wet: number;
  /** Falling snow, and the snow that lies; both 0 to 1. */
  snow: number;
  cover: number;
  /** Share of the sky behind clouds; with a half of it, sun and shade pass by in turn. */
  cloud: number;
  /** How much the trees sway, 1 in the usual breeze. */
  wind: number;
  /** Share of the windows with light behind them. */
  windows: number;
}

/** Seconds of play that one hour of the day takes. */
export const HOUR = 60;
/** What the player can choose; `passing` lets the clock run. */
export const TIMES = { passing: null, morning: 6.9, noon: 13, evening: 19.9, night: 23.2 } as const;
export type TimeChoice = keyof typeof TIMES;
/** `measured` is what the weather service wrote down on the same day of the last year, sunrise and sunset included. */
export const WEATHERS = ['changing', 'dry', 'rain', 'snow', 'measured'] as const;
export type Weather = (typeof WEATHERS)[number];

/** Hour, ground, roofs, shade. A long day in early summer. */
const HOURS: readonly (readonly [hour: number, ground: Tone, roofs: Tone, shade: number])[] = [
  [0, [0.15, 0.19, 0.36], [0.13, 0.17, 0.33], 0.16],
  [4.4, [0.16, 0.2, 0.37], [0.14, 0.18, 0.34], 0.16],
  [5.4, [0.42, 0.42, 0.58], [0.44, 0.43, 0.58], 0.16],
  [6.4, [0.86, 0.75, 0.72], [0.96, 0.82, 0.74], 0.3],
  [8.2, [1, 0.97, 0.92], [1, 0.98, 0.93], 0.34],
  [10, [1, 1, 1], [1, 1, 1], 0.34],
  [17, [1, 1, 1], [1, 1, 1], 0.34],
  [19, [1, 0.91, 0.77], [1, 0.94, 0.8], 0.37],
  [20.1, [0.92, 0.7, 0.56], [1, 0.77, 0.6], 0.33],
  [20.9, [0.52, 0.44, 0.58], [0.56, 0.47, 0.6], 0.2],
  [21.8, [0.2, 0.23, 0.42], [0.18, 0.21, 0.39], 0.16],
  [24, [0.15, 0.19, 0.36], [0.13, 0.17, 0.33], 0.16],
];

function mix(a: Tone, b: Tone, t: number, factor = 1): Tone {
  return [lerp(a[0], b[0], t) * factor, lerp(a[1], b[1], t) * factor, lerp(a[2], b[2], t) * factor];
}

/** How the sky looks at an hour from 0 to 24 of a long summer day. `clock` is the hour by which people go to bed, if the sun keeps another one. */
export function skyAt(hour: number, { rain = 0, wet = 0, snow = 0, cover = 0, cloud = 0.5, fog = null, wind = 1 }: Partial<Air> = {}, clock = hour): Sky {
  const at = ((hour % 24) + 24) % 24;
  const next = HOURS.findIndex(([h]) => h > at);
  const [from, to] = [HOURS[next - 1], HOURS[next]];
  const t = (at - from[0]) / (to[0] - from[0]);
  const sun = smoothstep(6, 8.5, at) * (1 - smoothstep(18.8, 20.4, at));
  // Clouds swallow colour and shadows, but at night they send the light of the city back.
  const closed = smoothstep(0.75, 1, cloud);
  const grey = 1 - Math.max(rain * lerp(0.06, 0.26, sun), Math.max(closed, snow) * lerp(0.02, 0.15, sun));
  const dull = Math.max(rain, closed * 0.7, snow * 0.7);
  const cool: Tone = [1 - 0.1 * dull, 1 - 0.03 * dull, 1];
  const tone = (a: Tone, b: Tone): Tone => {
    const [red, green, blue] = mix(a, b, t, grey);
    return [red * cool[0], green * cool[1], blue * cool[2]];
  };
  return {
    ground: tone(from[1], to[1]),
    roofs: tone(from[2], to[2]),
    shade: lerp(from[3], to[3], t) * (1 - Math.max(0.65 * rain, 0.7 * closed, 0.65 * snow)),
    dark: at < 12 ? 1 - smoothstep(4.9, 6.1, at) : smoothstep(20, 21, at),
    mist: Math.max(fog ?? smoothstep(4, 5.6, at) * (1 - smoothstep(6.8, 8.6, at)) * 0.75, rain * 0.3, snow * 0.35),
    sun: sun * (1 - rain) * (1 - closed) * (1 - snow),
    rain,
    wet,
    snow,
    cover,
    cloud,
    wind,
    windows: windowsLit(clock, hour),
  };
}

/** Whether cars drive with their lights on. `roll` is a number of its own for each driver, because not all switch them on at once. */
export function lightsOn({ dark, rain, mist }: Sky, roll: number): boolean {
  return dark + rain * 0.8 + mist * 0.5 > 0.08 + roll * 0.3;
}

/** Share of the windows with light behind them. Late at night only few people are still awake. `sun` is the hour at which the sun would stand as it does on a long summer day. */
export function windowsLit(hour: number, sun = hour): number {
  const [at, light] = [((hour % 24) + 24) % 24, ((sun % 24) + 24) % 24];
  if (at < 12) return at < 4.6 ? lerp(0.24, 0.07, clamp(at / 2.5, 0, 1)) : lerp(0.07, 0.5, smoothstep(4.6, 6, at)) * (light < 12 ? 1 - smoothstep(6.2, 7.6, light) : 1);
  return (light < 12 ? 1 : smoothstep(19.6, 21.2, light)) * lerp(0.9, 0.24, smoothstep(21.8, 24, at));
}

/** Showers that come and go, `time` in seconds of play: the first one after a few minutes. The streets dry more slowly than the rain ends. */
export function weatherAt(time: number, choice: Weather): Partial<Air> & { rain: number; wet: number } {
  if (choice === 'dry') return { rain: 0, wet: 0 };
  if (choice === 'rain') return { rain: 1, wet: 1 };
  if (choice === 'snow') return { rain: 0, wet: 0, snow: 1, cover: 1, cloud: 1 };
  const shower = (at: number): number => smoothstep(0.62, 0.86, Math.sin(at / 97) * 0.6 + Math.sin(at / 41 - 4.8) * 0.4);
  let wet = 0;
  for (let ago = 0; ago <= 75; ago += 15) wet = Math.max(wet, shower(Math.max(time - ago, 0)) * (1 - ago / 90));
  return { rain: shower(time), wet };
}

/** Where the clock stands when the game starts: just before the lamps come on. */
const FIRST_HOUR = 19.5;
/** A chosen time comes within about this many seconds, forward through the day. */
const HASTE = 1.1;

/** The clock and the weather. They only change how the world looks, not how it drives. */
export class Day {
  hour: number;
  time: TimeChoice;
  weather: Weather;
  /** The day of the record whose weather is measured. */
  date: number;
  private readonly log: WeatherLog | null;
  private seconds = 0;

  constructor(time: TimeChoice = 'passing', weather: Weather = 'changing', log: WeatherLog | null = null, date = 0) {
    this.time = time;
    this.weather = weather;
    this.log = log;
    this.date = date;
    this.hour = this.goal ?? FIRST_HOUR;
  }

  /** The record, if it counts. */
  private get record(): WeatherLog | null {
    return this.weather === 'measured' ? this.log : null;
  }

  /** The hour that was chosen, null if time passes. In winter the evening comes earlier. */
  private get goal(): number | null {
    const hour = TIMES[this.time];
    return hour === null ? null : this.record?.onTheClock(this.date, hour) ?? hour;
  }

  update(dt: number): void {
    this.seconds += dt;
    const { goal } = this;
    if (goal === null) this.pass(dt / HOUR);
    else {
      const left = (goal - this.hour + 24) % 24;
      if (left < 0.02 || left > 23.98) this.hour = goal;
      else this.pass(Math.min(left, ((left * 2.2 + 1.5) * dt) / HASTE));
    }
  }

  private pass(hours: number): void {
    this.hour += hours;
    if (this.hour < 24) return;
    this.hour %= 24;
    if (this.log) this.date = (this.date + 1) % this.log.days;
  }

  get sky(): Sky {
    const { record, hour } = this;
    if (record) return skyAt(record.asInSummer(this.date, hour), record.at(this.date, hour), hour);
    return skyAt(hour, weatherAt(this.seconds, this.weather));
  }

  /** The time as a clock shows it. */
  get clock(): string {
    const minutes = Math.floor(this.hour * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }

  /** What the weather is called, with date and warmth where it was measured. */
  get report(): string {
    const { record } = this;
    if (record) return `weather of ${record.nameOf(this.date)}, ${record.warmth(this.date, this.hour)} °C`;
    return this.weather === 'rain' || this.weather === 'snow' ? this.weather : `${this.weather === 'measured' ? 'changing' : this.weather} weather`;
  }
}
