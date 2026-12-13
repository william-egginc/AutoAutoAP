/**
 * One ascension ("leg"), simulated with the app's own simulator and scored the way the app itself
 * would score it.
 *
 * This is a straight port of `runLeg`/`buildContinueVariant` in scripts/fastsearch.ts, with exactly
 * one change: everything that file reads out of Pinia is passed in as `SearchInputs` instead, so
 * this module runs unchanged in a Web Worker (see search/types.ts for why). The call sequence —
 * `runUntilShift('C3')` once, then `runC3Variants`, then `runAscensionFromC3Variant` per surviving
 * variant, then the app's own `pickVariant` — is deliberately identical, because the whole point of
 * the exercise is that the search scores chains with the SAME code path the Auto Planner tab does.
 * Any divergence here is a bug, not an optimisation.
 *
 * Cost, measured: about 2.5 s per leg on a 20-core Windows box via the CLI harness, so a 6-leg chain
 * is ~15 s. Nothing in here is cheap, and `runC3Variants` (specifically `evaluateStones` inside it)
 * is the hotspot.
 */
import { computeSnapshot } from 'lib/planners/engine/compute';
import {
  runUntilShift,
  deriveNextStartState,
  runContinueCurrent,
  runAscensionFromC3Variant,
  isPurchase,
  shipsWaitAt,
} from '@/auto/ascension';
import { runC3Variants, type C3Params, type C3Variant } from '@/auto/shifts/c3';
import { runBuildUpUntilC3, type BuildUpPre, type StayNow } from '@/auto/buildUp';
import { calculateMaxVehicleSlots } from 'lib/planners/calculations/shippingCapacity';
import { getResearchById } from '@/calculations/commonResearch';
// LOW-TE OPENING (auto/lowTeOpening.ts)
import { MAX_OPENING_ROUNDS } from '@/auto/lowTeOpening';
import { isResearchSaleActive } from 'lib/planners/events';
import { paramsOf } from './tableBuild';
import { paramsAndExtrasOf } from './tableV2Build';
import type { BuildWithExtras } from './tableV2';
import { heldSecondsOf, holdForPlayer } from '@/auto/hold';
import { isConstrained, nextAvailable } from './availability';
import { pickVariant, type VariantKey, type VariantResult } from '@/stores/autoPlanner';
import {
  calculateArtifactModifiers,
  getArtifactLoadoutFromBackup,
  getOptimalEarningsSet,
  getOptimalELRSet,
} from '@/lib/artifacts';
import { deliverySetOf } from './tableGear';
import { computeRealisticELR } from 'lib/planners/calculations/realisticELR';
import { sameSet } from '@/lib/gearMatch';
import type { EquippedArtifact } from '@/lib/artifacts/types';
import type { EngineState, SimulationContext } from '@/engine/types';
import type { Action } from '@/types/actions/meta';
import type { AscensionSummary } from '@/auto/types';
import type { VirtueEgg } from '@/types';
import type { SearchInputs, ShiftMoment } from './types';
import { CONTINUE_PIN_MAX_SECONDS, CONTINUE_MAX_SECONDS } from './rules';
import { readFirstAscension } from './firstAscension';
import { catchUpSeconds, siloSeconds } from '@/lib/saveAge';
import { countTEThresholdsPassed, getThresholdForTE } from '@/lib/truthEggs';
import { parseVirtueProgress } from '@/lib/backupVirtue';
import type { ei } from 'lib';
import { EGG_ORDER, type BuildParams } from './precomputedLeg';
import type { TableHeader } from './precomputedTable';
import { buildUpStartOf, toBuildUpActions, type BuildUpAction, type BuildUpList } from './buildUpActions';

/** Mirrors useAscensionGenerator's own constant: below this starting TE a Tier 13 unlock cannot
 *  realistically land inside one build phase, so those variants are skipped rather than simulated
 *  and thrown away. */
export const TIER_13_MIN_STARTING_TE = 190;

/**
 * THE CONTINUE RULE for leg 1 (thresholds in search/rules.ts). Continue holds the farm exactly as it
 * is -- no more habs, vehicles or research, the current lay rate forever -- so it is right over days,
 * pessimistic over months, and absurd on a farm synced minutes into an ascension (a real humility
 * farm came back as 17 billion days and every chain after it overflowed to Infinity). So: taken
 * outright under a week; compared with the fresh 1/2/3-sale starts up to six months, continue
 * winning unless a fresh start is strictly better; not a candidate past six months. A continue leg 1
 * past three months carries a warning (health.ts).
 */
export { CONTINUE_PIN_MAX_SECONDS, CONTINUE_WARN_SECONDS, CONTINUE_MAX_SECONDS } from './rules';

/**
 * The last instant a JS `Date` can hold, in unix seconds. A leg that ends past it cannot be shown,
 * dated or written to the CSV (`Intl.DateTimeFormat` throws on it), so it is not a result.
 */
export const LAST_DATEABLE_SECONDS = 8.64e12;

/** Backup egg enum (50..54) -> EngineState's egg name, the same table the generator keeps as
 *  VIRTUE_EGGS_MAP. Passing the raw number through leaves `currentEgg` as `53` and quietly corrupts
 *  every rate calculation downstream — that was a real bug in the CLI harness. */
const VIRTUE_EGGS_MAP: Record<number, VirtueEgg> = {
  50: 'curiosity',
  51: 'integrity',
  52: 'humility',
  53: 'resilience',
  54: 'kindness',
};

export interface LegResult {
  summary: AscensionSummary;
  key: VariantKey;
  /** The starting state for the NEXT leg, via the app's own `deriveNextStartState`. */
  nextState: EngineState;
  /** Absolute instants, unix seconds, at which this leg's twelve shifts happen. Only the shifts:
   *  they are the manual moments inside an ascension that cannot be missed without the plan
   *  slipping, and unlike a research purchase there are exactly twelve of them, so a count of how
   *  many fall in a sleep window means something. See `shiftInstants` for why `timestamp` is not
   *  the field to read. */
  shifts: ShiftMoment[];
  /** Seconds the leg's shifts waited for the player's hours inside the simulation (auto/hold.ts):
   *  0 without hours. With hours the shift instants above already include these waits. */
  heldSeconds: number;
  /** The egg the farm is on when the leg ends: the one it keeps laying while the player waits to
   *  prestige (search/chain.ts). */
  lastEgg: string;
  /** That egg and its TE when the leg ends (the leg's end state, as `eggTE` reads a shift's): the one
   *  egg no shift moves off (LegSummary.endEgg, search/routeTimeline.ts). Absent when the state doesn't
   *  say. */
  endEgg?: { egg: string; te: number };
  /** A1 only, when both kinds were simulated: the best option of the OTHER kind -- the fresh build
   *  continue beat, or the continue that lost (also when it was dropped for running past six months,
   *  so a record can say how far off it was). Absent when only one kind was simulated: Prestige Now,
   *  no farm in the save, the one-hour rule, or Continue Asc. taken outright inside a week. */
  rival?: FirstLegRival;
  /** A1 only: when each KIND of first ascension simulated would have ended leg 1 (unix seconds):
   *  'continue' (finish without buying), 'buildup' (continue my build-up), 'fresh' (the best fresh
   *  build). Only the kinds actually simulated. Read by health.ts (build-up against frozen continue). */
  firstLegEnds?: FirstLegEnds;
  /** BUILD-UP TRACKER: the picked variant's actions as compact records (search/buildUpActions.ts), and
   *  the farm it starts from. Only when `LegOptions.keepPurchases` asked for it; absent otherwise, so a
   *  result without the ask is exactly what it always was (search/leg.buildUp.spec.ts). */
  buildUp?: BuildUpList;
  /** A1 only, when "continue my build-up" was simulated (whichever kind won): how many things its build buys (research,
   *  vehicle, train car, hab and silo purchases before its first wait for TE, the Build-up tracker's build part:
   *  lib/buildUpTracker.ts `buildPart`). My Runs' A1 choice (spec-a1choice, 1 Nov 2026) says "buys N things". */
  buildUpBuys?: number;
}

/** How `runLeg` is asked for more than its result. Absent: the result as it always was. */
export interface LegOptions {
  /** Keep the picked variant's action list as compact records (`LegResult.buildUp`). Off by default;
   *  on only for My Runs' simulation of the ascension you are in (composables/useCurrentSim.ts). It
   *  reads the actions the simulation made anyway and changes nothing the simulation does. */
  keepPurchases?: boolean;
}

/** search/leg.ts `LegResult.firstLegEnds`. */
export type FirstLegEnds = Partial<Record<'continue' | 'buildup' | 'fresh', number>>;

