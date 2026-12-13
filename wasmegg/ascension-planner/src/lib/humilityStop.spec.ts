/**
 * The Humility stop of the ascension the player is in, read off its simulated shifts (My runs' rockets row, Jordan 23 Nov
 * 2026: "put the optimizer in the ascent plan at the Humility stop"). v1: the current stop, or the next one to come, in
 * the ascension being followed; nothing for later ascensions (their fuel and farm are not known).
 */
import { describe, expect, it } from 'vitest';
import { parseDurationDays } from 'lib';
import { actionLegOfSummary, humilityStopOf, stopDurationText } from './humilityStop';
import type { ActionLeg } from './nextAction';

const leg = (shifts: { at: number; egg: string }[], end = 90_000, o: Partial<ActionLeg> = {}): ActionLeg => ({
  to: 218,
  start: 0,
  end,
  shifts,
  simulated: true,
  ...o,
});
const SHIFTS = [
  { at: 1000, egg: 'curiosity' },
  { at: 20_000, egg: 'humility' },
  { at: 20_000 + 52 * 3600, egg: 'resilience' },
];

describe('humilityStopOf', () => {
  it('the next stop before it starts: its arrival and how long the plan stays', () => {
    expect(humilityStopOf(leg(SHIFTS, 400_000), 5000)).toEqual({ arrival: 20_000, end: 20_000 + 52 * 3600, lengthSeconds: 52 * 3600, current: false, approximate: false });
  });
  it('the current stop while the player is on it', () => {
    const s = humilityStopOf(leg(SHIFTS, 400_000), 30_000)!;
    expect(s.current).toBe(true);
    expect(s.arrival).toBe(20_000);
  });
  it('none once the plan has left Humility, or without simulated shifts', () => {
    expect(humilityStopOf(leg(SHIFTS, 400_000), 20_000 + 53 * 3600)).toBeNull();
    expect(humilityStopOf(leg([{ at: 1000, egg: 'curiosity' }]), 5000)).toBeNull();
    expect(humilityStopOf(null, 5000)).toBeNull();
  });
  it('a stop with no shift after it lasts to the end of the ascension', () => {
    const s = humilityStopOf(leg([{ at: 20_000, egg: 'humility' }], 100_000), 5000)!;
    expect(s.end).toBe(100_000);
    expect(s.lengthSeconds).toBe(80_000);
  });
  it('the first stop that has not finished, when the plan visits Humility twice', () => {
    const twice = [
      { at: 10_000, egg: 'humility' },
      { at: 20_000, egg: 'resilience' },
      { at: 50_000, egg: 'humility' },
      { at: 60_000, egg: 'kindness' },
    ];
    expect(humilityStopOf(leg(twice, 90_000), 25_000)!.arrival).toBe(50_000);
    expect(humilityStopOf(leg(twice, 90_000), 15_000)!.arrival).toBe(10_000);
  });
});

describe('a plan still on the table (not simulated: "a rough estimate", Jordan 23 Nov 2026 shot 1)', () => {
  it('still gives the stop, marked approximate: his row was missing because only simulated legs counted', () => {
    const s = humilityStopOf(leg(SHIFTS, 400_000, { simulated: false }), 30_000)!;
    expect(s).toMatchObject({ arrival: 20_000, end: 20_000 + 52 * 3600, current: true, approximate: true });
    expect(humilityStopOf(leg(SHIFTS, 400_000), 30_000)!.approximate).toBe(false);
  });
  it('on Humility with no shift to it in the list (the ascension began there): from the ascension start to the next shift', () => {
    const s = humilityStopOf(leg([{ at: 50_000, egg: 'kindness' }], 400_000, { start: 10_000, simulated: false }), 30_000, 'humility')!;
    expect(s).toMatchObject({ arrival: 10_000, end: 50_000, current: true });
  });
  it('the save says another egg: no invented current stop', () => {
    expect(humilityStopOf(leg([{ at: 50_000, egg: 'kindness' }], 400_000, { start: 10_000 }), 30_000, 'curiosity')).toBeNull();
  });
});

