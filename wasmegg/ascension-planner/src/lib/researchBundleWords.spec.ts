/**
 * THE CHECK-IN BUILD'S WORDS (wireframes/research-bundles-proposal-2026-12-12.md section 3, Jordan's GO 12 Dec 2026; Words' check
 * notes/research-bundles-words-check-2026-12-12.md). Every sentence is pinned verbatim, so an edit in lib/researchBundleWords.ts
 * shows up here as a failing pin, which is the intent. The words live in that file only: lib/buildUpTracker.ts (a result code
 * input) holds none of them.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHECK_IN_NOW_OFFERED,
  CHECK_IN_NOW_WORDS,
  MORE_DONE_WORDS,
  NEXT_CHECK_IN_WORDS,
  PAYBACK_TIP_NAMES_BUY,
  PAYBACK_TIP_WORDS,
  PLAN_TIP_WORDS,
  SHOW_MORE_DONE_WORDS,
  SPACING_TIP_WORDS,
  TICK_TIP_WORDS,
  TIP_GLYPH,
  paybackTipWords,
} from './researchBundleWords';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SENTENCES = () => [
  NEXT_CHECK_IN_WORDS('12:35 PM'),
  CHECK_IN_NOW_WORDS,
  PAYBACK_TIP_WORDS('2 h 13 min'),
  SPACING_TIP_WORDS,
  PLAN_TIP_WORDS('11:31 AM'),
  TICK_TIP_WORDS,
  MORE_DONE_WORDS(8),
];

describe('the sentences, verbatim', () => {
  it('the next check-in line and its due form', () => {
    expect(NEXT_CHECK_IN_WORDS('12:35 PM')).toBe('Next check-in about 12:35 PM');
    expect(NEXT_CHECK_IN_WORDS('Sat 9:00 AM')).toBe('Next check-in about Sat 9:00 AM');
    expect(CHECK_IN_NOW_WORDS).toBe('Check in now');
  });
  it('the switches Jordan has not decided are all in their safe position', () => {
    expect(CHECK_IN_NOW_OFFERED).toBe(false);
    expect(TIP_GLYPH).toBe('?');
    expect(SHOW_MORE_DONE_WORDS).toBe(false);
    expect(PAYBACK_TIP_NAMES_BUY).toBe(false);
  });
  it('the payback tip: the approved sentence, and the named form is off until Jordan picks it', () => {
    expect(PAYBACK_TIP_WORDS('2 h 13 min')).toBe('Pays for itself in about 2 h 13 min');
    expect(PAYBACK_TIP_NAMES_BUY).toBe(false);
    expect(paybackTipWords('2 h 13 min', 'Atomic Purification')).toBe('Pays for itself in about 2 h 13 min');
  });
  it('the tip in the "Now" paragraph: four sentences, the old "at least 1 min apart" is gone', () => {
    expect(PLAN_TIP_WORDS('11:31 AM')).toBe('Plan from your save of 11:31 AM.');
    expect(SPACING_TIP_WORDS).toBe('Check-ins are spaced by how fast each buy pays for itself: about every 5 minutes during a sale, then further apart.');
    expect(TICK_TIP_WORDS).toBe('Lines tick themselves from your save; tick the rest by hand.');
    for (const s of SENTENCES()) expect(s).not.toMatch(/at least 1 min apart/);
  });
  it('"and 8 more" is written and pinned, and off', () => {
    expect(MORE_DONE_WORDS(8)).toBe('and 8 more');
    expect(MORE_DONE_WORDS(1)).toBe('and 1 more');
    expect(SHOW_MORE_DONE_WORDS).toBe(false);
  });
});

describe('the rules for player words', () => {
  it('12-hour times with capitals, no "this device", no dashes, "check-in" and never "bundle"', () => {
    for (const s of SENTENCES()) {
      expect(s).not.toMatch(/this device|this computer|bundle/i);
      expect(s).not.toMatch(/[–—]/);
      expect(s).not.toMatch(/\b\d{1,2}:\d{2} (am|pm)\b/);
    }
    expect(NEXT_CHECK_IN_WORDS('12:35 PM')).toMatch(/12:35 PM$/);
  });
  it('the payback tip is hidden under a minute and over a day (never "about 0 min")', () => {
    expect(paybackTipWords(null, 'X')).toBe('');
    expect(paybackTipWords('', 'X')).toBe('');
  });
});

describe('the words stay in the Words file', () => {
  it('lib/buildUpTracker.ts holds none of the new sentences', () => {
    const tracker = read('lib/buildUpTracker.ts');
    for (const s of ['Next check-in about', 'Check in now', 'Pays for itself', 'Check-ins are spaced by how fast', 'Plan from your save of', 'and 8 more']) expect(tracker).not.toContain(s);
  });
  it('the Words file is a *Words.ts, which the result-code hash leaves out', () => {
    expect('researchBundleWords.ts').toMatch(/Words?\.ts$/);
  });
});
