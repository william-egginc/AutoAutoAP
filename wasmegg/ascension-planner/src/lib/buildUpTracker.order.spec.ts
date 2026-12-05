/**
 * A RESEARCH LINE READS IN THE GAME'S ORDER (Jordan, 5 Dec 2026, after Joo's grouping "B": "all the same research
 * together, sorted in in-game order"; the in-game screen's Tier 5 reads Compact Incubators, Lightweight Boxes, Depot
 * Worker Exoskeletons, Internal Hatchery Expansion, Improved Genetics: lib/researches.json serial_id 20-24).
 *
 * Inside one check-in line ("buy A (1 → 2), B (3 → 4)") the parts go by tier, then serial_id; epic research (serial_id
 * 57-78, no tier) after the common, by serial_id; an id the data doesn't know after those, in the order it came. Display
 * only: the same buys, the same times. The line's `parts`, `items` and `sweep` move together (part i is item i, so the
 * save can strike one through), and so does `text`. The tick keys, the re-time and carryTicksByItem do not change.
 */
import { describe, expect, it } from 'vitest';
import { buildUpTracker, researchParts, researchWords, type TrackerLine } from './buildUpTracker';
import { mt, ZONE } from './buildUpTracker.fixture';
import type { BuildUpAction } from '@/search/buildUpActions';

const NOW = mt(10, 30, 22, 0);
const T = mt(10, 30, 23, 22);
const buy = (id: string, label: string, from: number, to: number, cheap = false, t = T): BuildUpAction => ({
  t,
  kind: 'research',
  label,
  id,
  fromLevel: from,
  level: to,
  ...(cheap ? { cheap: true as const } : {}),
});
// serial_id 1, 20-24, 56 and the epic 57 / 78 (lib/researches.json)
const COMFY = buy('comfy_nests', 'Comfortable Nests', 10, 11);
const COMPACT = buy('compact_incubators', 'Compact Incubators', 3, 4);
const LIGHT = buy('lightweight_boxes', 'Lightweight Boxes', 7, 8);
const EXO = buy('excoskeletons', 'Depot Worker Exoskeletons', 0, 1);
const HATCH = buy('internal_hatchery3', 'Internal Hatchery Expansion', 5, 6);
const GEN = buy('improved_genetics', 'Improved Genetics', 9, 10);
const RELATIVITY = buy('relativity_optimization', 'Relativity Optimization', 2, 3);
const HOLD = buy('hold_to_hatch', 'Hold to Hatch', 4, 5);
const AFX = buy('afx_mission_capacity', 'AFX Mission Capacity', 1, 2);