describe('a stop with no length (QA, 23 Nov 2026: By a date route whose Humility stop is 0 s)', () => {
  it('is no stop: nothing to plan in no time, before it or on it', () => {
    const zero = leg([{ at: 20_000, egg: 'humility' }, { at: 20_000, egg: 'kindness' }], 400_000);
    expect(humilityStopOf(zero, 5000)).toBeNull();
    expect(humilityStopOf(zero, 20_000)).toBeNull();
  });
});

// QA 23 Nov 2026 (shots R-myruns-*): a followed Fast or Exact run keeps the exact check's legs (`plan.legs`, every shift of every
// ascension), and useNowPage's `actionLegs` is empty for such a plan, so the row never showed for a stop still ahead.
type Summary = Parameters<typeof actionLegOfSummary>[0];
describe('a plan that kept the exact check\'s legs', () => {
  const summary = (shifts: { at: number; egg: string }[]) => ({ key: 'x', endTE: 203, durationSeconds: 380_000, maxELR: 0, endTime: 400_000, startTime: 20_000, tier13Unlocked: true, shifts }) as unknown as Summary;
  it('its first leg reads as an ascension with its shifts, so a Humility stop still ahead is found', () => {
    const leg = actionLegOfSummary(summary([{ at: 100_000, egg: 'humility' }, { at: 100_000 + 56 * 3600, egg: 'kindness' }]), 203);
    expect(humilityStopOf(leg, 50_000)).toMatchObject({ arrival: 100_000, end: 100_000 + 56 * 3600, lengthSeconds: 56 * 3600, current: false, approximate: true });
  });
  it('is the one on it while the player is there', () => {
    const leg = actionLegOfSummary(summary([{ at: 100_000, egg: 'humility' }, { at: 300_000, egg: 'kindness' }]), 203);
    expect(humilityStopOf(leg, 150_000)).toMatchObject({ current: true, arrival: 100_000 });
  });
  it('starts at the end less the duration when the summary has no start', () => {
    const l = { ...summary([]), startTime: undefined } as Summary;
    expect(actionLegOfSummary(l, 203).start).toBe(400_000 - 380_000);
  });
});

describe('stopDurationText', () => {
  it('days then hours, floored to the hour; under a day stays hours; whole days drop the 0h; at least 1h', () => {
    expect(stopDurationText(441 * 3600)).toBe('18d 9h');
    expect(stopDurationText(441 * 3600 + 3599)).toBe('18d 9h');
    expect(stopDurationText(52 * 3600 + 1800)).toBe('2d 4h');
    expect(stopDurationText(24 * 3600)).toBe('1d');
    expect(stopDurationText(72 * 3600 + 600)).toBe('3d');
    expect(stopDurationText(23 * 3600 + 3599)).toBe('23h');
    expect(stopDurationText(9 * 3600)).toBe('9h');
    expect(stopDurationText(600)).toBe('1h');
    expect(stopDurationText(0)).toBe('');
  });
  it('the box parses it back to the same seconds (spaces are stripped)', () => {
    for (const h of [1, 9, 23, 24, 72, 441]) expect(parseDurationDays(stopDurationText(h * 3600))).toBe(h * 3600);
  });
});

