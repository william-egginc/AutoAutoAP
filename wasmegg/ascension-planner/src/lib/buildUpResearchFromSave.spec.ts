/**
 * ITEM 4 (Jordan's GO, 12 Dec 2026): a research's FIRST shown range in the Build-up tracker starts at the level in the player's save
 * (startLevels), never at a later first-shown buy, and "(n → max)" shows where the plan maxes it ("Matter Reconfiguration (79 → max)").
 * The pieces already exist (a range runs from the first buy's fromLevel; lib/buildUpSweepShown.ts folds hidden cheap levels into
 * the next shown range; lib/buildUpWords.ts prints "max"). This pins the whole behaviour, across check-ins and mid-day, so a later
 * change to any piece cannot start a range above the save's level again (Jer's 105 → 111 at a save of 79).
 */
import { describe, expect, it } from 'vitest';
import { buildUpTracker, type TrackerLine } from './buildUpTracker';
import { researchMaxLevel } from './buildUpWords';
import type { BuildUpAction } from '@/search/buildUpActions';

const ZONE = 'America/Denver';
const T0 = Date.UTC(2026, 11, 2, 15, 0, 0) / 1000;
const buy = (hours: number, id: string, from: number, to: number, cheap = false): BuildUpAction => ({
  t: T0 + hours * 3600,
  kind: 'research',
  label: id,
  id,
  fromLevel: from,
  level: to,
  ...(cheap ? { cheap: true } : {}),
});
const run = (actions: BuildUpAction[], startLevels: Record<string, number>, nowHours = 0) =>
  buildUpTracker({ actions, zone: ZONE, hours: null, siloSeconds: 0, startSilos: 1, startEgg: 'curiosity', now: T0 + nowHours * 3600, startLevels });
const research = (lines: TrackerLine[]) => lines.filter(l => l.kind === 'research');
const MR = 'matter_reconfig'; // Tier 13
const MR_MAX = researchMaxLevel(MR) as number;
const START = { comfy_nests: 1700, [MR]: 79 } as Record<string, number>;
/** The first number of every "Name (a → b)" range of one research, in line order. */
const starts = (lines: TrackerLine[], id: string) =>
  lines.flatMap(l => [...l.text.matchAll(new RegExp(`${id} \\((\\d+) → `, 'g'))].map(m => Number(m[1])));

describe('item 4: ranges start from the save\'s level', () => {
  it('a research whose first shown buy follows hidden buys in EARLIER check-ins still starts at the save\'s level', () => {
    // The cheap 79 → 105 is a check-in of its own hours before the shown 105 → max, with another research bought in between.
    const actions = [buy(0, MR, 79, 105, true), buy(3, 'micro_coupling', 0, 1), buy(6, MR, 105, MR_MAX)];
    const lines = research(run(actions, START).lines);
    expect(starts(lines, MR)).toEqual([79]);
    expect(lines.map(l => l.text).join(' | ')).toContain(`${MR} (79 → max)`);
  });
  it('a research with no hidden buys starts at the save\'s level and ends on "max"', () => {
    const actions = [buy(0, 'micro_coupling', 0, 1), buy(2, MR, 79, MR_MAX)];
    expect(starts(research(run(actions, START).lines), MR)).toEqual([79]);
    expect(research(run(actions, START).lines).map(l => l.text).join(' | ')).toContain(`${MR} (79 → max)`);
  });
  it('mid-day: a later "now" (earlier check-ins done) changes nothing about where a range starts', () => {
    const actions = [buy(0, MR, 79, 105, true), buy(3, 'micro_coupling', 0, 1), buy(6, MR, 105, MR_MAX)];
    for (const nowHours of [0, 1, 4, 7]) expect(starts(research(run(actions, START, nowHours).lines), MR)).toEqual([79]);
  });
  it('no range of a research starts above its save level, whatever the buys', () => {
    const actions = [buy(0, MR, 79, 90, true), buy(0, MR, 90, 105, true), buy(2, MR, 105, 111), buy(5, MR, 111, MR_MAX)];
    for (const s of starts(research(run(actions, START).lines), MR)) expect(s).toBeGreaterThanOrEqual(79);
    expect(starts(research(run(actions, START).lines), MR)[0]).toBe(79);
  });
});
