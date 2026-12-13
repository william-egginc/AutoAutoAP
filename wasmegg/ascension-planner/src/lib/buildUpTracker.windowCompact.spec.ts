/**
 * THE KEPT PLAN AND THE WINDOW (wireframes/research-bundles-proposal-2026-12-12.md section 5, spec 3): `compactPlan` keeps what the
 * window reads (`gain`, `payback`) while it still drops `cost` and `detail`; a plan kept before the fields existed groups at 5 minutes
 * and has no payback to show.
 */
import { describe, expect, it } from 'vitest';
import type { BuildUpAction, BuildUpPlan } from '@/search/buildUpActions';
import { buildUpTracker, compactPlan, windowFor } from './buildUpTracker';
import { NO_BUY_TIME, mt, ZONE } from './buildUpTracker.fixture';

const T = mt(11, 3, 9, 0);
const buy = (t: number, id: string, extra: Partial<BuildUpAction> = {}): BuildUpAction => ({ t, kind: 'research', label: id, id, fromLevel: 0, level: 1, cost: 5e12, detail: 'buy_research', ...extra });
const planOf = (actions: BuildUpAction[]): BuildUpPlan => ({ actions, startedAt: T, siloSeconds: 0 }) as unknown as BuildUpPlan;

describe('compactPlan keeps the payback the window reads', () => {
  it('gain and payback stay; cost and detail go', () => {
    const kept = compactPlan(planOf([buy(T, 'comfy_nests', { gain: 2e9, payback: 2500 })]));
    const a = kept.actions[0];
    expect(a.gain).toBe(2e9);
    expect(a.payback).toBe(2500);
    expect(a.cost).toBeUndefined();
    expect(a.detail).toBeUndefined();
  });
  it('a kept plan reads back to the same windows (a long payback keeps its long window)', () => {
    const live = buy(T, 'comfy_nests', { gain: 1, payback: 20 * 3600 });
    const kept = compactPlan(planOf([live])).actions[0];
    expect(windowFor(kept)).toBe(windowFor(live));
    expect(windowFor(kept)).toBe(3600);
  });
});

describe('a plan kept before the field existed', () => {
  const run = (actions: BuildUpAction[]) =>
    buildUpTracker({ actions, zone: ZONE, hours: null, siloSeconds: 0, startSilos: 1, startEgg: 'curiosity', now: T - 3600, ...NO_BUY_TIME });
  const checkIns = (actions: BuildUpAction[]) => [...new Set(run(actions).lines.filter(l => l.kind === 'research').map(l => l.at))];
  it('groups at 5 minutes and no buy carries a payback', () => {
    const old = compactPlan(planOf([buy(T, 'comfy_nests'), buy(T + 4 * 60, 'chrystal_shells'), buy(T + 20 * 60, 'improved_genetics')])).actions;
    expect(old.every(a => a.payback === undefined && a.gain === undefined)).toBe(true);
    expect(old.map(windowFor)).toEqual([300, 300, 300]);
    // Two inside the first 5 minutes, one on its own (checked in at its window's end).
    expect(checkIns(old)).toEqual([T + 300, T + 20 * 60 + 300]);
  });
});