const names = (xs: readonly { text: string }[]) => xs.map(p => p.text.replace(/ \(.*$/, ''));
const lineOf = (actions: BuildUpAction[]): TrackerLine => {
  const r = buildUpTracker({ actions, zone: ZONE, hours: null, now: NOW });
  const l = r.lines.find(x => x.kind === 'research');
  expect(l).toBeDefined();
  return l as TrackerLine;
};

describe('researchParts: the game’s order', () => {
  it('Tier 5 as the in-game screen reads it, whatever order the plan bought it in', () => {
    const ps = researchParts([GEN, HATCH, COMPACT, EXO, LIGHT], new Set());
    expect(names(ps)).toEqual([
      'Compact Incubators',
      'Lightweight Boxes',
      'Depot Worker Exoskeletons',
      'Internal Hatchery Expansion',
      'Improved Genetics',
    ]);
  });
  it('tier first: a tier 13 research bought first reads last, a tier 1 one first', () => {
    expect(names(researchParts([RELATIVITY, GEN, COMFY], new Set()))).toEqual([
      'Comfortable Nests',
      'Improved Genetics',
      'Relativity Optimization',
    ]);
  });
  it('epic research after the common, by serial_id', () => {
    expect(names(researchParts([AFX, HOLD, GEN, COMFY], new Set()))).toEqual([
      'Comfortable Nests',
      'Improved Genetics',
      'Hold to Hatch',
      'AFX Mission Capacity',
    ]);
  });
  it('an id the data does not know goes after the known ones, in the order it came', () => {
    const odd1 = buy('zz_unknown_one', 'Zed One', 1, 2);
    const odd2 = buy('zz_unknown_two', 'Zed Two', 1, 2);
    expect(names(researchParts([odd1, GEN, odd2, COMFY, HOLD], new Set()))).toEqual([
      'Comfortable Nests',
      'Improved Genetics',
      'Hold to Hatch',
      'Zed One',
      'Zed Two',
    ]);
  });
  it('one research bought twice in the line is still one part, merged to its range, in its game place', () => {
    const ps = researchParts([GEN, COMPACT, buy('improved_genetics', 'Improved Genetics', 10, 12)], new Set());
    expect(ps.map(p => p.text)).toEqual(['Compact Incubators (3 → 4)', 'Improved Genetics (9 → 12)']);
  });
  it('a line already in the game’s order is unchanged (no reshuffle for nothing)', () => {
    const ordered = [COMFY, COMPACT, LIGHT, GEN];
    expect(researchParts(ordered, new Set()).map(p => p.id)).toEqual(['comfy_nests', 'compact_incubators', 'lightweight_boxes', 'improved_genetics']);
  });
  it('researchWords reads in the same order, marks and all', () => {
    const w = researchWords([GEN, COMPACT], new Set());
    expect(w).toBe('Compact Incubators (3 → 4), Improved Genetics (9 → 10)');
  });
});

describe('the tracker line: the same buys, the same time, in the game’s order', () => {
  const plan = [GEN, HATCH, COMPACT, EXO, LIGHT];
  it('the text reads in order and its parts, items and text agree', () => {
    const l = lineOf(plan);
    expect(l.text).toBe(
      'buy Compact Incubators (3 → 4), Lightweight Boxes (7 → 8), Depot Worker Exoskeletons (0 → 1), Internal Hatchery Expansion (5 → 6), Improved Genetics (9 → 10)'
    );
    expect(l.parts).toEqual(['Compact Incubators (3 → 4)', 'Lightweight Boxes (7 → 8)', 'Depot Worker Exoskeletons (0 → 1)', 'Internal Hatchery Expansion (5 → 6)', 'Improved Genetics (9 → 10)']);
    // Part i is item i: the save strikes a part through by its item.
    expect(l.items?.map(i => (i as { id?: string }).id)).toEqual(['compact_incubators', 'lightweight_boxes', 'excoskeletons', 'internal_hatchery3', 'improved_genetics']);
    expect(l.items?.map(i => (i as { level?: number }).level)).toEqual([4, 8, 1, 6, 10]);
  });
  it('the sweep flags follow their research when the line is reordered', () => {
    const l = lineOf([buy('improved_genetics', 'Improved Genetics', 9, 10, true), COMPACT, buy('lightweight_boxes', 'Lightweight Boxes', 7, 8, true)]);
    // Mixed line: the sweep names are marked, part by part, and each flag stays with its research.
    expect(l.items?.map(i => (i as { id?: string }).id)).toEqual(['compact_incubators', 'lightweight_boxes', 'improved_genetics']);
    expect(l.sweep).toEqual([false, true, true]);
    expect(l.parts).toEqual(['Compact Incubators (3 → 4)', 'Lightweight Boxes (7 → 8) (cheap sweep)', 'Improved Genetics (9 → 10) (cheap sweep)']);
  });
  it('the time, the key and the tick keys do not change: only the order inside the line', () => {
    const reordered = lineOf(plan);
    const inOrder = lineOf([COMPACT, LIGHT, EXO, HATCH, GEN]);
    expect(reordered.time).toBe(inOrder.time);
    expect(reordered.at).toBe(inOrder.at);
    expect(reordered.key).toBe(inOrder.key);
    expect(reordered.text).toBe(inOrder.text);
    expect(reordered.items).toEqual(inOrder.items);
  });
  it('the buys are the same set: nothing added, nothing dropped', () => {
    const l = lineOf(plan);
    expect([...(l.items ?? [])].map(i => (i as { id?: string }).id).sort()).toEqual(plan.map(a => a.id as string).sort());
  });
});
