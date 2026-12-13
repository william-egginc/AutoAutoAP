/**
 * THE TRACKER PACKAGE (Jordan, 6 Dec 2026, from notes/review-research-buying-2026-12-06.md): buying takes time, and the
 * last minutes of a sale are protected.
 *
 *  1. BUYING TIME. A check-in lasts BUY_SECONDS_PER_LEVEL per level it buys (+ BUY_SECONDS_PER_NAME per name, and the other kinds'
 *     times: buildUpTracker.buytime.spec.ts; here the mechanism runs on its own numbers, half a second a level and nothing else). The 60 s gap starts when the buying ENDS; "offline N" counts from there; later check-ins move later. At an
 *     hours boundary a check-in starts only when awake and is let finish. A buy inside a sale that would fall in the previous
 *     check-in's buying joins it (no two check-ins at once). The sale-end tight test uses the check-in's END.
 *  2. SALE-END PROTECTION. TIGHT_SALE_SECONDS = 30 min. In a tight check-in the sale-priced names go first (ahead of game order)
 *     with a tag; one tag at the line's end when every name is. The warning line says "Buy the marked ones first".
 * Fixed clock, placeholder actions. The words are PLACEHOLDERS (Words/Jordan), in lib/buildUpWords.ts.
 */
import { describe, expect, it } from 'vitest';
import {
  BUY_SECONDS_PER_LEVEL,
  BUY_SECONDS_PER_NAME,
  TIGHT_SALE_SECONDS,
  buildUpTracker,
  buySeconds,
  researchParts,
  type TrackerResult, CHECK_IN_GAP } from './buildUpTracker';
// These pin what they pin under the pre-window 60 s rule (`gapSeconds`): the check-in window (13 Dec 2026) is pinned in buildUpTracker.window.spec.ts.
import { HOURS, mt, NO_BUY_TIME, ZONE } from './buildUpTracker.fixture';
import { SALE_TIGHT_TAG, tightSaleWords } from './buildUpWords';
import type { BuildUpAction } from '@/search/buildUpActions';

const NOW = mt(10, 29, 12, 0);
const buy = (t: number, id: string, label: string, from: number, to: number): BuildUpAction => ({ t, kind: 'research', label, id, fromLevel: from, level: to });
/** The mechanism is specced with explicit numbers (half a second a level, nothing a name), so it holds whatever the calibration
 *  is; the defaults are pinned on their own below. */
const MECH = { ...NO_BUY_TIME, buySecondsPerLevel: 0.5 };
const run = (actions: BuildUpAction[], over: Partial<Parameters<typeof buildUpTracker>[0]> = {}): TrackerResult =>
  buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions, zone: ZONE, hours: null, now: NOW, ...MECH, ...over });
const at = (r: TrackerResult) => r.checkIns.map(c => c.at);

