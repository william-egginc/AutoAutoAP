/**
 * Caps on records this browser keeps one of per ascension or per sent result (29 Nov 2026 review: they grew without
 * limit). Not a result code hash input: lib/buildUpTracker.ts (which is) makes the keys and is not touched; this only
 * reads their names.
 *
 *  - Build-up tracker: `aap.buildup.{ticks,unticks,fold,ticksSync}.<account>.<ascension start>`. The newest
 *    TRACKER_KEEP_ASCENSIONS ascensions of the account are kept, plus every slot the caller names (the current
 *    ascension, the kept plan's, the synced ones). `aap.buildup.plan.*`, `syncSlots.*` and `planSync.*` are one per
 *    account and are left alone. Called once a visit per account (composables/useBuildUpTracker.ts).
 *  - Sent results (`aap-submitted:<key>`, stores/chainSearch.ts): the newest SENT_KEEP by `at`.
 */

export const TRACKER_KEEP_ASCENSIONS = 10;
export const SENT_KEEP = 200;

const TRACKER_KEY = /^aap\.buildup\.(?:ticks|unticks|fold|ticksSync)\.([^.]+)\.(\d+)$/;

/** Remove the account's tracker keys older than its newest 10 ascensions, keeping `keep`. The count removed; never throws. */
export function pruneTrackerKeys(
  account: string,
  keep: Iterable<number | null | undefined>,
  store: Pick<Storage, 'length' | 'key' | 'removeItem'> | null = typeof localStorage === 'undefined' ? null : localStorage
): number {
  if (!account || !store) return 0;
  try {
    const bySlot = new Map<number, string[]>();
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      const m = k ? TRACKER_KEY.exec(k) : null;
      if (!m || m[1] !== account) continue;
      const slot = Number(m[2]);
      bySlot.set(slot, [...(bySlot.get(slot) ?? []), k!]);
    }
    const kept = new Set<number>([...bySlot.keys()].sort((a, b) => b - a).slice(0, TRACKER_KEEP_ASCENSIONS));
    for (const s of keep) if (s != null && Number.isFinite(s)) kept.add(Math.floor(s));
    let removed = 0;
    for (const [slot, keys] of bySlot) {
      if (kept.has(slot)) continue;
      for (const k of keys) {
        store.removeItem(k);
        removed++;
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

/** When a sent record was made, in ms; 0 (oldest) when it cannot be read. A legacy record may be a bare number. */
function sentAt(at: string): number {
  if (!at) return 0;
  const n = /^\d+$/.test(at) ? Number(at) : Date.parse(at);
  return Number.isFinite(n) ? n : 0;
}

/** The sent records past the newest `keep` by `at`. */
export function sentKeysToDrop(records: ReadonlyMap<string, { at: string }>, keep = SENT_KEEP): string[] {
  if (records.size <= keep) return [];
  return [...records]
    .sort((a, b) => sentAt(b[1].at) - sentAt(a[1].at))
    .slice(keep)
    .map(([k]) => k);
}
