/**
 * The availability schedule. Pure arithmetic over real IANA zones, so no simulation and no mocking
 * of time.
 *
 * The cases that matter are the ones that are easy to get wrong: a window that wraps midnight (the
 * NORMAL case for "evenings", not an edge case), a schedule that excludes nothing, the session-day
 * rule for wrapping windows, and DST — a plan runs for two years and crosses four transitions per
 * zone, so a naive `+3600` drifts an hour twice a year in opposite directions.
 */
import { describe, expect, it } from 'vitest';
import { getLocalTimestampInTimezone } from 'lib/planners/events';
import {
  availabilityKey,
  countUnavailable,
  describeAvailability,
  fromSleepHours,
  holdUntilOf,
  isAvailable,
  isConstrained,
  localDayOfWeek,
  localHour,
  nextAvailable,
} from './availability';

const DENVER = 'America/Denver';
/** Awake 07:00-23:00 every day — the sleep preset, and the default the panel ships. */
const AWAKE = fromSleepHours(23, 7, DENVER);

function at(dateStr: string, timeStr: string, tz = DENVER): number {
  return getLocalTimestampInTimezone(dateStr, timeStr, tz);
}

describe('isConstrained', () => {
  it('rejects every day plus all hours — that is the default, not a constraint', () => {
    expect(isConstrained({ days: [], fromHour: 9, toHour: 9, timezone: DENVER })).toBe(false);
    expect(isConstrained({ days: [0, 1, 2, 3, 4, 5, 6], fromHour: 0, toHour: 0, timezone: DENVER })).toBe(false);
  });

  it('accepts an hour restriction on its own, and a day restriction on its own', () => {
    expect(isConstrained(AWAKE)).toBe(true);
    expect(isConstrained({ days: [0, 6], fromHour: 0, toHour: 0, timezone: DENVER })).toBe(true);
  });

  it('rejects out-of-range and non-integer hours rather than trusting them', () => {
    expect(isConstrained({ days: [], fromHour: -1, toHour: 7, timezone: DENVER })).toBe(false);
    expect(isConstrained({ days: [], fromHour: 7, toHour: 24, timezone: DENVER })).toBe(false);
    expect(isConstrained({ days: [], fromHour: 7.5, toHour: 23, timezone: DENVER })).toBe(false);
  });

  it('accepts null/undefined as "no schedule"', () => {
    expect(isConstrained(null)).toBe(false);
    expect(isConstrained(undefined)).toBe(false);
  });
});

describe('localHour / localDayOfWeek', () => {
  it('reads the zone given, not the runner’s', () => {
    expect(localHour(at('2026-09-08', '03:14'), DENVER)).toBe(3);
    expect(localHour(at('2026-09-08', '00:00'), DENVER)).toBe(0);
  });

  it('numbers days from Sunday', () => {
    // 2026-09-08 is a Tuesday.
    expect(localDayOfWeek(at('2026-09-08', '12:00'), DENVER)).toBe(2);
    expect(localDayOfWeek(at('2026-09-13', '12:00'), DENVER)).toBe(0);
    expect(localDayOfWeek(at('2026-09-12', '12:00'), DENVER)).toBe(6);
  });
});

describe('isAvailable', () => {
  it('handles the awake window', () => {
    for (const t of ['07:00', '09:00', '22:59']) expect(isAvailable(at('2026-09-08', t), AWAKE)).toBe(true);
    for (const t of ['23:00', '00:00', '03:14', '06:59']) expect(isAvailable(at('2026-09-08', t), AWAKE)).toBe(false);
  });

  it('wraps across midnight for an evening window', () => {
    const evening = { days: [], fromHour: 18, toHour: 2, timezone: DENVER };
    expect(isAvailable(at('2026-09-08', '18:00'), evening)).toBe(true);
    expect(isAvailable(at('2026-09-09', '01:59'), evening)).toBe(true);
    expect(isAvailable(at('2026-09-09', '02:00'), evening)).toBe(false);
    expect(isAvailable(at('2026-09-08', '17:59'), evening)).toBe(false);
  });

  it('credits the back half of a wrapping window to the day the session STARTED', () => {
    // Friday 18:00-02:00. Saturday 01:00 is still Friday night; testing the calendar day would
    // reject the second half of every session the user asked for.
    const fridayNight = { days: [5], fromHour: 18, toHour: 2, timezone: DENVER };
    expect(isAvailable(at('2026-09-11', '20:00'), fridayNight)).toBe(true); // Fri evening
    expect(isAvailable(at('2026-09-12', '01:00'), fridayNight)).toBe(true); // Sat 01:00 = Fri night
    expect(isAvailable(at('2026-09-12', '20:00'), fridayNight)).toBe(false); // Sat evening
  });

  it('filters by day with no hour restriction at all', () => {
    const weekends = { days: [0, 6], fromHour: 0, toHour: 0, timezone: DENVER };
    expect(isAvailable(at('2026-09-12', '03:00'), weekends)).toBe(true); // Saturday
    expect(isAvailable(at('2026-09-13', '23:00'), weekends)).toBe(true); // Sunday
    expect(isAvailable(at('2026-09-14', '12:00'), weekends)).toBe(false); // Monday
  });
});

