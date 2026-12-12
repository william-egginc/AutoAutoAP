import { describe, expect, it } from 'vitest';
import { hour12, hoursLabel, parseWindow } from './planFilters';

const CHICAGO = 'America/Chicago';
const DAY = `every day 07:00-23:00 ${CHICAGO}`;

describe('labels', () => {
  it('reads hours on a 12-hour clock', () => {
    expect(hour12(0)).toBe('12:00 AM');
    expect(hour12(7)).toBe('7:00 AM');
    expect(hour12(12)).toBe('12:00 PM');
    expect(hour12(23)).toBe('11:00 PM');
  });
  it('reads a window back into hours and days', () => {
    expect(parseWindow(DAY)).toEqual({ days: [], fromHour: 7, toHour: 23, timezone: CHICAGO });
    expect(parseWindow('Sat,Sun 09:00-01:00 UTC')).toEqual({ days: [6, 0], fromHour: 9, toHour: 1, timezone: 'UTC' });
    expect(parseWindow('every day all day UTC')).toEqual({ days: [], fromHour: 0, toHour: 0, timezone: 'UTC' });
    expect(parseWindow('whenever')).toBeNull();
  });
  it('names a schedule briefly, days only when restricted', () => {
    expect(hoursLabel(DAY)).toBe('7:00 AM–11:00 PM');
    expect(hoursLabel('Sat,Sun 09:00-01:00 UTC')).toBe('Sun, Sat 9:00 AM–1:00 AM');
    expect(hoursLabel(null)).toBe('Any hour');
    expect(hoursLabel('every day all day UTC')).toBe('all day');
  });
});
