/**
 * THE CHECK-IN WINDOW's tier-unlock rule (13 Dec 2026; wireframes/research-bundles-proposal-2026-12-12.md section 2): a research buy
 * that OPENS a tier ends its bundle, so the next buys (of the new tier) are in the next check-in. THE RULE is the engine's
 * (lib/planners/calculations/commonResearch.ts `isTierUnlocked`, the same count lib/buildUpSweepShown.ts uses): tier T opens when the
 * levels bought in tiers 1 to T-1 reach `TIER_UNLOCK_THRESHOLDS[T-1]`. With no start levels nothing is found (a count from nothing
 * would be a guess), and a bundle then ends only by the other rules.
 *
 * A RESULT CODE INPUT (lib/resultCodeHash.ts): lib/buildUpTracker.ts imports this file, so an edit here, even a comment, changes the hash.
 */
import { getCommonResearches, TIER_UNLOCK_THRESHOLDS } from '@/calculations/commonResearch';
import type { BuildUpAction } from '@/search/buildUpActions';

const TIER_OF = new Map(getCommonResearches().map(r => [r.id, r.tier]));
const TIERS = TIER_UNLOCK_THRESHOLDS.length;

/** The research buys (of `actions`, in plan order) after which a tier that was closed is open. */
export function tierOpeners(startLevels: Readonly<Record<string, number>> | null | undefined, actions: readonly BuildUpAction[]): Set<BuildUpAction> {
  const out = new Set<BuildUpAction>();
  if (!startLevels) return out;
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
  for (const a of actions) {
    if (a.kind !== 'research' || !a.id) continue;
    const t = TIER_OF.get(a.id);
    const to = a.level ?? 0;
    const before = level.get(a.id) ?? 0;
    if (!t || t > TIERS || to <= before) continue;
    const wasOpen: boolean[] = [];
    for (let T = t + 1; T <= TIERS; T++) wasOpen[T] = below(T) >= TIER_UNLOCK_THRESHOLDS[T - 1];
    byTier[t] += to - before;
    level.set(a.id, to);
    for (let T = t + 1; T <= TIERS; T++) if (!wasOpen[T] && below(T) >= TIER_UNLOCK_THRESHOLDS[T - 1]) out.add(a);
  }
  return out;
}
