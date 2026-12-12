/**
 * Checkpointing a chain search to IndexedDB, so a refresh in hour two of a three-hour run does not
 * throw the run away.
 *
 * Reuses lib/storage/db.ts's `metadata` store (the same partition-by-hashed-player-id scheme the
 * plan library and the active draft already use) rather than introducing a second storage layer.
 *
 * WHAT IS SAVED, AND WHY THAT IS ENOUGH TO RESUME. The expensive thing a run accumulates is the
 * chain -> duration cache: every entry in it is roughly fifteen seconds of CPU that never has to be
 * spent again. The driver itself is deterministic given that cache, so resuming does NOT need the
 * driver's internal loop position — restoring the cache and re-running from the top replays every
 * already-known chain as a cache hit (no simulation, no worker traffic) and then continues from
 * exactly where the run stopped. That is a fast replay, not a re-simulation, and it is far more
 * robust than serialising a half-finished nested loop.
 *
 * Per-leg summaries are kept ONLY for the current best chain. They exist to render the results
 * table; keeping them for every cached chain would multiply the record's size by roughly six for
 * information nothing reads.
 */
import type { TimeOffWindow } from './types';
import { loadMetadata, saveMetadata } from '@/lib/storage/db';
import type { CacheEntry } from './driver';
import type { ProvisionalRow, SearchSpace } from './submission';
import type { WatchLinkState } from './watchLink';
import { availabilityKey, type Availability } from './availability';
import { blockedFromHex } from './availabilitySchedule';
import { milestonesKey, type Milestone } from './milestones';
import { SIM_VERSION } from './simVersion';
import {
  FIRST_ASCENSION_WORDS,
  firstAscensionFromTag,
  firstAscensionTag,
  readFirstAscension,
  type FirstAscension,
} from './firstAscension';
import type { EffortTier, LegSummary } from './types';

const METADATA_KEY = 'chainSearchRun';
/** Unfinished runs moved aside when a different run took the slot, newest first. */
const INTERRUPTED_KEY = 'chainSearchInterrupted';
/** How many moved-aside runs are kept. Each can be a couple of MB plus its save. */
export const MAX_INTERRUPTED = 3;

/** Bumped whenever the shape below changes, or whenever a simulator change would make old cached
 *  durations wrong. A mismatched version discards the checkpoint rather than resuming onto numbers
 *  produced by different code — a silently stale cache is worse than no cache. */
const RECORD_VERSION = 1;

export interface SearchCheckpoint {
  version: number;
  /** Identifies the run's inputs. A checkpoint only resumes onto an identical fingerprint: the plan
   *  start, the player's TE and the final target all change every duration in the cache. */
  fingerprint: string;
  effort: EffortTier;
  seedChain: number[];
  bestChain: number[];
  bestSeconds: number;
  bestLegs: LegSummary[];
  /** `key,seconds` pairs — the cache, without per-leg detail. */
  durations: [string, number][];
  /** The run's leg spill's length when this was written (search/legSpill.ts): a carry-on cuts the file
   *  back to it. Absent: the run had none. */
  spillBytes?: number;
  stage: string;
  detail: string;
  chainsDone: number;
  /** True once a run returned normally. The record is still useful - a higher effort tier
   *  replays its cache - but it must not be advertised as an unfinished run to resume. */
  complete: boolean;
  updatedAt: number;

  /**
   * The space an exhaustive run was enumerating, when it was one.
   *
   * ADDED FOR THE CRASH CASE, which is the only case the checkpoint exists for and the one it could
   * not actually finish. Everything needed to carry on was already here -- every priced duration,
   * the fingerprint proving they are still valid -- except the one thing nobody can reconstruct
   * from the outside: WHICH chains the run was working through. So after a crash the cache was
   * replayable in principle and unreachable in practice, because resuming meant retyping the bands
   * exactly and any difference started a different search.
   *
   * Optional and unversioned on purpose. A record written before this field is still a valid
   * record; it simply cannot offer to resume itself, which is what it could do before. Bumping
   * RECORD_VERSION to add it would have deleted the in-flight run of anyone who reloaded mid-search
   * on the release that introduced it -- the exact accident this field is meant to prevent.
   */
  space?: SearchSpace;

