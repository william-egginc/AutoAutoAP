/**
 * search/buildUpActions.ts `toBuildUpActions`: a research buy is flagged `cheap` when it cost 10 s of the farm's income
 * or less (the opening sweep's threshold, auto/shifts/c3.ts OPENING_SMART_BUY_THRESHOLD_SECONDS, read-only), the income
 * being the engine's `offlineEarnings` just before the buy (the previous action's end state). Placeholder actions.
 */
import { describe, expect, it } from 'vitest';
import type { Action } from '@/types/actions/meta';
import { CHEAP_SWEEP_SECONDS, toBuildUpActions } from './buildUpActions';

const START = 1_800_000_000;
let step = 0;
function act(type: string, payload: Record<string, unknown>, cost: number, rate: number): Action {
  step += 10;
  return { type, payload, cost, endState: { lastStepTime: step, offlineEarnings: rate } } as unknown as Action;
}
const buy = (id: string, from: number, cost: number, rateAfter = 1e10) =>
  act('buy_research', { researchId: id, fromLevel: from, toLevel: from + 1 }, cost, rateAfter);

describe('toBuildUpActions: cheap buys', () => {
  it('the threshold is the opening sweep\'s 10 s', () => {
    expect(CHEAP_SWEEP_SECONDS).toBe(10);
  });

  it('cost at most 10 s of the income just before the buy: cheap; more: not', () => {
    step = 0;
    const list = toBuildUpActions(
      [
        act('notification', {}, 0, 1e10), // the sweep's note: the farm's income at the sweep's start
        buy('neural_linking', 24, 5e10), // 5 s
        buy('neural_linking', 25, 1e11), // exactly 10 s
        buy('timeline_diversion', 39, 2e11), // 20 s
      ],
      START
    );
    const r = list.filter(a => a.kind === 'research');
    expect(r.map(a => a.cheap ?? false)).toEqual([true, true, false]);
  });

  it('the income is the one BEFORE the buy, not after it', () => {
    step = 0;
    const list = toBuildUpActions([act('notification', {}, 0, 1e9), buy('neural_linking', 24, 5e10, 1e12)], START);
    expect(list.find(a => a.kind === 'research')!.cheap).toBeUndefined();
  });

  it('no income known before the buy (first action, or no earnings): not flagged', () => {
    step = 0;
    expect(toBuildUpActions([buy('neural_linking', 24, 1)], START)[0].cheap).toBeUndefined();
    step = 0;
    expect(toBuildUpActions([act('notification', {}, 0, 0), buy('neural_linking', 24, 1)], START)[1].cheap).toBeUndefined();
  });

  it('only research is flagged', () => {
    step = 0;
    const list = toBuildUpActions([act('notification', {}, 0, 1e10), act('buy_silo', { fromCount: 1, toCount: 2 }, 1, 1e10)], START);
    expect(list.every(a => a.cheap === undefined)).toBe(true);
  });
});

describe('toBuildUpActions: waits that end on a sale or 2x end (Joo 38bf12db)', () => {
  it('wait_for_research_sale_end and wait_for_earnings_boost_end are listed as waits with their seconds', () => {
    step = 0;
    const list = toBuildUpActions(
      [
        act('wait_for_research_sale_end', { totalTimeSeconds: 0.5 }, 0, 1e10),
        act('wait_for_earnings_boost_end', { totalTimeSeconds: 3600 }, 0, 1e10),
      ],
      START
    );
    expect(list.map(a => [a.kind, a.id, (a as { seconds?: number }).seconds])).toEqual([
      ['wait', 'wait_for_research_sale_end', 0.5],
      ['wait', 'wait_for_earnings_boost_end', 3600],
    ]);
  });
});

describe('toBuildUpActions: gain (offline earnings per second a research buy adds; the check-in build\'s payback, 13 Dec 2026)', () => {
  const only = (list: ReturnType<typeof toBuildUpActions>) => list.filter(a => a.kind === 'research');
  it('is the income after the buy minus the income just before it', () => {
    step = 0;
    const list = only(toBuildUpActions([act('notification', {}, 0, 1e10), buy('neural_linking', 24, 5e10, 1.5e10), buy('neural_linking', 25, 5e10, 1.6e10)], START));
    expect(list.map(a => a.gain)).toEqual([5e9, expect.closeTo(1e9, 0)]);
    // payback = cost / gain, whole seconds: 5e10 / 5e9 = 10 s, 5e10 / 1e9 = 50 s.
    expect(list.map(a => a.payback)).toEqual([10, 50]);
  });
  it('is absent when the buy adds nothing (delivery research) or the income is unknown before it', () => {
    step = 0;
    expect(only(toBuildUpActions([act('notification', {}, 0, 1e10), buy('neural_linking', 24, 5e10, 1e10)], START))[0].gain).toBeUndefined();
    step = 0;
    expect(only(toBuildUpActions([buy('neural_linking', 24, 5e10, 2e10)], START))[0].gain).toBeUndefined();
    step = 0;
    expect(only(toBuildUpActions([act('notification', {}, 0, 1e10), buy('neural_linking', 24, 5e10, 5e9)], START))[0].gain).toBeUndefined();
  });
  it('is only on research buys; cheap and cost are unchanged', () => {
    step = 0;
    const list = toBuildUpActions([act('notification', {}, 0, 1e10), buy('neural_linking', 24, 5e10, 1.5e10)], START);
    for (const a of list.filter(a => a.kind !== 'research')) expect(a.gain).toBeUndefined();
    expect(only(list)[0].cheap).toBe(true);
    expect(only(list)[0].cost).toBe(5e10);
  });
});