describe('a save on Humility while the route has the player on another egg (Jordan, 9 Dec 2026)', () => {
  const NOW = 500_000;
  const SAVE = { at: NOW - 600, nextTeSeconds: (6 * 24 + 12) * 3600 };
  // The route is on Curiosity now and goes to Humility on 1 Apr.
  const ROUTE = leg([{ at: 1000, egg: 'curiosity' }, { at: NOW + 9_000_000, egg: 'humility' }, { at: NOW + 10_000_000, egg: 'resilience' }], NOW + 20_000_000);
  it('the stop is the one the player is on: from the save to its next TE, current, approximate, off route', () => {
    const s = humilityStopOf(ROUTE, NOW, 'humility', SAVE);
    expect(s).toEqual({ arrival: SAVE.at, end: SAVE.at + SAVE.nextTeSeconds, lengthSeconds: SAVE.nextTeSeconds, current: true, approximate: true, offRoute: true });
  });
  it('the same with no route leg at all', () => {
    expect(humilityStopOf(null, NOW, 'humility', SAVE)?.offRoute).toBe(true);
  });
  it('no rate, or already at the TE: a stop with no length, so the box stays blank', () => {
    for (const nextTeSeconds of [null, 0, -5]) {
      const s = humilityStopOf(ROUTE, NOW, 'humility', { at: SAVE.at, nextTeSeconds });
      expect(s).toMatchObject({ arrival: SAVE.at, lengthSeconds: 0, current: true, offRoute: true });
      expect(stopDurationText(s!.end - Math.max(NOW, s!.arrival))).toBe('');
    }
  });
  it('on the route\'s Humility stop now: unchanged, not off route', () => {
    const onRoute = leg([{ at: 1000, egg: 'curiosity' }, { at: NOW - 3600, egg: 'humility' }, { at: NOW + 7200, egg: 'resilience' }], NOW + 20_000);
    const s = humilityStopOf(onRoute, NOW, 'humility', SAVE);
    expect(s).toEqual(humilityStopOf(onRoute, NOW, 'humility'));
    expect(s?.offRoute).toBeUndefined();
    expect(s?.arrival).toBe(NOW - 3600);
  });
  it('the ascension began on Humility and no shift has gone yet: the old fallback, not off route', () => {
    const s = humilityStopOf(leg([{ at: NOW + 5000, egg: 'curiosity' }], NOW + 90_000, { start: NOW - 1000 }), NOW, 'humility', SAVE);
    expect(s?.offRoute).toBeUndefined();
    expect(s?.arrival).toBe(NOW - 1000);
  });
  it('not on Humility: the route\'s next stop as before, whatever the save says', () => {
    const s = humilityStopOf(ROUTE, NOW, 'curiosity', SAVE);
    expect(s).toEqual(humilityStopOf(ROUTE, NOW, 'curiosity'));
    expect(s?.arrival).toBe(NOW + 9_000_000);
    expect(humilityStopOf(ROUTE, NOW, null, SAVE)?.offRoute).toBeUndefined();
  });
  it('no save details given: as today', () => {
    expect(humilityStopOf(ROUTE, NOW, 'humility')?.arrival).toBe(NOW + 9_000_000);
  });
  it('a save so old its next TE is already past: the route\'s stop', () => {
    expect(humilityStopOf(ROUTE, NOW, 'humility', { at: NOW - 900_000, nextTeSeconds: 3600 })?.offRoute).toBeUndefined();
  });
});

