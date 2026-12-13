/**
 * THE CHECK-IN WINDOW (wireframes/research-bundles-proposal-2026-12-12.md sections 2 and 5, Jordan's GO 12 Dec 2026; display only).
 * A window opens at the plan's next research buy and lasts clamp(300 s, 5% of that buy's payback, 3600 s); the check-in is at the
 * window's END and takes every research buy inside it. The check-in is at the time of the LAST buy in the window (the cash then covers every line; a lone
 * buy is not delayed), never past the window's end (UI's reading, 13 Dec 2026; the literal "at the window end" is kept in the notes). A sale buy, a delivery research buy (no gain) and a buy with no payback known
 * get 5 minutes. A tier unlock, a sale end, a shift, a vehicle or a hab buy ends the bundle. A sale buy is never pushed past the
 * sale's end. `windowFor` is pure and exported so these pin it.
 */
import { describe, expect, it } from 'vitest';
import { getCommonResearches, TIER_UNLOCK_THRESHOLDS } from '@/calculations/commonResearch';
import type { BuildUpAction } from '@/search/buildUpActions';
import { buildUpTracker, windowFor, WINDOW_CHECK_IN, WINDOW_FLOOR_SECONDS, WINDOW_CAP_SECONDS } from './buildUpTracker';
import { tierOpeners } from './buildUpWindow';
import { NO_BUY_TIME, mt, ZONE } from './buildUpTracker.fixture';

const H = 3600;
const research = (t: number, id: string, from: number, payback?: number): BuildUpAction => ({
  t,
  kind: 'research',
  label: id,
  id,
  fromLevel: from,
  level: from + 1,
  ...(payback !== undefined ? { payback, gain: 1, cost: payback } : {}),
});
const run = (actions: BuildUpAction[], startLevels?: Record<string, number>, now = mt(11, 3, 8, 0), windowCheckIn: 'end' | 'last' = 'last') =>
  buildUpTracker({ actions, windowCheckIn, zone: ZONE, hours: null, siloSeconds: 0, startSilos: 1, startEgg: 'curiosity', now, ...NO_BUY_TIME, ...(startLevels ? { startLevels } : {}) });
const checkIns = (actions: BuildUpAction[], startLevels?: Record<string, number>, windowCheckIn: 'end' | 'last' = 'last') => [...new Set(run(actions, startLevels, mt(11, 3, 8, 0), windowCheckIn).lines.filter(l => l.kind === 'research').map(l => l.at))];

describe('windowFor: clamp(300 s, 5% of the payback, 3600 s)', () => {
  it('the constants are the spec\'s', () => {
    expect(WINDOW_FLOOR_SECONDS).toBe(300);
    expect(WINDOW_CAP_SECONDS).toBe(3600);
  });
  it('payback 1 h: 5% is 3 min, so the 5 minute floor', () => {
    expect(windowFor(research(mt(11, 3, 9, 0), 'comfy_nests', 1, 1 * H))).toBe(300);
  });
  it('payback 20 h: 5% is 60 min, exactly the cap', () => {
    expect(windowFor(research(mt(11, 3, 9, 0), 'comfy_nests', 1, 20 * H))).toBe(3600);
  });
  it('payback 100 h: the cap', () => {
    expect(windowFor(research(mt(11, 3, 9, 0), 'comfy_nests', 1, 100 * H))).toBe(3600);
  });
  it('a payback in between is 5% of it: 8 h is 24 min', () => {
    expect(windowFor(research(mt(11, 3, 9, 0), 'comfy_nests', 1, 8 * H))).toBe(1440);
  });
  it('a sale buy is 5 minutes whatever the payback', () => {
    expect(windowFor(research(mt(11, 6, 12, 0), 'comfy_nests', 1, 100 * H))).toBe(300);
  });
  it('delivery research (no gain) and a buy with no payback known are 5 minutes', () => {
    expect(windowFor(research(mt(11, 3, 9, 0), 'comfy_nests', 1))).toBe(300);
    expect(windowFor({ ...research(mt(11, 3, 9, 0), 'comfy_nests', 1, 100 * H), payback: undefined })).toBe(300);
    expect(windowFor({ ...research(mt(11, 3, 9, 0), 'comfy_nests', 1, 100 * H), payback: 0 })).toBe(300);
    expect(windowFor({ ...research(mt(11, 3, 9, 0), 'comfy_nests', 1, 100 * H), payback: NaN })).toBe(300);
  });
});

describe('the grouping: a buy inside the window joins it; the check-in is at the last buy in the window (never past the window end)', () => {
  const T = mt(11, 3, 9, 0);
  it('a buy inside the window joins, and both are checked in at the later one\'s time', () => {
    // payback 20 h: a 60 minute window from 9:00 AM; the second buy at 9:40 AM is inside.
    const at = checkIns([research(T, 'comfy_nests', 1, 20 * H), research(T + 40 * 60, 'chrystal_shells', 1, 20 * H)]);
    expect(at).toEqual([T + 40 * 60]);
  });
  it('a lone buy is checked in when it is due (no delay to the window\'s end)', () => {
    expect(checkIns([research(T, 'comfy_nests', 1, 20 * H)])).toEqual([T]);
  });
  it('a buy past the window starts the next one', () => {
    const at = checkIns([research(T, 'comfy_nests', 1, 20 * H), research(T + 70 * 60, 'chrystal_shells', 1, 20 * H)]);
    expect(at).toEqual([T, T + 70 * 60]);
  });
  it('with no payback known every buy is its own 5 minute window (older kept plan)', () => {
    const at = checkIns([research(T, 'comfy_nests', 1), research(T + 4 * 60, 'chrystal_shells', 1), research(T + 40 * 60, 'improved_genetics', 1)]);
    // 0:00 and 0:04 are inside the first 5 minutes; 0:40 is a window of its own.
    expect(at).toEqual([T + 4 * 60, T + 40 * 60]);
  });
});

