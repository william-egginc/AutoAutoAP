/**
 * THE NEAREST TABLE (R10, Jordan 25 Nov 2026: "score each table's gear and the player's, answer from the closest one
 * that covers their TE"). With no own table and no board gear table exactly like theirs, the instant answer reads the
 * listed delivery-set table the form G moves least for this player, |ln geo| with geo its sqrt(lambda sigma) as shipped
 * (search/instantGear.ts), among the tables covering their TE; past that table's last TE, the nearest covering the next
 * TE, and so on until the maxed table (a candidate too, scored the same way) is the nearest or the only one left.
 *
 * Measured (aaap-tools/notes/nearest-table-formg-2026-11-25.md, 8 saves, 43 save x TE rows, 3 passes on sample cells):
 * the table this picks was the one nearest exact or within about a point of it. Weak delivery gear (the T3 metronome
 * sets) went from +10 to +16% on the maxed table to +1.6 to +8%; T4 sets with no table of their own stay within about
 * 1.3 points of the maxed one. Scoring by k (the old single scale) instead took a delivery table built with a compass
 * the player's set leaves off (+9 to +15%): sqrt(lambda sigma) counts that shipping, so |ln geo| passes it over.
 * Earnings (g) are not in the score: the delivery tables share the earnings artifacts (their stones differ: Clothed-TE
 * bonus 122.5 to 128.7), and the measured picks held without it; the form G moves each table's rows by its own g.
 *
 * The scores come from tables.json alone (`TableEntry.formGHeader`, the header fields the form G reads), so choosing
 * downloads nothing; only the chosen tables are, as one delivery url (precomputedTable.ts `deliveryUrl` with more).
 */
import { G_REACH_TOLERANCE, type TableHeader } from './precomputedTable';
import type { GearShift } from './instantGear';
import type { TableEntry } from './tableBracket';

/** Two scores this close are a tie (|ln geo|: about half a percent of delivery). */
export const NEAREST_TIE = 0.005;

/** A table the answer could read, with the form G's move from it for this player. */
export interface NearestTable {
  file: string;
  from: number;
  to: number;
  /** The form G's numbers from this table for the player; null when it can't be read (the table read as it is). */
  shift: (Pick<GearShift, 'geo'> & Partial<GearShift>) | null;
  /** Their own delivery set's table (its file or an alias is their delivery key's name: tableGear.ts
   *  `deliveryTableFile`). */
  exact: boolean;
  /** When its entry says it was built (tables.json `builtAt`, copied from the file's header): a loaded file with another one is
   *  not the file the entry describes (a stale cached copy). */
  builtAt?: string;
  /** In a chain: the first TE of the NEXT link, when an exact table takes over inside this one (the guarded walk, 6 Dec 2026);
   *  absent when the link runs to its own last TE. */
  cutAt?: number;
  /** Built on the player's own earnings set (tableGear.ts `earningsTableFile`; Iron, 5 Dec 2026): its delivery set is a
   *  guess the form G moves, so among the tables covering the TE it is read before any other. */
  earnings?: boolean;
  /** The maxed table: the last a chain reads. */
  maxed?: boolean;
}

/** How far the form G moves the table for this player: |ln geo|, 0 when it doesn't move it. */
export function nearestScore(t: Pick<NearestTable, 'shift'>): number {
  const geo = t.shift?.geo;
  return geo && geo > 0 ? Math.abs(Math.log(geo)) : 0;
}

/** The g that has to be inside a table's reach: 0 for a g inside the rounding tolerance (the same set) or below it
 *  (earnings above the table's set read rows above, which counts as 0). */
function reachG(g: number | undefined): number {
  return g !== undefined && g > G_REACH_TOLERANCE ? g : 0;
}

/**
 * Whether a loaded file is the one its tables.json entry describes (6 Dec 2026: a table replaced in place under another from/to
 * can be held old by a cache in front): the same first and last TE, and the same build time when both say one. The choice reads
 * the entry; the answer reads the file, so a link that fails this is dropped and the choice made again.
 */
export function matchesEntry(
  header: { from: number; to: number; builtAt?: string },
  entry: Pick<NearestTable, 'from' | 'to' | 'builtAt'>
): boolean {
  return header.from === entry.from && header.to === entry.to && (!header.builtAt || !entry.builtAt || header.builtAt === entry.builtAt);
}

/** The nearest table covering `te`; ties (within NEAREST_TIE of the lowest) go to their own set's table, then the one
 *  reaching higher (fewer joins), then the file name. Null when none covers it. */
export function pickNearest(tables: readonly NearestTable[], te: number): NearestTable | null {
  // The form G reads the table's row TE - g (precomputedTable.ts gearShiftTable), so a table covers a TE when its first
  // row is at or under that: from <= TE - g (a TE 80 with g 37 reads about row 43, below a table starting at 75). A
  // negative g (earnings above the table's set) reads rows above and counts as 0. The maxed table is the last resort
  // and is never refused here: `formGBelowReach` tells the page when its answer is optimistic.
  const reach = tables.filter(t => (t.maxed ? t.from <= te : t.from <= te - reachG(t.shift?.g)) && te <= t.to);
  // A table built on their own earnings set comes first when one covers (the nearest of those by the same rule).
  const covering = reach.some(t => t.earnings) ? reach.filter(t => t.earnings) : reach;
  if (!covering.length) return null;
  const best = Math.min(...covering.map(nearestScore));
  const tied = covering.filter(t => nearestScore(t) <= best + NEAREST_TIE);
  return [...tied].sort((a, b) => Number(b.exact) - Number(a.exact) || b.to - a.to || (a.file < b.file ? -1 : 1))[0];
}

