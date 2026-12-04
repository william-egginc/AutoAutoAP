/**
 * Which cheap-sweep buys the Build-up tracker shows (spec-hide-cheap-sweep, 4 Dec 2026, Jordan: "the cheap research is
 * distracting"). The engine still buys them (C3 step 1a, Joo's); this is display only.
 *
 * A sweep buy is shown ONLY when the plan needs it for a tier unlock it uses: Tier 12 (Graviton Coupling's tier) or Tier 13.
 * THE RULE is the engine's (lib/planners/calculations/commonResearch.ts `isTierUnlocked`): tier T opens when the levels bought
 * in tiers 1 to T-1 reach `TIER_UNLOCK_THRESHOLDS[T-1]`. For each of those two tiers not open at the plan's start, find the line
 * after which it is open; the sweep levels (tiers below T) bought up to and on that line are NEEDED when they are more than the
 * levels the plan has over the threshold there (without them the count would fall short), and are then shown. Every other sweep
 * buy is hidden: a part is dropped from its line, a line left with nothing is dropped whole.
 *
 * With no start levels nothing is hidden (a count from nothing would be a guess). Hidden buys still count in the level
 * totals (the engine bought them) and never reach the tracker's lines, so they are never "behind" or "next"; the line keys
 * are the tracker's own (it keeps each line's slot), so ticks stored before stay on the same lines.
 *
 * NOT A RESULT CODE INPUT: it reads the tracker's drafts only. Words: lib/buildUpWords.ts.
 */
import { getCommonResearches, TIER_UNLOCK_THRESHOLDS } from '@/calculations/commonResearch';
import type { PlanItem } from './buildUpBought';
import { CHEAP_SWEEP_MARK } from './buildUpWords';

/** The tiers whose unlock a sweep buy is shown for. */
export const SWEEP_TIERS = [12, 13] as const;

export interface SweepDraft {
  kind: string;
  text: string;
  items?: PlanItem[];
  parts?: string[];
  sweep?: boolean[];
}

const TIER_OF = new Map(getCommonResearches().map(r => [r.id, r.tier]));
const TIERS = TIER_UNLOCK_THRESHOLDS.length;

/**
 * Drops the sweep buys the plan does not need, in place, across `drafts` in plan order. Returns the drafts left with
 * nothing (their `items` are empty); the caller leaves them out.
 */
export function hideUnneededSweeps(startLevels: Readonly<Record<string, number>> | null | undefined, drafts: readonly SweepDraft[]): Set<SweepDraft> {
  const gone = new Set<SweepDraft>();
  if (!startLevels) return gone;
  const level = new Map<string, number>();
  const byTier = new Array<number>(TIERS + 1).fill(0);
  for (const [id, n] of Object.entries(startLevels)) {
    const t = TIER_OF.get(id);
    if (t && t <= TIERS && n > 0) {
      level.set(id, n);
      byTier[t] += n;
    }
  }
  const below = (tier: number): number => {
    let n = 0;
    for (let t = 1; t < tier; t++) n += byTier[t];
    return n;
  };
  // Per target tier still to open: the sweep parts met so far (draft, part, levels, tier) and their level total.
  interface Seen {
    d: SweepDraft;
    i: number;
    levels: number;
    tier: number;
  }
  const open = new Map<number, { seen: Seen[]; levels: number }>();
  for (const T of SWEEP_TIERS) if (below(T) < TIER_UNLOCK_THRESHOLDS[T - 1]) open.set(T, { seen: [], levels: 0 });
  const kept = new Set<string>();
  const keyOf = (d: SweepDraft, i: number) => `${drafts.indexOf(d)}:${i}`;
  for (const d of drafts) {
    if (d.kind !== 'research' || !d.items) continue;
    d.items.forEach((item, i) => {
      if (item.kind !== 'research') return;
      const t = TIER_OF.get(item.id);
      if (!t || t > TIERS) return;
      const before = level.get(item.id) ?? 0;
      if (item.level <= before) return;
      const add = item.level - before;
      byTier[t] += add;
      level.set(item.id, item.level);
      if (!d.sweep?.[i]) return;
      for (const [T, o] of open) if (t < T) { o.seen.push({ d, i, levels: add, tier: t }); o.levels += add; }
    });
    for (const [T, o] of [...open]) {
      const have = below(T);
      if (have < TIER_UNLOCK_THRESHOLDS[T - 1]) continue;
      // Open on this line: the sweep levels are needed when the plan has fewer levels over the threshold than they are.
      if (o.levels > have - TIER_UNLOCK_THRESHOLDS[T - 1]) for (const s of o.seen) kept.add(keyOf(s.d, s.i));
      open.delete(T);
    }
  }
  for (const d of drafts) {
    if (d.kind !== 'research' || !d.items || !d.sweep?.some(Boolean)) continue;
    const keep = d.items.map((_, i) => !d.sweep![i] || kept.has(keyOf(d, i)));
    if (keep.every(Boolean)) continue;
    const allSweep = d.sweep.every(Boolean);
    d.items = d.items.filter((_, i) => keep[i]);
    d.parts = d.parts?.filter((_, i) => keep[i]);
    d.sweep = d.sweep.filter((_, i) => keep[i]);
    if (!d.items.length) {
      gone.add(d);
      continue;
    }
    if (!d.sweep.some(Boolean)) delete d.sweep;
    d.text = `buy ${(d.parts ?? []).join(', ')}${allSweep ? CHEAP_SWEEP_MARK : ''}`;
  }
  return gone;
}
