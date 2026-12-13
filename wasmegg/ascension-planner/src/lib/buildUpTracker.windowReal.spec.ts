/**
 * THE WINDOW ON A REAL KEPT PLAN (wireframes/research-bundles-proposal-2026-12-12.md section 5, spec 2). The 6 Nov 2026 sale-evening plan
 * (main-2026-11-06-1528, scrubbed, 0 IDs; chain to TE 218; Tables' fixture ~/code/aaap-tools/research-bundles-2026-12-12/fixtures/
 * buildup-6nov-sale-evening-base.json, copied here as buildUpTracker.windowReal.fixture.json): 116 research buys, all in the research
 * sale, and 5 shifts. Tables' harness counted 96 research check-ins with the old 60 s gap and 64 with the window rule; the real tracker
 * gives the same two numbers. The window rule has a tolerance of +/-2 because the harness and the tracker model buying time a little
 * differently (R10.15's buy-seconds in both, but the harness counts sittings and the tracker lines). Every buy is in the sale, so every
 * window is the 5 minute floor and the count does not depend on the paybacks.
 */
import { describe, expect, it } from 'vitest';
import type { BuildUpAction } from '@/search/buildUpActions';
import { buildUpTracker, CHECK_IN_GAP } from './buildUpTracker';
import fx from './buildUpTracker.windowReal.fixture.json';

const ZONE = 'America/Denver';
type Row = BuildUpAction & { gain?: number | null; payback?: number | null; sale?: boolean; incomeBefore?: number };
const rows = (fx as unknown as { actions: Row[] }).actions;
const actions: BuildUpAction[] = rows.map(a =>
  a.kind === 'research'
    ? { t: a.t, kind: 'research', label: a.label, id: a.id, fromLevel: a.fromLevel, level: a.level, cost: a.cost, ...(a.gain && a.gain > 0 ? { gain: a.gain } : {}), ...(a.payback && a.payback > 0 ? { payback: a.payback } : {}) }
    : { t: a.t, kind: 'shift', label: 'shift', id: 'shift' }
);
const input = { actions, zone: ZONE, hours: null, siloSeconds: 0, startSilos: 1, startEgg: 'curiosity', now: (fx as unknown as { planStart: number }).planStart, startLevels: (fx as unknown as { start: { researchLevels: Record<string, number> } }).start.researchLevels };
const checkIns = (over: Record<string, unknown>) => new Set(buildUpTracker({ ...input, ...over }).lines.filter(l => l.kind === 'research').map(l => l.at)).size;

describe('the 6 Nov sale-evening plan', () => {
  it('is what Tables sent: 116 research buys and 5 shifts, every research buy in the sale, three with no gain', () => {
    expect(rows.filter(r => r.kind === 'research')).toHaveLength(116);
    expect(rows.filter(r => r.kind === 'shift')).toHaveLength(5);
    expect(rows.filter(r => r.kind === 'research').every(r => r.sale === true)).toBe(true);
    expect(rows.filter(r => r.kind === 'research' && !(r.gain && r.gain > 0))).toHaveLength(3);
  });
  it('today\'s rule (a 60 s gap): 96 research check-ins, as the harness counted', () => {
    expect(checkIns({ gapSeconds: CHECK_IN_GAP })).toBe(96);
  });
  it('the window rule: 64 research check-ins (+/-2), at the window end and at the last buy', () => {
    for (const windowCheckIn of ['end', 'last'] as const) expect(Math.abs(checkIns({ windowCheckIn }) - 64)).toBeLessThanOrEqual(2);
  });
  it('fewer check-ins than today, by about a third', () => {
    expect(checkIns({})).toBeLessThan(checkIns({ gapSeconds: CHECK_IN_GAP }) * 0.75);
  });
});