  /**
   * The stored save this run was priced under (search/runSaves.ts), when it has one. With it, a
   * resume hands the workers that exact payload, whatever save is loaded now. Optional: a record
   * written before this existed resumes the old way, onto a matching current save only.
   */
  inputsKey?: string;

  /** The player's note on the run (submission.ts `cleanNote`), put back on carry-on. Optional and
   *  unversioned, as `space` is. */
  runNote?: string;

  /** The best so far this run has on the board ("Send best so far"), so a carry-on's final send still
   *  replaces it. Optional and unversioned, as `space` is. Never merged in from an earlier record:
   *  the run's own write says whether it still has one. */
  provisional?: ProvisionalRow;

  /** The run's phone link (search/watchLink.ts), so a carry-on keeps posting under the same key.
   *  Optional and unversioned, as `provisional` is, and never merged in from an earlier record. */
  watch?: WatchLinkState;

  /**
   * The Full sweep queue this run is one chain of (several chains from one click), so a carry-on
   * after a crash or a reload runs the rest of the queue too instead of only this chain. Optional and
   * unversioned, as `provisional` is, and never merged in from an earlier record: the run's own write
   * says whether it is still part of a queue. Dropped when the run is moved aside (`setAside`): a
   * different run took over, so the queue it belonged to is over.
   */
  queue?: SweepQueueRecord;

  /**
   * A staged (Nearby routes) run's ascension limits, counted as the Limits box counts them. Since the
   * limits follow the instant answer until the player sets them (lib/limitsFollow.ts), a carry-on puts
   * these back rather than searching under whatever the instant answer says by then. Optional and
   * unversioned, as `provisional` is: a record without them carries on under the current limits.
   */
  limits?: { min: number; max: number };
}

/** One chain of a Full sweep queue: what to run, and its size for the whole queue's time left. */
export interface SweepQueueChain {
  label: string;
  spec: { lo: number; hi: number; step: number; minAsc: number; maxAsc: number; minGap?: number; bands?: number[][] };
  count: number;
  ascensions: number;
}

/** A finished chain of the queue, as the panel's table shows it. */
export interface SweepQueueResult {
  label: string;
  chain: number[];
  days: number;
  stopped: boolean;
  finish: number;
}

export interface SweepQueueRecord {
  /** Every chain of the click, in order. */
  chains: SweepQueueChain[];
  /** The chain (index into `chains`) this checkpoint belongs to. */
  at: number;
  /** True once that chain's result has been recorded, sent and saved: the next to run is `at + 1`.
   *  False while it runs, or if it ended before that: carrying on runs it, then the rest. */
  handled: boolean;
  /** The chains finished so far, for the table and for comparing them at the end. */
  results: SweepQueueResult[];
  /** Find and submit: each finished chain is sent as it finishes. */
  submit: boolean;
  /** The name a submitting queue sends under ('' for anonymous). */
  name?: string;
}

/** A stored queue, checked field by field (it comes back from IndexedDB): null when unusable. */
export function readSweepQueue(raw: unknown): SweepQueueRecord | null {
  const q = raw as Partial<SweepQueueRecord> | null | undefined;
  if (!q || !Array.isArray(q.chains) || !q.chains.length || !Array.isArray(q.results)) return null;
  if (typeof q.at !== 'number' || !Number.isInteger(q.at) || q.at < 0 || q.at >= q.chains.length) return null;
  const okChain = (c: SweepQueueChain) =>
    !!c && typeof c.label === 'string' && !!c.spec && typeof c.spec.minAsc === 'number' && typeof c.count === 'number';
  if (!q.chains.every(okChain)) return null;
  return {
    chains: q.chains.map(c => ({
      ...c,
      spec: { ...c.spec, ...(c.spec.bands ? { bands: c.spec.bands.map(b => [...b]) } : {}) },
    })),
    at: q.at,
    handled: q.handled === true,
    results: q.results.map(r => ({ ...r, chain: [...(r.chain ?? [])] })),
    submit: q.submit === true,
    ...(typeof q.name === 'string' ? { name: q.name } : {}),
  };
}

