import { clamp, lerp } from '../core/math.ts';

/** public/<city>/weather.json, made by tools/munich/weather.py: a year as it was measured. One character per hour of local time, 0 to z for 0 to 35, and for the snow on the ground one per day. */
export interface WeatherData {
  /** Its first day, like 2025-12-24. */
  first: string;
  /** Where on earth, in degrees. */
  latitude: number;
  longitude: number;
  /** Eighths of the sky. */
  cloud: string;
  /** (n / 6)² mm in that hour, and whether they fell as snow. */
  rain: string;
  snow: string;
  /** One sees 50 * 10^(n / 7) m far. */
  sight: string;
  /** m/s. */
  wind: string;
  /** n * 2 - 20 °C. */
  warmth: string;
  /** Centimetres of snow that lay in the morning. */
  cover: string;
}

/** What is in the air and on the ground, from 0 to 1. */
export interface Air {
  rain: number;
  wet: number;
  /** Falling snow, and the snow that lies. */
  snow: number;
  cover: number;
  /** Share of the sky behind clouds. */
  cloud: number;
  /** Null for the thin mist that a summer morning has. */
  fog: number | null;
  /** How much the trees sway, 1 in the usual breeze. */
  wind: number;
}

/** The moments between which the light changes: around sunrise and around sunset. Those of the long summer day that `daylight.ts` describes. */
const SUMMER = [4.4, 7.2, 19, 21.8] as const;
/** Hours from sunrise and sunset to these moments. */
const TWILIGHT = 1.2;
const LOW_SUN = 1.6;
/** Snow on the ground is measured at this hour. */
const MORNING = 7;
const HOURS = 24;

/** Carries an hour over from one row of four moments of the day to another one. */
function carried(hour: number, from: readonly number[], to: readonly number[]): number {
  const at = (((hour - from[0]) % HOURS) + HOURS) % HOURS;
  const i = Math.max(from.findLastIndex((moment) => moment - from[0] <= at), 0);
  const [a, b] = [from[i] - from[0], i === 3 ? HOURS : from[i + 1] - from[0]];
  return lerp(to[i], i === 3 ? to[0] + HOURS : to[i + 1], (at - a) / (b - a)) % HOURS;
}

export class WeatherLog {
  /** Number of days. */
  readonly days: number;
  private readonly data: WeatherData;
  private readonly start: number;

  constructor(data: WeatherData) {
    this.data = data;
    this.days = data.cover.length;
    this.start = Date.parse(data.first);
  }

  private date(day: number): Date {
    return new Date(this.start + day * HOURS * 3600e3);
  }

  /** The day of the record that has a date, the month counted from 0. */
  dayOf(month: number, date: number): number {
    for (let day = 0; day < this.days; day++) {
      const each = this.date(day);
      if (each.getUTCMonth() === month && each.getUTCDate() === date) return day;
    }
    // The 29th of February.
    return this.dayOf(1, 28);
  }

  nameOf(day: number): string {
    return this.date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  private value(row: string, i: number): number {
    const count = row.length;
    return Number.parseInt(row[((i % count) + count) % count], 36);
  }

  /** What was measured at some moment, evenly from hour to hour. */
  private between(day: number, hour: number, value: (i: number) => number): number {
    const at = day * HOURS + hour - 0.5;
    const i = Math.floor(at);
    return lerp(value(i), value(i + 1), at - i);
  }

  at(day: number, hour: number): Air {
    const { cloud, rain, snow, sight, wind, cover } = this.data;
    // Even a drizzle can be seen.
    const falls = (i: number): number => (this.value(rain, i) > 0 ? Math.min(0.2 + this.value(rain, i) * 0.06, 1) : 0);
    const drops = (i: number): number => (this.value(snow, i) === 0 ? falls(i) : 0);
    let wet = 0;
    for (let ago = 0; ago < 3; ago += 0.5) wet = Math.max(wet, this.between(day, hour - ago, drops) * (1 - ago / 3));
    const deep = (i: number): number => (this.value(cover, i) > 0 ? Math.min(0.35 + this.value(cover, i) * 0.13, 1) : 0);
    const since = day + (hour - MORNING) / HOURS;
    const metres = 50 * 10 ** (this.between(day, hour, (i) => this.value(sight, i)) / 7);
    return {
      rain: this.between(day, hour, drops),
      wet,
      snow: this.between(day, hour, (i) => falls(i) - drops(i)),
      cover: lerp(deep(Math.floor(since)), deep(Math.floor(since) + 1), since - Math.floor(since)),
      cloud: this.between(day, hour, (i) => this.value(cloud, i)) / 8,
      fog: clamp(1 - Math.log10(metres / 300) / 1.5, 0, 1),
      wind: 0.35 + this.between(day, hour, (i) => this.value(wind, i)) * 0.16,
    };
  }

  /** Degrees Celsius. */
  warmth(day: number, hour: number): number {
    return Math.round(this.between(day, hour, (i) => this.value(this.data.warmth, i)) * 2 - 20);
  }

  /** When the sun rises and sets, in hours of local time. */
  sun(day: number): { rise: number; set: number } {
    const { latitude, longitude } = this.data;
    const date = this.date(day);
    const year = date.getUTCFullYear();
    const number = (date.getTime() - Date.UTC(year, 0, 0)) / (HOURS * 3600e3);
    const lastSunday = (month: number): number => {
      const end = new Date(Date.UTC(year, month + 1, 0));
      return Date.UTC(year, month, end.getUTCDate() - end.getUTCDay());
    };
    const isSummer = date.getTime() >= lastSunday(2) && date.getTime() < lastSunday(9);
    const tilt = -0.4093 * Math.cos((2 * Math.PI * (number + 10)) / 365);
    const b = (2 * Math.PI * (number - 81)) / 364;
    // Minutes by which a sundial is ahead of an even clock.
    const ahead = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
    const north = (latitude * Math.PI) / 180;
    const half = (Math.acos((Math.sin(-0.01454) - Math.sin(north) * Math.sin(tilt)) / (Math.cos(north) * Math.cos(tilt))) * 12) / Math.PI;
    const noon = 12 + (15 - longitude) / 15 - ahead / 60 + (isSummer ? 1 : 0);
    return { rise: noon - half, set: noon + half };
  }

  private moments(day: number): number[] {
    const { rise, set } = this.sun(day);
    return [rise - TWILIGHT, rise + LOW_SUN, set - LOW_SUN, set + TWILIGHT];
  }

  /** The hour of a long summer day at which the sun stands as it did then, and the other way round. */
  asInSummer(day: number, hour: number): number {
    return carried(hour, this.moments(day), SUMMER);
  }

  onTheClock(day: number, summerHour: number): number {
    return carried(summerHour, SUMMER, this.moments(day));
  }
}
