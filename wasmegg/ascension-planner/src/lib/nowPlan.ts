/**
 * My Runs' "Right now" card (spec myruns-now v3, section 2), from a SAVED instant answer only: the snapshot the
 * instant answer keeps once Check exactly has finished (search/instantSnapshot.ts, `aap-instant-snap:<key>`).
 * Nothing here simulates or prices anything: it reads the routes, the exact check's legs (each shift's time,
 * egg and TE) and the table's own legs, and lays them out against the clock.
 *
 *   planFromSnapshot  the lead route of a snapshot (Fastest: Check exactly's soonest; By a date: its highest TE),
 *                     its legs when they were kept, when it was worked out, its runner-up gap.
 *   planEvents        the shifts, prestiges and the goal, each with past / not done yet / next flags.
 *   onTrack           a newer save against where the plan (made from an older one) expected it (lib/planPace.ts).
 *   shiftsAfter       how many shifts the plan lists after a moment.
 *   plannedShiftsAfter  those plus each fresh ascension's estimated build-up shifts (the "all planned shifts" tile).
 *
 * Pure: no Vue, no stores; `now` is always a parameter. The one read: `planFromSnapshot`'s Prefer fewer margin, by
 * default the one stored for the screen (search/preferFewer.ts, guarded), when the caller does not pass it.
 */
import type { LegSummary } from '@/search/types';
import type { SnapMeta, SnapWhatIf } from '@/search/instantSnapshot';
import type { FoundLevel } from './searchPointer';
import type { StepLeg, StepLine } from './instantSteps';
import { paceLine, paceWords, planPace, type PaceState, type PaceTone } from './planPace';
import { boxRouteOf, readPreferFewer, type PreferMargin } from '@/search/preferFewer';
import { estimatedOpening } from './openingShifts';
import { sameResultCode } from './resultCode';
import { firstStepKind } from './instantWords';

/** A table route as the snapshot keeps it (search/routeFinder.ts Route / RouteLeg). */
export interface SnapRoute {
  chain: number[];
  legs: {
    from?: number;
    to: number;
    endTE: number;
    start: number;
    end: number;
    label?: string;
    /** Each shift after the build-up from the table's replay (search/legShifts.ts, RouteLeg.shifts): My Runs'
     *  estimate asks for them; a snapshot's own routes have none. */
    shifts?: { at: number; egg: string }[];
    /** routeFinder.ts RouteLeg's held opening: the prestige into it waited for a morning where its opening fits. */
    heldOpening?: 'morning' | 'uncertain';
    wanted?: number;
    /** routeFinder.ts RouteLeg.prestigeHeld: the first prestige held past the next hour, when it was ready. */
    prestigeHeld?: { ready: number };
    /** The current ascension simulated on the live save (lib/followSim.ts `withCurrentSim`): its start, end and
     *  shifts are exact, and `buildEnd` is when its build phase ends. */
    simulated?: boolean;
    buildEnd?: number;
    /** Its variant (LegSummary.key): 'continue' or 'buildup' carry on the farm in the save. */
    variant?: string;
    /** The simulated ascension is cut by time off (lib/followSim.ts SimLeg.timeOff): it ends at `from` with `te` (the
     *  home farm is a prestige) and is built again from `to`. */
    timeOff?: { from: number; to: number; te: number; rebuildBuildEnd?: number };
    /** The rate it produces at once its build-up is done, eggs per second: the table's (RouteLeg.peakELR, with the
     *  shifts), or the simulated leg's peak (LegSummary.maxELR). For the Full timeline's build-up line. */
    peakELR?: number;
  }[];
  end: number;
  seconds?: number;
}

/** Check exactly's price of one route (InstantRoute.vue `Exact`). */
export interface SnapExact {
  end: number;
  endTE: number;
  legs?: LegSummary[] | null;
}

/** By a date's exact answer (InstantRoute.vue `DateExact`). */
export interface SnapDateExact {
  chain: number[];
  endTE: number;
  end: number;
}

/** The fields of the instant answer's snapshot this module reads. */
export interface SnapLike {
  at: number;
  result: {
    best: SnapRoute | null;
    byAscensions: (SnapRoute | null)[];
    byDate?: SnapRoute | null;
    byDateByAscensions?: (SnapRoute | null)[];
  };
  exact?: Record<string, SnapExact | null> | null;
  dateExact?: SnapDateExact | null;
  dateExactByK?: Record<number, SnapDateExact | null> | null;
  answerStart?: number;
  meta?: SnapMeta;
  whatIf?: SnapWhatIf | null;
  /** The last Fast, Exact or Custom result for this goal and save (lib/searchPlan.ts `SnapSearch`; since 23 Oct
   *  2026). Read with `readSearch`. */
  search?: unknown;
  /** The code that worked it out (lib/resultCode.ts, Release 7); absent before. */
  rc?: string;
}