/** The chain a carry-on of this queue runs next (index into `chains`), or -1 when none is left. */
export function queueNext(q: SweepQueueRecord): number {
  const next = q.handled ? q.at + 1 : q.at;
  return next < q.chains.length ? next : -1;
}

/**
 * Everything that changes what a duration means. Used verbatim as the resume gate.
 *
 * The availability schedule belongs here — it delays every prestige and so changes every cached
 * duration — but it is APPENDED only when a schedule actually excludes something, so a run without
 * one produces the byte-identical fingerprint it always did and existing checkpoints still resume.
 * The key sorts its days, so reordering the checkboxes cannot invalidate a three-hour run. Dated
 * milestones are appended on the same terms and sorted for the same reason.
 */
export function fingerprintRun(args: {
  playerId: string;
  planStart: number;
  currentTE: number;
  final: number;
  /** A1's setting (search/firstAscension.ts). Tagged 'fc' / 'auto' / 'fresh': the first two are the
   *  old boolean's tags, so a fingerprint written before keeps matching. */
  firstAscension?: FirstAscension;
  /** @deprecated The old boolean, for callers that still pass it (true = 'continue', false = 'auto'). */
  forceContinue?: boolean;
  availability?: Availability | null;
  milestones?: Milestone[] | null;
  deferShifts?: boolean;
  timeOff?: TimeOffWindow[] | null;
  noPrestige?: TimeOffWindow[] | null;
  /** Setup's silo trick (10 Nov 2026): appended only when on, so every fingerprint written before still matches. */
  siloTrick?: boolean;
  /** humility-stay (SearchInputs.humilityStay, 11 Dec 2026): appended only when on, so every fingerprint written before still matches. */
  humilityStay?: boolean;
  /** humility-stay, ships (SearchInputs.humilityStayForSeconds): `hships:<seconds>`, only when set. */
  humilityStayForSeconds?: number;
  /** humility-stay, ships already out (SearchInputs.humilityShipsBackAt): `hback:<unix seconds>`, only when set. */
  humilityShipsBackAt?: number;
}): string {
  const parts = [
    args.playerId,
    args.planStart,
    args.currentTE,
    args.final,
    firstAscensionTag(readFirstAscension(args)),
  ];
  const key = availabilityKey(args.availability);
  // `+shifts` only when a schedule is actually in force, so toggling it with no schedule set
  // cannot invalidate a checkpoint it could not have affected.
  if (key) parts.push(args.deferShifts ? `${key}+shifts` : key);
  const ms = milestonesKey(args.milestones);
  if (ms) parts.push(ms);
  // Only when set, so every checkpoint written before time off existed still matches.
  if (args.timeOff?.length) parts.push('off:' + args.timeOff.map(w => `${w.from}-${w.to}`).join(','));
  // No prestige on these days (search/noPrestige.ts): likewise only when set.
  if (args.noPrestige?.length) parts.push('np:' + args.noPrestige.map(w => `${w.from}-${w.to}`).join(','));
  if (args.siloTrick) parts.push('trick');
  if (args.humilityStay) parts.push('humility');
  if (args.humilityStayForSeconds != null) parts.push(`hships:${args.humilityStayForSeconds}`);
  if (args.humilityShipsBackAt != null) parts.push(`hback:${args.humilityShipsBackAt}`);
  // The simulator (sim3, 3 Nov 2026): a checkpoint priced by an older one does not resume as current.
  parts.push(`sim:${SIM_VERSION}`);
  return parts.join('|');
}

/**
 * The plan start a fingerprint was written under, or null for one that does not parse.
 *
 * WHY THIS IS READ BACK OUT. With no start date set, the plan is timed from the moment the page
 * loaded, so a reload moved the start and the fingerprint with it. Every checkpoint and every
 * unfinished saved run then refused to resume -- after a crash, which is the one time resuming
 * matters. The start is not a setting the player chose, it is just a clock the run was priced
 * against, so resuming now puts THAT clock back (see the store's `pinPlanStart`) instead of refusing.
 */