/** The leg-1 option that lost (LegResult.rival): its variant and when its leg would have ended. */
export interface FirstLegRival {
  key: VariantKey;
  /** Absolute end instant, unix seconds. */
  endTime: number;
}

/**
 * When each action actually happens, absolute unix seconds.
 *
 * `Action.timestamp` is NOT the field to use: `runAscension` sets it only on the synthetic
 * `start_ascension` action (and in milliseconds), while every action the shift helpers create keeps
 * `createSimAction`'s placeholder of "now". The app itself never reads it for scheduling either —
 * `useResearchViews` derives absolute time as `baseTimestamp + (snapshot.lastStepTime - offset)`,
 * and this is the same expression with `legContext`'s `planStartOffset: 0` substituted in.
 */
function shiftInstants(actions: Action[], legStart: number): ShiftMoment[] {
  const out: ShiftMoment[] = [];
  for (const a of actions) {
    if (a.type !== 'shift') continue;
    const step = a.endState?.lastStepTime;
    if (typeof step !== 'number' || !Number.isFinite(step)) continue;
    // `toEgg` is the virtue egg this shift switches to - the thing the player physically does.
    // `fromEgg` is carried so the panel can name the block the leg starts on; see ShiftMoment.
    const payload = a.payload as { toEgg?: string; fromEgg?: string } | undefined;
    // The TE of the egg being left, from this shift's own end state: the shift only changes which egg
    // is laid (and spends soul eggs), so nothing has been laid between that state and the switch, and
    // the egg keeps this TE until the farm comes back to it (search/leg.shiftTE.spec.ts). Read only;
    // the simulation is untouched.
    const te = payload?.fromEgg ? eggTE(a.endState, payload.fromEgg) : null;
    out.push({
      at: legStart + step,
      egg: payload?.toEgg ?? '',
      fromEgg: payload?.fromEgg,
      ...(te !== null ? { te } : {}),
    });
  }
  return out;
}

/** An egg's TE in a simulated state, lifetime as the game counts it: the larger of the TE the state
 *  records and the thresholds its eggs delivered have passed (search/endEggs.ts reads a route's end
 *  the same way). Null when the state doesn't say. */
export function eggTE(
  state: { teEarned?: Partial<Record<string, number>>; eggsDelivered?: Partial<Record<string, number>> } | undefined,
  egg: string
): number | null {
  const te = state?.teEarned?.[egg];
  const delivered = state?.eggsDelivered?.[egg];
  const okTE = typeof te === 'number' && Number.isFinite(te);
  const okDelivered = typeof delivered === 'number' && Number.isFinite(delivered) && delivered >= 0;
  if (!okTE && !okDelivered) return null;
  return Math.max(okTE ? Math.round(te) : 0, okDelivered ? countTEThresholdsPassed(delivered) : 0);
}

/** A fresh `SimulationContext` pinned to this leg's start. The stored context is never mutated —
 *  legs are evaluated out of order and share one `SearchInputs`. */
export function legContext(inputs: SearchInputs, startTime: number): SimulationContext {
  // With the player's hours picked, every egg shift waits for them inside the simulation, the farm
  // laying the egg it is on meanwhile (auto/hold.ts). Built here from the inputs' plain data, so a
  // worker that received the inputs by message gets the same hook.
  const a = inputs.availability;
  const hours = a && inputs.deferShifts && isConstrained(a) ? a : null;
  return {
    ...inputs.context,
    ascensionStartTime: startTime,
    planStartOffset: 0,
    ...(hours ? { holdUntil: (t: number) => nextAvailable(t, hours) } : {}),
    // Setup's silo trick: the 2x event pays the away time at 2x (advanceTime.ts). Absent or off: the context as it came.
    ...(inputs.siloTrick ? { deferForEarningsMode: true } : {}),
  };
}

/** A deep, proxy-free copy of the base state. `runUntilShift` clones its own input too, but
 *  `deriveNextStartState` spreads this straight into the next leg's state, so a shared reference
 *  would let one leg's mutation leak into another's. */
function cloneBaseState(inputs: SearchInputs): EngineState {
  return JSON.parse(JSON.stringify(inputs.baseState)) as EngineState;
}

/** A simulated variant once `runLeg` is done with its actions: what `LegResult` and `pickVariant`
 *  read, with an empty `actions` so it still satisfies `pickVariant`'s `VariantResult`. */
interface CompactVariant extends VariantResult {
  shifts: ShiftMoment[];
  heldSeconds: number;
  lastEgg: string;
  /** `LegOptions.keepPurchases` only. */
  buildUp?: BuildUpList;
  /** The build-up variant only: `buildBuysOf` its actions (`LegResult.buildUpBuys`). */
  buys?: number;
}
const NO_ACTIONS: Action[] = Object.freeze([]) as unknown as Action[];

/** `LegResult.endEgg` from a simulated variant: the egg it ends on and its TE then. */
function endEggOf(v: CompactVariant): { endEgg?: { egg: string; te: number } } {
  const s = v.summary as { finalTE?: Partial<Record<string, number>>; eggsDelivered?: Partial<Record<string, number>> };
  const te = v.lastEgg ? eggTE({ teEarned: s.finalTE, eggsDelivered: s.eggsDelivered }, v.lastEgg) : null;
  return te !== null ? { endEgg: { egg: v.lastEgg, te } } : {};
}

/** A1 CHOICE (spec-a1choice): the purchases (auto/ascension.ts `isPurchase`) a build-up makes before its first wait for
 *  TE, the part the Build-up tracker lists (lib/buildUpTracker.ts `buildPart`). Read only. */
function buildBuysOf(actions: readonly Action[]): number {
  let n = 0;
  for (const a of actions) {
    if (a.type === 'wait_for_te') break;
    if (isPurchase(a)) n++;
  }
  return n;
}

/** `a` is strictly better than `b`: sooner, or by a deadline more TE (`pickVariant`'s measures, without its ties). */
function sooner(a: VariantResult, b: VariantResult, byDeadline: boolean): boolean {
  return byDeadline
    ? a.summary.endTE > b.summary.endTE
    : a.summary.totalDurationSeconds < b.summary.totalDurationSeconds;
}

/**
 * Simulate one ascension and return the variant the app itself would pick.
 *
 * `allowContinue` is only true for A1: "continue current ascension" is a claim about the farm as it
 * stands right now, so it has no meaning further down a chain, and the app only offers it there for
 * the same reason.
 *
 * Returns null when the leg is unevaluable (no surviving variant). The caller treats that as "this
 * chain failed", not as an error.
 */