describe('nextAvailable', () => {
  it('leaves an available instant exactly alone', () => {
    // Applied unconditionally by chain.ts, so this is the common path.
    const t = at('2026-09-08', '14:22');
    expect(nextAvailable(t, AWAKE)).toBe(t);
  });

  it('moves a 03:14 prestige to 07:00 the same morning', () => {
    expect(nextAvailable(at('2026-09-08', '03:14'), AWAKE)).toBe(at('2026-09-08', '07:00'));
  });

  it('moves a 23:30 prestige to 07:00 the NEXT morning', () => {
    // The bug this guards: reading the window start as "today at 07:00" pushes time BACKWARDS by
    // sixteen hours, which would make a chain look faster the more sleep it needed.
    expect(nextAvailable(at('2026-09-08', '23:30'), AWAKE)).toBe(at('2026-09-09', '07:00'));
  });

  it('skips whole unavailable days', () => {
    // Tuesday 12:00 with a weekends-only schedule must land on Saturday, not on Wednesday.
    const weekends = { days: [0, 6], fromHour: 8, toHour: 22, timezone: DENVER };
    expect(nextAvailable(at('2026-09-08', '12:00'), weekends)).toBe(at('2026-09-12', '08:00'));
  });

  it('never returns an instant earlier than its input', () => {
    for (const t of ['00:00', '03:00', '06:59', '07:00', '12:00', '22:59', '23:00', '23:59']) {
      const start = at('2026-09-08', t);
      expect(nextAvailable(start, AWAKE)).toBeGreaterThanOrEqual(start);
    }
  });

  it('is a no-op for a schedule that excludes nothing', () => {
    const t = at('2026-09-08', '03:14');
    expect(nextAvailable(t, { days: [], fromHour: 5, toHour: 5, timezone: DENVER })).toBe(t);
  });

  it('gives up instead of spinning when no day is available', () => {
    // An empty day list means "every day"; a list the validator strips to nothing must not hang
    // the search. Returning the input is strictly better than a frozen tab.
    const impossible = { days: [99], fromHour: 8, toHour: 9, timezone: DENVER };
    const t = at('2026-09-08', '03:00');
    expect(nextAvailable(t, impossible)).toBeGreaterThanOrEqual(t);
  });

  it('lands on 07:00 local across both DST transitions', () => {
    // Spring forward 2027-03-14 and fall back 2027-11-07 in America/Denver. A plan spans two
    // years and crosses four of these; adding a fixed 8*3600 drifts an hour twice a year.
    for (const day of ['2027-03-13', '2027-03-14', '2027-11-06', '2027-11-07']) {
      const pushed = nextAvailable(at(day, '03:30'), AWAKE);
      expect(localHour(pushed, DENVER)).toBe(7);
      expect(isAvailable(pushed, AWAKE)).toBe(true);
    }
  });

  it('handles a window starting inside the spring-forward gap', () => {
    // 02:00 does not exist on 2027-03-14 in Denver. The result must still be available and
    // strictly later, not the input and not something inside the excluded stretch.
    const gap = { days: [], fromHour: 2, toHour: 22, timezone: DENVER };
    const start = at('2027-03-13', '23:30');
    const pushed = nextAvailable(start, gap);
    expect(pushed).toBeGreaterThan(start);
    expect(isAvailable(pushed, gap)).toBe(true);
  });
});