export function fingerprintPlanStart(fp: string | undefined): number | null {
  const n = Number(fp?.split('|')[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The fingerprint with its plan start replaced: what `fp` would read had it been priced from `planStart`. */
export function withPlanStart(fp: string, planStart: number): string {
  const parts = fp.split('|');
  if (parts.length < 2) return fp;
  parts[1] = String(planStart);
  return parts.join('|');
}

/**
 * What differs between the inputs a run was priced under and the current ones, in words a player
 * can check against their save -- IGNORING the plan start, which resuming restores.
 *
 * Empty means the run can carry on. Anything else is a real reason its durations describe a
 * different problem, and "TE was 147, now 170" tells the player whether that is a stale backup or
 * their own edit; "the plan start, TE or schedule has changed" told them neither.
 */
export function fingerprintChanges(saved: string, current: string): string[] {
  const a = saved.split('|');
  const b = current.split('|');
  const out: string[] = [];
  if (a[0] !== b[0]) return ['it belongs to a different player'];
  if (a[2] !== b[2]) out.push(`TE was ${a[2]}, now ${b[2]}`);
  if (a[3] !== b[3]) out.push(`the final target was ${a[3]}, now ${b[3]}`);
  if (a[4] !== b[4])
    out.push(
      `the first ascension was ${FIRST_ASCENSION_WORDS[firstAscensionFromTag(a[4])]}, now ${FIRST_ASCENSION_WORDS[firstAscensionFromTag(b[4])]}`
    );
  return [...out, ...tailChanges(a, b)];
}

/** A run's settings as its fingerprint records them: everything `fingerprintRun` wrote but the
 *  player, the plan start and the TE. */
export interface FingerprintSettings {
  final: number;
  firstAscension: FirstAscension;
  /** `blocked`: weekly hours (R10), read back from an `availw-` key. */
  availability: { days: number[]; fromHour: number; toHour: number; timezone: string; blocked?: number[] } | null;
  deferShifts: boolean | null;
  milestones: { te: number; by: number }[];
  timeOff: { from: number; to: number }[];
  noPrestige: { from: number; to: number }[];
  siloTrick: boolean;
  /** Present (true) only when the fingerprint has the humility-stay part. */
  humilityStay?: true;
  /** Present only when the fingerprint has the ships-stay part. */
  humilityStayForSeconds?: number;
  /** Present only when the fingerprint has the ships-out part. */
  humilityShipsBackAt?: number;
}

/**
 * Read a run's settings back out of its fingerprint, so carrying on can put them back instead of
 * asking the player to re-enter every one. Reported (BobSki778): an unfinished run only appeared
 * once target, schedule and the rest were set up exactly as before -- by hand, from memory.
 */
export function fingerprintSettings(fp: string): FingerprintSettings | null {
  const parts = fp.split('|');
  if (parts.length < 5) return null;
  const final = Number(parts[3]);
  if (!Number.isFinite(final)) return null;
  const out: FingerprintSettings = {
    final,
    firstAscension: firstAscensionFromTag(parts[4]),
    availability: null,
    deferShifts: null,
    milestones: [],
    timeOff: [],
    noPrestige: [],
    siloTrick: false,
  };
  const windows = (text: string) =>
    text
      .split(',')
      .map(w => w.split('-').map(Number))
      .filter(w => w.length === 2 && w.every(Number.isFinite))
      .map(([from, to]) => ({ from, to }));
  for (const part of parts.slice(5)) {
    if (part.startsWith('off:')) {
      out.timeOff = windows(part.slice(4));
    } else if (part === 'trick') {
      out.siloTrick = true;
    } else if (part === 'humility') {
      out.humilityStay = true;
    } else if (part.startsWith('hships:')) {
      const n = Number(part.slice(7));
      if (Number.isFinite(n)) out.humilityStayForSeconds = n;
    } else if (part.startsWith('hback:')) {
      const n = Number(part.slice(6));
      if (Number.isFinite(n)) out.humilityShipsBackAt = n;
    } else if (part.startsWith('sim:')) {
      continue;
    } else if (part.startsWith('np:')) {
      out.noPrestige = windows(part.slice(3));
    } else if (part.startsWith('ms')) {
      out.milestones = part
        .slice(2)
        .split(',')
        .map(m => m.split('@').map(Number))
        .filter(m => m.length === 2 && m.every(Number.isFinite))
        .map(([te, by]) => ({ te, by }));
    } else if (/^availw-/.test(part)) {
      // Weekly hours (R10): the mask itself; the daily window it was painted from is not in the key (7 AM-11 PM stands in).
      const w = /^availw-([0-9a-f]{42})@(.+?)(\+shifts)?$/.exec(part);
      const blocked = w ? blockedFromHex(w[1]) : null;
      if (w && blocked) {
        out.availability = { days: [], fromHour: 7, toHour: 23, timezone: w[2], blocked };
        out.deferShifts = !!w[3];
      }
    } else {
      const m = /^avail(all|\d*)-(\d+)-(\d+)@(.+?)(\+shifts)?$/.exec(part);
      if (m) {
        out.availability = {
          days: m[1] === 'all' ? [] : m[1].split('').map(Number),
          fromHour: Number(m[2]),
          toHour: Number(m[3]),
          timezone: m[4],
        };
        out.deferShifts = !!m[5];
      }
    }
  }
  return out;
}

/** What differs that carrying on can NOT put back: a different player, or a different TE (a
 *  different save). Everything else is a setting, restored from the fingerprint. */
export function lockedChanges(saved: string, current: string): string[] {
  const a = saved.split('|');
  const b = current.split('|');
  if (a[0] !== b[0]) return ['it belongs to a different player'];
  return a[2] !== b[2] ? [`TE was ${a[2]}, now ${b[2]}`] : [];
}

/**
 * Only the settings a stored save does NOT carry -- schedule, milestones, time off. A run that
 * carries on with its own save gets TE, target and plan start from that save; these three the
 * player has to put back, and they must be checked BEFORE the planner is switched to the old save.
 */
export function settingsChanges(saved: string, current: string): string[] {
  const a = saved.split('|');
  const b = current.split('|');
  if (a[0] !== b[0]) return ['it belongs to a different player'];
  return tailChanges(a, b);
}

function tailChanges(a: string[], b: string[]): string[] {
  const out: string[] = [];
  const tail = (parts: string[], pick: (p: string) => boolean) => parts.slice(5).filter(pick).join('|');
  const isOff = (p: string) => p.startsWith('off:');
  const isMs = (p: string) => p.startsWith('ms');
  const isNp = (p: string) => p.startsWith('np:');
  const isSim = (p: string) => p.startsWith('sim:');
  const isTrick = (p: string) => p === 'trick';
  const isHumility = (p: string) => p === 'humility' || p.startsWith('hships:') || p.startsWith('hback:');
  const isAvail = (p: string) => !isOff(p) && !isMs(p) && !isNp(p) && !isSim(p) && !isTrick(p) && !isHumility(p);
  if (tail(a, isAvail) !== tail(b, isAvail)) out.push('the availability schedule changed');
  if (tail(a, isMs) !== tail(b, isMs)) out.push('the TE milestones changed');
  if (tail(a, isOff) !== tail(b, isOff)) out.push('the time off changed');
  if (tail(a, isNp) !== tail(b, isNp)) out.push('the no-prestige days changed');
  if (tail(a, isTrick) !== tail(b, isTrick)) out.push('the silo trick setting changed');
  if (tail(a, isHumility) !== tail(b, isHumility)) out.push('the Humility stay setting changed');
  if (tail(a, isSim) !== tail(b, isSim)) out.push('the simulator changed');
  return out;
}

/**
 * Write a checkpoint, and NEVER let one go backwards.
 *
 * There is one checkpoint per fingerprint, so starting a second run on the same inputs used to
 * overwrite the first run's answer with its own starting point. Observed in the wild: a saved best
 * of `196 232 278 318 490` at 744.355 d was replaced by `195 226 277 317 490` at 752.975 d simply
 * because a new run began from the chain in the Target TE box. Eight and a half days of search,
 * silently discarded, while the 1172 priced chains that found it sat there in the same record.
 *
 * A checkpoint is a high-water mark, so this merges rather than replaces:
 *   - the better `bestChain` wins, and brings its own seconds and legs with it
 *   - `durations` are unioned, so priced chains are never lost either
 * `bestSeconds <= 0` means "no result yet" and can never win.
 */
export async function saveCheckpoint(
  partitionHash: string,
  record: SearchCheckpoint,
  /** A listed run on its way out of the list (restoreInterrupted): not counted against the limit. */
  leaving?: SearchCheckpoint
): Promise<void> {
  let merged = record;
  try {
    const prior = (await loadMetadata(partitionHash, METADATA_KEY)) as SearchCheckpoint | null;
    if (prior && prior.version === RECORD_VERSION && sameRun(prior, record)) {
      // Same inputs but a different SPACE: the priced durations are still valid and are shared, but
      // it is a different search, so an unfinished prior goes aside to be carried on later instead
      // of being absorbed -- merging used to take the new space and the new "finished" flag, and the
      // prior could never carry on again.
      const otherSearch = !sameSpace(prior.space, record.space);
      if (otherSearch && !prior.complete && prior.durations.length) {
        await setAside(partitionHash, prior, leaving).catch(e => {
          throw Object.assign(new Error('could not move the unfinished run aside'), { cause: e, setAside: true });
        });
      }
      const priorWins = prior.bestSeconds > 0 && (record.bestSeconds <= 0 || prior.bestSeconds < record.bestSeconds);

      const durations = new Map<string, number>(prior.durations);
      for (const [key, seconds] of record.durations) durations.set(key, seconds);

      merged = {
        ...record,
        // Kept from whichever record has one. A merge that dropped the space would quietly turn a
        // resumable checkpoint back into an unresumable one on the next periodic write.
        // Not across searches, though: a staged record (no space) took an exhaustive one's.
        ...((record.space ?? (otherSearch ? undefined : prior.space)) ? { space: record.space ?? prior.space } : {}),
        ...((record.inputsKey ?? prior.inputsKey) ? { inputsKey: record.inputsKey ?? prior.inputsKey } : {}),
        ...((record.runNote ?? (otherSearch ? undefined : prior.runNote))
          ? { runNote: record.runNote ?? prior.runNote }
          : {}),
        bestChain: priorWins ? [...prior.bestChain] : record.bestChain,
        bestSeconds: priorWins ? prior.bestSeconds : record.bestSeconds,
        bestLegs: priorWins ? prior.bestLegs : record.bestLegs,
        durations: [...durations.entries()],
        chainsDone: otherSearch ? record.chainsDone : Math.max(prior.chainsDone, record.chainsDone),
        complete: otherSearch ? record.complete : prior.complete || record.complete,
      };
    } else if (prior && prior.version === RECORD_VERSION && !prior.complete && prior.durations.length) {
      // A DIFFERENT run is taking the slot. This used to overwrite an unfinished one without a
      // word -- 39,904 priced chains gone the moment the next run wrote its first checkpoint.
      // If moving it aside fails, the write below must not happen either: throw instead.
      await setAside(partitionHash, prior, leaving).catch(e => {
        throw Object.assign(new Error('could not move the unfinished run aside'), { cause: e, setAside: true });
      });
    }
  } catch (e) {
    if ((e as { setAside?: boolean }).setAside) throw e;
    // The database did not answer the read (db.ts's open or transaction bound, review 7 Nov 2026 finding 2): the slot
    // may hold an unfinished run that could neither be merged nor set aside, and the write could go through once the
    // other tab lets go, replacing it. Skip this write; the caller tries again at its next checkpoint, when the read
    // can answer. (Setting the prior aside first is not possible: it is the record that could not be read.)
    if ((e as { noAnswer?: boolean }).noAnswer) {
      throw Object.assign(new Error('the checkpoint was not written: the saved one could not be read'), { cause: e, noAnswer: true });
    }
    // A read that ANSWERED with an error must not stop the write. Losing the merge is survivable;
    // losing the checkpoint entirely is what this whole module exists to prevent.
  }
  await saveMetadata(partitionHash, METADATA_KEY, merged);
}

/**
 * Whether two records are the same run, whose caches may be merged. Same fingerprint, and -- when
 * both know it -- the same stored save: two saves at the same TE are two different farms.
 */
function sameRun(a: SearchCheckpoint, b: SearchCheckpoint): boolean {
  if (a.fingerprint !== b.fingerprint) return false;
  return !a.inputsKey || !b.inputsKey || a.inputsKey === b.inputsKey;
}

/** Whether two records searched the same space (both staged, with none, counts as the same). */
function sameSpace(a: SearchSpace | undefined, b: SearchSpace | undefined): boolean {
  const shape = (s: SearchSpace | undefined) =>
    s ? JSON.stringify([s.mode, s.range ?? null, s.bands ?? null, s.minAscensions, s.maxAscensions, s.minGap]) : '';
  return shape(a) === shape(b);
}

const sameEntry = (a: SearchCheckpoint, b: SearchCheckpoint) =>
  sameRun(a, b) && sameSpace(a.space, b.space) && a.updatedAt === b.updatedAt;

/**
 * A moved-aside run's id, stable while the list changes around it: the panel acts by this, not by
 * its position. A position went stale whenever the list moved between drawing and the click (a
 * checkpoint written meanwhile moves a run aside at the front), and Carry on or Discard then took
 * the run next to the one clicked.
 */
export function interruptedId(r: SearchCheckpoint): string {
  const sp = r.space;
  const shape = sp
    ? [sp.mode, sp.range ?? null, sp.bands ?? null, sp.minAscensions, sp.maxAscensions, sp.minGap]
    : null;
  return JSON.stringify([r.fingerprint, r.inputsKey ?? '', r.updatedAt, shape]);
}

async function setAside(partitionHash: string, record: SearchCheckpoint, leaving?: SearchCheckpoint): Promise<void> {
  const list = await listInterrupted(partitionHash);
  const rest = list.filter(r => !(sameRun(r, record) && sameSpace(r.space, record.space)));
  // The run being carried on still sits in the list until the caller removes it; counting it here
  // trimmed the oldest real one to make room for an entry about to go anyway.
  const room = MAX_INTERRUPTED + (leaving && rest.some(r => sameEntry(r, leaving)) ? 1 : 0);
  // A different run took the slot, so the queue this run was part of is over: it carries on alone.
  const alone: SearchCheckpoint = { ...record };
  delete alone.queue;
  await saveMetadata(partitionHash, INTERRUPTED_KEY, [alone, ...rest].slice(0, room));
}

/** Unfinished runs a later run moved out of the slot, newest first. */
export async function listInterrupted(partitionHash: string): Promise<SearchCheckpoint[]> {
  const raw = (await loadMetadata(partitionHash, INTERRUPTED_KEY)) as SearchCheckpoint[] | null;
  return Array.isArray(raw) ? raw.filter(r => r && r.version === RECORD_VERSION) : [];
}

/**
 * Put a moved-aside run back in the slot so it can carry on. Whatever unfinished run is in the slot
 * now goes into the list in its place (via `saveCheckpoint`), so swapping never loses either.
 */
export async function restoreInterrupted(partitionHash: string, id: string): Promise<SearchCheckpoint | null> {
  const list = await listInterrupted(partitionHash);
  const picked = list.find(r => interruptedId(r) === id);
  if (!picked) return null;
  // Slot first, THEN out of the list: a failed write leaves it listed rather than nowhere. The
  // write may itself move the slot's run into the list, so remove by identity, not position.
  await saveCheckpoint(partitionHash, picked, picked);
  const after = await listInterrupted(partitionHash);
  await saveMetadata(
    partitionHash,
    INTERRUPTED_KEY,
    after.filter(r => !sameEntry(r, picked)).slice(0, MAX_INTERRUPTED)
  );
  return picked;
}

export async function discardInterrupted(partitionHash: string, id: string): Promise<void> {
  const list = await listInterrupted(partitionHash);
  const rest = list.filter(r => interruptedId(r) !== id);
  if (rest.length !== list.length) await saveMetadata(partitionHash, INTERRUPTED_KEY, rest);
}

export async function loadCheckpoint(partitionHash: string, fingerprint: string): Promise<SearchCheckpoint | null> {
  const raw = await loadAnyCheckpoint(partitionHash);
  if (!raw || raw.fingerprint !== fingerprint) return null;
  return raw;
}

/** The checkpoint whatever its fingerprint, for the caller to compare with `fingerprintChanges`:
 *  an unfinished run that CANNOT resume should say why rather than silently not appear. */
export async function loadAnyCheckpoint(partitionHash: string): Promise<SearchCheckpoint | null> {
  const raw = (await loadMetadata(partitionHash, METADATA_KEY)) as SearchCheckpoint | null;
  if (!raw || raw.version !== RECORD_VERSION) return null;
  return raw;
}

/**
 * Write the Full sweep queue onto the run in the slot (or take it off, with null), without touching
 * anything else in the record: the queue's state moves between chains, when no run is writing.
 * Returns the record as written, or null when the slot is empty.
 */
export async function setCheckpointQueue(
  partitionHash: string,
  queue: SweepQueueRecord | null
): Promise<SearchCheckpoint | null> {
  const raw = await loadAnyCheckpoint(partitionHash);
  if (!raw) return null;
  const kept = queue ? readSweepQueue(queue) : null;
  const next: SearchCheckpoint = { ...raw };
  if (kept) next.queue = kept;
  else delete next.queue;
  await saveMetadata(partitionHash, METADATA_KEY, next);
  return next;
}

export async function clearCheckpoint(partitionHash: string): Promise<void> {
  await saveMetadata(partitionHash, METADATA_KEY, null);
}

/** Build the record to persist. `entries` is the driver's whole cache; legs are dropped for
 *  everything except the best chain (see the module comment). */
export function buildCheckpoint(args: {
  fingerprint: string;
  effort: EffortTier;
  seedChain: number[];
  bestChain: number[];
  bestSeconds: number;
  entries: CacheEntry[];
  stage: string;
  detail: string;
  chainsDone: number;
  complete?: boolean;
  space?: SearchSpace | null;
  inputsKey?: string | null;
  runNote?: string;
  provisional?: ProvisionalRow | null;
  watch?: WatchLinkState | null;
  queue?: SweepQueueRecord | null;
  limits?: { min: number; max: number } | null;
  spillBytes?: number;
}): SearchCheckpoint {
  const bestKey = args.bestChain.join(',');
  return {
    version: RECORD_VERSION,
    fingerprint: args.fingerprint,
    effort: args.effort,
    seedChain: [...args.seedChain],
    bestChain: [...args.bestChain],
    bestSeconds: args.bestSeconds,
    bestLegs: args.entries.find(e => e.key === bestKey)?.legs ?? [],
    durations: args.entries.map(e => [e.key, e.seconds] as [string, number]),
    stage: args.stage,
    detail: args.detail,
    chainsDone: args.chainsDone,
    complete: args.complete ?? false,
    updatedAt: Date.now(),
    ...(args.space ? { space: args.space } : {}),
    ...(args.inputsKey ? { inputsKey: args.inputsKey } : {}),
    ...(args.runNote ? { runNote: args.runNote } : {}),
    ...(args.provisional ? { provisional: { ...args.provisional } } : {}),
    ...(args.watch ? { watch: { ...args.watch } } : {}),
    ...(args.queue && readSweepQueue(args.queue) ? { queue: readSweepQueue(args.queue)! } : {}),
    ...(args.limits ? { limits: { min: args.limits.min, max: args.limits.max } } : {}),
    ...(args.spillBytes !== undefined ? { spillBytes: args.spillBytes } : {}),
  };
}

/** A checkpoint's stored limits, when they are usable (1 <= min <= max <= 12); else null. */
export function checkpointLimits(record: { limits?: unknown } | null | undefined): { min: number; max: number } | null {
  const l = record?.limits as { min?: unknown; max?: unknown } | undefined;
  if (!l || typeof l !== 'object') return null;
  const min = Number(l.min);
  const max = Number(l.max);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 12) return null;
  return { min, max };
}

/** Turn a checkpoint's flat `durations` back into driver cache entries. Legs come back empty for
 *  every chain but the best one, which is all the driver needs — it only reads `legs` for the chain
 *  it finally returns, and any chain it re-visits it will simply find already priced. */
export function restoreEntries(record: SearchCheckpoint): CacheEntry[] {
  const bestKey = record.bestChain.join(',');
  return record.durations.map(([key, seconds]) => ({
    key,
    seconds,
    legs: key === bestKey ? record.bestLegs : [],
  }));
}
