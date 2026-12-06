/**
 * Per-account precomputed tables (the user, 1 Oct 2026: tables built on real gear, not only on the
 * maxed reference account). Two things the generator (scripts/precompute.ts) and the page
 * (components/auto/InstantRoute.vue) must agree on exactly, so they live here once:
 *
 * THE FILE'S NAME. A table is served at a public URL, and nothing derived from the player id may be
 * guessable from it (search/owner.ts: the id is sixteen digits, so a plain hash of it can be searched).
 * The name is PBKDF2-SHA256 of the id with a fixed salt and 200,000 iterations: a tenth of a second
 * in the browser, once, and far beyond searching all 10^16 ids. The id itself never leaves the page.
 *
 * THE GEAR STAMP. What a table's builds depend on besides the start: the sets the simulator's
 * optimizer picks from the inventory (earnings, and delivery at no research and at the research a
 * build waits with), epic research and colleggtibles. Stamped into the table when it is made; the page
 * works the same stamp out from the loaded save and uses the table only when they match. The sets, not
 * the raw inventory: a new artifact that changes no choice leaves the table exact, and the save's
 * current research (which moves mid-ascension) is not part of it.
 */
import { getOptimalELRSet } from '@/lib/artifacts';
import { toRaw } from 'vue';
import { workerCopy } from './workerCopy';
import { trimBackupForWorkers } from './workerBackup';
import { perfStep } from '@/lib/buildUpDebug';
import { describeLoadoutSlots, type LoadoutSlot } from './csv';
import { getColleggtibleTiers, modifiersFromColleggtibleTiers } from 'lib/collegtibles';
import { epicResearchDefs } from 'lib/planners/epicResearch';
import type { EquippedArtifact } from '@/lib/artifacts/types';
import type { SearchInputs } from './types';

const SALT = 'egg-precompute-table-v1';
const ITERATIONS = 200_000;

/** The table file's name for a player id: `acct-` and 24 hex digits. */
export async function tableName(playerId: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(playerId), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(SALT), iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    96
  );
  return 'acct-' + [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('') + '.bin';
}

export interface TableGear {
  earnings: LoadoutSlot[];
  /** The delivery set the optimizer picks with no common research, and with `research`. */
  deliveryBare: LoadoutSlot[];
  deliveryFull: LoadoutSlot[];
  /** The research `deliveryFull` is picked at (the table's k3 research). */
  research: Record<string, number>;
  epicResearch: Record<string, number>;
  colleggtibles: Record<string, number>;
}

/** The gear stamp of the account `inputs` was collected from. `earnings`: its earnings set as the
 *  store reads it (`readInventory().earnings`). */
export function gearStamp(
  inputs: SearchInputs,
  earnings: EquippedArtifact[] | null | undefined,
  research: Record<string, number>
): TableGear | null {
  return perfStep('gearStamp', () => stampOf(inputs, earnings, research));
}

/** The delivery sets worked out for the last save read here, by their research (`deliverySets`). */
let deliveryMemo: { save: string; sets: Map<string, EquippedArtifact[] | null> } | null = null;

/**
 * The delivery-set optimizer's answer for this save at a research, each on a FRESH COPY of the save and kept for the last
 * save (review 15 Nov 2026 P6). getOptimalELRSet caches the first set STRUCTURE it finds per backup OBJECT
 * (lib/planners/artifacts/virtue.ts structureCache; a search on a copy is a miss and leaves the page's cache alone, and
 * `bypassStructureCache` would still store), so on the page's own save the answer for a research depended on whatever
 * research ran first: Iron's table scored after another table read a player with the T4C compass as without it, geo 0.877
 * where it is 1 (6 Dec 2026). A copy per research makes it a function of the save and the research alone. The sets are
 * kept by what the optimizer reads of the save (the trimmed copy as text, the epic research and colleggtible modifiers),
 * so an edited save, even one changed in place, is worked out again. Null without a save.
 */
