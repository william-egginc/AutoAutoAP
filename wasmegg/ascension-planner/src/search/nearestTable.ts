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

/**
 * THE MAXED BAND (Jordan, 6 Dec 2026: "yes to the tweak"). Tables priced the near-maxed T4L-T4E-T4L save at TE 75-119: 17afaedb (score 0.0231)
 * + form G was -1.14% on average (worst -8.6%), the maxed table + form G (score 0.0345) -0.11% (|e| 0.60%); the score can't tell them apart
 * at that level. So the maxed table wins when its score is at most this far above the best NON-exact table covering the TE, and only when
 * the plain pick is a non-exact, non-earnings table: exact and earnings tables keep priority. Over the 53 board accounts and 30 synthetic
 * players of the 6 Dec audit it moves the 11 near-maxed ones (a gap of 0.0114) and leaves c62371b5 at 0.0106 vs maxed 0.0239 (0.0133) alone.
 */
export const MAXED_TIE_BAND = 0.012;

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
  /** The table's header metronome is the player's tier (undefined when either is unknown): for the after-exact rule. */
  sameMetronome?: boolean;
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

/** The nearest table covering `te`; ties (within NEAREST_TIE of the lowest) go to their own set's table, then the smaller |g|, then the table with the player's stones, then the one
 *  reaching higher (fewer joins), then the file name. Null when none covers it. */
export function pickNearest(tables: readonly NearestTable[], te: number): NearestTable | null {
  const r = pickNearestScore(tables, te);
  if (!r || r.maxed || r.exact || r.earnings) return r;
  // The maxed table when its score is within MAXED_TIE_BAND of the best NON-exact table covering the TE (the pick above is one).
  const mx = tables.find(t => t.maxed && t.from <= te && te <= t.to);
  if (!mx) return r;
  const best = Math.min(
    ...tables.filter(t => !t.maxed && !t.exact && !t.earnings && t.from <= te - reachG(t.shift?.g) && te <= t.to).map(nearestScore)
  );
  return nearestScore(mx) <= best + MAXED_TIE_BAND ? mx : r;
}

function pickNearestScore(tables: readonly NearestTable[], te: number): NearestTable | null {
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
  return [...tied].sort((a, b) => Number(b.exact) - Number(a.exact) || tieG(a) - tieG(b) || tieStones(a) - tieStones(b) || b.to - a.to || (a.file < b.file ? -1 : 1))[0];
}

/** A tie's second break (Tables, set 3, 10 Dec 2026): 0 when the table's delivery stones are the player's, 1 when they differ or either is
 *  unknown. Tachyon-heavy and mid stone mixes on one trio score the same (geo 1, g 0) both ways; the file name decided and the T2C mid save
 *  read T2C 3xT3T, 3.1% too long (max 3.8%). */
function tieStones(t: Pick<NearestTable, 'shift'>): number {
  const s = t.shift?.stones;
  return s && s.table === s.player ? 0 : 1;
}

/** A tie's first break after their own set (Tables, 10 Dec 2026): how far the table's earnings set is from the player's, |g| (a g inside the
 *  rounding tolerance, or unknown, is 0). Grid stone mixes on one trio tie on geo; the tie fell to the file name and a T1C 3xT3Q save read
 *  "T1C none" (g -3.02, median 10.3% off, max 15.9%) over its own table (g about 0, 0.0% off). */
function tieG(t: Pick<NearestTable, 'shift'>): number {
  const g = Math.abs(t.shift?.g ?? 0);
  return g > G_REACH_TOLERANCE ? g : 0;
}

/** What the answer reads from `te` up: the nearest at `te`, then the nearest covering the TE past its last, until the
 *  maxed one (nothing after it). Just the maxed one when it is the nearest at `te`. */
export function nearestChain(
  tables: readonly NearestTable[],
  maxed: NearestTable,
  te: number,
  o: { afterExact?: AfterExactRule } = {}
): NearestTable[] {
  const all = [...tables, maxed];
  const chain: NearestTable[] = [];
  // The guard is on from the start when the player's own (exact or earnings) table ENDED before `te` (T4C-X-T2E from 150+: its own table
  // stops at 149): they are already past it, as if the chain had walked it. An own table that starts later (from 120, at 100) is not behind them.
  let afterExact = all.some(u => (u.exact || u.earnings) && u.to < te);
  for (let at = te; at <= maxed.to; ) {
    // After an EXACT table ends, a non-exact one follows only if the rule lets it; else the maxed table + form G (Tables' cells).
    const t = pickNearest(afterExact ? all.filter(u => allowedAfterExact(u, o.afterExact ?? AFTER_EXACT_RULE)) : all, at);
    if (!t) break;
    afterExact = afterExact || !!(t.exact || t.earnings);
    const cut = t.maxed ? null : switchPoint(all, t, at);
    chain.push(cut === null ? t : { ...t, cutAt: cut });
    if (t.maxed) break;
    at = cut ?? t.to + 1;
  }
  return chain;
}

/**
 * AFTER AN EXACT TABLE (6 Dec 2026, Tables' check cells): T4C-X-T2E had its own 4f7f8f89 to TE 149, then 4f2e425d (score 0.0188, built
 * on a T3E metronome with stones) from 150: 5.4% too early (-7.0 to -3.7), where the maxed table + form G is +0.9%; near-maxed players
 * after a76a3ce7 read 17afaedb (score 0.0195) at only -0.4 to -1.6%, so the score does not predict the error. After an exact link
 * the next may be a non-exact table only when the rule says: 'score' (its |ln geo| is at most AFTER_EXACT_MAX_SCORE) or 'metronome'
 * (its header's metronome tier is the player's; unknown falls back to the score). One setting; Tables' pricing settles it.
 */
export type AfterExactRule = 'score' | 'metronome';
export const AFTER_EXACT_RULE: AfterExactRule = 'score';
export const AFTER_EXACT_MAX_SCORE = NEAREST_TIE;
function allowedAfterExact(u: NearestTable, rule: AfterExactRule): boolean {
  if (u.maxed || u.exact || u.earnings) return true;
  if (rule === 'metronome' && u.sameMetronome !== undefined) return u.sameMetronome;
  return nearestScore(u) <= AFTER_EXACT_MAX_SCORE;
}

/** The metronome's tier in a set of artifacts (the tier in its id, `quantum-metronome-3-2` is 3); null without one. */
export function metronomeTierOf(set: readonly { artifactId?: string | null }[] | null | undefined): number | null {
  for (const s of set ?? []) {
    const m = /metronome-(\d+)-\d+$/.exec(s.artifactId ?? '');
    if (m) return Number(m[1]);
  }
  return null;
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
    const tiers = shift.metronome;
    out.push({
      file: e.file,
      from: e.from,
      to: e.to,
      shift,
      exact,
      earnings,
      ...(e.builtAt ? { builtAt: e.builtAt } : {}),
      ...(tiers && tiers.table !== null && tiers.player !== null ? { sameMetronome: tiers.table === tiers.player } : {}),
    });
  }
  return out;
}