export interface NowPlan {
  goal: 'fastest' | 'date';
  /** By a date's deadline, unix seconds. */
  deadline: number | null;
  chain: number[];
  /** When the last stop is reached, unix seconds. */
  end: number;
  endTE: number;
  /** The exact check's legs (shifts inside); null when they weren't kept (the snapshot was too big). */
  legs: LegSummary[] | null;
  /** The table's legs (prestige times only), for when `legs` is null. */
  tableLegs: SnapRoute['legs'] | null;
  /** The simulator's times on the account (a search's result, or before 23 Oct 2026 Check exactly's), not only the
   *  instant answer's. */
  exact: boolean;
  /** A Fast, Exact or Custom result's plan (lib/searchPlan.ts): which level and when it was found (ms). Absent: the
   *  instant answer's (or an older snapshot's Check exactly). */
  /** `otherBrowser`: the run was sent from another browser and read back from the Leaderboard (lib/boardRunPlan.ts). */
  from?: { level: FoundLevel; at: number; otherBrowser?: boolean };
  /** A followed route priced on the instant answer's data on this page (lib/followEstimate.ts): the table's times,
   *  rounded like the instant answer's own. Absent otherwise. */
  estimated?: boolean;
  /** By a date: the instant answer's own TE for the date (Check exactly confirms it when equal). */
  instantTE: number | null;
  /** When it was worked out, ms. */
  calculatedAt: number;
  /** The plan start the times are from, unix seconds. */
  planStart: number | null;
  /** By a date: hours between the last stop and the deadline. */
  spareHours: number | null;
  /** By a date, the table's route kept when Check exactly found NO route in time on the account: when that route
   *  lands there (unix seconds; Infinity when it wasn't timed). lib/eggDayRule.ts then counts the plan as late.
   *  Absent otherwise. */
  accountEnd?: number;
  /** How far behind the next-best route is, hours; Infinity when every other route makes less TE (By a date);
   *  null when there is no other to compare. */
  runnerUpHours: number | null;
  /** That next-best route, when there is one with a time (for "another route ties it exactly (…)"). */
  runnerUp?: { chain: number[]; end: number; endTE: number } | null;
  meta: SnapMeta | null;
  whatIf: SnapWhatIf | null;
  /** From an instant answer an older build worked out (its snapshot's `rc`, lib/resultCode.ts; Release 7): How sure
   *  says so (lib/howSure.ts). Absent: this build's (or not from a snapshot). */
  olderCode?: true;
  /** The first ascension's shifts are the newest save's simulation, not the plan's own (lib/followSim.ts `withSimShifts`). */
  simShifts?: true;
}

const key = (chain: readonly number[]) => chain.join(',');
const lastTE = (r: SnapRoute) => r.legs[r.legs.length - 1]?.endTE ?? r.chain[r.chain.length - 1] ?? 0;

/**
 * The lead route of a saved answer, or null when it has none. From the instant answer: the route its green box shows
 * (Jordan, 26 Oct 2026), Prefer fewer's pick under `margin` (by default the one stored for the screen), with no
 * runner-up when that is not the best (a choice, not the planner's ranking). Check exactly's prices, on answers saved
 * before 23 Oct 2026, keep their own soonest / highest TE.
 */
export function planFromSnapshot(
  snap: SnapLike | null,
  goal: 'fastest' | 'date',
  deadline: number | null = null,
  margin: PreferMargin = readPreferFewer()[goal]
): NowPlan | null {
  if (!snap?.result) return null;
  const exactOf = (chain: readonly number[]) => snap.exact?.[key(chain)] ?? null;
  const common = {
    calculatedAt: snap.at,
    planStart: typeof snap.answerStart === 'number' ? snap.answerStart : null,
    meta: snap.meta ?? null,
    whatIf: snap.whatIf ?? null,
    ...(sameResultCode(snap.rc) ? {} : { olderCode: true as const }),
  };
  if (goal === 'fastest') {
    const routes = (snap.result.byAscensions ?? []).filter((r): r is SnapRoute => !!r && Array.isArray(r.chain));
    const priced = routes
      .map(r => ({ r, e: exactOf(r.chain) }))
      .filter((x): x is { r: SnapRoute; e: SnapExact } => !!x.e && Number.isFinite(x.e.end))
      .sort((a, b) => a.e.end - b.e.end);
    if (priced.length) {
      const { r, e } = priced[0];
      return {
        goal,
        deadline: null,
        chain: [...r.chain],
        end: e.end,
        endTE: e.endTE,
        legs: Array.isArray(e.legs) && e.legs.length ? e.legs : null,
        tableLegs: r.legs ?? null,
        exact: true,
        instantTE: null,
        spareHours: null,
        runnerUpHours: priced[1] ? (priced[1].e.end - e.end) / 3600 : null,
        runnerUp: priced[1] ? { chain: [...priced[1].r.chain], end: priced[1].e.end, endTE: priced[1].e.endTE } : null,
        ...common,
      };
    }
    const top = snap.result.best;
    const best = boxRouteOf('fastest', top, routes, margin);
    if (!best) return null;
    const picked = best !== top;
    const others = picked ? [] : routes.filter(r => key(r.chain) !== key(best.chain)).sort((a, b) => a.end - b.end);
    return {
      goal,
      deadline: null,
      chain: [...best.chain],
      end: best.end,
      endTE: lastTE(best),
      legs: null,
      tableLegs: best.legs ?? null,
      exact: false,
      instantTE: null,
      spareHours: null,
      runnerUpHours: others[0] ? (others[0].end - best.end) / 3600 : null,
      runnerUp: others[0] ? { chain: [...others[0].chain], end: others[0].end, endTE: lastTE(others[0]) } : null,
      ...common,
    };
  }
  // By a date.
  const table = snap.result.byDate ?? null;
  const lead = snap.dateExact ?? null;
  const spare = (end: number) => (deadline ? (deadline - end) / 3600 : null);
  if (lead && Array.isArray(lead.chain) && lead.chain.length) {
    const e = exactOf(lead.chain);
    const others = Object.values(snap.dateExactByK ?? {}).filter(
      (d): d is SnapDateExact => !!d && Array.isArray(d.chain) && key(d.chain) !== key(lead.chain)
    );
    const sameTE = others.filter(d => d.endTE >= lead.endTE).sort((a, b) => a.end - b.end);
    const runnerUpHours = sameTE.length ? Math.max(0, (sameTE[0].end - lead.end) / 3600) : others.length ? Infinity : null;
    const tableRoute = [table, ...(snap.result.byDateByAscensions ?? [])].find(r => r && key(r.chain) === key(lead.chain));
    return {
      goal,
      deadline,
      chain: [...lead.chain],
      end: lead.end,
      endTE: lead.endTE,
      legs: e && Array.isArray(e.legs) && e.legs.length ? e.legs : null,
      tableLegs: tableRoute?.legs ?? null,
      exact: true,
      instantTE: table ? lastTE(table) : null,
      spareHours: spare(lead.end),
      runnerUpHours,
      runnerUp: sameTE.length ? { chain: [...sameTE[0].chain], end: sameTE[0].end, endTE: sameTE[0].endTE } : null,
      ...common,
    };
  }
  if (!table) return null;
  // The route the box shows (Prefer fewer's pick under `margin`); no runner-up when it is not the best.
  const box = boxRouteOf('date', table, snap.result.byDateByAscensions, margin, deadline) ?? table;
  const others =
    box !== table
      ? []
      : (snap.result.byDateByAscensions ?? []).filter((r): r is SnapRoute => !!r && key(r.chain) !== key(table.chain));
  const sameTE = others.filter(r => lastTE(r) >= lastTE(box)).sort((a, b) => a.end - b.end);
  // Check exactly ran (a row per count) and every count missed the date (null): the table's route is late on the
  // account, at its own exact price when it has one.
  const byK = Object.values(snap.dateExactByK ?? {});
  const missed = byK.length > 0 && byK.every(d => d == null);
  const priced = exactOf(box.chain);
  const timed = priced && Number.isFinite(priced.end) && deadline != null && priced.end > deadline;
  const accountEnd = missed ? (timed ? priced.end : Infinity) : undefined;
  return {
    goal,
    deadline,
    chain: [...box.chain],
    end: box.end,
    endTE: lastTE(box),
    legs: null,
    tableLegs: box.legs ?? null,
    exact: false,
    instantTE: lastTE(box),
    spareHours: spare(box.end),
    ...(accountEnd !== undefined ? { accountEnd } : {}),
    runnerUpHours: sameTE.length ? Math.max(0, (sameTE[0].end - box.end) / 3600) : others.length ? Infinity : null,
    runnerUp: sameTE.length ? { chain: [...sameTE[0].chain], end: sameTE[0].end, endTE: lastTE(sameTE[0]) } : null,
    ...common,
  };
}