function deliverySets(inputs: Pick<SearchInputs, 'context'>): ((research: Record<string, number>) => EquippedArtifact[] | null) | null {
  const ctx = inputs.context;
  // The plain save under the store's proxy (spec-mainfreeze, 31 Oct 2026): read through Vue's traps, the two copies
  // below walked the whole 2.8 MB save proxy by proxy, about a second of the main thread on a fast Mac (several on a
  // busy one), every time the instant answer or the table prefetch picked a table.
  const raw = toRaw(ctx.rawBackup);
  if (!raw) return null;
  // Only the part of the save getOptimalELRSet reads is copied (search/workerBackup.ts, the same cut the workers get: the
  // research, epic research and colleggtible modifiers are passed here, so nothing else of the save is read).
  let fresh: unknown = workerCopy(trimBackupForWorkers(raw, ctx));
  const saveKey = JSON.stringify([fresh, ctx.epicResearchLevels ?? null, ctx.colleggtibleModifiers ?? null]);
  if (deliveryMemo?.save !== saveKey) deliveryMemo = { save: saveKey, sets: new Map() };
  const sets = deliveryMemo.sets;
  return commonResearch => {
    const key = JSON.stringify(commonResearch ?? null);
    let got = sets.get(key);
    if (got === undefined) {
      // The copy the key was read from is used once (a fresh object: see above), then new ones.
      const backup = fresh ?? workerCopy(trimBackupForWorkers(raw, ctx));
      fresh = null;
      got = getOptimalELRSet(backup as typeof raw, {
        commonResearch,
        epicResearchLevels: ctx.epicResearchLevels,
        colleggtibleModifiers: ctx.colleggtibleModifiers,
        assumeMaxHabsVehicles: true,
      }) as EquippedArtifact[] | null;
      sets.set(key, got);
    }
    // A copy: what a caller does with its set never reaches the memo.
    return got ? (JSON.parse(JSON.stringify(got)) as EquippedArtifact[]) : got;
  };
}

/** The delivery set the optimizer picks for this save at `research` (maxed habs and vehicles): the stamp's, and the one the
 *  form G reads for the player (search/instantGear.ts), the same whatever else was read first. */
export function deliverySetOf(inputs: Pick<SearchInputs, 'context'>, research: Record<string, number>): EquippedArtifact[] | null {
  const sets = deliverySets(inputs);
  return sets ? sets(research) : null;
}

