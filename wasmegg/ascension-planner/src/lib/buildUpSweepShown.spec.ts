/**
 * Cheap-sweep buys are shown only when a Tier 12 / Tier 13 unlock the plan uses needs them (spec-hide-cheap-sweep, 4 Dec 2026,
 * Jordan: "the cheap research is distracting"). Synthetic plans, placeholder data only. Tier 12 opens at 1390 levels from
 * tiers 1-11, Tier 13 at 1655 from tiers 1-12 (lib/planners/calculations/commonResearch.ts).
 */
import { describe, expect, it } from 'vitest';
import { buildUpTracker, type TrackerLine, CHECK_IN_GAP } from './buildUpTracker';
// These pin what they pin under the pre-window 60 s rule (`gapSeconds`): the check-in window (13 Dec 2026) is pinned in buildUpTracker.window.spec.ts.
import type { BuildUpAction } from '@/search/buildUpActions';

const ZONE = 'America/Denver';
// A Wednesday morning in the plan's frame; the buys are minutes apart, far from any sale start.
const T0 = Date.UTC(2026, 11, 2, 15, 0, 0) / 1000;
const buy = (min: number, id: string, from: number, to: number, cheap = false): BuildUpAction => ({
  t: T0 + min * 3600,
  kind: 'research',
  label: id,
  id,
  fromLevel: from,
  level: to,
  ...(cheap ? { cheap: true } : {}),
});
const run = (actions: BuildUpAction[], startLevels?: Record<string, number> | null) =>
  buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions, zone: ZONE, hours: null, siloSeconds: 0, startSilos: 1, startEgg: 'curiosity', now: T0, ...(startLevels !== undefined ? { startLevels } : {}) });
const research = (lines: TrackerLine[]) => lines.filter(l => l.kind === 'research');

// 1380 levels in tiers 1-11 at the start: ten short of Tier 12.
const START = { comfy_nests: 1360, neural_linking: 20 };
const sweep = (n: number) => buy(0, 'neural_linking', 20, 20 + n, true);

describe('cheap sweep buys are hidden unless a Tier 12 / 13 unlock needs them', () => {
  it('Tier 12 reached with levels to spare: the sweep line is not shown', () => {
    // 5 sweep levels, then 20 others: 1405 at the unlock, 15 over the threshold, so the 5 are not needed.
    const actions = [sweep(5), buy(1, 'comfy_nests', 1360, 1380), buy(2, 'micro_coupling', 0, 1)];
    expect(research(run(actions).lines).some(l => l.text.includes('cheap sweep'))).toBe(true);
    const shown = research(run(actions, START).lines);
    expect(shown.map(l => l.text)).toEqual(['buy comfy_nests (1360 → 1380)', 'buy micro_coupling (0 → 1)']);
  });
  it('Tier 12 reached only with the sweep levels: the sweep line stays', () => {
    // 5 sweep levels, then 8 others: 1393 at the unlock, 3 over; without the 5 it would fall short.
    const actions = [sweep(5), buy(1, 'comfy_nests', 1360, 1368), buy(2, 'micro_coupling', 0, 1)];
    const shown = research(run(actions, START).lines);
    expect(shown).toHaveLength(3);
    expect(shown[0].sweep).toEqual([true]);
  });
  it('a tier already open at the start needs no sweep', () => {
    const actions = [sweep(5), buy(1, 'micro_coupling', 0, 1)];
    expect(research(run(actions, { comfy_nests: 1370, neural_linking: 20 }).lines).map(l => l.items?.length)).toEqual([1]);
  });
  it('without the plan start nothing is hidden (a count from nothing is a guess)', () => {
    const actions = [sweep(5), buy(1, 'comfy_nests', 1360, 1380)];
    expect(research(run(actions, null).lines)).toHaveLength(2);
    expect(research(run(actions).lines)).toHaveLength(2);
  });
  it('a sweep part on a mixed line is dropped from the line, with its mark', () => {
    const actions = [sweep(5), buy(0, 'comfy_nests', 1360, 1380), buy(1, 'micro_coupling', 0, 1)];
    const first = research(run(actions, START).lines)[0];
    expect(first.text).toBe('buy comfy_nests (1360 → 1380)');
    expect(first.items).toEqual([{ kind: 'research', id: 'comfy_nests', level: 1380 }]);
    expect(first.sweep).toBeUndefined();
  });
  it('the keys of the lines that remain are the ones they had with the sweep shown', () => {
    const actions = [sweep(5), buy(0, 'comfy_nests', 1360, 1380), buy(2, 'micro_coupling', 0, 1)];
    const all = research(run(actions).lines);
    const some = research(run(actions, START).lines);
    expect(some.length).toBeGreaterThan(0);
    for (const l of some) expect(all.map(x => x.key)).toContain(l.key);
  });
});