describe('what ends a bundle', () => {
  const T = mt(11, 3, 9, 0);
  it('a shift ends it: buys before it are one check-in, a buy after it starts another', () => {
    const shift: BuildUpAction = { t: T + 20 * 60, kind: 'shift', label: 'shift to Humility', id: 'humility', detail: 'humility' } as BuildUpAction;
    const at = checkIns([research(T, 'comfy_nests', 1, 20 * H), research(T + 10 * 60, 'improved_genetics', 1, 20 * H), shift, research(T + 25 * 60, 'chrystal_shells', 1, 20 * H)]);
    expect(at).toEqual([T + 10 * 60, T + 25 * 60]);
  });
  it('a vehicle buy and a hab buy each end it', () => {
    for (const kind of ['vehicle', 'hab'] as const) {
      const other = { t: T + 20 * 60, kind, label: kind, slot: 0, itemId: 1, cost: 1 } as BuildUpAction;
      const at = checkIns([research(T, 'comfy_nests', 1, 20 * H), research(T + 10 * 60, 'improved_genetics', 1, 20 * H), other, research(T + 25 * 60, 'chrystal_shells', 1, 20 * H)]);
      expect(at).toEqual([T + 10 * 60, T + 25 * 60]);
    }
  });
  it('a tier unlock ends it: the buy that opens a tier is the last of its bundle', () => {
    const nests = getCommonResearches().find(r => r.id === 'comfy_nests')!;
    const need = TIER_UNLOCK_THRESHOLDS[nests.tier] ?? 0;
    // Tier (nests.tier + 1) opens when the levels in tiers 1..nests.tier reach `need`.
    const start = { comfy_nests: need - 1 } as Record<string, number>;
    const opener = research(T, 'comfy_nests', need - 1, 20 * H);
    const after = research(T + 10 * 60, 'chrystal_shells', 1, 20 * H);
    expect(tierOpeners(start, [opener, after]).has(opener)).toBe(true);
    expect(tierOpeners(start, [opener, after]).has(after)).toBe(false);
    const at = checkIns([opener, after], start);
    expect(at).toHaveLength(2);
  });
  it('a sale buy is never pushed past the sale\'s end (the 6 Nov save: a buy before the 10:00 AM sale end)', () => {
    const buys = [
      { t: mt(11, 6, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: true } as BuildUpAction,
      research(mt(11, 7, 9, 58), 'comfy_nests', 1, 100 * H),
      { t: mt(11, 7, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: false } as BuildUpAction,
    ];
    const at = checkIns(buys);
    expect(at[0]).toBeLessThanOrEqual(mt(11, 7, 10, 0));
    expect(at[0]).toBeGreaterThanOrEqual(mt(11, 7, 9, 58));
  });
});

describe('the literal reading: the check-in is at the window END (the default until Design confirms the last-buy reading)', () => {
  const T = mt(11, 3, 9, 0);
  it('the default is the spec as written', () => {
    expect(WINDOW_CHECK_IN).toBe('end');
  });
  it('buys inside the window are checked in at its end; a lone buy too', () => {
    expect(checkIns([research(T, 'comfy_nests', 1, 20 * H), research(T + 40 * 60, 'chrystal_shells', 1, 20 * H)], undefined, 'end')).toEqual([T + 3600]);
    expect(checkIns([research(T, 'comfy_nests', 1, 20 * H)], undefined, 'end')).toEqual([T + 3600]);
    expect(checkIns([research(T, 'comfy_nests', 1)], undefined, 'end')).toEqual([T + 300]);
  });
  it('a shift ends the bundle: the check-in is when it is due', () => {
    const shift = { t: T + 20 * 60, kind: 'shift', label: 'shift to Humility', id: 'humility', detail: 'humility' } as BuildUpAction;
    const at = checkIns([research(T, 'comfy_nests', 1, 20 * H), shift, research(T + 25 * 60, 'chrystal_shells', 1, 20 * H)], undefined, 'end');
    expect(at[0]).toBe(T + 20 * 60);
  });
});

describe('the sale-end exception under the literal reading', () => {
  it('a sale buy two minutes before the sale ends is checked in AT the sale end, not at its 5 minute window\'s end', () => {
    const buys = [
      { t: mt(11, 6, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: true } as BuildUpAction,
      research(mt(11, 7, 9, 58), 'comfy_nests', 1, 100 * H),
      { t: mt(11, 7, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: false } as BuildUpAction,
    ];
    expect(checkIns(buys, undefined, 'end')).toEqual([mt(11, 7, 10, 0)]);
  });
  it('a sale buy with room is checked in at its own window\'s end (5 minutes)', () => {
    const buys = [
      { t: mt(11, 6, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: true } as BuildUpAction,
      research(mt(11, 6, 12, 0), 'comfy_nests', 1, 100 * H),
    ];
    expect(checkIns(buys, undefined, 'end')).toEqual([mt(11, 6, 12, 5)]);
  });
  it('a buy before the sale starts does not join a window with a sale buy: the sale ends the bundle', () => {
    const buys = [
      research(mt(11, 6, 9, 50), 'comfy_nests', 1, 20 * H),
      { t: mt(11, 6, 10, 0), kind: 'event', label: 'research sale', id: 'research', on: true } as BuildUpAction,
      research(mt(11, 6, 10, 10), 'chrystal_shells', 1, 20 * H),
    ];
    expect(checkIns(buys)).toEqual([mt(11, 6, 9, 50), mt(11, 6, 10, 10)]);
  });
});