/**
 * One route's plan from a snapshot's Check exactly prices (`exact`, keyed by the route as priced from that save), for
 * a route the player follows (lib/followPrice.ts); null when that route wasn't priced there. No runner-up: it is the
 * player's pick, not the planner's.
 */
export function planFromExactChain(
  snap: SnapLike | null,
  chain: readonly number[],
  goal: 'fastest' | 'date',
  deadline: number | null = null
): NowPlan | null {
  const e = snap?.exact?.[key(chain)] ?? null;
  if (!snap || !e || !Number.isFinite(e.end)) return null;
  const tableRoute = [
    ...(snap.result?.byAscensions ?? []),
    snap.result?.byDate ?? null,
    ...(snap.result?.byDateByAscensions ?? []),
  ].find(r => r && Array.isArray(r.chain) && key(r.chain) === key(chain));
  return {
    goal,
    deadline: goal === 'date' ? deadline : null,
    chain: [...chain],
    end: e.end,
    endTE: e.endTE,
    legs: Array.isArray(e.legs) && e.legs.length ? e.legs : null,
    tableLegs: tableRoute?.legs ?? null,
    exact: true,
    instantTE: null,
    spareHours: goal === 'date' && deadline ? (deadline - e.end) / 3600 : null,
    runnerUpHours: null,
    runnerUp: null,
    calculatedAt: snap.at,
    planStart: typeof snap.answerStart === 'number' ? snap.answerStart : null,
    meta: snap.meta ?? null,
    whatIf: snap.whatIf ?? null,
  };
}

/**
 * One route's plan from a snapshot's INSTANT answer, for a route the player follows (lib/followPrice.ts): the goal's
 * lead when it is that route, else the table's own row for it (Fastest one per count, By a date the lead and one per
 * count). The table's times (prestige times only, `exact` false: Right now rounds them, no calendar). Null when the
 * instant answer has no such route. No runner-up: it is the player's pick, not the planner's.
 */
export function planFromInstantChain(
  snap: SnapLike | null,
  chain: readonly number[],
  goal: 'fastest' | 'date',
  deadline: number | null = null
): NowPlan | null {
  if (!snap?.result || !chain.length) return null;
  const lead = planFromSnapshot(snap, goal, deadline);
  if (lead && !lead.exact && key(lead.chain) === key(chain)) return { ...lead, runnerUpHours: null, runnerUp: null };
  const rows = goal === 'fastest' ? [snap.result.best, ...(snap.result.byAscensions ?? [])] : [snap.result.byDate ?? null, ...(snap.result.byDateByAscensions ?? [])];
  const r = rows.find((x): x is SnapRoute => !!x && Array.isArray(x.chain) && key(x.chain) === key(chain) && Number.isFinite(x.end));
  if (!r) return null;
  return {
    goal,
    deadline: goal === 'date' ? deadline : null,
    chain: [...r.chain],
    end: r.end,
    endTE: lastTE(r),
    legs: null,
    tableLegs: r.legs ?? null,
    exact: false,
    instantTE: goal === 'date' ? lastTE(r) : null,
    spareHours: goal === 'date' && deadline ? (deadline - r.end) / 3600 : null,
    runnerUpHours: null,
    runnerUp: null,
    calculatedAt: snap.at,
    planStart: typeof snap.answerStart === 'number' ? snap.answerStart : null,
    meta: snap.meta ?? null,
    whatIf: snap.whatIf ?? null,
  };
}

