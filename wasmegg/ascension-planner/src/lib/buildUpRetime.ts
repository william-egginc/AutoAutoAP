/**
 * RE-TIMING THE KEPT PLAN ON A NEWER SAVE (Jordan, 4 Dec 2026, 8:20 PM; decision 2 of notes/reprice-current-leg-2026-12-04.md
 * with the threshold "always"). The tracker's plan is anchored on the first save of the ascension (so the player's ticks
 * stay put); its times were worked out then. A save that is short of cash (a lapsed doubler, normal drift) leaves every
 * later line too early, and a hard refresh could not help. Wonky, planning the same save again, gave later times.
 *
 * What changes: the TIMES of the plan's unbought player actions, taken from the plan the simulator makes for the newest save
 * (`fresh`, which useCurrentSim already works out while the tracker is open: no new simulation), matched buy by buy. What
 * stays: the buys and their order (the kept plan's), every wait and event (the game's own times: a sale's end, Monday's
 * 2x), anything the fresh plan does not hold (bought already, or dropped: the Re-plan button is for going off plan), the
 * plan's start, silos and end, and the anchor.
 *
 * Idempotent for one fresh plan. Pure: no Vue, no stores, no clock.
 */
import type { BuildUpAction, BuildUpPlan } from '@/search/buildUpActions';
import type { Overrides, PlanItem } from './buildUpBought';
import type { TrackerLine } from './buildUpTracker';
import { buildPart } from './buildUpTracker';

/** What a player does (waits and events are the game's, never moved). */
const PLAYER = new Set(['research', 'vehicle', 'trainCar', 'hab', 'silo', 'shift', 'prestige', 'artifactSet']);

/** One action's identity: what it buys or does, the same in two plans of the same ascension. */
function idOf(a: BuildUpAction): string {
  switch (a.kind) {
    case 'research':
      return `r|${a.id ?? a.label}|${a.level}`;
    case 'vehicle':
      return `v|${a.slot}|${a.itemId}|${a.level ?? ''}`;
    case 'trainCar':
      return `c|${a.slot}|${a.fromLevel}|${a.level}`;
    case 'hab':
      return `h|${a.slot}|${a.itemId}`;
    case 'silo':
      return `s|${a.fromLevel}|${a.count}`;
    default:
      return `${a.kind}|${a.id ?? ''}|${a.detail ?? ''}|${a.label}`;
  }
}

/** Identities with a count of the repeats before, in order: the same shift twice is two actions. */
function withOccurrence(actions: readonly BuildUpAction[]): string[] {
  const seen = new Map<string, number>();
  return actions.map(a => {
    const id = idOf(a);
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return `${id}#${n}`;
  });
}

export interface RetimeResult {
  actions: BuildUpAction[];
  /** Player actions the fresh plan also holds. */
  matched: number;
  /** Of those, how many got another time. */
  moved: number;
}

/**
 * The kept actions with the fresh plan's times for those it holds, in time order: the unbought keep THEIR order (no one of
 * them ends up earlier than the one before it: the fresh plan may have picked another order from the new state; ours is
 * kept), what the save already holds stays where it was.
 */
export function retimeActions(kept: readonly BuildUpAction[], fresh: readonly BuildUpAction[]): RetimeResult {
  const freshActions = buildPart(fresh);
  const times = new Map<string, number>();
  const freshIds = withOccurrence(freshActions.filter(a => PLAYER.has(a.kind)));
  freshActions.filter(a => PLAYER.has(a.kind)).forEach((a, i) => times.set(freshIds[i], a.t));
  const keptPlayer = kept.filter(a => PLAYER.has(a.kind));
  const ids = new Map<BuildUpAction, string>();
  withOccurrence(keptPlayer).forEach((id, i) => ids.set(keptPlayer[i], id));

  let floor = -Infinity;
  let seenMatch = false;
  let matched = 0;
  let moved = 0;
  const actions = kept.map(a => {
    const id = ids.get(a);
    const t = id === undefined ? undefined : times.get(id);
    if (id === undefined) return a;
    if (t === undefined) {
      // A player action the fresh plan does not hold. AFTER the first one it does it is still to do (what the save already holds comes
      // before the unbought buys in the plan): it keeps its place behind the buys that moved later, never ahead of them (Jordan, 11 Dec
      // 2026: the shift chain planned after the sale buys showed above them). Before the first match it is the save's: early time, early
      // place. Either way the kept order is the order: no later action of the plan gets a time before it.
      const at = seenMatch ? Math.max(a.t, floor) : a.t;
      floor = Math.max(floor, at);
      if (at === a.t) return a;
      moved++;
      return { ...a, t: at };
    }
    matched++;
    seenMatch = true;
    const at = Math.max(t, floor);
    floor = at;
    if (at === a.t) return a;
    moved++;
    return { ...a, t: at };
  });
  // Plans are in time order, and the tracker reads them in order: what the save already holds (unmatched) keeps its early
  // time AND its early place, ahead of the buys that moved later. Stable, so the kept order of the unbought holds (the floor
  // above already made their times non-decreasing) and equal times stay in the engine's order.
  const ordered = actions.map((a, i) => ({ a, i })).sort((x, y) => x.a.t - y.a.t || x.i - y.i).map(o => o.a);
  return { actions: moved ? ordered : actions, matched, moved };
}

/**
 * The kept plan timed from the newer save's plan, stamped with that save (`retimedFrom`: its backup time, so a save is used
 * once and the plan is not asked for again for it) even when nothing moved, and with the request key it was timed under
 * (`retimedKey`: the save under another setup is timed again). `moved` says how many did.
 */
export function retimePlan(kept: BuildUpPlan, fresh: BuildUpPlan, key?: string): { plan: BuildUpPlan; matched: number; moved: number } {
  const r = retimeActions(kept.actions, fresh.actions);
  const from = fresh.from?.backupTime;
  return {
    plan: { ...kept, actions: r.actions, ...(from !== undefined ? { retimedFrom: from } : {}), ...(key ? { retimedKey: key } : {}) },
    matched: r.matched,
    moved: r.moved,
  };
}

const itemId = (i: PlanItem): string => JSON.stringify(i);

/**
 * The player's ticks after a re-time: a line's key holds its check-in's time, so a line that moved has another key. Each
 * override goes to the new line that holds the old line's first buy; a line whose buy is gone from the plan loses it.
 */
export function carryTicksByItem(
  o: Overrides,
  oldLines: readonly TrackerLine[],
  newLines: readonly TrackerLine[]
): { on: Set<string>; off: Set<string>; dropped: number } {
  const home = new Map<string, string>();
  for (const l of newLines) for (const i of l.items ?? []) if (!home.has(itemId(i))) home.set(itemId(i), l.key);
  const newKeys = new Set(newLines.map(l => l.key));
  const first = new Map(oldLines.map(l => [l.key, l.items?.[0]] as const));
  const go = (k: string): string | undefined => {
    const i = first.get(k);
    return i ? home.get(itemId(i)) : newKeys.has(k) ? k : undefined;
  };
  const on = new Set<string>();
  const off = new Set<string>();
  for (const k of o.on) {
    const n = go(k);
    if (n) on.add(n);
  }
  for (const k of o.off) {
    const n = go(k);
    if (n && !on.has(n)) off.add(n);
  }
  return { on, off, dropped: o.on.size + o.off.size - on.size - off.size };
}