export function runLeg(
  inputs: SearchInputs,
  baseState: EngineState,
  startTime: number,
  targetTE: number,
  allowContinue: boolean,
  startTE: number,
  idx: number,
  /** Absolute unix seconds the leg must END at (time off starting). Supersedes `targetTE`: the leg
   *  reaches whatever TE it can by then. Same contract as the CLI's `--override-ascension`. */
  endOverride?: number,
  opts?: LegOptions
): LegResult | null {
  const ctx = legContext(inputs, startTime);
  const keep = !!opts?.keepPurchases;
  // runAscensionFromC3Variant and runContinueCurrent only consult the deadline when the TE goal is
  // absent, so leaving the goal set here would silently ignore it (the trap the generator documents).
  const goalTE = endOverride !== undefined ? undefined : targetTE;
  const byDeadline = endOverride !== undefined;
  // Each variant is boiled down to what the leg's result and `pickVariant` read the moment it is
  // simulated, and its action list -- hundreds of actions, each carrying a whole EngineState as its
  // `endState` -- is let go then, rather than all of them being held until the pick. Nothing past
  // this function reads a variant's actions (LegResult does not carry them).
  // BUILD-UP TRACKER (`keep`): the variant's actions as compact records are taken here too, before they
  // are let go; `list` says how (a fresh build's start comes from the shared build, legBuild below).
  // Without `keep` nothing is added, so the record is exactly what it always was.
  const compact = (v: VariantResult, list?: () => BuildUpList): CompactVariant => ({
    summary: v.summary,
    actions: NO_ACTIONS,
    shifts: shiftInstants(v.actions, startTime),
    heldSeconds: heldSecondsOf(v.actions),
    // The egg the leg ends on: its last shift's, else the one it started on (R1, 15 Nov 2026: an A1 continue that
    // never shifts stays on the save's farm egg, which only its start action carries; `baseState` is the chain's
    // blank farm on Curiosity), else the base state's for a variant with neither.
    lastEgg:
      (v.actions.filter(a => a.type === 'shift').pop()?.payload as { toEgg?: string } | undefined)?.toEgg ??
      (v.actions.find(a => a.type === 'start_ascension')?.payload as { initialEgg?: string } | undefined)?.initialEgg ??
      baseState.currentEgg,
    ...(keep && list ? { buildUp: list() } : {}),
  });
  const compactOrNull = (v: VariantResult | null, start?: () => EngineState | null | undefined): CompactVariant | null =>
    v ? compact(v, () => ({ actions: toBuildUpActions(v.actions, startTime), start: buildUpStartOf(start?.()) })) : null;
  // Leg 1's options by kind, filled in as they are simulated: what `rival` and `firstLegEnds` read.
  const kinds: Partial<Record<'continue' | 'buildup' | 'fresh', { v: CompactVariant; key: VariantKey }>> = {};
  const kindOf = (key: VariantKey): 'continue' | 'buildup' | 'fresh' =>
    key === 'continue' ? 'continue' : key === 'buildup' ? 'buildup' : 'fresh';
  const asLeg = (v: CompactVariant, key: VariantKey): LegResult => {
    // The rival: the sooner (by a deadline, the more TE) of the best options of the OTHER kinds.
    // In pick order, so equals go the way a pick would: a fresh start, then the build-up, then continue.
    // Under Finish without buying the build-up was no candidate, so it is never the rival there.
    const others = (['fresh', 'buildup', 'continue'] as const)
      .filter(k => k !== kindOf(key) && !(k === 'buildup' && mode === 'continue'))
      .map(k => kinds[k])
      .filter((o): o is NonNullable<typeof o> => !!o && Number.isFinite(o.v.summary.endTime));
    const rival = others.length
      ? others.reduce((x, y) =>
          (byDeadline ? y.v.summary.endTE > x.v.summary.endTE : y.v.summary.endTime < x.v.summary.endTime) ? y : x
        )
      : null;
    const ends: FirstLegEnds = {};
    for (const [k, o] of Object.entries(kinds)) if (o) ends[k as keyof FirstLegEnds] = o.v.summary.endTime;
    return {
      summary: v.summary,
      key,
      nextState: deriveNextStartState(v.summary, cloneBaseState(inputs)),
      shifts: v.shifts,
      heldSeconds: v.heldSeconds,
      lastEgg: v.lastEgg,
      ...endEggOf(v),
      ...(rival ? { rival: { key: rival.key, endTime: rival.v.summary.endTime } } : {}),
      ...(Object.keys(ends).length ? { firstLegEnds: ends } : {}),
      ...(v.buildUp ? { buildUp: v.buildUp } : {}),
      ...(kinds.buildup?.v.buys !== undefined ? { buildUpBuys: kinds.buildup.v.buys } : {}),
    };
  };

  // Continue first (A1 only): see CONTINUE_PIN_MAX_SECONDS for the whole rule. Past six months it
  // is dropped rather than compared, so a bare farm's billion-day continue can never win anything.
  // 'fresh' (Prestige Now) never continues; 'continue' pins it; 'auto' and 'buildup' let it compete.
  const mode = readFirstAscension(inputs);
  let cont =
    allowContinue && mode !== 'fresh'
      ? compactOrNull(buildContinueVariant(inputs, baseState, startTime, goalTE, idx, endOverride), () =>
          continueState(inputs, baseState)
        )
      : null;
  // Kept even when dropped below, as the rival a fresh leg 1 is recorded against.
  if (cont) kinds.continue = { v: cont, key: 'continue' };
  if (cont && !(cont.summary.totalDurationSeconds <= (inputs.continueMaxSeconds ?? CONTINUE_MAX_SECONDS))) cont = null;
  // Continue my build-up (A1 only): the standard build carried on from the farm in the save
  // (auto/buildUp.ts). A real build, so no six-month rule. A candidate under 'auto' and 'buildup';
  // under 'continue' (Finish without buying) only recorded, so the plan can say when building on
  // would have been sooner (health.ts `buildUpNote`). Worked out once per run and plan start.
  // A1 CHOICE (spec-a1choice): its build's buy count is read here, before its actions are let go.
  // SHIFT NOW (spec-emptyshiftnow, `isShiftNow`): a build-up whose build buys nothing (the sale's buying done, H1 at once)
  // is only ever an addition. It is taken when it is sooner than continue (by a deadline: more TE); otherwise the best
  // build-up that buys stands in for it, exactly as before it was kept (My Runs' unfinished build and its A1 choice too).
  let buildUp = ((): CompactVariant | null => {
    if (!allowContinue || mode === 'fresh') return null;
    const startOf = () => buildUpBuild(inputs, baseState, startTime, startTE)?.start;
    const withBuys = (raw: VariantResult | null | undefined): CompactVariant | null => {
      const c = compactOrNull(raw ?? null, startOf);
      return c && raw ? { ...c, buys: buildBuysOf(raw.actions) } : c;
    };
    const raw = buildBuildUpVariant(inputs, baseState, startTime, goalTE, idx, startTE, endOverride);
    const best = withBuys(raw);
    const c = kinds.continue?.v;
    if (!raw?.shiftNow || !best || !c || c.summary.totalDurationSeconds > CONTINUE_MAX_SECONDS || sooner(best, c, byDeadline))
      return best;
    return withBuys(raw.buying);
  })();
  if (buildUp) kinds.buildup = { v: buildUp, key: 'buildup' };
  // NO EMPTY BUILD-UP (spec-noemptybuild, 31 Oct 2026; Jordan's alt: a build-up A1 of 6 shifts and 38.59Q of soul
  // eggs to Dec 13 against continue's 3 shifts and 17.82Q to Dec 12). The build-up always opens with C3's shift to
  // Curiosity (auto/buildUp.ts), so one that buys nothing is continue with extra shifts. Such a build-up never gets
  // here: `buildUpBuild` keeps only the variants whose build (the steps to C3 and C3 itself) buys something (and SHIFT NOW,
  // which opens with no shift and is weighed against continue above). With
  // nothing to buy, "Continue my build-up" is "just laying" (the 'buildup' rule below): continue, even when the
  // caller left continue out (My Runs' unfinished build, useNowPage.ts `continueMaxSeconds` 0), within the six months.
  const nothingToBuild = allowContinue && mode !== 'fresh' && !!buildUpBuild(inputs, baseState, startTime, startTE)?.buysNothing;
  if (nothingToBuild && !cont && mode === 'buildup' && kinds.continue) {
    const c = kinds.continue.v;
    if (c.summary.totalDurationSeconds <= CONTINUE_MAX_SECONDS) cont = c;
  }
  // A build-up that ends no sooner than continue (by a deadline: reaches no more TE) is no candidate either: continue
  // wins, ties too. Still recorded (`kinds`), as the option that lost.
  if (buildUp && cont && !sooner(buildUp, cont, byDeadline)) buildUp = null;

  if (
    cont &&
    mode === 'continue' &&
    !byDeadline &&
    cont.summary.totalDurationSeconds <= (inputs.continuePinSeconds ?? CONTINUE_PIN_MAX_SECONDS)
  ) {
    return asLeg(cont, 'continue');
  }

  // 'buildup': finish the ascension in progress, building on or (when the build is done) just
  // laying, whichever is sooner (a build-up is left here only when it is sooner than continue, above).
  // No fresh start unless neither can be simulated.
  if (mode === 'buildup' && (buildUp || cont)) return buildUp ? asLeg(buildUp, 'buildup') : asLeg(cont!, 'continue');

  // The build to C3 and its variants: no target in it, so shared by every target tried from this
  // start (legBuild below).
  const build = legBuild(inputs, baseState, ctx, startTime, startTE, keep);
  const { preC3, c3 } = build;
  let surviving = c3.filter(x => !x.impossible);
  // K3's mandatory wait to buildPhaseEnd cannot be truncated, so under a deadline a variant whose
  // build phase ends after it is not slower but unevaluable.
  if (byDeadline) surviving = surviving.filter(v => v.buildPhaseEnd <= endOverride!);

  const fresh: Partial<Record<VariantKey, CompactVariant>> = {};
  for (const v of surviving) {
    const key = (v.attemptTier13Unlock ? `${v.saleCount}-sale-tier13` : `${v.saleCount}-sale`) as VariantKey;
    const run = runAscensionFromC3Variant(baseState, preC3, v, ctx, startTime, `asc_${idx}`, goalTE, endOverride, stayParams(inputs));
    fresh[key] = compact(run, () => freshList(build, v, run.actions, startTime, baseState));
  }
  const freshKeys = Object.keys(fresh) as VariantKey[];
  // By a deadline every variant ends at the same instant, so "better" is more TE, not less time.
  // `pickVariant` reads only `summary`, and returns one of the records it was given.
  const freshBest = freshKeys.length ? (pickVariant(fresh, undefined, byDeadline) as CompactVariant) : null;
  const freshKey = freshBest ? freshKeys.find(k => fresh[k] === freshBest)! : null;
  if (freshBest && freshKey) kinds.fresh = { v: freshBest, key: freshKey };

  if (mode === 'continue' && cont) {
    // Continue Asc.: it holds unless a fresh start is strictly better.
    const contWins = !freshBest
      ? true
      : byDeadline
        ? cont.summary.endTE >= freshBest.summary.endTE
        : cont.summary.totalDurationSeconds <= freshBest.summary.totalDurationSeconds;
    if (contWins) return asLeg(cont, 'continue');
  }
  if (mode === 'auto' && (cont || buildUp)) {
    // Fastest: every kind one more candidate, as Classic treats continue with nothing picked. Ties go
    // to the fresh start, then to the build-up (pickVariant keeps the first of equals); a build-up is
    // here only when it is sooner than continue (above).
    const all: Partial<Record<VariantKey, CompactVariant>> = { ...fresh };
    if (buildUp) all.buildup = buildUp;
    if (cont) all.continue = cont;
    const pick = pickVariant(all, undefined, byDeadline) as CompactVariant;
    if (pick === cont) return asLeg(cont!, 'continue');
    if (pick === buildUp) return asLeg(buildUp!, 'buildup');
  }
  if (!freshBest || !freshKey) return null;
  return asLeg(freshBest, freshKey);
}