// ------------------------------------------------------------------------------------- events

export interface PlanEvent {
  kind: 'shift' | 'prestige' | 'goal';
  /** Unix seconds. */
  at: number;
  /** 1-based ascension of the plan it belongs to. */
  asc: number;
  /** Shift: the egg shifted to (the last one, for shifts merged by `mergeSimultaneousShifts`). */
  egg?: string;
  /** Shifts at the same minute shown as one row (`mergeSimultaneousShifts`): every egg shifted to, in order. */
  eggs?: string[];
  /** Prestige: the TE it prestiges at. Goal: the goal's TE. */
  te?: number;
  /** Prestige into the plan's FIRST ascension: a fresh first leg starts with it, at the plan start, at the TE the save had
   *  (`asc` 0: it ends no ascension). Shown "Not done yet" until the save has made it. */
  starts?: true;
  /** Prestige: it waits for the player's hours ('hours') or past a no-prestige day ('days'), and happens at
   *  `prestigeAt` rather than when the stop is reached (`at`): lib/instantSteps.ts, `markPrestigeWaits`. */
  wait?: 'hours' | 'days';
  prestigeAt?: number;
  /** Time off cuts the ascension (lib/followSim.ts): 'leave' to the home farm when it starts (a prestige at `te`),
   *  'back' when it ends (a prestige that builds toward `te` again). */
  timeOff?: 'leave' | 'back';
  /** lib/instantSteps.ts: the estimate runs this ascension into a time off (it really ends when the time off starts),
   *  its prestige falls in one, or on a no-prestige day. */
  cutByTimeOff?: { from: number; to: number };
  prestigeInTimeOff?: { from: number; to: number };
  onNoPrestigeDay?: boolean;
  /** Goal (By a date): hours to spare. */
  spareHours?: number | null;
  /** From the ascension you are in simulated on the save (lib/followSim.ts): to the minute even when the rest of the
   *  plan is the instant answer's, rounded to the hour (27 Oct 2026, Jordan). */
  exact?: boolean;
  past: boolean;
  /** Its time has passed but the save doesn't show it done yet (still on the egg before the shift, short of the
   *  prestige's TE): not `past`, shown as "Not done yet", and Next step leads with it. */
  notDone?: boolean;
  /** The save shows it done (itself, or a later event of the plan): a past event with no `done` is the clock's word only. */
  done?: true;
  /** The first event still to do (a not-done-yet one, else the first ahead). */
  next: boolean;
}

/** What the save shows done: the egg its farm is on (null: not known) and its whole TE. */
export interface SaveDone {
  egg: string | null;
  /** The save's TE counting the pending Truth Eggs (what the planner counts once it sets the save up). */
  te: number;
  /** The CLAIMED TE: pending TE joins it only when the account ascends, so it is what a prestige shows (lib/playerTe.ts);
   *  absent for a save with no virtue data, then `te` stands in. */
  claimed?: number;
}

/**
 * The prestige a fresh first leg starts with: when (the leg's start) and the TE it prestiges at (the TE of the save the plan was
 * priced from, its per-egg TE, else the table leg's or the meta's start TE); null when the first leg is not a fresh start or has no start.
 */
function freshStart(plan: NowPlan): { at: number; te: number | null } | null {
  const first = plan.legs?.[0];
  const t = plan.legs ? undefined : plan.tableLegs?.[0];
  if (!first && !t) return null;
  if (firstStepKind(first ? first.key : t?.label) !== 'fresh') return null;
  const at = first ? (first.startTime ?? first.endTime - first.durationSeconds) : t?.start;
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  const byEgg = plan.meta?.teByEgg && plan.meta.teByEgg.length === 5 ? plan.meta.teByEgg : null;
  const from = byEgg ? byEgg.reduce((a, b) => a + b, 0) : (t?.from ?? plan.meta?.startTE);
  return { at, te: typeof from === 'number' && Number.isFinite(from) ? Math.floor(from) : null };
}

/** Whether the save made the prestige a fresh first leg starts with: its claimed TE (pending joins it only when the account ascends) has
 *  the start's TE. Not the save's time against the plan start: a route re-priced from a newer save starts "now", after that save was
 *  taken (3 Dec 2026, the 2:24 PM save, claimed 162 = the start TE, read "not done yet" for good); and a second prestige (to re-equip)
 *  leaves the claimed TE as it was. A save with no pending TE can't be told from one that prestiged; it reads made. null: the TE isn't known. */
function startMade(open: { at: number; te: number | null }, save: SaveDone): boolean | null {
  if (open.te === null) return null;
  return (save.claimed ?? save.te) >= open.te;
}

/**
 * The plan's first leg is a fresh start (Prestige now) and the save has NOT made that prestige (its claimed TE is short of the start's; 2 Dec 2026, QA on Willsalt's save: the
 * ascension "you are in" simulated on the save was a continue, so Next step flipped from "Not done yet: prestige at 162 TE" to the
 * old farm's shifts with a "starting fresh is sooner" card). Right now simulates the first ascension as a fresh start then. The same
 * rule as `planEvents`' start row; false for a continued first leg, for a TE not known, and once a save shows the prestige made.
 */
export function freshStartUnmade(plan: NowPlan, save: SaveDone | null): boolean {
  const open = freshStart(plan);
  return !!open && !!save && startMade(open, save) === false;
}

