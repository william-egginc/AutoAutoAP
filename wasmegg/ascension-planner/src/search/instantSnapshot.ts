/**
 * The instant answer as it was last shown, kept in this browser so the next visit with the same save,
 * setup and filters shows it at once instead of working every route out again (about 3 s, then the
 * exact check). A new save, setup or filter makes a different key and recomputes as before.
 *
 * Bounded: at most `MAX_SNAPSHOTS` answers (the oldest dropped), each at most `MAX_BYTES`, none older
 * than `MAX_AGE_MS` (a new table is deployed now and then; a day-old answer is recomputed). Storage is
 * localStorage, in try/catch everywhere: it is a convenience, never a reason for the page to fail.
 *
 * A snapshot never keeps a `search` priced on another save than its own `meta.backupTime` (17 Nov 2026, second path:
 * the newer save's snapshot carried the older save's result and My Runs read "Calculated from your <newer> save" over
 * its plan): `writeSnapshot` and `patchSnapshot` drop that field (`searchFitsSave`, 60 s), the rest is kept.
 */
import type { Availability } from './availabilitySchedule';
import type { TimeOffDates } from './timeOff';
import { searchFitsSave } from '@/lib/searchFits';

export const SNAP_PREFIX = 'aap-instant-snap:';
const INDEX_KEY = 'aap-instant-snap-index';
export const MAX_SNAPSHOTS = 10;
export const MAX_BYTES = 600_000;
export const MAX_AGE_MS = 24 * 3600_000;

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

interface IndexEntry {
  key: string;
  at: number;
  /** What the answer is for (new snapshots since 17 Oct 2026): My Runs finds an older save's plan by it
   *  without parsing every snapshot. Small: no route, no legs. */
  meta?: SnapMeta;
}

/**
 * A snapshot's own description (17 Oct 2026, the My Runs "Right now" page): which account (a hash, never the
 * player id), which goal, which save, and each egg's TE in that save, so a newer save can be compared with the
 * plan made from an older one (lib/nowPlan.ts `onTrack`). Copied into the index entry.
 */
export interface SnapMeta {
  /** search/runSaves.ts `accountOf`: a hash of the account. */
  account: string;
  /** `target 490` or `date <unix seconds>` (the key's own mode words). */
  goal: string;
  /** The save's `lastBackupTime`, unix seconds. */
  backupTime: number;
  /** Each egg's TE in that save, lifetime as the game counts it (max of earned and thresholds passed),
   *  in the save's order (Curiosity, Integrity, Humility, Resilience, Kindness). */
  teByEgg?: number[];
  /** The plan's own starting TE, for a run read back from the Leaderboard that has no per-egg TE (lib/boardRunPlan.ts
   *  `runMetaOf`): the pace badge then goes leg by leg from it. */
  startTE?: number;
  /** The hours and time off it was priced with (fix 22, 16 Oct 2026; absent before): My Runs ranks answers priced
   *  with Your setup now first and names the hours of the others (lib/currentAnswer.ts). */
  setup?: { availability: Availability | null; timeOff: TimeOffDates[] };
}

/** "What if you had maxed gear?" as worked out for this answer (MaxedWhatIf.vue), kept with the snapshot of the
 *  same save: a newer save is a new key, so it never shows against another save. */
export interface SnapWhatIf {
  /** When it was worked out, ms. */
  at: number;
  /** The maxed answer: when it reaches the target (Fastest) or its TE by the date. */
  end: number | null;
  te: number;
  /** The player's own instant answer it was compared with. */
  mineEnd: number | null;
  mineTE: number;
  /** By a date: when maxed gear reaches the player's own TE (`mineTE`), the fastest route to it on the maxed table, unix
   *  seconds; null when none. Absent before 25 Oct 2026 (My Runs' "With a perfect set" line then says nothing). */
  sameEnd?: number | null;
}

