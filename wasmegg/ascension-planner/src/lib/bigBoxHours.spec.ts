/**
 * ASKING BY HOURS TOO (17 Dec 2026; player report: Custom 81 to 141, 4 boxes, 36,051 routes, about 43 h, no question because the
 * ask was by routes only, 100,000). Starting a run whose estimate is above 12 h asks once, above 48 h twice, whatever the route
 * count; the words are search/bigBox.ts's own (`bigBoxText`, `bigBoxSecondText`), unchanged. The rule lives in lib/bigBoxHours.ts,
 * outside the result-code hash.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bigBoxSecondText, bigBoxText, type BigBoxInput, type BigBoxQuestion } from '@/search/bigBox';
import { BIG_BOX_CONFIRM_HOURS, BIG_BOX_SECOND_CONFIRM_HOURS, bigBoxConfirmsFor, confirmBigBoxByHours } from './bigBoxHours';

const H = 3600;
const base: BigBoxInput = { routes: 36_051, seconds: 22 * H, workers: 8, basis: 'measured on this computer', device: 'this computer', where: 'site' };
const asker = (answers: boolean[]) => {
  const asked: BigBoxQuestion[] = [];
  return { asked, ask: async (q: BigBoxQuestion) => (asked.push(q), answers[asked.length - 1] ?? false) };
};
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('how many times a run asks', () => {
  it('the lines are 12 h and 48 h', () => {
    expect(BIG_BOX_CONFIRM_HOURS).toBe(12);
    expect(BIG_BOX_SECOND_CONFIRM_HOURS).toBe(48);
  });
  it('the player report: 36,051 routes at 22 h asks once (it asked nothing before)', () => {
    expect(bigBoxConfirmsFor(base)).toBe(1);
  });
  it('at or under 12 h and 100,000 routes: no question; strictly above asks', () => {
    expect(bigBoxConfirmsFor({ ...base, seconds: 12 * H })).toBe(0);
    expect(bigBoxConfirmsFor({ ...base, seconds: 12 * H + 1 })).toBe(1);
    expect(bigBoxConfirmsFor({ ...base, seconds: 5 * H })).toBe(0);
  });
  it('above 48 h asks twice, at exactly 48 h once', () => {
    expect(bigBoxConfirmsFor({ ...base, seconds: 48 * H })).toBe(1);
    expect(bigBoxConfirmsFor({ ...base, seconds: 48 * H + 1 })).toBe(2);
  });
  it('the route rule still holds, and the larger of the two wins', () => {
    expect(bigBoxConfirmsFor({ ...base, routes: 100_001, seconds: 1 * H })).toBe(1);
    expect(bigBoxConfirmsFor({ ...base, routes: 500_001, seconds: 1 * H })).toBe(2);
    expect(bigBoxConfirmsFor({ ...base, routes: 100_001, seconds: 60 * H })).toBe(2);
    expect(bigBoxConfirmsFor({ ...base, routes: 100_000, seconds: 1 * H })).toBe(0);
  });
  it('no estimate (null, 0, NaN, Infinity): the route rule alone, as before', () => {
    for (const seconds of [null, 0, NaN, Infinity]) {
      expect(bigBoxConfirmsFor({ ...base, seconds })).toBe(0);
      expect(bigBoxConfirmsFor({ ...base, routes: 200_000, seconds })).toBe(1);
    }
  });
});

describe('the flow, with the existing words', () => {
  it('22 h: one question with bigBoxText, yes starts', async () => {
    const a = asker([true]);
    expect(await confirmBigBoxByHours(base, a.ask)).toBe(true);
    expect(a.asked).toEqual([{ step: 1, text: bigBoxText(base) }]);
    expect(a.asked[0].text).toContain('about 22 hours');
  });
  it('a no starts nothing', async () => {
    expect(await confirmBigBoxByHours(base, asker([false]).ask)).toBe(false);
  });
  it('60 h: a second question with bigBoxSecondText, only after a yes', async () => {
    const input = { ...base, seconds: 60 * H };
    const no = asker([false]);
    expect(await confirmBigBoxByHours(input, no.ask)).toBe(false);
    expect(no.asked).toHaveLength(1);
    const both = asker([true, true]);
    expect(await confirmBigBoxByHours(input, both.ask)).toBe(true);
    expect(both.asked[1]).toEqual({ step: 2, text: bigBoxSecondText(60 * H) });
    expect(both.asked[1].text).toBe('This is a very big box: about 60 hours. Are you sure?');
  });
  it('under both lines: no question, starts', async () => {
    const a = asker([]);
    expect(await confirmBigBoxByHours({ ...base, seconds: 3 * H }, a.ask)).toBe(true);
    expect(a.asked).toEqual([]);
  });
});

describe('the site asks through it', () => {
  it('composables/useBigBoxConfirm.ts confirmBigBox goes through the hours flow, not the routes-only one', () => {
    const src = read('composables/useBigBoxConfirm.ts');
    expect(src).toContain("import { confirmBigBoxByHours } from '@/lib/bigBoxHours';");
    expect(src).toMatch(/export function confirmBigBox\(input: BigBoxInput\): Promise<boolean> \{\s+return confirmBigBoxByHours\(input, askBigBox\);/);
  });
  it('search/bigBox.ts is untouched by it (the result-code hash is not moved)', () => {
    expect(read('search/bigBox.ts')).not.toMatch(/BIG_BOX_CONFIRM_HOURS|bigBoxConfirmsFor/);
  });
});