function stampOf(
  inputs: SearchInputs,
  earnings: EquippedArtifact[] | null | undefined,
  research: Record<string, number>
): TableGear | null {
  const ctx = inputs.context;
  const delivery = deliverySets(inputs);
  if (!delivery) return null;
  const raw = toRaw(ctx.rawBackup);
  const sorted = (r: Record<string, number> | undefined) =>
    Object.fromEntries(Object.entries(r ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  return {
    earnings: describeLoadoutSlots(earnings),
    deliveryBare: describeLoadoutSlots(delivery({})),
    deliveryFull: describeLoadoutSlots(delivery(research)),
    research: sorted(research),
    epicResearch: sorted(ctx.epicResearchLevels as Record<string, number>),
    colleggtibles: sorted(getColleggtibleTiers(raw)),
  };
}

/** The 24 hex digits of SHA-256 of `text`, as a gear table's file name. */
async function gearFile(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return (
    'gear-' +
    [...new Uint8Array(bytes)]
      .slice(0, 12)
      .map(b => b.toString(16).padStart(2, '0'))
      .join('') +
    '.bin'
  );
}

/**
 * A gear table's file name (tables built on a board account's gear, not an account): SHA-256 of the
 * stamp, worked out at the maxed table's own waiting research so the page can work it out before it
 * loads anything else. Gear is not private (the board shows it), so a plain hash will do.
 *
 * The canonical name: the stamp with every set as `asWorn` has it (artifacts sorted, stones pooled and
 * sorted, the same rule `gearChanges` compares by) and the research maps with their keys in code-point
 * order, under `v: 2` so it can never equal a legacy name. The same gear gives the same name however
 * the slots and stones are arranged. Tables made from now on are named this way; the deployed ones are
 * aliased under it (~/code/aaap-tools/alias-gear-tables.sh), and the page also tries the legacy name
 * (`gearTableNames`). The alias script works the same name out in plain Node: keep the two in step.
 */
export async function gearTableName(stamp: TableGear): Promise<string> {
  return gearFile(JSON.stringify(canonicalGear(stamp)));
}

/** The stamp as the canonical name hashes it (`gearTableName`). */
export function canonicalGear(stamp: TableGear): object {
  const keys = (r: Record<string, number>) =>
    Object.fromEntries(Object.entries(r ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return {
    v: 2,
    earnings: asWorn(stamp.earnings),
    deliveryBare: asWorn(stamp.deliveryBare),
    deliveryFull: asWorn(stamp.deliveryFull),
    epicResearch: keys(stamp.epicResearch),
    colleggtibles: keys(stamp.colleggtibles),
  };
}

/** The name gear tables were deployed under before 11 Oct 2026: the stamp hashed as worn, so the same
 *  gear in another slot order or stone split gave another name. Kept to find those tables until each
 *  has its canonical alias, and for the instant record's `gear.stamp` (analysis matches it to files). */
export async function legacyGearTableName(stamp: TableGear): Promise<string> {
  const { research: _research, ...gear } = stamp;
  void _research;
  return gearFile(JSON.stringify(gear));
}

/**
 * The epic research the planner models (lib/epicResearch.ts epicResearchDefs), each at the save's
 * level or 0, keys sorted. Saves also carry research the planner never reads (silo quality, warp
 * shift: 11 Oct 2026, the main and theFliris have 40 and 16, the alt 0 and 0), which changes no build
 * but split every v2 name: a board gear table built on the alt's save could never match a real owner.
 */
export function simEpicResearch(levels: Record<string, number> | undefined): Record<string, number> {
  return Object.fromEntries(
    epicResearchDefs
      .map(d => d.id)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map(id => [id, levels?.[id] ?? 0])
  );
}

/** What the colleggtibles do (lib/collegtibles.ts modifiersFromColleggtibleTiers: the multipliers
 *  the simulator reads), not which eggs at which tier: a new egg with no effect, or the same effect
 *  from other eggs, is the same farm. Rounded to 12 significant digits so float order can't split. */
export function colleggtibleEffects(tiers: Record<string, number> | undefined): Record<string, number> {
  const mods = modifiersFromColleggtibleTiers(tiers ?? {}) as unknown as Record<string, number>;
  return Object.fromEntries(
    Object.keys(mods)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map(k => [k, Number(mods[k].toPrecision(12))])
  );
}

/** The stamp as the v3 name hashes it: v2's sets, but only what the simulator reads of the account
 *  (`simEpicResearch`, `colleggtibleEffects`). */
export function canonicalGearV3(stamp: TableGear): object {
  return {
    v: 3,
    earnings: asWorn(stamp.earnings),
    deliveryBare: asWorn(stamp.deliveryBare),
    deliveryFull: asWorn(stamp.deliveryFull),
    epicResearch: simEpicResearch(stamp.epicResearch),
    colleggtibles: colleggtibleEffects(stamp.colleggtibles),
  };
}

/** The v3 gear table name (11 Oct 2026): what the page looks up first. Deployed tables get it as an
 *  alias (~/code/aaap-tools/alias-gear-tables-v3.sh); new tables can be packed under it. */
export async function gearTableNameV3(stamp: TableGear): Promise<string> {
  return gearFile(JSON.stringify(canonicalGearV3(stamp)));
}

/** The names to look a player's gear table up under, in order: v3, v2 canonical, then legacy. */
export async function gearTableNames(stamp: TableGear): Promise<string[]> {
  const names = [await gearTableNameV3(stamp), await gearTableName(stamp), await legacyGearTableName(stamp)];
  return [...new Set(names)];
}

/**
 * VERSION 2 NAMES (24 Oct 2026, the same reason as the maxed table's `table-v2.bin`, tableBracket.ts
 * MAXED_TABLE_FILE): pages from before instant answer v2 read `acct-<hex>.bin` and `gear-<hex>.bin` with a loader
 * that refuses version 2 ("precomputed table version 2 is not supported"), so an own or gear table of version 2
 * deployed under the plain name blanked that account's instant answer in every open older tab. A version 2 own or
 * gear table goes under `acct-<hex>.v2.bin` / `gear-<hex>.v2.bin` (and `.v2.bin.gz`); version 1 keeps the plain
 * name, which older pages go on reading. This page tries the `.v2` name first and the plain one only after it
 * misses; it reads either version under either name, and one it can't read is no table, quietly.
 */
export function v2TableName(name: string): string {
  return name.replace(/(?<!\.v2)\.bin$/, '.v2.bin');
}

/** The `.v2` name's plain one (`acct-<hex>.v2.bin` -> `acct-<hex>.bin`); any other name as it is. */
export function plainTableName(name: string): string {
  return name.replace(/\.v2\.bin$/, '.bin');
}

/** The file names a player's own table is looked up under, in order: the `.v2` name, then the plain one. */
export async function ownTableNames(playerId: string): Promise<string[]> {
  const name = await tableName(playerId);
  return [v2TableName(name), name];
}

/** The file names a player's gear table is looked up under, in order: every `gearTableNames` name's `.v2` first
 *  (v3, v2 canonical, legacy), then the plain ones in the same order. A version 2 file is always the newer, so
 *  no plain file is taken while one of them is there. */
export async function gearTableFiles(stamp: TableGear): Promise<string[]> {
  const names = await gearTableNames(stamp);
  return [...names.map(v2TableName), ...names];
}

/**
 * A set as what it does: its artifacts and its stones, each as a sorted list. An artifact's effect and
 * a stone's effect are each a factor of their own, whichever artifact the stone sits in
 * (src/lib/artifacts/calculator.ts multiplies every effect in), so the same artifacts with the same
 * stones are the same set however they are worn.
 *
 * Why not the slots as they are: the earnings set is read from the save by the optimizer
 * (lib/artifacts/virtue.ts getOptimalEarningsSet), which puts its stones on the artifacts as the save
 * has them now. The alt (10 Oct) had its own table dropped twice for the same gear: first for its
 * earnings set re-equipped in another slot order (38 of 38 rebuilt cells identical to the bit), then,
 * with its stones moved to its delivery set mid-ascension, for the optimizer putting the same nine T4
 * and three T3 lunar stones three to an artifact in another split.
 */
function asWorn(slots: LoadoutSlot[]): { artifacts: string[]; stones: string[] } {
  return {
    artifacts: slots.map(s => s.artifact).sort(),
    stones: slots.flatMap(s => s.stones).sort(),
  };
}

/**
 * Which rule `gearChanges` compares by. A saved instant answer (InstantRoute.vue's snapshot) keeps
 * the gear note it was shown with, so one saved under an older rule is worked out again rather than
 * shown with a note this rule would not give. 1: slots exactly; 2 (0ec1fe28): slot order ignored;
 * 3: which artifact a stone is in ignored too; 4: only the epic research and colleggtible effects
 * the simulator reads. Raise it whenever `gearChanges` changes.
 */
export const GEAR_RULE = 4;

/** What differs between a table's stamp and the player's, in words; empty when they match. Which
 *  slot an artifact is in and which artifact a stone is in are ignored here only (`asWorn`): the
 *  stamp itself (and so every gear-<sha> name) is unchanged. */
export function gearChanges(table: TableGear, mine: TableGear): string[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const sameSet = (a: LoadoutSlot[], b: LoadoutSlot[]) => same(asWorn(a), asWorn(b));
  const out: string[] = [];
  if (!sameSet(table.earnings, mine.earnings)) out.push('earnings set');
  if (!sameSet(table.deliveryBare, mine.deliveryBare) || !sameSet(table.deliveryFull, mine.deliveryFull))
    out.push('delivery set');
  // Only what the simulator reads (rule 4): research it never models and colleggtibles with the
  // same effects no longer count as a change.
  if (!same(simEpicResearch(table.epicResearch), simEpicResearch(mine.epicResearch))) out.push('epic research');
  if (!same(colleggtibleEffects(table.colleggtibles), colleggtibleEffects(mine.colleggtibles))) out.push('colleggtibles');
  return out;
}

/**
 * DELIVERY-SET TABLES (Jordan, 23 Nov 2026: "just the artifacts is how you distinguish them"). A table built on one
 * delivery set (Carpet's combinations: the best earnings set, everything else maxed) is found by the three delivery
 * artifacts alone, metronome / compass / gusset at their tier and rarity: no stones, and not the fourth slot, which is
 * the stone holder. The rest of the player's gear (earnings, stones, epic research, colleggtibles) is the form G's to
 * move, from that table rather than the maxed one (search/instantCompute.ts `chooseInstantTable`).
 */
const DELIVERY_ARTIFACTS = ['Quantum metronome', 'Interstellar compass', 'Gusset'] as const;

/** `T4L-T4E-T4L` (metronome / compass / gusset) for a delivery set as words (csv.ts `describeLoadoutSlots`), X for one
 *  not in it (`T3E-X-T2E`, as `earningsKey`: orchestrator for Jordan, 24 Nov 2026, Carpet's 09f8b316 set drops its T4C
 *  compass for a cube at full research), or null without a set or with none of the three. Dashes, as the collector
 *  takes it ([A-Za-z0-9_-]{1,24}, collector 5a156536e). */
export function deliveryKey(slots: readonly LoadoutSlot[] | null | undefined): string | null {
  if (!slots?.length) return null;
  const parts = DELIVERY_ARTIFACTS.map(name => {
    const label = slots.find(s => s.artifact.slice(s.artifact.indexOf(' ') + 1) === name)?.artifact;
    return label ? label.slice(0, label.indexOf(' ')) : null;
  });
  return parts.some(p => p) ? parts.map(p => p ?? 'X').join('-') : null;
}

/** The name a delivery set's table is served under (a copy of the built table, listed as its alias in aliases.json):
 *  a version 2 gear name, so tables.json and the page's file rules take it as any gear table. */
export async function deliveryTableFile(key: string): Promise<string> {
  return (await gearFile(`delivery ${key}`)).replace(/\.bin$/, '.v2.bin');
}

/** The name an earnings-set table is served under (Iron's low-artifact table, 5 Dec 2026): the table is built on one
 *  earnings set (`earningsKey`, `T4C-T4E-T4C-T3R`) with a guessed delivery set, so it is found by the earnings key alone
 *  and the form G moves delivery to the player's own. A version 2 gear name, as `deliveryTableFile`, listed as the
 *  built table's alias. */
export async function earningsTableFile(key: string): Promise<string> {
  return (await gearFile(`earnings ${key}`)).replace(/\.bin$/, '.v2.bin');
}

/** `T4L-T4L-T4L-T4L` (necklace / totem / cube / ankh: tier and rarity, X for one not worn) for an earnings set as words,
 *  or null without a set. For the instant answer record (Jordan, 24 Nov 2026), not a table name. */
export function earningsKey(slots: readonly LoadoutSlot[] | null | undefined): string | null {
  if (!slots?.length) return null;
  return ['Demeters necklace', 'Lunar totem', 'Puzzle cube', 'Tungsten ankh']
    .map(name => {
      const label = slots.find(s => s.artifact.slice(s.artifact.indexOf(' ') + 1) === name)?.artifact;
      return label ? label.slice(0, label.indexOf(' ')) : 'X';
    })
    .join('-');
}

/** Two letters a stone type, as one letter would clash (Tachyon / Terra, Shell / Soul, Lunar / Life). */
const STONE_CODES: Record<string, string> = {
  Tachyon: 'Ta',
  Quantum: 'Qu',
  Lunar: 'Lu',
  Terra: 'Te',
  Shell: 'Sh',
  Life: 'Li',
  Soul: 'So',
  Dilithium: 'Di',
  Prophecy: 'Pr',
  Clarity: 'Cl',
};

/** The stones slotted in a set (every slot, a delivery set's stone holder included; spares never), counted by type with
 *  no tier, most first: `Qu5-Ta5-Te1`. Null when none is slotted, or when it would be over the collector's 48 characters
 *  (left out, never cut). For the instant answer record (Jordan, 24 Nov 2026). */
export function stonesKey(slots: readonly LoadoutSlot[] | null | undefined): string | null {
  const counts = new Map<string, number>();
  for (const s of slots ?? [])
    for (const stone of s.stones) {
      const type = stone.replace(/^T\d+ /, '').replace(/ stone$/, '');
      const code = STONE_CODES[type] ?? type.replace(/[^A-Za-z]/g, '').slice(0, 2);
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  if (!counts.size) return null;
  const key = [...counts]
    .sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
    .map(([code, n]) => `${code}${n}`)
    .join('-');
  return /^[A-Za-z0-9_-]{1,48}$/.test(key) ? key : null;
}
