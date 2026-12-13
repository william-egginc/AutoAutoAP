/**
 * Jer's tracker (11 Dec 2026): a Tier 13 research's cheap buys 79 → 105 were hidden as sweeps and the next line read
 * "Matter Reconfiguration (105 → 111)" with the save at 79 (QA/UI note jer-tracker-mr-105-start-2026-12-12.md). A hidden sweep
 * buy with a later SHOWN buy of the same research is folded into that range ("79 → 111"); with no later shown buy it stays hidden
 * (4 Dec rule). Display only: no new lines, no new words.
 */
import { describe, expect, it } from 'vitest';
import { buildUpTracker, type TrackerLine } from './buildUpTracker';
import type { BuildUpAction } from '@/search/buildUpActions';

const ZONE = 'America/Denver';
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
const run = (actions: BuildUpAction[], startLevels: Record<string, number>) =>
  buildUpTracker({ actions, zone: ZONE, hours: null, siloSeconds: 0, startSilos: 1, startEgg: 'curiosity', now: T0, startLevels });
const research = (lines: TrackerLine[]) => lines.filter(l => l.kind === 'research');
// Tier 13 already open at the start (so no sweep is needed for an unlock); MR (id from the game's research list) is Tier 13.
const START = { comfy_nests: 1700, matter_reconfig: 79 } as Record<string, number>;
const MR = 'matter_reconfig';

describe('a hidden sweep buy folds into the next shown buy of the same research', () => {
  it('MR sweep 79 → 105, then a shown 105 → 111: one line from 79', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(1, MR, 105, 111), buy(2, 'micro_coupling', 0, 1)];
    const lines = research(run(actions, START).lines);
    const text = lines.map(l => l.text).join(' | ');
    expect(text).toContain(`${MR} (79 → 111)`);
    expect(text).not.toContain('(105 → 111)');
    expect(text).not.toContain('cheap sweep');
  });
  it('the line keeps its items (the end level) and no line is added', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(1, MR, 105, 111)];
    const lines = research(run(actions, START).lines);
    expect(lines).toHaveLength(1);
    expect(lines[0].items).toEqual([{ kind: 'research', id: MR, level: 111 }]);
    expect(lines[0].sweep).toBeUndefined();
  });
  it('the sweep and the shown buy in one line fold too', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(0, MR, 105, 111)];
    expect(research(run(actions, START).lines).map(l => l.text)).toEqual([`buy ${MR} (79 → 111)`]);
  });
  it('hidden buys with NO later shown buy of that research stay hidden', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(1, 'micro_coupling', 0, 1)];
    const lines = research(run(actions, START).lines);
    expect(lines.map(l => l.text)).toEqual(['buy micro_coupling (0 → 1)']);
  });
  it('a shown buy that does not continue from the hidden levels is left as it is', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(1, MR, 110, 111)];
    expect(research(run(actions, START).lines).map(l => l.text)).toEqual([`buy ${MR} (110 → 111)`]);
  });
  it('another research is never touched', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(1, 'micro_coupling', 0, 1), buy(2, MR, 105, 111)];
    const text = research(run(actions, START).lines).map(l => l.text);
    expect(text).toEqual(['buy micro_coupling (0 → 1)', `buy ${MR} (79 → 111)`]);
  });
});
