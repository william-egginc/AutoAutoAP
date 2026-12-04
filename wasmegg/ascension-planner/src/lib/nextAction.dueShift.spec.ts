/**
 * NEXT STEP LEADS WITH A SHIFT THAT IS DUE (4 Dec 2026, QA on Willsalt's 5:40 PM save): the C3 shift to Curiosity was due and the
 * events list said "Not done yet (due 5:45 PM)", but Next step read "Buy research now, until Saturday 12:06 AM": `nextAction` looked
 * only for shifts after now, so the due one was skipped, and the buy window ran to the shift after it. The save's egg says whether a
 * shift is made (as `planEvents` reads it): a due shift whose egg the save is not on is not made, and it is the step.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextAction, nextActionWords, nextBuyBefore, type ActionLeg } from './nextAction';
import type { TrackerLine } from './buildUpTracker';

const H = 3600;
const T0 = Date.parse('2027-01-04T17:00:00Z') / 1000;
const leg: ActionLeg = {
  to: 226,
  endTE: 227,
  start: T0,
  end: T0 + 40 * H,
  buildEnd: T0,
  simulated: true,
  live: true,
  shifts: [
    { at: T0 + 1 * H, egg: 'kindness' },
    { at: T0 + 2 * H, egg: 'curiosity' },
    { at: T0 + 10 * H, egg: 'humility' },
  ],
};
const step = (now: number, saveEgg?: string | null) => nextAction({ now, leg, last: false, saveEgg });

describe('a shift that is due and not made leads', () => {
  it('past its time with the save still on the egg before it: that shift, due', () => {
    expect(step(T0 + 2.2 * H, 'kindness')).toEqual({ kind: 'shift', egg: 'curiosity', at: T0 + 2 * H, due: true });
  });
  it('the first of two due shifts leads, in order', () => {
    expect(step(T0 + 3 * H, 'integrity')).toEqual({ kind: 'shift', egg: 'kindness', at: T0 + 1 * H, due: true });
  });
  it('a shift the save shows made is not due: the next one ahead', () => {
    expect(step(T0 + 2.2 * H, 'curiosity')).toEqual({ kind: 'shift', egg: 'humility', at: T0 + 10 * H });
  });
  it('a later due shift made means the earlier one is too', () => {
    expect(step(T0 + 3 * H, 'curiosity')).toEqual({ kind: 'shift', egg: 'humility', at: T0 + 10 * H });
  });
  it('no save egg known: as before (shifts ahead only)', () => {
    expect(step(T0 + 2.2 * H)).toEqual({ kind: 'shift', egg: 'humility', at: T0 + 10 * H });
  });
  it('words: "now", no time', () => {
    const a = step(T0 + 2.2 * H, 'kindness')!;
    expect(nextActionWords(a, () => 'never said')).toBe('Shift to Curiosity now');
  });
  it('no research buy is put in front of a shift that is due', () => {
    const a = step(T0 + 2.2 * H, 'kindness')!;
    const buy = { key: 'r1', kind: 'research', tickable: true, at: T0 + 1.5 * H } as unknown as TrackerLine;
    expect(nextBuyBefore(a, [buy], new Set(), T0 + 2.2 * H)).toBeNull();
  });
});

describe('Right now gives nextAction the save\'s egg', () => {
  it('useNowPage passes saveEgg when there is a save', () => {
    const src = readFileSync(new URL('../composables/useNowPage.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/saveEgg: hasSave\.value \? currentEgg\.value : null/);
  });
});
