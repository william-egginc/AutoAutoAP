/**
 * @module checkHistory
 * @description The player's own Check exactly results, kept in this browser (IndexedDB, per account),
 * shared or not. My Runs reads them beside its saved answers (lib/savedTiles.ts, composables/useNowPage.ts).
 *
 * Local only: nothing here is sent anywhere. Stored under the account's local partition hash (the
 * same per-account key the plan library and saved save use), never the player id itself.
 *
 * Newest first, at most `HISTORY_CAP` per account. Only read now: Check exactly went on 23 Oct 2026, so
 * nothing new is added (its write side went with code review 22 Nov 2026, dead-ui-6 and dead-deep-3).
 */
import { loadMetadata } from '@/lib/storage/db';
import type { FirstLegKind } from './firstAscension';
import type { Availability } from './availabilitySchedule';
import type { TimeOffDates } from './timeOff';

export const HISTORY_CAP = 200;
export const HISTORY_KEY = 'checkHistory';

/** One answer, as the history keeps it: the route, and its finish (and TE, and spare hours by a date). */
export interface HistoryAnswer {
  chain: number[];
  end: number;
  endTE?: number;
  spareHours?: number;
}

export interface CheckEntry {
  /** When the check finished, ms. */
  at: number;
  /** When the save was taken, unix seconds. */
  backupTime?: number;
  /** The TE the route started from. */
  te: number;
  mode: 'fastest' | 'date';
  target?: number;
  deadline?: number;
  instant: HistoryAnswer;
  exact: HistoryAnswer | null;
  firstLeg?: FirstLegKind;
  shared: boolean;
  /** The hours and time off the check priced with (fix 22, 16 Oct 2026; absent before): My Runs ranks answers
   *  priced with Your setup now first (lib/currentAnswer.ts). */
  setup?: { availability: Availability | null; timeOff: TimeOffDates[] };
  /** The record's signature (instantRecord.ts `recordSig`): two checks with the same one are the same. */
  sig: string;
}

function isEntry(x: unknown): x is CheckEntry {
  const e = x as CheckEntry;
  return !!e && typeof e === 'object' && typeof e.at === 'number' && typeof e.sig === 'string' && !!e.instant;
}

/** This account's history, newest first; empty when there is none or storage is blocked. */
export async function loadHistory(partition: string): Promise<CheckEntry[]> {
  if (!partition) return [];
  try {
    const v = await loadMetadata(partition, HISTORY_KEY);
    return Array.isArray(v) ? v.filter(isEntry).slice(0, HISTORY_CAP) : [];
  } catch {
    return [];
  }
}
