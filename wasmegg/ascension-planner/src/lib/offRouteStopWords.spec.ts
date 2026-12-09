/** The off-route Humility line (Words' draft, 9 Dec 2026): the length through stopDurationText, no clause without one. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OFF_ROUTE_STOP_DRAFT, PASS_THROUGH_STOP_DRAFT, offRouteStopLine, passThroughOn, passThroughStopLine } from './offRouteStopWords';

describe('offRouteStopLine', () => {
  it("names the length in days and hours at the save's rate", () => {
    expect(offRouteStopLine((6 * 24 + 12) * 3600)).toBe(
      "You're on Humility now, but your route has you on another egg. This plans from now until your next Humility TE, about 6d 12h at your save's rate (an estimate)."
    );
  });
  it('with no length, drops the clause and prints no number', () => {
    for (const n of [0, -1, NaN, Infinity]) {
      const t = offRouteStopLine(n);
      expect(t).toBe("You're on Humility now, but your route has you on another egg. This plans from now until your next Humility TE.");
      expect(t).not.toMatch(/undefined|NaN|about/);
    }
  });
  it('is no longer a draft (Jordan approved it), and lives in its own words file', () => {
    expect(OFF_ROUTE_STOP_DRAFT).toBe(false);
    expect(readFileSync(new URL('./humilityStop.ts', import.meta.url), 'utf8')).not.toContain("You're on Humility");
  });
});

describe('passThroughStopLine (Words\' draft, with Jordan)', () => {
  it('says when the route reaches Humility, then the length at the save\'s rate', () => {
    expect(passThroughStopLine('Fri, Dec 11 at 10:00 AM', (6 * 24 + 12) * 3600)).toBe(
      "Your route reaches Humility on Fri, Dec 11 at 10:00 AM, then moves straight on. This plans a longer stay, from then until your next Humility TE, about 6d 12h at your save's rate (an estimate)."
    );
  });
  it('with no length it ends at the next Humility TE, no number', () => {
    for (const n of [0, NaN]) {
      const t = passThroughStopLine('Fri, Dec 11 at 10:00 AM', n);
      expect(t).toBe("Your route reaches Humility on Fri, Dec 11 at 10:00 AM, then moves straight on. This plans a longer stay, from then until your next Humility TE.");
    }
  });
  it('is approved (Jordan, 9 Dec 2026), no longer a draft', () => {
    expect(PASS_THROUGH_STOP_DRAFT).toBe(false);
  });
});

describe('the pass-through case is off while its wording is a draft (orchestrator, 9 Dec 2026: no unapproved wording on beta)', () => {
  it('passThroughOn is the tick AND an approved line', () => {
    expect(passThroughOn(false)).toBe(false);
    expect(passThroughOn(true)).toBe(!PASS_THROUGH_STOP_DRAFT);
  });
  it('with the flag false and the tick on the case is on; with the tick off it is off', () => {
    expect(passThroughOn(true)).toBe(true);
    expect(passThroughOn(false)).toBe(false);
  });
  it('useNowPage reads it before handing the pass-through to humilityStopOf', () => {
    const page = readFileSync(new URL('../composables/useNowPage.ts', import.meta.url), 'utf8');
    expect(page).toMatch(/passThroughOn\(passThroughCardOn\.value\)/);
  });
});