/**
 * Every shift (from the exact legs), every prestige (each leg's end; the table's legs when the exact ones weren't
 * kept) and the goal: Fastest's last stop ("reach 490"), By a date's last prestige then the date itself. In time
 * order, `next` on the first one still to do.
 *
 * Done is the save's state, not the clock alone (My Runs review, 22 Oct 2026, bug 2: the shift due 1.5 h after the
 * save showed "passed" while the save was still on the egg before it). Of the events whose time has passed, a shift
 * is shown done when the save is on its egg, a prestige when the save has its TE; every event before the last one
 * shown done is done too (the save is past it); a shift of an ascension counts only once the save has the TE of the prestige into it.
 * One after that whose effect the save doesn't show is `notDone`. The
 * goal, and a shift when the save's egg isn't known, go by the clock. Without `save`: the clock only.
 */
export function planEvents(plan: NowPlan, nowSeconds: number, save: SaveDone | null = null): PlanEvent[] {
  const out: Omit<PlanEvent, 'past' | 'next'>[] = [];
  const n = plan.chain.length;
  // A FRESH first leg (Prestige now) starts with its prestige (2 Dec 2026, Willsalt at 162 TE: 141 claimed + 21 pending; the list
  // had every shift of the new ascension and no prestige, so Next step said "Not done yet: shift to Kindness"). Prestige events
  // were only at each leg's END.
  const open = freshStart(plan);
  if (open) out.push({ kind: 'prestige', at: open.at, asc: 0, ...(open.te !== null ? { te: open.te } : {}), starts: true });
  if (plan.legs) {
    plan.legs.slice(0, n).forEach((leg, i) => {
      for (const sh of leg.shifts ?? []) if (Number.isFinite(sh.at)) out.push({ kind: 'shift', at: sh.at, asc: i + 1, egg: sh.egg });
      const te = typeof leg.endTE === 'number' ? leg.endTE : plan.chain[i];
      if (!Number.isFinite(leg.endTime)) return;
      if (i === n - 1 && plan.goal === 'fastest') out.push({ kind: 'goal', at: leg.endTime, asc: i + 1, te });
      else out.push({ kind: 'prestige', at: leg.endTime, asc: i + 1, te });
    });
  } else if (plan.tableLegs) {
    plan.tableLegs.slice(0, n).forEach((leg, i) => {
      const x = leg.simulated ? { exact: true } : {};
      // The table's shifts when the estimate carried them (each after the build-up, to the hour).
      for (const sh of leg.shifts ?? []) if (Number.isFinite(sh.at)) out.push({ kind: 'shift', at: sh.at, asc: i + 1, egg: sh.egg, ...x });
      // The ascension you are in cut by time off (lib/followSim.ts): to the home farm when it starts (a prestige, at the
      // TE it has then), and back to build it again when it ends.
      if (leg.timeOff) {
        out.push({ kind: 'prestige', at: leg.timeOff.from, asc: i + 1, te: leg.timeOff.te, timeOff: 'leave', ...x });
        out.push({ kind: 'prestige', at: leg.timeOff.to, asc: i + 1, te: leg.to, timeOff: 'back', ...x });
      }
      if (!Number.isFinite(leg.end)) return;
      const te = leg.endTE ?? leg.to;
      if (i === n - 1 && plan.goal === 'fastest') out.push({ kind: 'goal', at: leg.end, asc: i + 1, te, ...x });
      else out.push({ kind: 'prestige', at: leg.end, asc: i + 1, te, ...x });
    });
  }
  if (plan.goal === 'date' && plan.deadline)
    out.push({ kind: 'goal', at: plan.deadline, asc: n, te: plan.endTE, spareHours: plan.spareHours });
  // The start prestige is first at its own instant: a shift due the same moment is after it (4 Dec 2026, a Kindness shift due at the start sorted
  // before it and was marked done with it).
  out.sort((a, b) => a.at - b.at || Number(!!b.starts) - Number(!!a.starts) || order(a.kind) - order(b.kind));
  // true: the save shows it done; false: it doesn't; null: the save can't say (the clock decides).
  // The TE each ascension's prestige is at (a time off's leave and back rows aren't the ascension's end).
  const prestigeTE = new Map<number, number>();
  for (const e of out) if (e.kind === 'prestige' && !e.timeOff && typeof e.te === 'number') prestigeTE.set(e.asc, e.te);
  const shows = (e: (typeof out)[number]): boolean | null => {
    if (!save) return null;
    // Reaching a prestige's TE is not making it (29 Nov 2026, Willsalt: 141 claimed + 19 pending = 160, not ascended).
    const made = save.claimed ?? save.te;
    if (e.kind === 'shift') {
      // A shift of ascension N shows nothing before the save has made the prestige into it: its egg can be the one the save was
      // on in the ascension before (29 Nov 2026, Willsalt: the plan prestiged at its start, 160 TE, and A2 went to Resilience at
      // 6:56 PM; the save, at 159 TE, was on Resilience already, so that shift marked the prestige done "because a later event is").
      const into = prestigeTE.get(e.asc - 1);
      if (into !== undefined && made < into) return false;
      return save.egg ? save.egg === e.egg : null;
    }
    if (e.kind === 'prestige') {
      if (typeof e.te !== 'number') return null;
      // The prestige the plan starts with: made when the save's claimed TE has it (not by the save's time: see `startMade`).
      if (e.starts) return startMade({ at: e.at, te: e.te }, save);
      return made >= e.te;
    }
    return null;
  };
  let lastShown = -1;
  out.forEach((e, i) => {
    if (e.at <= nowSeconds && shows(e) === true) lastShown = i;
  });
  let nextSet = false;
  return out.map((e, i) => {
    const notDone = e.at <= nowSeconds && i > lastShown && shows(e) === false;
    const past = e.at <= nowSeconds && !notDone;
    const next = !past && !nextSet;
    if (next) nextSet = true;
    const done = !!save && past && i <= lastShown;
    return { ...e, past, ...(notDone ? { notDone } : {}), ...(done ? { done: true as const } : {}), next };
  });
}
const order = (k: PlanEvent['kind']) => (k === 'shift' ? 0 : k === 'prestige' ? 1 : 2);