/**
 * THE BUILD TO C3, SHARED ACROSS TARGETS (16 Oct 2026; aaap-tools specialists/gpu-research.md). A
 * fresh leg is the C1..R1 build, C3's variants, and each variant's K3..H2 tail to the leg's target.
 * The build and the variants are 99.5% of the time and depend on the leg's start (state, time, TE
 * and the run's settings) but never on its target, yet every target a search tries from one start
 * -- each last stop By a date brackets, each value a sweep gives the last stop -- simulated them
 * again. They are kept here for the next leg from the same start: the pool deals a shape's last
 * stops to one worker (search/stickyDealer.ts), so they come one after another.
 *
 * Kept small: of the build's actions (each carrying a whole state; ~22 MB as JSON) only what
 * anything after it reads -- the shifts (count, moments, eggs: `shiftInstants`, the tail's shift
 * cost) and the waits held for the player (`heldSecondsOf`) -- on every leg, shared or not, so the
 * two cannot differ. The tail clones the state it resumes from (auto/ascension.ts `runAscension`),
 * so a shared build is never changed by one target and read by the next. `setLegBuildSharing(false)`
 * runs the build in full every time, as before, for the specs that prove the results identical.
 */
const LEG_BUILD_CACHE = 8;
interface LegBuild {
  preC3: { actions: Action[]; state: EngineState; elapsedSeconds: number };
  c3: C3Variant[];
  /** BUILD-UP TRACKER (`LegOptions.keepPurchases`): the build's actions as compact records, taken
   *  before `keptActions` drops them -- the build to C3's, and each C3 variant's (same order as `c3`).
   *  Only on a build made with the ask; a kept build without them is made again when they are asked
   *  for (and kept with them), so a build made without the ask never answers one made with it. */
  lists?: { pre: BuildUpAction[]; c3: (BuildUpAction[] | null)[] };
}
const legBuilds = new Map<string, LegBuild>();
let sharing = true;
let builds = { hits: 0, misses: 0 };
/** One id per save (`context.rawBackup`) a worker has seen, for the key. */
const backupIds = new WeakMap<object, number>();
let nextBackupId = 1;

/** Turn the sharing off (and empty it) or back on; the specs compare the two. */
export function setLegBuildSharing(on: boolean): void {
  sharing = on;
  legBuilds.clear();
}
/** How often a leg found its build already done, since the last reset. */
export function legBuildStats(reset = false): { hits: number; misses: number } {
  const out = { ...builds };
  if (reset) builds = { hits: 0, misses: 0 };
  return out;
}

/** The actions anything after the build reads (see above). */
function keptActions(actions: Action[]): Action[] {
  return actions.filter(
    a =>
      a.type === 'shift' ||
      (a.type === 'wait_for_te' && !!(a.payload as { heldForPlayer?: boolean } | undefined)?.heldForPlayer)
  );
}

/** humility-stay (SearchInputs.humilityStay): the C3 params `runAscensionFromC3Variant` takes, or undefined when off, so a
 *  run with it off calls exactly as before. */
function stayParams(inputs: SearchInputs): C3Params | undefined {
  const ships = shipsSeconds(inputs);
  const back = shipsBackAt(inputs);
  if (ships !== undefined || back !== undefined)
    return {
      ...(inputs.humilityStay ? { humilityStay: true } : {}),
      ...(ships !== undefined ? { humilityStayForSeconds: ships } : {}),
      ...(back !== undefined ? { humilityShipsBackAt: back } : {}),
    };
  return inputs.humilityStay ? { humilityStay: true } : undefined;
}

/** humility-stay, ships (SearchInputs.humilityShipsBackAt): unix seconds when set (finite), else undefined. */
function shipsBackAt(inputs: SearchInputs): number | undefined {
  const x = inputs.humilityShipsBackAt;
  return typeof x === 'number' && Number.isFinite(x) ? x : undefined;
}

/** humility-stay, ships (SearchInputs.humilityStayForSeconds): the seconds when set (a finite number above 0), else undefined. */
function shipsSeconds(inputs: SearchInputs): number | undefined {
  const x = inputs.humilityStayForSeconds;
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : undefined;
}

/**
 * humility-stay now (13 Dec 2026; Jordan's beta 00b892d6c at 2:52 PM: a save on Humility with "Wait for ships, then shift" was
 * sent to Kindness at once, the stay coming only at H1 five days later): the stay the build-up's farm makes first when the save
 * is already on Humility (auto/buildUp.ts `StayNow`). Wait for ships: the longer of the launch plan and the ships already out,
 * from the plan start (`shipsWaitAt`, as H1 counts it from its arrival). Next TE, then leave: its next TE. At `rateOf()`, the
 * save's own rate, asked for only when there is a stay. Undefined, so the build-up is exactly as before, when the mode is off,
 * the save is on another egg, or the farm on Humility is bare (the opening visit: it builds first, `builtPastOpening`).
 */
export function buildUpStayNow(inputs: SearchInputs, start: EngineState, startTime: number, rateOf: () => number): StayNow | undefined {
  if (start.currentEgg !== 'humility' || !builtPastOpening(start)) return undefined;
  const ships = shipsWaitAt(shipsSeconds(inputs), shipsBackAt(inputs), startTime);
  if (ships === undefined && !inputs.humilityStay) return undefined;
  const rate = rateOf();
  if (!(rate > 0)) return undefined;
  return ships !== undefined ? { shipsSeconds: ships, rate } : { nextTe: true, rate };
}

/** humility-stay now: the stay params H1 gets on a build-up, none once the farm stayed on Humility first (one stay per leg, as
 *  the Continue leg's `humilityStayed`); else `stayParams`, as before. */
export function buildUpH1Params(inputs: SearchInputs, humilityStayed: boolean | undefined): C3Params | undefined {
  return humilityStayed ? undefined : stayParams(inputs);
}

/** Everything the build reads: the start state, the context (its save by identity, the rest by value,
 *  the player's hours for the hook that waits for them), the start time and TE. */
function legBuildKey(inputs: SearchInputs, baseState: EngineState, ctx: SimulationContext, startTE: number): string {
  const raw = ctx.rawBackup as object | undefined;
  let id = 0;
  if (raw && typeof raw === 'object') {
    id = backupIds.get(raw) ?? 0;
    if (!id) backupIds.set(raw, (id = nextBackupId++));
  }
  // The save left out before stringifying (JSON.stringify would read even its toJSON; a worker is given
  // a trimmed save, search/workerBackup.ts, and the spec there checks nothing else is read). Functions
  // (the hours hook) are dropped by JSON; the hours themselves are in the key below.
  const { rawBackup: _save, ...rest } = ctx;
  const context = JSON.stringify(rest);
  const hours = JSON.stringify({
    a: inputs.availability ?? null,
    d: !!inputs.deferShifts,
    ...(inputs.siloTrick ? { t: true } : {}),
    // humility-stay: only when on, so the keys with it off are what they were (cached legs with it on and off never mix).
    ...(inputs.humilityStay ? { h: true } : {}),
    ...(shipsSeconds(inputs) !== undefined ? { hs: shipsSeconds(inputs) } : {}),
    ...(shipsBackAt(inputs) !== undefined ? { hb: shipsBackAt(inputs) } : {}),
  });
  return `${id}|${startTE}|${hours}|${context}|${JSON.stringify(baseState)}`;
}

