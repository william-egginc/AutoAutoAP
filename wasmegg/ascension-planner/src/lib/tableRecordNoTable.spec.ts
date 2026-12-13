/**
 * The table record's `noTable` (Jordan, 12 Dec 2026, "critical"): it said no table is listed for the player's OWN delivery
 * set, so a nearest table answering (R10: a set table that is not theirs) still sent noTable true. It now says whether a
 * table of the set answered, exact or nearest. Page side only: src/search (the result-code hash) is not touched; the
 * answer's url already says it (`delivery:` is a set table's composite, a maxed table moved to the gear is not).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deliveryUrl, gearShiftUrl } from '@/search/precomputedTable';
import { setTableAnswered, withSetTableAnswered } from './tablePick';

const maxed = 'https://x.example/precompute/maxed.bin';
const nearest = deliveryUrl('https://x.example/precompute/gear-ab.v2.bin', '1,1,1,1', maxed, '', 120);

describe('setTableAnswered: a table of the delivery sets answered', () => {
  it('a delivery composite (exact or nearest) is one; the maxed table, moved or not, and an own table are not', () => {
    expect(setTableAnswered(nearest)).toBe(true);
    expect(setTableAnswered(maxed)).toBe(false);
    expect(setTableAnswered(gearShiftUrl(maxed, '1,1,1,1'))).toBe(false);
    expect(setTableAnswered('https://x.example/precompute/acct-ab.v2.bin')).toBe(false);
    expect(setTableAnswered('')).toBe(false);
  });
});

describe('withSetTableAnswered: the record never says no table when one answered', () => {
  it('noTable true becomes false when a set table answered, nothing else changes', () => {
    expect(withSetTableAnswered({ delivery: 'T4L-T4E-T4L', noTable: true }, nearest)).toEqual({ delivery: 'T4L-T4E-T4L', noTable: false });
  });
  it('noTable stays true (their set has none) when the maxed table answered, and absent stays absent', () => {
    expect(withSetTableAnswered({ noTable: true }, maxed)).toEqual({ noTable: true });
    expect(withSetTableAnswered<{ delivery: string; noTable?: boolean }>({ delivery: 'T4L-T4E-T4L' }, maxed)).toEqual({ delivery: 'T4L-T4E-T4L' });
  });
  it('no gear stamp stays none', () => {
    expect(withSetTableAnswered(null, nearest)).toBeNull();
  });
});

describe('the page uses it where the answer is chosen, and src/search is untouched', () => {
  it('InstantRoute keeps the corrected gear', () => {
    const src = readFileSync(new URL('../components/auto/InstantRoute.vue', import.meta.url), 'utf8');
    expect(src).toMatch(/keptGear\.value = withSetTableAnswered\(choice\.playerGear \?\? null, url\);/);
  });
});

describe('the ping says `nearest` when a set table answered that is not their own set\'s', () => {
  it('PickKind and the kept-pick reader take it, and InstantRoute sends it in both places', () => {
    const tp = readFileSync(new URL('./tablePick.ts', import.meta.url), 'utf8');
    expect(tp).toMatch(/'own' \| 'gear' \| 'delivery' \| 'maxed' \| 'nearest'/);
    const src = readFileSync(new URL('../components/auto/InstantRoute.vue', import.meta.url), 'utf8');
    expect((src.match(/deliveryUsed\.value \? 'delivery' : setTableAnswered\(url\) \? 'nearest' : answerTable\.value/g) ?? []).length).toBe(2);
  });
});
