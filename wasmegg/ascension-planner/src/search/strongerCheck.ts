/**
 * @module strongerCheck
 * @description What is left of "Try: stronger check" (a prototype on the instant answer, 11 Oct 2026; its panel,
 * StrongerCheck.vue, went on 23 Oct 2026 and Light's send on 22 Nov 2026, code review dead-ui-1): the shared
 * constants (`SAME_DEADLINE_SECONDS` and `TOP_TE`, read by lib/follow.ts, lib/followPrice.ts and
 * BetterRoutePrompt.vue) and the ranking rule (`beats`: soonest; by a date the highest TE that makes the date, then
 * more to spare).
 *
 * Pure.
 */
import type { LegSummary } from './types';

/** What the routes are for: the fastest route to a TE, or the highest TE by a date (unix second). */
export type Goal = { kind: 'fastest'; target: number } | { kind: 'date'; deadline: number };

/** Two dates this close are the same goal (a date picked again lands on a slightly different minute). */
export const SAME_DEADLINE_SECONDS = 12 * 3600;
/** The highest TE there is. */
export const TOP_TE = 490;
/** A route has to be this much sooner to count as better (the simulator's own rounding is far smaller). */
export const BETTER_BY_SECONDS = 60;

export const key = (chain: readonly number[]): string => chain.join(',');

/** A route priced by the full simulator on the player's account. */
export interface Priced {
  chain: number[];
  /** Seconds from the plan start, and the unix second it ends. */
  seconds: number;
  end: number;
  /** TE at the end (above the last stop when a sale wait overshoots). */
  endTE: number;
  /** Its simulated legs, when kept. */
  legs?: LegSummary[];
}

// ------------------------------------------------------------------------------- ranking

export const makesDate = (p: Priced, deadline: number): boolean => p.end <= deadline;

/** `a` beats `b`: sooner (fastest), or by a date a higher TE that makes it, then more to spare. */
export function beats(goal: Goal, a: Priced | null | undefined, b: Priced | null | undefined): boolean {
  if (!a) return false;
  if (goal.kind === 'fastest') return !b || a.end < b.end - BETTER_BY_SECONDS;
  if (!makesDate(a, goal.deadline)) return false;
  if (!b || !makesDate(b, goal.deadline)) return true;
  return a.endTE > b.endTE || (a.endTE === b.endTE && a.end < b.end - BETTER_BY_SECONDS);
}

/** The best of a list by `beats`, or null. */
export function bestOf(goal: Goal, list: readonly (Priced | null | undefined)[]): Priced | null {
  let best: Priced | null = null;
  for (const p of list)
    if (p && (goal.kind === 'fastest' || makesDate(p, goal.deadline)) && beats(goal, p, best)) best = p;
  return best;
}