/** The minute an instant falls in, in `zone` ("2026-10-17 04:16"): two shifts with the same are "at once". */
function minuteKey(at: number, zone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(at * 1000));
  } catch {
    return String(Math.floor(at / 60));
  }
}

/**
 * Shifts at the same minute (in the planner's zone) as ONE row: the plan really does that (Joo's H1 step shifts to
 * Humility to swap to the production set, then K3 shifts straight on to Kindness; both are charged), and two rows
 * with the same time read as a mistake (Jordan, 16 Oct: "Shift to Humility Sat Oct 17 at 4:16 am" twice over).
 * Only shifts next to each other merge; a prestige or the goal never does. The merged row keeps the first
 * shift's time, `eggs` lists every egg in order and `egg` is the last; it is `next` when any of them was. Counting
 * shifts (the planned-shift total and its cost) reads the legs, never these rows, so both still count.
 */
export function mergeSimultaneousShifts(events: readonly PlanEvent[], zone: string): PlanEvent[] {
  const out: PlanEvent[] = [];
  let lastKey = '';
  for (const e of events) {
    const prev = out[out.length - 1];
    const key = e.kind === 'shift' ? minuteKey(e.at, zone) : '';
    if (prev && prev.kind === 'shift' && e.kind === 'shift' && key === lastKey) {
      const eggs = [...(prev.eggs ?? [prev.egg ?? '']), e.egg ?? ''];
      const notDone = !!(prev.notDone || e.notDone);
      out[out.length - 1] = {
        ...prev,
        eggs,
        egg: e.egg,
        next: prev.next || e.next,
        past: prev.past && e.past,
        ...(notDone ? { notDone } : {}),
      };
      continue;
    }
    out.push(e);
    lastKey = key;
  }
  return out;
}

/** Joo's H1 step: a shift to Humility for the production set, then straight on to Kindness (K3). */
const isH1Pair = (eggs: readonly string[]) => eggs.length === 2 && eggs[0] === 'humility' && eggs[1] === 'kindness';

/**
 * A shift row's words: "Shift to Humility"; merged, "Shift to Humility (to swap artifacts), then straight
 * to Kindness" (the known H1/K3 pair), else "Shift to Integrity, then straight to Resilience" (and on, for three).
 * The events table, Next step and the calendar all use it.
 */
export function shiftTitle(e: Pick<PlanEvent, 'egg' | 'eggs'>, eggName: (egg: string) => string): string {
  const eggs = e.eggs && e.eggs.length > 1 ? e.eggs : [e.egg ?? ''];
  const [first, ...rest] = eggs;
  const head = `Shift to ${eggName(first)}${isH1Pair(eggs) ? " (to swap artifacts)" : ''}`;
  return [head, ...rest.map(x => `straight to ${eggName(x)}`)].join(', then ');
}

/**
 * The table's shifts of `route` (the same route priced again with its shifts, search/legShifts.ts) put on the plan's
 * table legs, each only where that leg is the same one (same stop, start and end within ten minutes). The plan as it
 * was when none fits, it has exact legs, or its legs already list shifts.
 */
export function withTableShifts(
  plan: NowPlan,
  route:
    | { legs: readonly { to: number; start: number; end: number; shifts?: { at: number; egg: string }[]; peakELR?: number }[] }
    | null
    | undefined
): NowPlan {
  if (!plan.tableLegs || plan.legs || !route?.legs?.length) return plan;
  let any = false;
  const tableLegs = plan.tableLegs.map((l, i) => {
    const r = route.legs[i];
    if (!r || r.to !== l.to || !(Math.abs(r.start - l.start) <= 600) || !(Math.abs(r.end - l.end) <= 600)) return l;
    // Its shifts, and the rate its build produces at (the Full timeline's build-up line), where the leg has none yet.
    const shifts = !l.shifts?.length && r.shifts?.length ? r.shifts.map(sh => ({ at: sh.at, egg: sh.egg })) : null;
    const rate = l.peakELR === undefined && (r.peakELR ?? 0) > 0 ? r.peakELR : undefined;
    if (!shifts && rate === undefined) return l;
    any = true;
    return { ...l, ...(shifts ? { shifts } : {}), ...(rate !== undefined ? { peakELR: rate } : {}) };
  });
  return any ? { ...plan, tableLegs } : plan;
}

/** The plan's ascensions as lib/instantSteps.ts reads them: the exact legs, else the table's. */
export function stepLegsOf(plan: NowPlan): StepLeg[] {
  const n = plan.chain.length;
  if (plan.legs)
    return plan.legs.slice(0, n).flatMap((l, i) => {
      const start = l.startTime ?? l.endTime - l.durationSeconds;
      const prev = plan.legs![i - 1];
      return Number.isFinite(start) && Number.isFinite(l.endTime)
        ? [{ from: prev ? prev.endTE : 0, to: plan.chain[i], endTE: l.endTE, start, end: l.endTime, ...(l.key ? { label: l.key } : {}) }]
        : [];
    });
  return (plan.tableLegs ?? []).slice(0, n).map(l => ({
    from: l.from ?? 0,
    to: l.to,
    endTE: l.endTE ?? l.to,
    start: l.start,
    end: l.end,
    ...(l.label ? { label: l.label } : {}),
    ...(l.heldOpening ? { heldOpening: l.heldOpening } : {}),
    ...(l.wanted !== undefined ? { wanted: l.wanted } : {}),
    ...(l.prestigeHeld ? { prestigeHeld: l.prestigeHeld } : {}),
    ...(l.timeOff ? { timeOffKnown: true } : {}),
  }));
}