function legBuild(
  inputs: SearchInputs,
  baseState: EngineState,
  ctx: SimulationContext,
  startTime: number,
  startTE: number,
  keep = false
): LegBuild {
  const key = sharing ? legBuildKey(inputs, baseState, ctx, startTE) : '';
  const hit = sharing ? legBuilds.get(key) : undefined;
  if (hit && (!keep || hit.lists)) {
    builds.hits++;
    // Most recently used last, so the oldest is the first to go.
    legBuilds.delete(key);
    legBuilds.set(key, hit);
    return hit;
  }
  builds.misses++;
  // Single C1->R1 precompute shared by every build variant, exactly as the app does it — K3..H2 is
  // the expensive part and must not be repeated per variant.
  const pre = runUntilShift(baseState, ctx, 'C3');
  // C3's own shift waits for the player too (the C3 variants start with it, outside the main loop).
  const held = holdForPlayer(pre.state, ctx, startTime, pre.elapsedSeconds, 'curiosity');
  if (held.heldSeconds) {
    pre.actions = [...pre.actions, ...held.actions];
    pre.state = held.state;
    pre.elapsedSeconds = held.elapsedSeconds;
  }
  const c3 = runC3Variants(pre.state, ctx, 3, startTE < TIER_13_MIN_STARTING_TE);
  // Read only, before anything is dropped: the simulation above is the same with or without it.
  const lists = keep
    ? {
        pre: toBuildUpActions(pre.actions, startTime),
        c3: c3.map(v => (v.result ? toBuildUpActions(v.result.actions, startTime) : null)),
      }
    : null;
  if (!sharing)
    return {
      preC3: { actions: pre.actions, state: pre.state, elapsedSeconds: pre.elapsedSeconds },
      c3,
      ...(lists ? { lists } : {}),
    };
  const build: LegBuild = {
    preC3: { actions: keptActions(pre.actions), state: pre.state, elapsedSeconds: pre.elapsedSeconds },
    c3: c3.map(v => (v.result ? { ...v, result: { ...v.result, actions: keptActions(v.result.actions) } } : v)),
    ...(lists ? { lists } : {}),
  };
  legBuilds.set(key, build);
  while (legBuilds.size > LEG_BUILD_CACHE) legBuilds.delete(legBuilds.keys().next().value!);
  return build;
}

/**
 * BUILD-UP TRACKER: a fresh variant's whole action list as compact records. `actions` is what
 * `runAscensionFromC3Variant` returned: the build's actions as `build` holds them (only the kept ones
 * when shared), then the variant's (likewise), then the rest of the ascension in full. The first two
 * come from `build.lists`, made before anything was dropped; the rest from `actions` past them.
 */
function freshList(
  build: LegBuild,
  v: C3Variant,
  actions: Action[],
  startTime: number,
  baseState: EngineState
): BuildUpList {
  const i = build.c3.indexOf(v);
  const lists = build.lists;
  const skip = build.preC3.actions.length + (v.result?.actions.length ?? 0);
  const head = lists ? [...lists.pre, ...(lists.c3[i] ?? [])] : toBuildUpActions(actions.slice(0, skip), startTime);
  const all = [...head, ...toBuildUpActions(actions.slice(skip), startTime)];
  return { actions: all.sort((x, y) => x.t - y.t), start: buildUpStartOf(baseState) };
}

/**
 * The TE the farm in the save has CLAIMED, per egg: what its earnings bonus counts until the next prestige
 * (spec-pendingte). The base state's `teEarned` has the save's pending TE rolled in (lib/modes/utils.ts
 * `rollUpPendingTE`, right for an ascension that starts at the next prestige); this takes them out again: per egg the
 * save's own `eovEarned`, never more than the base state's TE. An egg whose TE the planner set itself (the starting-TE
 * override, auto/startingTE.ts: eggs at exactly that TE's threshold, not the save's eggs) is claimed as set, with
 * nothing pending.
 *
 * A save with no virtue block keeps the base state's TE, as before spec-pendingte, and warns once: read as 0 claimed,
 * it priced the farm at TE 0 (spec-workervirtue, 6 Nov 2026: the workers' trimmed save had lost its `virtue` block).
 * Only a missing block (QA review 7 Nov 2026 #10): a block with an empty `eovEarned` has claimed nothing, as the game
 * reports it, so its eggs' TE are all pending (0 claimed per egg), never priced as claimed.
 */
let warnedNoVirtue = false;
function claimedTEEarned(baseState: EngineState, raw: ei.IBackup): Record<VirtueEgg, number> {
  if (!raw.virtue) {
    if (!warnedNoVirtue) {
      warnedNoVirtue = true;
      console.warn("continueState: the save has no virtue block (claimed TE), so the base state's TE is used");
    }
    return { ...baseState.teEarned };
  }
  const save = parseVirtueProgress(raw);
  const out = { ...baseState.teEarned };
  for (const egg of Object.keys(save.teEarned) as VirtueEgg[]) {
    const te = baseState.teEarned?.[egg] || 0;
    const eggs = baseState.eggsDelivered?.[egg] || 0;
    const setByPlanner =
      eggs < save.eggsDelivered[egg] || (eggs === getThresholdForTE(te) && eggs !== save.eggsDelivered[egg]);
    out[egg] = setByPlanner ? te : Math.min(te, save.teEarned[egg]);
  }
  return out;
}

/**
 * A1-only "continue current ascension" variant, mirroring the generator's own setup.
 *
 * The field names below are load-bearing and were each a real bug in the CLI harness:
 *   - `habIds`, NOT `habs`. Writing `habs` left habIds at `[0,null,null,null]` — one starter hab,
 *     no capacity, so the farm could never afford research and `buyResearch` recursed until the
 *     stack blew on the third leg.
 *   - `currentEgg` must be the NAME, not the backup's 50..54 enum.
 *   - the ELR set is recomputed rather than reusing the equipped (earnings) loadout. Filing the
 *     earnings set under `artifactSets.elr` made "continue" report 1.580q/hr instead of 3.574q/hr.
 *     (Since 31 Oct 2026 a farm off Humility does WEAR its equipped loadout, as the game makes it:
 *     sets change only on Humility. The recomputed set is still `artifactSets.elr`.)
 */
/**
 * The farm "continue current ascension" carries on with: the save's own farm, its eggs and TE, and
 * the set it wears.
 *
 * SETS CHANGE ONLY ON HUMILITY (spec-continueset, 31 Oct 2026, Jordan's rule): a farm on Humility
 * may swap, so it wears the best delivery set it can; off Humility it keeps the loadout the save has
 * equipped (`getArtifactLoadoutFromBackup`, the same read Right now's Gear uses), whatever that is.
 * Off Humility the equipped loadout is also filed as the earnings set, so a C1 re-equip of
 * "earnings" changes nothing; the delivery set stays the best one for H1 (which picks its own anyway).
 * The label is the save's own: 'earnings' when the equipped loadout is the earnings set, else 'elr'
 * (lib/buildUpBought.ts `saveFarmFor` reads a production set as 'elr' too). Null without a farm.
 *
 * IT EARNS AT ITS CLAIMED TE (spec-pendingte, 6 Nov 2026; aaap-tools notes/math-review-2026-11-06.md item 1): `te`
 * and `teEarned` are the TE the save has claimed (`claimedTEEarned`), not the base state's claimed + pending, because
 * the game pays x1.1 a TE only on claimed TE until the next prestige. The pending TE still count toward the stop:
 * every TE goal and the leg's end TE are the thresholds its eggs delivered have passed (`eggsDelivered`, unchanged),
 * and the next ascension starts with them (`deriveNextStartState` reads the leg's `finalTE`). Exported for checks
 * (leg.pendingTE.spec.ts).
 */
