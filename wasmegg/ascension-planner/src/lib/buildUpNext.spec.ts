/**
 * The next check-in's time and the payback duration (lib/buildUpNext.ts; wireframes/research-bundles-proposal-2026-12-12.md 3a, 3c; Words' check 3 and 2).
 * One value for the header's "next 8:41 AM" and the line "Next check-in about 8:41 AM", capitals (Jordan's standing rule), never "about 0 min".
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAYBACK_TIP_MAX_SECONDS, PAYBACK_TIP_MIN_SECONDS, nextCheckInClock, paybackDuration } from './buildUpNext';
import { mt, ZONE } from './buildUpTracker.fixture';

describe('nextCheckInClock: rounded down, 12-hour with capitals, a weekday on another day', () => {
  const now = mt(11, 3, 11, 52);
  it('today: "12:35 PM", the seconds dropped', () => {
    expect(nextCheckInClock(mt(11, 3, 12, 35, 59), ZONE, now)).toBe('12:35 PM');
    expect(nextCheckInClock(mt(11, 3, 9, 0), ZONE, now)).toBe('9:00 AM');
  });
  it('another day: "Wed 9:00 AM"', () => {
    expect(nextCheckInClock(mt(11, 4, 9, 0), ZONE, now)).toBe('Wed 9:00 AM');
  });
  it('never lower-case am/pm', () => {
    for (const at of [mt(11, 3, 0, 5), mt(11, 3, 13, 5), mt(11, 5, 7, 41)]) expect(nextCheckInClock(at, ZONE, now)).not.toMatch(/\b(am|pm)\b/);
  });
});

describe('paybackDuration: the tip says "about 0 min" never', () => {
  it('2 h 13 min, 47 min, 6 h', () => {
    expect(paybackDuration(7980)).toBe('2 h 13 min');
    expect(paybackDuration(47 * 60)).toBe('47 min');
    expect(paybackDuration(6 * 3600)).toBe('6 h');
  });
  it('nothing under a minute, nothing from a day, nothing unknown', () => {
    expect(PAYBACK_TIP_MIN_SECONDS).toBe(60);
    expect(PAYBACK_TIP_MAX_SECONDS).toBe(86400);
    for (const s of [0, 1, 29, 59.9, 86400, 90000, NaN, Infinity, -5, null, undefined]) expect(paybackDuration(s)).toBeNull();
    expect(paybackDuration(60)).toBe('1 min');
    expect(paybackDuration(86399)).not.toBeNull();
  });
  it('is never "0 min" for any shown payback', () => {
    for (let s = 60; s < 86400; s += 397) expect(paybackDuration(s)).not.toMatch(/^0 min/);
  });
});

describe('one value for both places', () => {
  const vue = readFileSync(new URL('../components/myruns/BuildUpTracker.vue', import.meta.url), 'utf8');
  it('the header and the new line both use nextCheckInClock', () => {
    expect(vue).toMatch(/next \$\{nextCheckInClock\(s\.next\.at, props\.zone, props\.now\)\}/);
    expect(vue).toMatch(/NEXT_CHECK_IN_WORDS\(nextCheckInClock\(n\.at, props\.zone, props\.now\)\)/);
  });
});