describe('a route visit that passes straight through Humility (Jordan, 9 Dec 2026: shift to Humility and to Kindness at the same moment)', () => {
  const NOW = 500_000;
  const FRI = NOW + 90_000;
  const TE = (6 * 24 + 12) * 3600;
  // Humility and the shift off it share one `at` (the simulator buys in 0 s); April's stay is long.
  const ROUTE = leg(
    [{ at: 1000, egg: 'curiosity' }, { at: FRI, egg: 'humility' }, { at: FRI, egg: 'kindness' }, { at: NOW + 9_000_000, egg: 'humility' }, { at: NOW + 9_000_000 + 18 * 86400, egg: 'resilience' }],
    NOW + 20_000_000
  );
  it('the send-ships tick on: the card plans that visit, from its shift to the next TE, with the tracker\'s own length', () => {
    const s = humilityStopOf(ROUTE, NOW, 'curiosity', null, { nextTeSeconds: TE });
    expect(s).toEqual({ arrival: FRI, end: FRI + TE, lengthSeconds: TE, current: false, approximate: false, passThrough: true });
  });
  it('a visit of a minute counts too, and the visit must be at least a minute out', () => {
    const minute = leg([{ at: FRI, egg: 'humility' }, { at: FRI + 60, egg: 'kindness' }], NOW + 20_000_000);
    expect(humilityStopOf(minute, NOW, 'curiosity', null, { nextTeSeconds: TE })?.passThrough).toBe(true);
    expect(humilityStopOf(minute, FRI - 30, 'curiosity', null, { nextTeSeconds: TE })?.passThrough).toBeUndefined();
  });
  it('the tick off: the pass-through is skipped, as today, and April is the stop', () => {
    expect(humilityStopOf(ROUTE, NOW, 'curiosity')?.arrival).toBe(NOW + 9_000_000);
    expect(humilityStopOf(ROUTE, NOW, 'curiosity', null, null)?.arrival).toBe(NOW + 9_000_000);
  });
  it('a long stop is unchanged with the tick on', () => {
    const after = leg([{ at: 1000, egg: 'curiosity' }, { at: NOW + 9_000_000, egg: 'humility' }, { at: NOW + 9_000_000 + 18 * 86400, egg: 'resilience' }], NOW + 20_000_000);
    expect(humilityStopOf(after, NOW, 'curiosity', null, { nextTeSeconds: TE })).toEqual(humilityStopOf(after, NOW, 'curiosity'));
  });
  it('no rate: a zero-length or under-an-hour visit is still the pass-through, with no length', () => {
    const s = humilityStopOf(ROUTE, NOW, 'curiosity', null, { nextTeSeconds: null });
    expect(s).toMatchObject({ arrival: FRI, lengthSeconds: 0, passThrough: true });
  });
  it('off the route on Humility wins over a later pass-through (the save is on Humility now)', () => {
    const s = humilityStopOf(ROUTE, NOW, 'humility', { at: NOW - 60, nextTeSeconds: TE }, { nextTeSeconds: TE });
    expect(s?.offRoute).toBe(true);
  });
});

// humility-stay now (13 Dec 2026, QA rc2 FAIL): a save already on Humility with the wait or TE mode on stays there first, so the
// route has no shift to Humility at its start and its first visit is the later H1 pass-through. The card must read the stay the
// route holds now as the route's own stop (not "your route has you on another egg").
describe('the route stays on Humility now (no shift to Humility; the first shift is hours away)', () => {
  const NOW = 2_000_000;
  const SAVE = { at: NOW - 60, nextTeSeconds: 40 * 3600 };
  const STAY = leg([{ at: NOW + 6 * 86400, egg: 'curiosity' }, { at: NOW + 16 * 86400, egg: 'humility' }, { at: NOW + 16 * 86400 + 60, egg: 'kindness' }], NOW + 30 * 86400, { start: NOW - 60 });
  it('is the current stop, from the plan start to the shift off, and not off-route', () => {
    const s = humilityStopOf(STAY, NOW, 'humility', SAVE, { nextTeSeconds: 40 * 3600 });
    expect(s).toEqual({ arrival: NOW - 60, end: NOW + 6 * 86400, lengthSeconds: 6 * 86400 + 60, current: true, approximate: false });
    expect(s?.offRoute).toBeUndefined();
  });
  it('the same without the pass-through plan', () => {
    expect(humilityStopOf(STAY, NOW, 'humility', SAVE)).toMatchObject({ current: true, end: NOW + 6 * 86400 });
    expect(humilityStopOf(STAY, NOW, 'humility', SAVE)?.offRoute).toBeUndefined();
  });
  it('a first shift under an hour away (the held shift of mode off) keeps the off-route stop', () => {
    const held = leg([{ at: NOW + 600, egg: 'curiosity' }, { at: NOW + 16 * 86400, egg: 'humility' }, { at: NOW + 17 * 86400, egg: 'kindness' }], NOW + 30 * 86400, { start: NOW - 60 });
    expect(humilityStopOf(held, NOW, 'humility', SAVE)?.offRoute).toBe(true);
  });
  it('a save not on Humility still reads the route\'s later visit', () => {
    expect(humilityStopOf(STAY, NOW, 'curiosity', null)).toMatchObject({ arrival: NOW + 16 * 86400, current: false });
  });
});
