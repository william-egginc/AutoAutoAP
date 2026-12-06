/**
 * WHICH TABLES A SAVED INSTANT ANSWER WAS MADE FROM (Jordan's Safari, 24 Oct 2026: main's own version 2 table had
 * been on egg-beta for hours, PC Chrome read it ("your gear", 313), Safari still showed the answer saved from before
 * it existed: "Saved from …: same save, setup and filters, so nothing was worked out again", 314 on the form G).
 *
 * The saved answer's key (instantSnapshot.ts `instantKey`, shared with My Runs) is the save, the setup and the
 * filters: not the tables. So a table deployed, rebuilt or restamped after an answer was saved never reached it. Now
 * every saved answer carries the identity of the tables the page could read for that player when it was worked out
 * (`tablesIdentity`: from tables.json, each candidate file's name, simulator, build time and gear numbers) and is
 * put back only while that identity still holds (`savedAnswerFits`). The key itself is unchanged, so My Runs finds
 * every answer as before.
 *
 * No Vue, no fetch: InstantRoute.vue reads tables.json and the player's file names.
 */
import { snapshotUsable } from './instantSnapshot';
import { resultCode, sameResultCode } from '@/lib/resultCode';
import type { TableEntry } from './tableBracket';
import { parseCompositeUrl, parseDeliveryUrl } from './precomputedTable';

/**
 * The rules the instant answer is worked out by, beyond the tables: bump when a change moves answers made from the
 * same tables (24 Oct 2026: the held opening waits for the player's hours and By a date counts a TE only once it can
 * be claimed, spec-heldfix), so answers saved under the old rules are worked out again once.
 */
// 24 Oct 2026 (pricing): answers saved before they kept their pricing settings (lib/followEstimate.ts) are worked out
// again once, so My Runs can price a followed route on them.
// 26 Oct 2026 (boxprestige): the "Prestige by" line is worked out on the route the box shows (Prefer fewer's pick) and
// saved with that route; answers saved with a line for the best route are worked out again once.
// 3 Nov 2026 (sim3): the simulator moved (SIM_VERSION 2026-11-03-sim3); answers saved under the old one are worked
// out again once.
// 9 Nov 2026 (sim4): the simulator moved again (SIM_VERSION 2026-11-09-sim4, Joo's PR #729); answers saved under sim3
// are worked out again once.
// 14 Nov 2026 (sim5): the simulator moved again (SIM_VERSION 2026-11-14-sim5, upstream fa805e2d1); answers saved under
// sim4 are worked out again once.
export const INSTANT_RULES = '2026-11-14-sim5';

/**
 * The table files a saved answer was read from, from its url (a delivery chain's links in order, a gear composite's low table,
 * a plain table): named in the answer's identity so that one rebuilt, replaced under another range or removed makes the answer
 * stale (the audit's finding 3/9, 6 Dec 2026). Not the maxed table (named already), not a gear-shift url (only the maxed table).
 */
export function chainFilesOf(tableUrl: string | undefined): string[] {
  if (!tableUrl) return [];
  const name = (u: string) => u.slice(u.lastIndexOf('/') + 1);
  const urls: string[] = [];
  const dl = parseDeliveryUrl(tableUrl);
  const c = dl ? null : parseCompositeUrl(tableUrl);
  if (dl) urls.push(dl.low.url, dl.high.url, ...(dl.more ?? []).map(m => m.url));
  else if (c) urls.push(c.low, c.high);
  else if (!/^[a-z]+:/.test(tableUrl)) urls.push(tableUrl);
  return [...new Set(urls.map(name).filter(n => n && n !== 'table-v2.bin' && n !== 'table.bin'))];
}

/** One file as tables.json lists it: what changes when the file is rebuilt, restamped or replaced. */
export function entryIdentity(e: TableEntry): string {
  return [e.file, e.simVersion ?? '', e.builtAt ?? '', e.from, e.bonus, e.k].join(',');
}

/**
 * The tables the instant answer could read for this player, as they stand: for each name it tries (their own
 * table's and their gear's, each `.v2` name and plain one as tableGear.ts ownTableNames / gearTableFiles give them;
 * the maxed one), the listed file under that name or alias, or "-" for none. Another
 * player's file coming or going changes nothing. Null when tables.json couldn't be read.
 */
export function tablesIdentity(entries: readonly TableEntry[] | null, names: readonly string[]): string | null {
  if (!entries) return null;
  return [
    `rules=${INSTANT_RULES}`,
    // The code that works the answer out (lib/resultCode.ts, Release 7): its own saved answer and the cloud entry key
    // (lib/answersCloud.ts `entryKeyOf` hashes this) change with it.
    `code=${resultCode()}`,
    ...[...new Set(names)].map(n => {
      const e = entries.find(x => x.file === n || x.aliases?.includes(n));
      return `${n}=${e ? entryIdentity(e) : '-'}`;
    }),
  ].join('|');
}

/** A saved answer, as far as this check reads it. */
export interface SavedTables {
  ownChanged?: string;
  gearRule?: number;
  tableUrl?: string;
  /** `tablesIdentity` when it was worked out; absent on one saved before 24 Oct 2026. */
  tables?: string | null;
  /** lib/resultCode.ts `resultCode()` when it was worked out; absent on one saved before Release 7. */
  rc?: string;
  /** BUILD-UP MISSING (search/instantFirstLegs.ts BuildUpFlags): its build-up could not be worked out. */
  buildUpMissing?: boolean;
}

/**
 * Whether a saved answer may be shown again instead of working it out: usable as before (instantSnapshot.ts
 * `snapshotUsable`) and made from the tables there are now. One saved before its tables were kept, or with
 * tables.json unreadable then, is worked out again once. With tables.json unreadable now (offline, say), the saved
 * answer stands: nothing could be checked, and it is better than none (if this build's code worked it out).
 */
export function savedAnswerFits(s: SavedTables | null | undefined, gearRule: number, now: string | null): boolean {
  if (!s || !snapshotUsable(s, gearRule)) return false;
  // BUILD-UP MISSING (6 Nov 2026): one priced without the build-up because it could not be worked out is never put
  // back (InstantRoute.vue never saves one; this is the belt and braces): worked out again, the build-up asked again.
  if (s.buildUpMissing === true) return false;
  // RELEASE 7 (allanfieldhouse: after a reload onto a new build the page kept the old code's answer, as his inputs had
  // not changed): one worked out by other code (or before answers carried it) is worked out again, even offline. It may
  // still be shown meanwhile, marked "From <time> (older version), checking…" (InstantRoute.vue `showStale`).
  if (!sameResultCode(s.rc)) return false;
  if (now === null) return true;
  return typeof s.tables === 'string' && s.tables === now;
}