/** Each prestige that waits (lib/instantSteps.ts: the line of the ascension it starts) marked with why and when it
 *  happens. The prestige ending ascension `asc` starts ascension `asc + 1`. */
export function markPrestigeWaits(events: readonly PlanEvent[], lines: readonly StepLine[]): PlanEvent[] {
  return events.map(e => {
    if (e.kind !== 'prestige' || e.timeOff) return e;
    const l = lines.find(x => x.asc === e.asc + 1);
    // The ascension it ends ran into a time off the estimate doesn't know, or the prestige lands in one or on a
    // no-prestige day (lib/instantSteps.ts): said on the row, in amber.
    const own = lines.find(x => x.asc === e.asc);
    const flags = {
      ...(own?.cutByTimeOff ? { cutByTimeOff: own.cutByTimeOff } : {}),
      ...(l?.prestigeInTimeOff ? { prestigeInTimeOff: l.prestigeInTimeOff } : {}),
      ...(l?.onNoPrestigeDay ? { onNoPrestigeDay: true } : {}),
    };
    if (l?.wait) return { ...e, wait: l.wait, prestigeAt: l.prestigeAt, ...flags };
    // No hours or day wait, but the next ascension starts later than the stop (the instant answer ascends on the hour): that start is the
    // prestige's time, as Next shifts says it (QA, 15 Nov 2026: "around 10:00 PM" over "11:00 PM" one line below).
    if (l && Number.isFinite(l.prestigeAt) && l.prestigeAt > e.at + 60) return { ...e, prestigeAt: l.prestigeAt, ...flags };
    return { ...e, ...flags };
  });
}

/** The plan's ascension the clock is in (1-based), 0 before the plan starts, the last one after it ends. */
export function ascensionAt(plan: NowPlan, nowSeconds: number, saveSeconds?: number | null): number {
  const ends = plan.legs
    ? plan.legs.slice(0, plan.chain.length).map(l => l.endTime)
    : (plan.tableLegs ?? []).slice(0, plan.chain.length).map(l => l.end);
  if (!ends.length) return 0;
  if (plan.planStart && nowSeconds < plan.planStart) return 0;
  // A FRESH first ascension has not started until the player prestiges into it (17 Nov 2026: 93 TE, no virtue farm, "ascension
  // 1 of 4" beside "Not on virtue yet"): an instant answer's planStart is when it was priced, past almost at once. With the
  // loaded save's time (`saveSeconds`): a save from before the first leg's prestige has not made it yet.
  if (saveSeconds != null && saveSeconds > 0) {
    const first = plan.legs?.[0];
    const t = plan.tableLegs?.[0];
    const fresh = firstStepKind(first ? first.key : t?.label) === 'fresh';
    const start = first ? (first.startTime ?? first.endTime - first.durationSeconds) : t?.start;
    if (fresh && typeof start === 'number' && Number.isFinite(start) && saveSeconds < start) return 0;
  }
  const i = ends.findIndex(e => nowSeconds < e);
  return i < 0 ? ends.length : i + 1;
}

/**
 * The ascension the ACCOUNT is in: `ascensionAt`'s, pulled back to the save's state (29 Nov 2026, Willsalt: a run priced at 5:07 PM
 * from a 9:01 AM save at 159 TE had its first prestige, at 160, before "now", so the header said "ascension 2 of 4" and ticked
 * the 160 stop while Next step said "Not done yet"). A prestige counts as made by the events' own rule (`planEvents`: the save
 * has its TE, or a later event is shown done), and the ascension is one past the leading prestiges made. Never ahead of the
 * clock; without a save, the clock's.
 */
export function ascensionFromSave(plan: NowPlan, nowSeconds: number, saveSeconds: number | null | undefined, save: SaveDone | null): number {
  let clock = ascensionAt(plan, nowSeconds, saveSeconds);
  // A fresh first ascension "has not started" for a save from before its start (`ascensionAt`), but a route re-priced from a newer save
  // starts after that save was taken: a save whose claimed TE has the start's prestige is in the ascension (3 Dec 2026).
  if (clock === 0 && save && saveSeconds != null && saveSeconds > 0) {
    const open = freshStart(plan);
    if (open && startMade(open, save) === true) clock = ascensionAt(plan, nowSeconds);
  }
  if (!save || clock <= 1) return clock;
  const made = new Set(planEvents(plan, nowSeconds, save).filter(e => e.kind === 'prestige' && !e.timeOff && !e.starts && e.past).map(e => e.asc));
  let n = 1;
  while (made.has(n)) n++;
  return Math.min(clock, n);
}

/**
 * The events the card's table shows: the last one passed (greyed), then what is ahead up to and including the
 * next prestige (or the goal), at most `max` ahead, then EVERY later ascension's prestige (26 Oct 2026, Jordan: the
 * table showed only the next prestige and the goal, two rows; their shifts are in the Full timeline), then the goal
 * row when it is not among them.
 */