/** What the answer reads from `te` up: the nearest at `te`, then the nearest covering the TE past its last, until the
 *  maxed one (nothing after it). Just the maxed one when it is the nearest at `te`. */
export function nearestChain(tables: readonly NearestTable[], maxed: NearestTable, te: number): NearestTable[] {
  const all = [...tables, maxed];
  const chain: NearestTable[] = [];
  for (let at = te; at <= maxed.to; ) {
    const t = pickNearest(all, at);
    if (!t) break;
    const cut = t.maxed ? null : switchPoint(all, t, at);
    chain.push(cut === null ? t : { ...t, cutAt: cut });
    if (t.maxed) break;
    at = cut ?? t.to + 1;
  }
  return chain;
}

/**
 * THE GUARDED WALK (6 Dec 2026; the audit's finding 3: T4L-T4E-T4L at TE 100 read 17afaedb to 339 and never its own c62371b5
 * from 120). Inside the link `t` that starts at `at`, the first TE where an EXACT table (the player's own key or earnings set)
 * with a score of about 0 starts to cover, when it scores clearly better than `t` (by more than NEAREST_TIE: a table only a little
 * nearer adds a download for nothing); else null. A table that is merely nearer by score never takes over: Tables measured
 * 4f2e425d for T4C-X-T2E at |ln geo| 0.019 and it was 5-6% too early (it was built on a T3E metronome with stones).
 */
function switchPoint(all: readonly NearestTable[], t: NearestTable, at: number): number | null {
  let best: number | null = null;
  for (const u of all) {
    if (u === t || u.maxed || !(u.exact || u.earnings)) continue;
    if (nearestScore(u) > NEAREST_TIE || nearestScore(t) - nearestScore(u) <= NEAREST_TIE) continue;
    // The first TE whose row TE - g is inside it, after `at` and inside both tables.
    const x = Math.max(at + 1, Math.ceil(u.from + reachG(u.shift?.g)));
    if (x > t.to || x > u.to) continue;
    if (best === null || x < best) best = x;
  }
  // The table that answers there must be the one we cut to (another covering table may rank first).
  if (best !== null && pickNearest(all, best)?.file === t.file) return null;
  return best;
}

/** The header fields the form G reads (search/instantGear.ts `instantGearShift`), from a tables.json entry. */
export function formGHeaderOf(e: Partial<TableEntry> & Pick<TableEntry, 'formGHeader'>): TableHeader {
  return { ...e.formGHeader, from: e.from, to: e.to, simVersion: e.simVersion } as unknown as TableHeader;
}

/** The tables.json entries the answer can score: with the form G's header fields and a last TE, by this simulator,
 *  not the maxed table, and with a form G move for this player (`shiftOf`). */
export function nearestCandidates(
  entries: readonly Partial<TableEntry>[],
  o: {
    maxedFile: string;
    /** Their delivery key's table name (tableGear.ts `deliveryTableFile`), when they have a key. */
    playerFiles: ReadonlySet<string>;
    /** Their earnings key's table name (tableGear.ts `earningsTableFile`), when they have a set. */
    earningsFiles?: ReadonlySet<string>;
    /** Their earnings key (tableGear.ts `earningsKey`), matched against an entry's `earnings` field. */
    earningsKey?: string | null;
    simOk: (e: Partial<TableEntry>) => boolean;
    shiftOf: (header: TableHeader) => GearShift | null;
  }
): NearestTable[] {
  const out: NearestTable[] = [];
  for (const e of entries) {
    if (!e.file || e.file === o.maxedFile || !e.formGHeader || e.from === undefined || e.to === undefined) continue;
    if (!o.simOk(e)) continue;
    // An earnings-set table (its delivery stamp is a guess) is a candidate only for the earnings set it is built on,
    // by its key or by its served name; for anyone else it is never scored by delivery.
    const earnings =
      (!!e.earnings && !!o.earningsKey && e.earnings === o.earningsKey) ||
      [e.file, ...(e.aliases ?? [])].some(n => o.earningsFiles?.has(n));
    if (e.earnings && !earnings) continue;
    const shift = o.shiftOf(formGHeaderOf(e as Partial<TableEntry> & Pick<TableEntry, 'formGHeader'>));
    if (!shift) continue;
    const exact = [e.file, ...(e.aliases ?? [])].some(n => o.playerFiles.has(n));
    out.push({ file: e.file, from: e.from, to: e.to, shift, exact, earnings, ...(e.builtAt ? { builtAt: e.builtAt } : {}) });
  }
  return out;
}