export function continueState(inputs: SearchInputs, baseState: EngineState): EngineState | null {
  const farmState = inputs.currentFarmState;
  const raw = inputs.context.rawBackup;
  if (!farmState || !raw) return null;

  const egg = VIRTUE_EGGS_MAP[farmState.eggType as number] ?? 'curiosity';
  const rawLoadout = getArtifactLoadoutFromBackup(raw);
  const optimalEarnings = getOptimalEarningsSet(raw);
  const elr =
    getOptimalELRSet(raw, {
      commonResearch: farmState.commonResearches,
      epicResearchLevels: inputs.context.epicResearchLevels,
      colleggtibleModifiers: inputs.context.colleggtibleModifiers,
      currentSet: rawLoadout,
      assumeMaxHabsVehicles: false,
    }) ?? rawLoadout;
  const canSwap = egg === 'humility';
  const worn = canSwap ? elr : rawLoadout;
  const earnings = canSwap ? optimalEarnings : rawLoadout;
  const claimed = claimedTEEarned(baseState, raw);

  const state = {
    ...JSON.parse(JSON.stringify(baseState)),
    currentEgg: egg,
    researchLevels: { ...farmState.commonResearches },
    habIds: farmState.habs || [0, null, null, null],
    vehicles: farmState.vehicles || [{ vehicleId: 0, trainLength: 1 }],
    siloCount: farmState.numSilos || 1,
    tankLevel: baseState.tankLevel,
    artifactLoadout: worn.map(s => ({ artifactId: s.artifactId, stones: [...s.stones] })),
    activeArtifactSet: !canSwap && sameSet(rawLoadout, optimalEarnings) ? 'earnings' : 'elr',
    artifactSets: {
      earnings: earnings ? JSON.parse(JSON.stringify(earnings)) : null,
      elr: JSON.parse(JSON.stringify(elr)),
    },
    fuelTankAmounts: { ...baseState.fuelTankAmounts },
    eggsDelivered: { ...baseState.eggsDelivered },
    teEarned: claimed,
    te: Object.values(claimed).reduce((a, n) => a + n, 0),
    population: farmState.population || 0,
    lastStepTime: farmState.lastStepTime || 0,
    bankValue: farmState.cash || 0,
    activeSales: { research: false, hab: false, vehicle: false },
    earningsBoost: { active: false, multiplier: 1 },
  } as EngineState;
  return state;
}

function buildContinueVariant(
  inputs: SearchInputs,
  baseState: EngineState,
  startTime: number,
  targetTE: number | undefined,
  idx: number,
  endOverride?: number
): VariantResult | null {
  const state = continueState(inputs, baseState);
  if (!state) return null;
  const ctx = legContext(inputs, startTime);
  const elrNow = computeSnapshot(state, ctx, { skipGrowth: true }).elr;
  if (!(elrNow > 0)) return null;
  return runContinueCurrent(state, ctx, startTime, elrNow, targetTE, `asc_${idx}_continue`, endOverride, !!inputs.humilityStay, shipsSeconds(inputs), shipsBackAt(inputs));
}

/**
 * The farm "continue my build-up" starts the standard build from (auto/buildUp.ts): the save's farm
 * as `continueState` reads it, at the plan start (`lastStepTime` 0), with what it laid and earned
 * between the last sync and the plan start credited: eggs at its delivery rate, as continue credits
 * them, and cash at its away earnings on the set it wears, both capped at the silos. Null without a
 * farm in the save.
 *
 * Its set (SETS CHANGE ONLY ON HUMILITY, see `continueState`): on Humility it puts on the earnings set
 * (the build up to H1 earns; H1 swaps to the delivery set), unless the farm is built past the opening: it is in H1, and
 * keeps the set it wears for the trip (wood, 1 Dec 2026). Off Humility it keeps the equipped loadout
 * until H1, which is the first Humility shift: research and away cash are priced on it, and
 * `continueState` filed it as the earnings set, so C1's equip changes nothing either.
 */
/** A farm that has bought past the opening: any research, or a vehicle beyond the starter one (a prestige resets both).
 *  Few enough rules to agree with Joo's `detectBuildStep`, which calls every Humility "build done". */
export function builtPastOpening(state: Pick<EngineState, 'researchLevels' | 'vehicles'>): boolean {
  return (
    Object.values(state.researchLevels ?? {}).some(n => n > 0) ||
    (state.vehicles ?? []).some(v => !!v && ((v.vehicleId ?? 0) > 0 || (v.trainLength ?? 1) > 1))
  );
}

function buildUpState(inputs: SearchInputs, baseState: EngineState, startTime: number): EngineState | null {
  const cont = continueState(inputs, baseState);
  if (!cont) return null;
  const ctx = legContext(inputs, startTime);
  const sync = cont.lastStepTime;
  const away =
    sync > 1e9 && startTime > sync
      ? catchUpSeconds(sync, startTime)
      : 0;
  // A FARM BUILT PAST THE OPENING ON HUMILITY IS ALREADY IN H1 (wood, 1 Dec 2026; Joo's `detectBuildStep` reads any Humility
  // as "build done" too, and the farm is what tells the opening visit from the stop). Its swap is done or under way, and
  // a set changes only on Humility, so the trip to Kindness and Curiosity is made in the set it wears, not in the
  // earnings set: that set stays on (filed as the earnings set too, as off Humility, so C1's equip changes nothing) and it
  // earns its cash on it. A bare farm on Humility is the opening visit whatever it wears (a prestige keeps the last
  // ascension's set): the earnings set goes on. The stop in progress is not modelled (the save does not say how long it has
  // run); its eggs are already in `eggsDelivered`, and the trip's cost is its time off Humility (its shifts are in the actions).
  const raw = inputs.context.rawBackup;
  const worn = getArtifactLoadoutFromBackup(raw);
  const inStop = cont.currentEgg === 'humility' && builtPastOpening(cont);
  const earnings = cont.currentEgg === 'humility' && !inStop ? cont.artifactSets.earnings : null;
  const state: EngineState = {
    ...cont,
    lastStepTime: 0,
    ...(earnings
      ? {
          artifactLoadout: earnings.map(x => ({ artifactId: x.artifactId, stones: [...x.stones] })),
          activeArtifactSet: 'earnings' as const,
        }
      : {}),
    ...(inStop
      ? {
          artifactLoadout: worn.map(x => ({ artifactId: x.artifactId, stones: [...x.stones] })),
          activeArtifactSet: sameSet(worn, getOptimalEarningsSet(raw)) ? ('earnings' as const) : ('elr' as const),
          artifactSets: { ...cont.artifactSets, earnings: JSON.parse(JSON.stringify(worn)) },
        }
      : {}),
    activeSales: { research: isResearchSaleActive(startTime), hab: false, vehicle: false },
  };
  if (away > 0) {
    const egg = cont.currentEgg as VirtueEgg;
    const elr = computeSnapshot(cont, ctx, { skipGrowth: true }).elr;
    const cash = computeSnapshot(state, ctx, { skipGrowth: true }).offlineEarnings;
    state.eggsDelivered = { ...state.eggsDelivered, [egg]: (state.eggsDelivered[egg] || 0) + elr * away };
    state.bankValue = (state.bankValue || 0) + (Number.isFinite(cash) ? cash * away : 0);
  }
  return state;
}

/** `continueState` and `buildUpState` for checks (leg.continueSet.spec.ts); the search reads them through `runLeg`. */
export const continueStateForCheck = continueState;
export const buildUpStateForCheck = buildUpState;

/** One plan start's build-up as far as C3's variants: everything a checkpoint does not change. */
interface BuildUpBuild {
  start: EngineState;
  ctx: SimulationContext;
  preC3: { actions: Action[]; state: EngineState; elapsedSeconds: number };
  variants: C3Variant[];
  /** Every possible variant's build (the steps to C3 and C3 itself) buys nothing (`buildUpBuys`): `variants` is
   *  then empty, and the build-up is no option (NO EMPTY BUILD-UP, `runLeg`). */
  buysNothing?: true;
  /** The one variant in `variants` whose build buys nothing: the farm's buying for this sale is done, so it shifts to
   *  H1 at once (`isShiftNow`). `runLeg` takes it only when it is sooner than continue. */
  shiftNow?: C3Variant;
  /** humility-stay now: the farm stayed on Humility first (`buildUpStayNow`), so H1 does not stay again. */
  humilityStayed?: true;
}

/** Whether a build-up variant's build buys anything: a research, vehicle, train car, hab or silo purchase
 *  (auto/ascension.ts `isPurchase`) in the steps to C3 or in C3 itself. From H1 on the build-up runs the standard
 *  tail, as a fresh build does, and the instant answer prices that part from the table; so the build is what tells
 *  a build-up from continue with extra shifts, the same in the search and in the instant answer. */
function buildUpBuys(preC3: { actions: Action[] }, v: C3Variant): boolean {
  return preC3.actions.some(isPurchase) || (v.result?.actions ?? []).some(isPurchase);
}

