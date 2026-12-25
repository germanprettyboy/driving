import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Day, skyAt } from '../src/sim/daylight.ts';
import { WeatherLog, type WeatherData } from '../src/sim/weather-log.ts';

const read = (city: string): WeatherData => JSON.parse(readFileSync(`public/${city}/weather.json`, 'utf8')) as WeatherData;
const munich = new WeatherLog(read('munich'));

/** Two days with everything the same, but for what is given. */
function days(more: Partial<WeatherData>): WeatherLog {
  const row = (value: string): string => value.repeat(48);
  return new WeatherLog({ first: '2026-06-20', latitude: 48.14, longitude: 11.58, cloud: row('0'), rain: row('0'), snow: row('0'), sight: row('k'), wind: row('4'), warmth: row('k'), cover: '00', ...more });
}

describe('the measured weather', () => {
  it('covers a whole year, hour by hour', () => {
    for (const city of ['munich', 'heidelberg']) {
      const data = read(city);
      expect(data.cover.length).toBe(365);
      for (const row of [data.cloud, data.rain, data.snow, data.sight, data.wind, data.warmth]) expect(row.length).toBe(365 * 24);
    }
  });

  it('finds the day of the year, the 29th of February as well', () => {
    expect(munich.nameOf(munich.dayOf(11, 24))).toBe('24 December 2025');
    expect(munich.nameOf(munich.dayOf(6, 1))).toBe('1 July 2026');
    expect(munich.nameOf(munich.dayOf(1, 29))).toBe('28 February 2026');
  });

  it('knows when the sun rises and sets', () => {
    // As calendars print it for Munich: 5:13 and 21:17 in June, 8:01 and 16:24 around Christmas.
    const june = munich.sun(munich.dayOf(5, 21));
    expect(june.rise).toBeCloseTo(5.22, 1);
    expect(june.set).toBeCloseTo(21.28, 1);
    const december = munich.sun(munich.dayOf(11, 24));
    expect(december.rise).toBeCloseTo(8.03, 1);
    expect(december.set).toBeCloseTo(16.4, 1);
  });

  it('brings winter evenings early and leads back to the same hour', () => {
    const winter = munich.dayOf(11, 24);
    expect(skyAt(munich.asInSummer(winter, 18)).dark).toBe(1);
    expect(skyAt(munich.asInSummer(winter, 13)).dark).toBe(0);
    for (let hour = 0; hour < 24; hour += 0.5) expect(munich.asInSummer(winter, munich.onTheClock(winter, hour))).toBeCloseTo(hour, 6);
  });

  it('lets streets dry after the rain and never jumps', () => {
    const rain = `${'0'.repeat(10)}99${'0'.repeat(36)}`;
    const log = days({ rain });
    expect(log.at(0, 11.5).rain).toBeGreaterThan(0.6);
    expect(log.at(0, 13.2).rain).toBe(0);
    expect(log.at(0, 13.2).wet).toBeGreaterThan(0.2);
    expect(log.at(0, 17).wet).toBe(0);
    for (let hour = 0; hour < 23.9; hour += 0.05) {
      const [a, b] = [log.at(0, hour), log.at(0, hour + 0.05)];
      expect(Math.abs(a.rain - b.rain) + Math.abs(a.wet - b.wet)).toBeLessThan(0.12);
    }
  });

  it('tells snow from rain and lets it lie as deep as it was', () => {
    const log = days({ rain: '9'.repeat(48), snow: '1'.repeat(48), cover: '55' });
    expect(log.at(0, 12)).toMatchObject({ rain: 0, wet: 0 });
    expect(log.at(0, 12).snow).toBeGreaterThan(0.6);
    expect(log.at(0, 12).cover).toBeCloseTo(1, 5);
    expect(days({}).at(0, 12).cover).toBe(0);
  });
});

describe('a day with measured weather', () => {
  it('goes on with the next day at midnight and names it', () => {
    const day = new Day('passing', 'measured', munich, munich.dayOf(11, 24));
    day.hour = 23.99;
    expect(day.report).toMatch(/^weather of 24 December 2025, -?\d+ °C$/);
    day.update(5);
    expect(day.hour).toBeLessThan(1);
    expect(day.report).toContain('25 December 2025');
  });

  it('has its noon when the sun stands highest, in winter as well', () => {
    const day = new Day('noon', 'measured', munich, munich.dayOf(11, 24));
    expect(day.hour).toBeGreaterThan(11.5);
    expect(day.hour).toBeLessThan(13.2);
    const evening = new Day('evening', 'measured', munich, munich.dayOf(11, 24));
    expect(evening.hour).toBeGreaterThan(14.5);
    expect(evening.hour).toBeLessThan(17.5);
  });

  it('changes nothing where nobody measured any', () => {
    const day = new Day('noon', 'measured');
    expect(day.report).toBe('changing weather');
    expect(day.sky).toEqual(new Day('noon', 'changing').sky);
  });
});

describe('the sky', () => {
  it('keeps the light of noon on a dry day, whatever the clouds do until they close', () => {
    expect(skyAt(13)).toEqual(skyAt(13, { cloud: 0.5 }));
    expect(skyAt(13, { cloud: 0.2 }).ground).toEqual([1, 1, 1]);
    expect(skyAt(13, { cloud: 1 }).sun).toBe(0);
    expect(skyAt(13, { cloud: 1 }).shade).toBeLessThan(skyAt(13).shade / 2);
  });
});