describe('buying time', () => {
  it('measured on a played-through ascension (8 Dec 2026): a level every 1/65 s, 1.4 s a name (the rest: buildUpTracker.buytime.spec.ts)', () => {
    expect(BUY_SECONDS_PER_LEVEL).toBeCloseTo(1 / 65, 10);
    expect(BUY_SECONDS_PER_NAME).toBe(1.4);
  });
  it('the defaults: a C1-sized check-in (30 names, 1,418 levels) takes about 1.1 minutes', () => {
    const items = Array.from({ length: 30 }, (_, i) => buy(mt(10, 29, 12, 0), `zz_id_${i}`, `Name ${i}`, 0, i < 29 ? 47 : 55));
    const levels = items.reduce((n, a) => n + ((a.level ?? 0) - (a.fromLevel ?? 0)), 0);
    expect(levels).toBe(1418);
    const next = buy(mt(10, 29, 12, 20), 'zz_after', 'After', 0, 1);
    const r = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: [...items, next], zone: ZONE, hours: null, now: NOW });
    // 1.5 s to open Research + 30 names x 1.4 s + 1,418 levels / 65 = 65.3 s; the next check-in is 60 s after that at most (planned 20 minutes later).
    expect(buySeconds(items, BUY_SECONDS_PER_LEVEL, BUY_SECONDS_PER_NAME)).toBeCloseTo(1.5 + 42 + 1418 / 65, 2);
    expect(at(r)).toEqual([mt(10, 29, 12, 0), mt(10, 29, 12, 20)]);
    const dense = buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions: [...items, buy(mt(10, 29, 12, 1), 'zz_after', 'After', 0, 1)], zone: ZONE, hours: null, now: NOW });
    expect(at(dense)[1] - at(dense)[0]).toBeCloseTo(1.5 + 42 + 1418 / 65 + 60, 1);
  });
  const T0 = mt(10, 29, 12, 0, 0);
  const a120 = buy(T0, 'comfy_nests', 'Comfortable Nests', 0, 120); // 120 levels = 60 s
  it('the next check-in is after the buying plus the 60 s gap: 120 levels push one planned 90 s later to 120 s', () => {
    const b = buy(T0 + 90, 'excitable_chickens', 'Excitable Chickens', 0, 1);
    expect(at(run([a120, b]))).toEqual([T0, T0 + 120]);
    // With no buying time it is as before: 90 s.
    expect(at(run([a120, b], { buySecondsPerLevel: 0 }))).toEqual([T0, T0 + 90]);
  });
  it('a check-in that buys nothing but other things takes no time (research levels only)', () => {
    const train: BuildUpAction = { t: T0, kind: 'vehicle', label: 'train', slot: 0, itemId: 11, level: 1 };
    const b = buy(T0 + 90, 'excitable_chickens', 'Excitable Chickens', 0, 1);
    expect(at(run([train, b]))).toEqual([T0, T0 + 90]);
  });
  it('"offline N" counts from the end of the buying, not from the start', () => {
    const b = buy(T0 + 150, 'excitable_chickens', 'Excitable Chickens', 0, 1);
    const tail = (r: TrackerResult) => r.lines.filter(l => l.checkIn === 0).pop()!.tail;
    expect(tail(run([a120, b]))).toBe('offline 1 min'); // buying ends at +60, next at +150: 90 s, shown as the minutes written
    expect(tail(run([a120, b], { buySecondsPerLevel: 0 }))).toBe('offline 2 min');
  });
  it('per name is its own constant', () => {
    const b = buy(T0 + 90, 'excitable_chickens', 'Excitable Chickens', 0, 1);
    // 120 levels x 0 + 1 name x 30 s = 30 s: the next check-in is at the planned 90 s (30 + 60).
    expect(at(run([a120, b], { buySecondsPerLevel: 0, buySecondsPerName: 30 }))).toEqual([T0, T0 + 90]);
    expect(at(run([a120, b], { buySecondsPerLevel: 0, buySecondsPerName: 45 }))).toEqual([T0, T0 + 105]);
  });
  it('hours: a check-in starts only if awake and is let finish; the next is the morning', () => {
    const start = mt(10, 29, 0, 59, 0); // 0:59 AM, awake until 1:00 AM
    const a = buy(start, 'comfy_nests', 'Comfortable Nests', 0, 120); // ends 1:00 AM
    const b = buy(mt(10, 29, 1, 0, 30), 'excitable_chickens', 'Excitable Chickens', 0, 1);
    expect(at(run([a, b], { hours: HOURS }))).toEqual([start, mt(10, 29, 7, 0)]);
  });
  it('a sale buy that would fall while the previous check-in is still buying joins it (never two at once)', () => {
    const a = buy(mt(10, 31, 9, 55, 0), 'comfy_nests', 'Comfortable Nests', 0, 1000); // 500 s: ends 10:03:20, past the 10:00 sale end
    const b = buy(mt(10, 31, 9, 56, 0), 'excitable_chickens', 'Excitable Chickens', 0, 1);
    const r = run([a, b], { now: mt(10, 31, 9, 0) });
    expect(at(r)).toEqual([mt(10, 31, 9, 55, 0)]);
    expect(r.lines.find(l => l.kind === 'research')!.text).toContain('Excitable Chickens');
  });
});