export function tableEvents(events: readonly PlanEvent[], max = 6): PlanEvent[] {
  const past = events.filter(e => e.past && e.kind !== 'goal');
  const ahead = events.filter(e => !e.past);
  const shown: PlanEvent[] = past.length ? [past[past.length - 1]] : [];
  for (const e of ahead) {
    if (e.kind === 'goal') break;
    shown.push(e);
    if (e.kind === 'prestige' || shown.length - (past.length ? 1 : 0) >= max) break;
  }
  const last = shown[shown.length - 1];
  for (const e of ahead) if (e.kind === 'prestige' && !shown.includes(e) && (!last || e.at >= last.at)) shown.push(e);
  const goal = events.find(e => e.kind === 'goal');
  if (goal && !shown.includes(goal)) shown.push(goal);
  return shown;
}

/** The plan's prestiges (each ascension's end, as `planEvents` has them: Fastest's last stop is the goal, not a
 *  prestige), with the TE each prestiges at; from the exact legs, else the table's. Past ones included. */
export function planPrestiges(plan: NowPlan): { at: number; te: number }[] {
  return planEvents(plan, 0)
    .filter(e => e.kind === 'prestige' && !e.starts && Number.isFinite(e.at))
    .map(e => ({ at: e.at, te: e.te ?? 0 }));
}

/** How many shifts the plan makes after `afterSeconds`: from the exact legs, else the shifts the table's legs list
 *  (search/legShifts.ts: each after the build-up, so the openings' are not counted); null when neither lists any. */
export function shiftsAfter(plan: NowPlan, afterSeconds: number): number | null {
  const legs = plan.legs ?? (plan.tableLegs?.some(l => Array.isArray(l.shifts) && l.shifts.length) ? plan.tableLegs : null);
  if (!legs) return null;
  let n = 0;
  for (const leg of legs.slice(0, plan.chain.length)) for (const sh of leg.shifts ?? []) if (sh.at > afterSeconds) n++;
  return n;
}

/**
 * The "all planned shifts" count (27 Oct 2026, Jordan: it said 24 where Single run said +48): the shifts listed after
 * `afterSeconds` (`shiftsAfter`) plus, on the table's legs, each fresh ascension's build-up shifts the table leaves
 * out (lib/openingShifts.ts `estimatedOpening`: the simulator's standard opening, 6), for each one that starts at or
 * after `afterSeconds` (an ascension already under way when the save was taken has its opening behind it). Exact legs
 * list every shift: nothing added. Null when nothing is listed (as `shiftsAfter`).
 */
export function plannedShiftsAfter(plan: NowPlan, afterSeconds: number): { count: number; listed: number; opening: number } | null {
  const listed = shiftsAfter(plan, afterSeconds);
  if (listed == null) return null;
  let opening = 0;
  if (!plan.legs)
    for (const leg of (plan.tableLegs ?? []).slice(0, plan.chain.length))
      if (Number.isFinite(leg.start) && leg.start >= afterSeconds) opening += estimatedOpening(leg);
  return { count: listed + opening, listed, opening };
}

// ----------------------------------------------------------------------------------- on track

// The plan's TE line and the pace live in lib/planPace.ts (R6, 21 Oct 2026), shared with My Runs' saved runs and
// answers so Right now's chip and their badges can never disagree; re-exported here for this module's callers.
export { SAVE_EGG_ORDER, planTEAt } from './planPace';

/** Right now's chip state: planPace's (one wording everywhere). */
export type TrackState = PaceState;

/**
 * Is the loaded save ahead of or behind the plan? A thin wrapper over lib/planPace.ts: the plan's line from its
 * exact legs (shift by shift with `meta.teByEgg`, else leg by leg), or from the instant answer's table legs (leg by
 * leg, "(estimate)"); the plan's own save is `meta.backupTime`. `progress`: the save's whole TE (planPace
 * `progressOf`); without it the TE per egg summed. `egg`: the egg the save's farm is on (another egg than the plan's
 * then: "Can't compare right now").
 */
export function onTrack(
  plan: NowPlan,
  save: { seconds: number; teByEgg: readonly number[]; progress?: number; onVirtue?: boolean; egg?: string | null }
): TrackState {
  const legs = plan.legs ? plan.legs.slice(0, plan.chain.length) : null;
  const tableLegs =
    !legs && plan.tableLegs
      ? plan.tableLegs.slice(0, plan.chain.length).map(l => ({ start: l.start, end: l.end, endTE: l.endTE ?? l.to }))
      : null;
  const byEgg = plan.meta?.teByEgg && plan.meta.teByEgg.length === 5 ? plan.meta.teByEgg : null;
  // A followed route's estimate keeps no snapshot (no `meta.teByEgg`): its first table leg says the TE it starts from,
  // so it is compared leg by leg rather than "Can't tell: saved without each egg's TE" (30 Oct 2026, Jordan's My Runs
  // showed that next to his own per-egg TE, which is the loaded save's, not the plan's start).
  // A Leaderboard run sent from another browser (simulated legs, no per-egg TE) says its start TE in its meta.
  const from = tableLegs ? plan.tableLegs?.[0]?.from : plan.meta?.startTE;
  const line = paceLine({
    legs,
    tableLegs,
    ...(!byEgg && typeof from === 'number' && Number.isFinite(from) ? { startTE: from } : {}),
    planStart: plan.planStart,
    startTEByEgg: byEgg,
    planSave: plan.meta?.backupTime ?? null,
    estimate: !plan.exact,
  });
  return planPace(line, {
    seconds: save.seconds,
    progress: save.progress ?? save.teByEgg.reduce((a, b) => a + b, 0),
    onVirtue: save.onVirtue ?? true,
    egg: save.egg ?? null,
  });
}

/** The chip's words (planPace `paceWords`): "3 hours behind, as of 3:42 pm". */
export function trackWords(s: TrackState, nowSeconds: number, zone: string): { tone: PaceTone; text: string } {
  const w = paceWords(s, nowSeconds, zone);
  return { tone: w.tone, text: w.text };
}