/**
 * SHIFT NOW (spec-emptyshiftnow, 13 Nov 2026; Jordan's main at 2:51 PM: Wormhole Dampening 18->19 bought, the last buy of
 * the 1-sale variant, which shifts at once). The variant then buys nothing, so NO EMPTY BUILD-UP dropped it, and only
 * the 2-sale variant was left: wait a week for the next sale, buy more, shift, ending 39 hours later. What tells it from
 * the alt's empty build-up (6 shifts for nothing, spec-noemptybuild): the farm is already in C3 (no steps before it, no
 * shift into it: Curiosity stays), and this variant's C3 takes no time, so it is "the sale's buying is done, H1 now",
 * with no shift and no wait added. `buildUpBuild` keeps it only while a longer variant still buys (a farm with nothing
 * at all to buy is still no build-up), and `runLeg` only when it is sooner than continue.
 */
function isShiftNow(pre: { actions: Action[]; stayOnCuriosity: boolean }, v: C3Variant): boolean {
  return pre.stayOnCuriosity && pre.actions.length === 0 && !(v.result.elapsedSeconds > 0) && !v.result.actions.some(isPurchase);
}

/**
 * Joo's rule for continuing a build-up (Discord, pinned), the Curiosity branch that matters here: a farm on Curiosity with
 * Autonomous Vehicles finished and every vehicle slot bought is part-way through C3. The steps before C3 buy toward a
 * target, not a stage, so run from such a farm they buy Graviton Coupling 3, shift to Kindness for the cars that
 * lengthens the trains by, and shift back (spec-midc3, 9 Nov 2026): two shifts for nothing. Such a farm is planned from the
 * start of C3 instead.
 */
function isMidC3(state: EngineState): boolean {
  if (state.currentEgg !== 'curiosity') return false;
  const av = getResearchById('autonomous_vehicles');
  if (!av || (state.researchLevels?.autonomous_vehicles || 0) < av.levels) return false;
  const bought = (state.vehicles ?? []).filter(v => v && v.vehicleId !== null && v.vehicleId !== undefined).length;
  return bought >= calculateMaxVehicleSlots(state.researchLevels);
}

/** The build-up to C3 for a farm already in C3: nothing before it, no shift (C3 stays on Curiosity). */
function midC3Pre(start: EngineState): BuildUpPre {
  const state = JSON.parse(JSON.stringify(start)) as EngineState;
  state.lastStepTime = 0;
  return { actions: [], state, elapsedSeconds: 0, shifted: [], stayOnCuriosity: true };
}

/** Per run (its inputs) and plan start: leg 1 is priced to many checkpoints from the same farm, and
 *  the build-up to C3 is the same for every one of them. A couple of starts at most per run (the
 *  plan start, and the hour after it for the instant answer's exact check). */
const buildUpCache = new WeakMap<SearchInputs, Map<number, BuildUpBuild | null>>();

function buildUpBuild(inputs: SearchInputs, baseState: EngineState, startTime: number, startTE: number): BuildUpBuild | null {
  let byStart = buildUpCache.get(inputs);
  if (!byStart) buildUpCache.set(inputs, (byStart = new Map()));
  if (byStart.has(startTime)) return byStart.get(startTime)!;
  let built: BuildUpBuild | null = null;
  const start = buildUpState(inputs, baseState, startTime);
  if (start) {
    const ctx = legContext(inputs, startTime);
    // C1's 30 minutes run from the prestige: the farm's age at the save, and the away time since (3 Dec 2026: a save mid-C1 got a new
    // 30 minutes each time, the shift to Kindness sliding from 3:07 to 3:24 to 4:23 PM).
    const age = inputs.farmAge;
    const c1Spent = age ? age.seconds + Math.max(0, startTime - age.at) : 0;
    const pre = isMidC3(start)
      ? midC3Pre(start)
      : runBuildUpUntilC3(
          start,
          ctx,
          c1Spent,
          buildUpStayNow(inputs, start, startTime, () => computeSnapshot(start, ctx, { skipGrowth: true }).elr)
        );
    let { actions, state, elapsedSeconds } = pre;
    if (!pre.stayOnCuriosity) {
      // C3 shifts to Curiosity: it waits for the player, as a fresh build's does (runLeg).
      const held = holdForPlayer(state, ctx, startTime, elapsedSeconds, 'curiosity');
      if (held.heldSeconds) {
        actions = [...actions, ...held.actions];
        state = held.state;
        elapsedSeconds = held.elapsedSeconds;
      }
    }
    const possible = runC3Variants(state, ctx, 3, startTE < TIER_13_MIN_STARTING_TE, {
      stayOnCuriosity: pre.stayOnCuriosity,
    }).filter(v => !v.impossible);
    const preC3 = { actions, state, elapsedSeconds };
    // NO EMPTY BUILD-UP: a variant whose build buys nothing is continue with extra shifts, never offered. Except the
    // sale's buying done (`isShiftNow`): H1 now, kept while a longer variant still buys.
    const buying = possible.filter(v => buildUpBuys(preC3, v));
    const shiftNow = buying.length ? possible.find(v => !buying.includes(v) && isShiftNow(pre, v)) : undefined;
    const variants = shiftNow ? possible.filter(v => v === shiftNow || buying.includes(v)) : buying;
    built = possible.length
      ? {
          start,
          ctx,
          preC3,
          variants,
          ...(variants.length ? {} : { buysNothing: true as const }),
          ...(shiftNow ? { shiftNow } : {}),
          ...(pre.humilityStayed ? { humilityStayed: true as const } : {}),
        }
      : null;
  }
  if (byStart.size >= 4) byStart.delete(byStart.keys().next().value as number);
  byStart.set(startTime, built);
  return built;
}

/** "Continue my build-up" to `targetTE` (or to `endOverride`): the best of its sale variants, the
 *  way `runLeg` picks a fresh build's. Null without a farm in the save or with no variant left. */
function buildBuildUpVariant(
  inputs: SearchInputs,
  baseState: EngineState,
  startTime: number,
  targetTE: number | undefined,
  idx: number,
  startTE: number,
  endOverride?: number
): (VariantResult & { shiftNow?: true; buying?: VariantResult }) | null {
  const b = buildUpBuild(inputs, baseState, startTime, startTE);
  if (!b) return null;
  const variants = endOverride !== undefined ? b.variants.filter(v => v.buildPhaseEnd <= endOverride) : b.variants;
  const res: Partial<Record<VariantKey, VariantResult>> = {};
  for (const v of variants) {
    const key = (v.attemptTier13Unlock ? `${v.saleCount}-sale-tier13` : `${v.saleCount}-sale`) as VariantKey;
    res[key] = runAscensionFromC3Variant(b.start, b.preC3, v, b.ctx, startTime, `asc_${idx}_buildup`, targetTE, endOverride, buildUpH1Params(inputs, b.humilityStayed));
  }
  if (!Object.keys(res).length) return null;
  const byEnd = endOverride !== undefined;
  const labelled = (v: VariantResult): VariantResult => ({
    ...v,
    summary: { ...v.summary, strategyLabel: `Build-up, ${v.summary.strategyLabel}` },
  });
  const best = pickVariant(res, undefined, byEnd);
  // SHIFT NOW picked: the best of the variants that buy goes with it, for `runLeg` to fall back on.
  const nowKey = b.shiftNow ? keyOfC3(b.shiftNow) : null;
  if (!nowKey || res[nowKey] !== best) return labelled(best);
  const { [nowKey]: _now, ...rest } = res;
  const buying = Object.keys(rest).length ? labelled(pickVariant(rest, undefined, byEnd)) : undefined;
  return { ...labelled(best), shiftNow: true as const, ...(buying ? { buying } : {}) };
}

const keyOfC3 = (v: C3Variant): VariantKey =>
  (v.attemptTier13Unlock ? `${v.saleCount}-sale-tier13` : `${v.saleCount}-sale`) as VariantKey;

/** `buildBuildUpVariant` for checks and the CLI; the search calls it through `runLeg`. */
export const buildUpVariantForCheck = buildBuildUpVariant;
/** `buildUpBuild` for checks (leg.continueSet.allan.save.spec.ts: whether the build buys anything at all). */
export const buildUpBuildForCheck = buildUpBuild;

/**
 * Continue my build-up as the precomputed tail takes it (search/precomputedLeg.ts), one `BuildParams`
 * per sale variant, timed from `startTime`: the instant answer prices every checkpoint from these the
 * way it prices a fresh build's (routeFinder.ts `firstLegOptions`). Empty without a farm in the save.
 * A few seconds of simulation, so it belongs on a worker (chainSearch.worker.ts 'buildup-tails').
 */
export function buildUpTailParams(inputs: SearchInputs, startTime: number): BuildParams[] {
  const base = cloneBaseState(inputs);
  const b = buildUpBuild(inputs, base, startTime, inputs.currentTE);
  if (!b) return [];
  return b.variants.map(v => paramsOf({ ctx: b.ctx, preC3: b.preC3, variants: b.variants, prefix: undefined }, v, startTime));
}