describe('the sale-end window', () => {
  it('is 30 minutes', () => {
    expect(TIGHT_SALE_SECONDS).toBe(30 * 60);
  });
  const SALE_END = mt(10, 31, 10, 0);
  const warn = (r: TrackerResult) => r.lines.find(l => l.text.startsWith('Tight:'));
  it('a check-in 20 minutes before the end is tight now (it was not, at 15)', () => {
    const r = run([buy(SALE_END - 20 * 60, 'comfy_nests', 'Comfortable Nests', 0, 1)], { now: mt(10, 31, 9, 0) });
    expect(warn(r)?.text).toBe(tightSaleWords('10:00 AM'));
  });
  it('the test uses the END of the check-in: it starts 30.5 minutes out and its buying ends inside the window', () => {
    const start = SALE_END - 30 * 60 - 30;
    const a = buy(start, 'comfy_nests', 'Comfortable Nests', 0, 120); // 60 s: ends 29.5 minutes before the end
    expect(warn(run([a], { now: mt(10, 31, 9, 0) }))).toBeDefined();
    expect(warn(run([a], { now: mt(10, 31, 9, 0), buySecondsPerLevel: 0 }))).toBeUndefined();
  });
  it('the words are the draft 1a, the "marked ones", in lib/buildUpWords.ts', () => {
    expect(tightSaleWords('10:00 AM')).toBe('Tight: the sale ends at 10:00 AM. Buy the marked ones first: after that they cost 3.3 times as much.');
    expect(SALE_TIGHT_TAG).toBe('Before the sale ends');
  });
  it('every name tight: one tag at the end of the line, the parts plain, `tight` all true', () => {
    const r = run(
      [buy(SALE_END - 20 * 60, 'comfy_nests', 'Comfortable Nests', 0, 1), buy(SALE_END - 20 * 60, 'excitable_chickens', 'Excitable Chickens', 0, 1)],
      { now: mt(10, 31, 9, 0) }
    );
    const l = r.lines.find(x => x.kind === 'research')!;
    expect(l.text).toBe(`buy Comfortable Nests (0 → 1), Excitable Chickens (0 → 1) (${SALE_TIGHT_TAG})`);
    expect(l.parts).toEqual(['Comfortable Nests (0 → 1)', 'Excitable Chickens (0 → 1)']);
    expect(l.tight).toEqual([true, true]);
  });
  it('outside the window: no tag, no `tight`', () => {
    const r = run([buy(SALE_END - 3 * 3600, 'comfy_nests', 'Comfortable Nests', 0, 1)], { now: mt(10, 31, 6, 0) });
    const l = r.lines.find(x => x.kind === 'research')!;
    expect(l.text).not.toContain(SALE_TIGHT_TAG);
    expect(l.tight).toBeUndefined();
  });
});

describe('researchParts: tight names first, then the game order', () => {
  const SALE = mt(10, 30, 12, 0); // inside Fri's sale
  const OUT = mt(10, 29, 12, 0); // before it
  const tightOf = (a: BuildUpAction) => a.t === SALE;
  it('a sale-priced name goes ahead of earlier game order and is flagged', () => {
    const ps = researchParts(
      [buy(OUT, 'comfy_nests', 'Comfortable Nests', 0, 1), buy(SALE, 'improved_genetics', 'Improved Genetics', 0, 1)],
      new Set(),
      tightOf
    );
    expect(ps.map(p => p.id)).toEqual(['improved_genetics', 'comfy_nests']);
    expect(ps.map(p => p.tight)).toEqual([true, false]);
  });
  it('among the tight ones, the game order; among the rest, the game order', () => {
    const ps = researchParts(
      [
        buy(OUT, 'improved_genetics', 'Improved Genetics', 0, 1),
        buy(SALE, 'lightweight_boxes', 'Lightweight Boxes', 0, 1),
        buy(OUT, 'comfy_nests', 'Comfortable Nests', 0, 1),
        buy(SALE, 'compact_incubators', 'Compact Incubators', 0, 1),
      ],
      new Set(),
      tightOf
    );
    expect(ps.map(p => p.id)).toEqual(['compact_incubators', 'lightweight_boxes', 'comfy_nests', 'improved_genetics']);
  });
  it('no predicate: the game order, nothing flagged (as before)', () => {
    const ps = researchParts([buy(OUT, 'improved_genetics', 'Improved Genetics', 0, 1), buy(OUT, 'comfy_nests', 'Comfortable Nests', 0, 1)], new Set());
    expect(ps.map(p => p.id)).toEqual(['comfy_nests', 'improved_genetics']);
    expect(ps.every(p => !p.tight)).toBe(true);
  });
});
