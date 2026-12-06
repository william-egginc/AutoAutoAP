/**
 * Fetching a player's tables in the background while they are elsewhere on the site (the user,
 * 7 Oct), so the instant answer is ready when they open Fastest route or By a date. Only the files
 * that player will use, in the order the panel needs them, one at a time and at low priority, gzipped:
 * the browser's HTTP cache keeps them, and the route workers' own fetch then revalidates (a 304)
 * instead of downloading again (search/tableFetch.ts). Never on a phone, a small machine, a saved-data
 * connection or a 2G one; never an error: a file that fails is simply fetched when the panel opens.
 */
import { isSmallDevice } from './device';
import { tableSimMismatch } from './simVersion';
import { MAXED_TABLE_FILE, coversTe, isMaxed, pickBracket, type Gear, type TableEntry } from './tableBracket';

/** The files to fetch for a player, in order: their own table if the site has one; else the table of
 *  their gear and the maxed one; else the maxed one and then the nearest tables above and below. */
export function prefetchPlan(o: {
  entries: TableEntry[];
  /** The player's own table's file names and their gear's: the names to try, in the order the page tries
   *  them (tableGear.ts `ownTableNames`: the `.v2` name, then the plain one; `gearTableFiles`: each `.v2` name,
   *  then the plain ones, each as v3, v2 canonical, then legacy). */
  own: string | string[] | null;
  gear: string | string[] | null;
  /** The file of the table built on their delivery set, under its alias (tableGear.ts `deliveryTableFile`), when they
   *  have a delivery key: what the instant answer reads when no own or gear table is listed (QA batch 11, 24 Nov 2026:
   *  without it the neighbours below were fetched for nothing, as the answer then skips them). */
  delivery?: string | null;
  /** The file of the table built on their earnings set, under its alias (tableGear.ts `earningsTableFile`; Iron, 5 Dec
   *  2026): read before the delivery-set ones, so it is fetched first. */
  earnings?: string | null;
  /** Their earnings bonus and delivery k, for the nearest tables; null when unknown. */
  player: Gear | null;
  te: number;
}): string[] {
  // Only files the instant answer would read: from the player's TE, and stamped with this simulator (code review
  // 22 Nov 2026, T1.6: an own table of another simulator was fetched, then passed over for the form G).
  const usable = o.entries.filter(e => coversTe(e, o.te) && !tableSimMismatch(e));
  const list = (f: string | string[] | null) => (Array.isArray(f) ? f : f ? [f] : []);
  const own = list(o.own).find(f => usable.some(e => e.file === f));
  if (own) return [own];
  // A gear table under the first name the page will fetch it by: its file or one of its aliases.
  const listed = (f: string) => usable.some(e => e.file === f || e.aliases?.includes(f));
  const gear = list(o.gear).find(listed);
  if (gear) return [gear, MAXED_TABLE_FILE];
  // The delivery-set and earnings-set tables are fetched by the entry's own file name (instantCompute.ts: the nearest
  // choice reads `${base}${t.file}`), and the HTTP cache is per URL: warm that name, not the alias (review 6 Dec 2026, finding 6).
  const entryOf = (f: string) => usable.find(e => e.file === f || e.aliases?.includes(f));
  const earn = o.earnings ? entryOf(o.earnings) : undefined;
  if (earn) return [earn.file, MAXED_TABLE_FILE];
  const deliv = o.delivery ? entryOf(o.delivery) : undefined;
  if (deliv) return [deliv.file, MAXED_TABLE_FILE];
  const out = [MAXED_TABLE_FILE];
  if (o.player && !isMaxed(o.player)) {
    const { above, below } = pickBracket(usable, o.player);
    for (const e of [above, below]) if (e && !out.includes(e.file)) out.push(e.file);
  }
  return out;
}

type Nav = Partial<Navigator> & {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};

/** Whether this device and connection should fetch ahead at all. */
export function prefetchAllowed(nav: Nav = globalThis.navigator ?? {}): boolean {
  const c = nav.connection;
  if (c?.saveData) return false;
  if (c?.effectiveType && /(^|-)2g$/.test(c.effectiveType)) return false;
  return !isSmallDevice(nav);
}

/**
 * Each file's .gz, one after another, at low priority into the HTTP cache; the bytes are read and
 * dropped (the workers read them from the cache). Failures are ignored.
 */
export async function prefetchFiles(
  base: string,
  files: string[],
  fetchFn: (url: string, init: RequestInit & { priority?: string }) => Promise<Response> = (u, i) => fetch(u, i)
): Promise<string[]> {
  const fetched: string[] = [];
  for (const f of files) {
    try {
      const res = await fetchFn(`${base}${f}.gz`, { priority: 'low' });
      if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) continue;
      const reader = res.body?.getReader();
      if (reader) while (!(await reader.read()).done);
      fetched.push(f);
    } catch {
      // The panel fetches it when it opens.
    }
  }
  return fetched;
}

/** Whether the instant answer has a table of this player's own: 'own' (built from their account),
 *  'gear' (built on a board account with exactly their gear, under either of `gearTableNames`), or
 *  'none' (it estimates from the maxed table and its neighbours). The Science tab's gear cards say it. */
export type GearCoverage = 'own' | 'gear' | 'earnings' | 'delivery' | 'none';
/** 'delivery': no table of their own or of their exact gear, but one built on their delivery set (`delivery`, its
 *  alias), which the instant answer moves to the rest of their gear (QA batch 11, 24 Nov 2026). */
/** 'earnings' (Science's Any other gear card, Jordan 5 Dec 2026): a table built on their earnings set (`earnings`, its
 *  alias: tableGear.ts `earningsTableFile`) that the page would read: listed with its `earnings` key and the header
 *  fields the form G reads, by this simulator, and covering `te` when it is known. After own and gear, before delivery. */
export function gearCoverage(
  all: TableEntry[],
  own: string | string[] | null,
  gear: string[],
  delivery: string | null = null,
  earnings: string | null = null,
  te?: number
): GearCoverage {
  // Only files the instant answer would use: one stamped with another simulator (or none) is skipped there
  // (InstantRoute.vue `tableSimMismatch`), so it must not read as "has an instant answer" here.
  const entries = all.filter(e => !tableSimMismatch(e));
  const owns = Array.isArray(own) ? own : own ? [own] : [];
  if (owns.some(f => entries.some(e => e.file === f))) return 'own';
  if (gear.some(f => entries.some(e => e.file === f || e.aliases?.includes(f)))) return 'gear';
  if (
    earnings &&
    entries.some(
      e =>
        !!e.earnings &&
        !!e.formGHeader &&
        (e.file === earnings || e.aliases?.includes(earnings)) &&
        (te === undefined || coversTe(e, te))
    )
  )
    return 'earnings';
  if (delivery && entries.some(e => e.file === delivery || e.aliases?.includes(delivery))) return 'delivery';
  return 'none';
}