function readIndex(st: StorageLike): IndexEntry[] {
  try {
    const v = JSON.parse(st.getItem(INDEX_KEY) ?? '[]') as IndexEntry[];
    return Array.isArray(v) ? v.filter(e => e && typeof e.key === 'string' && typeof e.at === 'number') : [];
  } catch {
    return [];
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The saved answer for `key`, or null (none, unreadable, or too old). Its `at` is when it was saved. */
export function readSnapshot<T extends { at: number }>(
  key: string | null,
  now = Date.now(),
  st: StorageLike | null = defaultStorage()
): T | null {
  if (!key || !st) return null;
  try {
    const v = JSON.parse(st.getItem(SNAP_PREFIX + key) ?? 'null') as T | null;
    if (!v || typeof v.at !== 'number' || now - v.at > MAX_AGE_MS || v.at > now + 3600_000) return null;
    return v;
  } catch {
    return null;
  }
}

/** `value` without its `search` when that was priced on another save than its `meta.backupTime` (searchFitsSave). */
function withoutOtherSaveSearch<T extends Record<string, unknown>>(value: T): T {
  const search = value.search as { backupAt?: number | null } | null | undefined;
  if (!search || typeof search !== 'object') return value;
  const at = (value.meta as { backupTime?: number | null } | undefined)?.backupTime;
  if (searchFitsSave(search, at)) return value;
  const { search: _drop, ...rest } = value;
  return rest as T;
}

/** Keep `value` under `key`, dropping the oldest beyond MAX_SNAPSHOTS. False when it was not kept. */
export function writeSnapshot(
  key: string | null,
  value: { at: number },
  st: StorageLike | null = defaultStorage()
): boolean {
  if (!key || !st) return false;
  try {
    const text = JSON.stringify(withoutOtherSaveSearch(value as Record<string, unknown>));
    if (text.length > MAX_BYTES) return false;
    const index = readIndex(st).filter(e => e.key !== key);
    const meta = (value as { meta?: SnapMeta }).meta;
    index.push({ key, at: value.at, ...(meta ? { meta } : {}) });
    index.sort((a, b) => a.at - b.at);
    while (index.length > MAX_SNAPSHOTS) {
      const old = index.shift()!;
      st.removeItem(SNAP_PREFIX + old.key);
    }
    try {
      st.setItem(SNAP_PREFIX + key, text);
    } catch {
      // Full: make room by dropping the oldest and try once more.
      const old = index.find(e => e.key !== key);
      if (!old) return false;
      st.removeItem(SNAP_PREFIX + old.key);
      index.splice(index.indexOf(old), 1);
      st.setItem(SNAP_PREFIX + key, text);
    }
    st.setItem(INDEX_KEY, JSON.stringify(index));
    return true;
  } catch {
    return false;
  }
}

/** The index of saved answers (newest last), with each one's `meta` when it has one. Cheap: no snapshot is parsed. */
export function readSnapIndex(st: StorageLike | null = defaultStorage()): IndexEntry[] {
  return st ? readIndex(st) : [];
}

/** How old an answer may be and still be shown while the answer is worked out again (marked "From <time>,
 *  checking…"): never put back as the answer, only shown until the fresh one is in. */
export const STALE_MAX_AGE_MS = 30 * 24 * 3600_000;

function readStale<T extends { at: number }>(key: string, now: number, st: StorageLike): T | null {
  try {
    const v = JSON.parse(st.getItem(SNAP_PREFIX + key) ?? 'null') as (T & { result?: unknown; header?: unknown }) | null;
    if (!v || typeof v.at !== 'number' || now - v.at > STALE_MAX_AGE_MS || v.at > now + 3600_000) return null;
    return v.result && v.header ? v : null;
  } catch {
    return null;
  }
}

/**
 * CACHED ANSWERS FIRST, THEN RECHECK (Jordan, 27 Oct 2026: "answers recalculating with nothing shown"). The answer to
 * show while the one for `key` is worked out again: `key`'s own even when it no longer fits (over a day old, other
 * tables, older rules), else the newest of the same account and goal under any other key (another setup, save or
 * table identity: stale, but better than blank). Up to STALE_MAX_AGE_MS old; null when there is none (the first ever:
 * the loading line as before). `readSnapshot`, the exact path, is unchanged.
 */
export function latestSnapshotFor<T extends { at: number }>(
  o: { key: string | null; account: string | null | undefined; goal: string },
  now = Date.now(),
  st: StorageLike | null = defaultStorage()
): { key: string; value: T } | null {
  if (!st) return null;
  if (o.key) {
    const own = readStale<T>(o.key, now, st);
    if (own) return { key: o.key, value: own };
  }
  if (!o.account) return null;
  const list = readIndex(st)
    .filter(e => e.key !== o.key && e.meta?.account === o.account && e.meta?.goal === o.goal)
    .sort((a, b) => b.at - a.at);
  for (const e of list) {
    const v = readStale<T>(e.key, now, st);
    if (v) return { key: e.key, value: v };
  }
  return null;
}

/**
 * Merge `patch` into the snapshot saved under `key` (its `at` and index place kept). False when there is none
 * or it could not be written. For the maxed what-if, worked out after the answer was saved.
 */
export function patchSnapshot(
  key: string | null,
  patch: Record<string, unknown>,
  st: StorageLike | null = defaultStorage()
): boolean {
  if (!key || !st) return false;
  try {
    const v = JSON.parse(st.getItem(SNAP_PREFIX + key) ?? 'null') as Record<string, unknown> | null;
    if (!v || typeof v.at !== 'number') return false;
    const text = JSON.stringify(withoutOtherSaveSearch({ ...v, ...patch }));
    if (text.length > MAX_BYTES) return false;
    st.setItem(SNAP_PREFIX + key, text);
    return true;
  } catch {
    return false;
  }
}

export function removeSnapshot(key: string | null, st: StorageLike | null = defaultStorage()): void {
  if (!key || !st) return;
  try {
    st.removeItem(SNAP_PREFIX + key);
    st.setItem(INDEX_KEY, JSON.stringify(readIndex(st).filter(e => e.key !== key)));
  } catch {
    // nothing to do
  }
}

/**
 * A saved answer that can still be shown as it was. One that says the player's gear changed (so it
 * used the maxed table instead of their own) and was saved under an older gear rule (tableGear.ts
 * GEAR_RULE) is not: the note may be one the current rule would not give, and the answer under it
 * would then be the maxed table's when the player's own fits. Such an answer is worked out again.
 * One with no gear note stands: every newer rule matches whatever an older one matched.
 */
export function snapshotUsable(
  s: { ownChanged?: string; gearRule?: number; tableUrl?: string } | null,
  gearRule: number
): boolean {
  if (!s) return false;
  // Read from the version 1 maxed table (precompute/table.bin, before it moved to table-v2.bin): worked out again,
  // and never taken for the player's own (InstantRoute `own` is any table but the maxed one's URL).
  if (typeof s.tableUrl === 'string' && /(^|\/)table\.bin(\||$)/.test(s.tableUrl)) return false;
  return !s.ownChanged || (s.gearRule ?? 1) >= gearRule;
}

/**
 * The answer on screen when the panel last closed, in memory for this page load only. A saved answer
 * (`writeSnapshot`) is kept only once everything has finished, and during a search the exact check
 * waits for it to end; so a panel opened again mid-search (another tab of the page, the goal switched
 * and back) had nothing to show and said it waits. This one is shown instead, as the previous answer,
 * for the same key only.
 */
let shown: { key: string; value: unknown } | null = null;
export function rememberShown(key: string | null, value: unknown): void {
  if (key) shown = { key, value };
}
export function recallShown<T>(key: string | null): T | null {
  return key && shown?.key === key ? (shown.value as T) : null;
}

// ------------------------------------------------------------------------------ the key

/** The egg order the key's egg counts are listed in (search/precomputedLeg.ts EGG_ORDER, copied here so this
 *  module stays free of the simulator's imports; instantSnapshot.spec.ts checks they agree). */
export const KEY_EGG_ORDER = ['curiosity', 'kindness', 'integrity', 'resilience', 'humility'] as const;

/** Where the last checked answer is kept (InstantRoute's `CACHE_PREFIX`). */
export const ANSWER_PREFIX = 'aap-instant-answer:';

/** What the instant answer's key is made of (InstantRoute.vue `cacheKey` until 17 Oct 2026, unchanged). */
export interface InstantKeyInput {
  /** The save's player id: hashed into the key only, it never leaves this browser. */
  playerId: string;
  /** By a date's deadline (unix seconds); absent or null for Fastest. */
  deadline?: number | null;
  finalTE: number;
  currentTE: number;
  eggsDelivered: Partial<Record<string, number>> | null | undefined;
  artifacts: unknown;
  stones: unknown;
  epic: unknown;
  availability: unknown;
  timeOff: unknown;
  /** No prestige on these days (Your setup, whole dates): keyed only when some are set, so every answer saved
   *  without them keeps its key, and one worked out without them is never shown for a setup with them. */
  noPrestige?: readonly unknown[] | null;
  milestones: unknown;
  firstAscension: string | null | undefined;
  /** "Works inside my hours" in effect. */
  useHours: boolean;
  maxAscensions: number | null;
  /** The ascensions range's lower end (24 Oct 2026): keyed only when set, so every answer saved under "At most N"
   *  keeps its key, and one worked out under other bounds is never put back. */
  minAscensions?: number | null;
  /** The save's own time (the backup's `approxTime`, unix seconds), 6 Nov 2026: research bought between two saves
   *  moves neither the TE nor any egg's count, so without it a newer save put back the older save's answer. Keyed
   *  only when set, so the golden keys below hold; InstantRoute always sets it. */
  saveAt?: number | null;
  /** Setup's silo trick (10 Nov 2026): keyed only when on, so every answer saved without it keeps its key, and one worked out
   *  without it is never shown for a setup with it. */
  siloTrick?: boolean;
  /** "Make them wait too" (held shifts), 22 Nov 2026 (code review, math-fast-3): keyed only when the hours are used and
   *  it is off, so every answer saved with it (the default) keeps its key. */
  holdShifts?: boolean;
  /** humility-stay (SearchInputs.humilityStay, 11 Dec 2026): keyed only when on, so every answer saved without it keeps its key. */
  humilityStay?: boolean;
  /** humility-stay, ships (SearchInputs.humilityStayForSeconds): keyed only when set. */
  humilityStayForSeconds?: number;
  /** humility-stay, ships already out (SearchInputs.humilityShipsBackAt): only when set. */
  humilityShipsBackAt?: number;
}

/** The first ascension as the boolean it was (true Continue Asc., false Fastest), so answers saved under those
 *  still match; Prestige Now and the build-up are their own words. */
const keyFirst = (m: string): boolean | 'fresh' | 'buildup' =>
  m === 'fresh' ? 'fresh' : m === 'buildup' ? 'buildup' : m === 'continue';

/** The key's mode words: `date <deadline>` or `target <final TE>` (SnapMeta `goal` too). */
export function instantGoal(deadline: number | null | undefined, finalTE: number): string {
  return deadline ? `date ${deadline}` : `target ${finalTE}`;
}

/**
 * The key a last checked answer is kept under (`aap-instant-answer:<hash>`); the whole answer is kept under the
 * same plus `|0` (`instantSnapKey`). Valid only for the same thing asked of the same account: the player, the
 * mode, the TE and every egg's count, the inventory and epic research, the setup the exact check uses and the
 * filters. The JSON and its key order are exactly InstantRoute's before this moved here: a different hash
 * would lose every answer saved in players' browsers (instantSnapshot.spec.ts holds golden values).
 */
/** The save's own time for `InstantKeyInput.saveAt`, one place so the Instant route and My Runs cannot drift. */
export function instantSaveAt(
  raw: { approxTime?: number; settings?: { lastBackupTime?: number } } | null | undefined
): number | null {
  return raw?.approxTime ?? raw?.settings?.lastBackupTime ?? null;
}

export function instantKey(i: InstantKeyInput): string {
  const sig = (x: number) => Number(x.toPrecision(6));
  const parts = {
    id: i.playerId,
    mode: instantGoal(i.deadline, i.finalTE),
    te: Math.floor(i.currentTE),
    eggs: KEY_EGG_ORDER.map(e => sig(i.eggsDelivered?.[e] || 0)),
    artifacts: i.artifacts,
    stones: i.stones,
    epic: i.epic,
    setup: [
      i.availability,
      i.timeOff,
      i.milestones,
      keyFirst(i.firstAscension ?? 'auto'),
      ...(i.noPrestige?.length ? [{ noPrestige: i.noPrestige }] : []),
    ],
    filters: [i.useHours, i.maxAscensions, ...(i.minAscensions != null ? [{ min: i.minAscensions }] : [])],
    ...(i.saveAt != null ? { save: Math.floor(i.saveAt) } : {}),
    ...(i.siloTrick ? { siloTrick: true } : {}),
    ...(i.useHours && i.holdShifts === false ? { free: true } : {}),
    ...(i.humilityStay ? { humilityStay: true } : {}),
    ...(i.humilityStayForSeconds != null ? { humilityStayForSeconds: i.humilityStayForSeconds } : {}),
    ...(i.humilityShipsBackAt != null ? { humilityShipsBackAt: i.humilityShipsBackAt } : {}),
  };
  // FNV-1a: the key only has to tell setups apart; the id never leaves this browser.
  const text = JSON.stringify(parts);
  let h = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 0x01000193) >>> 0;
  return ANSWER_PREFIX + h.toString(16);
}

/** The whole answer's key for an answer key ("|0": the retired at-once box, off, so older snapshots load). */
export function instantSnapKey(answerKey: string | null): string | null {
  return answerKey ? `${answerKey}|0` : null;
}
