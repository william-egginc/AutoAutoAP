/**
 * "AND 8 MORE" ON A DONE ROW (wireframes/research-bundles-proposal-2026-12-12.md section 6; PENDING JORDAN, so it is OFF). A done row after a
 * late visit would show the first 3 names and "and 8 more" instead of all 11. With the switch off a done row reads exactly as it does now; the
 * words and the shortening are written and pinned here so turning it on is the one constant in lib/researchBundleWords.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { doneRangesShown, DONE_NAMES_SHOWN } from './buildUpMoreDone';
import { SHOW_MORE_DONE_WORDS } from './researchBundleWords';

const names = (n: number) => Array.from({ length: n }, (_, i) => `R${i + 1} (0 → 1)`);

describe('doneRangesShown', () => {
  it('the switch is off, and off means every name', () => {
    expect(SHOW_MORE_DONE_WORDS).toBe(false);
    expect(doneRangesShown(names(11))).toEqual(names(11));
  });
  it('on: the first 3 names, then "and 8 more"', () => {
    expect(DONE_NAMES_SHOWN).toBe(3);
    expect(doneRangesShown(names(11), true)).toEqual([...names(11).slice(0, 3), 'and 8 more']);
  });
  it('on: "and 1 more" reads right too (3 shown plus 1)', () => {
    expect(doneRangesShown(names(4), true)).toEqual([...names(4).slice(0, 3), 'and 1 more']);
  });
  it('on: 3 names or fewer are left alone', () => {
    for (const n of [0, 1, 2, 3]) expect(doneRangesShown(names(n), true)).toEqual(names(n));
  });
  it('never drops a name without saying how many', () => {
    for (let n = 4; n < 30; n++) {
      const out = doneRangesShown(names(n), true);
      expect(out).toHaveLength(4);
      expect(out[3]).toBe(`and ${n - 3} more`);
    }
  });
});

describe('the done rows use it', () => {
  const vue = readFileSync(new URL('../components/myruns/BuildUpTracker.vue', import.meta.url), 'utf8');
  it('both the done run and the done day go through doneRangesShown', () => {
    expect(vue).toMatch(/function doneDayWords[\s\S]*?doneRangesShown\(w\.research\.map\(r => r\.words\)\)/);
    expect(vue).toMatch(/function runWords[\s\S]*?doneRangesShown\(w\.research\.map\(r => r\.words\)\)/);
  });
});
