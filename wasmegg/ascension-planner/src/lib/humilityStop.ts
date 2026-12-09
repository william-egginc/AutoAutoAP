// The Humility stop of the ascension the player is in, from its simulated shifts (lib/followSim.ts, as lib/nextAction.ts
// reads them): the stop they are on, or the next one to come. My runs' rockets row (components/myruns/RunsRockets.vue)
// opens the optimizer there. v1 reads only that ascension: a later one's tank and farm are not known.

import type { LegSummary } from '@/search/types';

import type { ActionLeg } from './nextAction';

export interface HumilityStop {
  /** Unix seconds the plan shifts onto Humility. */
  arrival: number;
  /** When it shifts off, or the end of the ascension when it does not. */
  end: number;
  lengthSeconds: number;
  /** The player is on it now (`now` is past the arrival, before the end). */
  current: boolean;
  /** From the table, not the simulation of the save: dates are estimates. */
  approximate: boolean;
  /** The save is on Humility and the route has the player on another egg: this is the stop they are on, from the save
   *  to the next Humility TE at the save's rate (`lengthSeconds` 0 without a rate). Dates are estimates. */
  offRoute?: boolean;
}

/** The loaded save, for a stop the route does not have: when it was taken and the seconds after it to the next TE of the egg being laid. */
export interface SaveHumility {
  at: number;
  nextTeSeconds: number | null;
}

/**
 * The first Humility stop that has not finished at `now`, or null: no simulated shifts, or none left. When the save is on
 * Humility and the route does not have the player there now (Jordan, 9 Dec 2026: stopping off-route to send ships), the stop
 * they are on instead, from the save to its next TE: arrival is the save's time, the end is that plus the time to the next TE.
 */
export function humilityStopOf(leg: ActionLeg | null | undefined, now: number, saveEgg?: string | null, save?: SaveHumility | null): HumilityStop | null {
  const route = routeStopOf(leg, now, saveEgg);
  if (saveEgg !== 'humility' || !save || route?.current) return route;
  const length = save.nextTeSeconds != null && save.nextTeSeconds > 0 ? save.nextTeSeconds : 0;
  const arrival = Math.min(save.at, now);
  // A next TE the save's own rate put in the past: no longer a stop to plan, so the route's.
  if (length > 0 && arrival + length <= now) return route;
  return { arrival, end: arrival + length, lengthSeconds: length, current: true, approximate: true, offRoute: true };
}

function routeStopOf(leg: ActionLeg | null | undefined, now: number, saveEgg?: string | null): HumilityStop | null {
  if (!leg?.shifts?.length) return null;
  const approximate = !leg.simulated;
  const shifts = [...leg.shifts].sort((a, b) => a.at - b.at);
  for (let i = 0; i < shifts.length; i++) {
    if (shifts[i].egg !== 'humility') continue;
    const end = shifts[i + 1]?.at ?? leg.end;
    if (end <= now || end <= shifts[i].at) continue;
    return { arrival: shifts[i].at, end, lengthSeconds: end - shifts[i].at, current: now >= shifts[i].at, approximate };
  }
  // The ascension began on Humility, so no shift goes to it: the save's egg says it is where the player is.
  if (saveEgg === 'humility' && now >= leg.start && now < leg.end && !shifts.some(sh => sh.at <= now && sh.egg !== 'humility')) {
    const end = shifts.find(sh => sh.at > now)?.at ?? leg.end;
    return { arrival: leg.start, end, lengthSeconds: end - leg.start, current: true, approximate };
  }
  return null;
}

/** A stop's length as the optimizer's "Time on Humility" field reads it: days then hours ("18d 9h"), floored to the hour, at least 1h; '' for none. */
export function stopDurationText(seconds: number): string {
  if (!(seconds > 0)) return '';
  const hours = Math.max(1, Math.floor(seconds / 3600));
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  if (days === 0) return `${rest}h`;
  return rest === 0 ? `${days}d` : `${days}d ${rest}h`;
}

/**
 * A followed Fast or Exact run keeps the exact check's legs (lib/nowPlan.ts `NowPlan.legs`), not the table's: their first as
 * an ascension for `humilityStopOf`. Priced on an earlier save, so its times are estimates (the row says "about").
 */
export function actionLegOfSummary(leg: LegSummary, to: number): ActionLeg {
  return {
    to,
    endTE: leg.endTE,
    start: leg.startTime ?? leg.endTime - leg.durationSeconds,
    end: leg.endTime,
    ...(leg.shifts ? { shifts: leg.shifts.map(sh => ({ at: sh.at, egg: sh.egg })) } : {}),
  };
}