describe('countUnavailable', () => {
  it('counts only the instants outside the schedule', () => {
    const times = ['22:00', '23:10', '01:00', '06:30', '07:30'].map(t => at('2026-09-08', t));
    expect(countUnavailable(times, AWAKE)).toBe(3);
  });

  it('is zero with no schedule, whatever the instants', () => {
    expect(countUnavailable([at('2026-09-08', '03:00')], null)).toBe(0);
  });
});

describe('describeAvailability / availabilityKey', () => {
  it('reads as days and hours, and says "any time" when unset', () => {
    expect(describeAvailability(AWAKE)).toBe(`every day 07:00-23:00 ${DENVER}`);
    expect(describeAvailability({ days: [0, 6], fromHour: 8, toHour: 22, timezone: DENVER })).toBe(
      `Sun,Sat 08:00-22:00 ${DENVER}`
    );
    expect(describeAvailability(null)).toBe('any time');
  });

  it('keys the same schedule identically whatever order the days were ticked', () => {
    // Otherwise reordering checkboxes changes the fingerprint and silently discards a
    // three-hour run's checkpoint.
    const a = { days: [6, 0], fromHour: 8, toHour: 22, timezone: DENVER };
    const b = { days: [0, 6], fromHour: 8, toHour: 22, timezone: DENVER };
    expect(availabilityKey(a)).toBe(availabilityKey(b));
  });

  it('produces an empty key when nothing is excluded, so the fingerprint is unchanged', () => {
    expect(availabilityKey(null)).toBe('');
    expect(availabilityKey({ days: [], fromHour: 3, toHour: 3, timezone: DENVER })).toBe('');
  });
});

describe('fromSleepHours', () => {
  it('inverts sleep hours into availability', () => {
    expect(AWAKE).toEqual({ days: [], fromHour: 7, toHour: 23, timezone: DENVER });
  });
});

describe('R2: all day on chosen days, fractional instants, spring-forward wrap', () => {
  const SAT = 6;
  const allDaySat = { days: [SAT], fromHour: 9, toHour: 9, timezone: DENVER };

  it('"From X to X" on chosen days is available from local midnight, not from X o\'clock', () => {
    // Friday 2026-09-11 15:00 -> Saturday 2026-09-12 is the chosen day: available from 00:00.
    const pushed = nextAvailable(at('2026-09-11', '15:00'), allDaySat);
    expect(pushed).toBe(at('2026-09-12', '00:00'));
    expect(isAvailable(pushed, allDaySat)).toBe(true);
    // And an instant already inside the chosen day is left alone.
    const early = at('2026-09-12', '03:00');
    expect(nextAvailable(early, allDaySat)).toBe(early);
  });

  it('all day on chosen days lands on midnight across a spring-forward day', () => {
    // Sunday 2026-03-08 is the Denver spring-forward day; midnight is before the 02:00 jump.
    const sun = { days: [0], fromHour: 5, toHour: 5, timezone: DENVER };
    expect(nextAvailable(at('2026-03-07', '12:00'), sun)).toBe(at('2026-03-08', '00:00'));
  });

  it('reads the zone offset at the whole second, not the fractional one', () => {
    const seven = at('2026-09-08', '07:00');
    expect(localHour(seven + 0.5, DENVER)).toBe(7);
    expect(localHour(seven - 0.5, DENVER)).toBe(6);
    // A fractional prestige instant must wait for exactly 07:00, not 08:00 or an earlier instant.
    expect(nextAvailable(at('2026-09-08', '06:00') + 0.5, AWAKE)).toBe(seven);
    expect(nextAvailable(at('2026-09-08', '23:00') + 0.5, AWAKE)).toBe(at('2026-09-09', '07:00'));
  });

  // The oracle: the first instant at or after t that isAvailable says yes to, scanning whole hours (Denver's
  // offsets are whole hours, so every availability change falls on a UTC hour boundary).
  function firstAvailableByScan(t: number, a: Parameters<typeof isAvailable>[1]): number {
    if (isAvailable(t, a)) return t;
    let c = Math.ceil(t / 3600) * 3600;
    for (let i = 0; i < 24 * 15; i++, c += 3600) if (isAvailable(c, a)) return c;
    return t;
  }

  const wraps = [
    { days: [0], fromHour: 22, toHour: 6, timezone: DENVER }, // Sunday-night sessions
    { days: [6], fromHour: 22, toHour: 6, timezone: DENVER }, // Saturday-night sessions
    { days: [1], fromHour: 20, toHour: 3, timezone: DENVER },
    { days: [], fromHour: 23, toHour: 7, timezone: DENVER },
    { days: [0], fromHour: 1, toHour: 1, timezone: DENVER },
  ];

  for (const day of ['2026-03-08', '2027-03-14']) {
    it('spring-forward ' + day + ': windows crossing the missing hour are neither skipped nor mis-spanned', () => {
      const dayBefore = new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
      const dayAfter = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
      const start = at(dayBefore, '12:00');
      const end = at(dayAfter, '12:00');
      for (const a of wraps) {
        for (let t = start; t <= end; t += 1800) {
          const got = nextAvailable(t, a);
          expect(got).toBeGreaterThanOrEqual(t);
          expect(got).toBe(firstAvailableByScan(t, a));
          expect(isAvailable(got, a)).toBe(true);
        }
      }
    });
  }

  it('a Sunday-night session belongs to Sunday after the clocks spring forward', () => {
    // 2026-03-09 00:30 MDT (Monday) is still Sunday night's session; the 24 h step back lands on
    // Saturday 23:30 MST because the day in between has only 23 h.
    const a = { days: [0], fromHour: 22, toHour: 6, timezone: DENVER };
    expect(isAvailable(at('2026-03-09', '00:30'), a)).toBe(true);
    expect(isAvailable(at('2026-03-08', '23:30'), a)).toBe(true);
    expect(isAvailable(at('2026-03-07', '23:30'), a)).toBe(false);
  });
});