/**
 * `buildUpTailParams` with table version 2's extras (search/tableV2.ts), for the instant answer's held
 * replay (routeFinder.ts `TailOptions.holdShifts`): the build up to C3 as the search simulates it (its
 * shifts held for the player's hours, as `buildUpBuild` does), and from H1 on unheld, as a table cell
 * is, so the replay holds H1, K3 and the tail's shifts itself. Empty without a farm in the save.
 */
export function buildUpTailParamsV2(inputs: SearchInputs, startTime: number): BuildWithExtras[] {
  const base = cloneBaseState(inputs);
  const b = buildUpBuild(inputs, base, startTime, inputs.currentTE);
  if (!b) return [];
  const { holdUntil: _held, ...ctx } = b.ctx;
  return b.variants.map(v => {
    const pe = paramsAndExtrasOf({ ctx, preC3: b.preC3, variants: b.variants, prefix: undefined }, v, startTime);
    return { ...pe.params, extras: pe.extras };
  });
}

/**
 * Continue current ascension as the precomputed tail takes it (search/precomputedLeg.ts): no build
 * and no sale, the farm's own delivery rate, and its eggs after the catch-up `runContinueCurrent`
 * credits from the last sync to the plan start. `tailTo` on this gives continue's time to any
 * checkpoint, the same as `buildContinueVariant` does for one (scripts/precompute.ts checks).
 */
export function continueTailParams(inputs: SearchInputs, startTime: number): BuildParams | null {
  const state = continueState(inputs, cloneBaseState(inputs));
  if (!state) return null;
  const ctx = legContext(inputs, startTime);
  const elr = computeSnapshot(state, ctx, { skipGrowth: true }).elr;
  if (!(elr > 0)) return null;
  const delivered = { ...state.eggsDelivered };
  const last = state.lastStepTime;
  if (last > 1e9 && startTime > last) {
    const egg = state.currentEgg as VirtueEgg;
    delivered[egg] =
      (delivered[egg] || 0) +
      elr * catchUpSeconds(last, startTime);
  }
  return {
    sales: 0,
    tier13: false,
    waitStart: 0,
    saleEnd: 0,
    peakELR: elr,
    delivered: EGG_ORDER.map(e => delivered[e] || 0),
  };
}

/**
 * The farm in the save laying while a fresh prestige waits (search/prestigeBy.ts `Laying`): its own
 * delivery rate on the egg it is on, for at most what its silos hold (a player who is away collects no
 * more). Null without a farm to read.
 */
export function farmLaying(
  inputs: SearchInputs,
  startTime: number
): { egg: number; rate: number; capSeconds: number } | null {
  const farm = inputs.currentFarmState;
  const cont = continueTailParams(inputs, startTime);
  if (!farm || !cont) return null;
  const egg = EGG_ORDER.indexOf(VIRTUE_EGGS_MAP[farm.eggType as number] ?? 'curiosity');
  return {
    egg,
    rate: cont.peakELR,
    capSeconds: siloSeconds(farm.numSilos || 1, inputs.context.epicResearchLevels?.['silo_capacity']),
  };
}

/** What the save's silos hold, in seconds (the cap on a waiting farm's laying). */
export function saveSiloSeconds(inputs: SearchInputs): number {
  return siloSeconds(inputs.currentFarmState?.numSilos || 1, inputs.context.epicResearchLevels?.['silo_capacity']);
}

/**
 * The instant answer's delivery adjustment (components/auto/InstantRoute.vue): the player's peak
 * delivery rate against the precomputed table's, at the research a build waits with (the table's
 * `k3`). The best set the player's whole inventory can wear there, through the simulator's own rate
 * function: at that research nearly every stone goes to lay rate, so the set a save shows (chosen at
 * today's research) would understate everyone (scripts/precompute.ts --verify-table --as). 1 without
 * a save to read. It reads the save's context only (the backup, epic research, colleggtibles), not the
 * setup: the instant card asks for it without collecting the whole setup (search/instantScale.ts).
 */
export function instantDeliveryScale(
  inputs: Pick<SearchInputs, 'context'>,
  k3: NonNullable<TableHeader['k3']>
): number {
  const ctx = inputs.context;
  const raw = ctx.rawBackup;
  if (!raw) return 1;
  const rate = (set: EquippedArtifact[]) =>
    computeRealisticELR(k3.research, calculateArtifactModifiers(set), ctx.epicResearchLevels, ctx.colleggtibleModifiers)
      .effectiveRate;
  // From a fresh copy of the save (tableGear.ts `deliverySetOf`): searched on the page's own save it seeded getOptimalELRSet's
  // per-save structure cache with the maxed research' structure, which every table's form G shift then inherited (6 Dec 2026).
  const mine = deliverySetOf(inputs, k3.research);
  const theirs = rate(k3.delivery as EquippedArtifact[]);
  return mine && theirs > 0 ? rate(mine as EquippedArtifact[]) / theirs : 1;
}

/** `buildContinueVariant` for checks (scripts/precompute.ts); the search calls it through `runLeg`. */
export const continueVariantForCheck = buildContinueVariant;

/**
 * How long a FRESH ascension from the plan start sits on its first Integrity shift, in seconds, or
 * null when it never reaches one (no backup, or a simulation that could not run).
 *
 * This is the stall that makes the planner useless on low-earnings accounts: the build buys cheap
 * vehicles, reaches Integrity shipping almost nothing, and then waits months or years to afford its
 * habs. It happens inside the C1->C3 precompute every build variant shares, so simulating just that
 * much is enough, and it is the same for every chain -- a fresh start from today's TE is the worst
 * case the plan can contain (later legs start with more TE, so they earn more).
 *
 * Built exactly as chain.ts builds leg 1 for a fresh start (curiosity, one chicken, no cash, no
 * research), so the wait measured here is the wait the run would contain.
 */
export function integrityWaitSeconds(inputs: SearchInputs): number | null {
  return integrityCheck(inputs).seconds;
}

/** LOW-TE OPENING (auto/lowTeOpening.ts): a fresh build that took the low-TE opening
 *  (auto/lowTeOpening.ts): its rounds of C1/K1/I1 and how long they took, plan start to max habs. */
export interface LowTeOpeningInfo {
  rounds: number;
  openingSeconds: number;
}

/**
 * `integrityWaitSeconds`, with the low-TE opening when the fresh build took it.
 *
 * LOW-TE OPENING (auto/lowTeOpening.ts): on the low-TE path every I1 but the last round's
 * is capped at 4 hours and the rounds are the plan, not a stall, so the first Integrity shift no
 * longer says anything. There the wait is the last round's I1 only when the opening ran into its
 * backstop (round `MAX_OPENING_ROUNDS`, whose I1 is uncapped): that is the stall the rounds could not
 * fix, and the same lines (an hour, a week) apply to it. An opening that maxed its habs inside the
 * backstop has no stall (0). Builds off the low-TE path are measured exactly as before.
 */
export function integrityCheck(inputs: SearchInputs): { seconds: number | null; lowTe: LowTeOpeningInfo | null } {
  const b = cloneBaseState(inputs);
  b.currentEgg = 'curiosity';
  b.population = 1;
  b.bankValue = 0;
  b.researchLevels = {};
  const ctx = legContext(inputs, inputs.planStart);
  let pre: ReturnType<typeof runUntilShift>;
  try {
    pre = runUntilShift(b, ctx, 'C3');
  } catch {
    return { seconds: null, lowTe: null };
  }
  const shifts = shiftInstants(pre.actions, inputs.planStart);
  const rounds = pre.state.lowTeOpening;
  if (rounds) {
    // The opening ends at the shift after its last I1 (C2, K2 or R1).
    let last = -1;
    shifts.forEach((s, i) => {
      if (s.egg === 'integrity') last = i;
    });
    if (last < 0) return { seconds: null, lowTe: null };
    const end = shifts[last + 1]?.at ?? inputs.planStart + pre.elapsedSeconds;
    const lowTe = { rounds, openingSeconds: Math.max(0, end - inputs.planStart) };
    return { seconds: rounds >= MAX_OPENING_ROUNDS ? Math.max(0, end - shifts[last].at) : 0, lowTe };
  }
  const at = shifts.findIndex(s => s.egg === 'integrity');
  if (at < 0) return { seconds: null, lowTe: null };
  // The next shift ends the wait; with none inside the precompute, the wait runs to its end.
  const until = shifts[at + 1]?.at ?? inputs.planStart + pre.elapsedSeconds;
  return { seconds: Math.max(0, until - shifts[at].at), lowTe: null };
}