describe('a daily window starting in the hour the clocks skip (code review 22 Nov 2026, R2.3)', () => {
  const LA = 'America/Los_Angeles';
  const night = { days: [], fromHour: 2, toHour: 4, timezone: LA };
  it('1:30 AM PST on 14 Mar 2027, window 2 AM to 4 AM: free at 3:00 AM PDT, not 3:30', () => {
    const t = Date.parse('2027-03-14T09:30:00Z') / 1000; // 1:30 AM PST
    expect(nextAvailable(t, night)).toBe(Date.parse('2027-03-14T10:00:00Z') / 1000);
    expect(holdUntilOf(night)(t)).toBe(nextAvailable(t, night));
  });
  it('the days either side still wait for 2:00 AM', () => {
    const before = Date.parse('2027-03-13T09:30:00Z') / 1000; // Sat 1:30 AM PST
    expect(nextAvailable(before, night)).toBe(Date.parse('2027-03-13T10:00:00Z') / 1000);
    const after = Date.parse('2027-03-15T08:30:00Z') / 1000; // Mon 1:30 AM PDT
    expect(nextAvailable(after, night)).toBe(Date.parse('2027-03-15T09:00:00Z') / 1000);
  });
});

/**
 * PAST THE LAST DATE A CALENDAR HOLDS (8.64e12 s; a farm that lays very slowly has "next TE" times millions of years out, save xa28). `nextAvailable` has had the check since 30 Oct 2026;
 * `isAvailable`, which `holdUntilOf` asks at both ends of an hour, had none, and the throw ("Invalid time value") took the whole instant answer with it once awake hours were on
 * (UX review, 22 Dec 2026).
 */
describe('a time past any calendar', () => {
  const FAR = [8.64e12 + 1, 1e13, 1e16, Infinity];
  it('is not asked of the calendar: available, and held for nothing', () => {
    for (const t of FAR) {
      expect(isAvailable(t, AWAKE), String(t)).toBe(true);
      expect(nextAvailable(t, AWAKE), String(t)).toBe(t);
      expect(holdUntilOf(AWAKE)(t), String(t)).toBe(t);
    }
    expect(countUnavailable([1e13, at('2026-01-05', '03:00')], AWAKE)).toBe(1);
  });
  it('the last hour before the limit is still read by the calendar, and nothing around it throws', () => {
    for (const t of [8.64e12 - 31 * 86400, 8.64e12 - 30 * 86400 - 1, 8.64e12 - 30 * 86400 + 3600]) {
      const held = holdUntilOf(AWAKE)(t);
      expect(held).toBeGreaterThanOrEqual(t);
    }
  });
  it('weekly hours too', () => {
    const weekly = { ...AWAKE, blocked: Array.from({ length: 24 }, (_, h) => h) };
    expect(isAvailable(1e13, weekly)).toBe(true);
    expect(holdUntilOf(weekly)(1e13)).toBe(1e13);
  });
});
