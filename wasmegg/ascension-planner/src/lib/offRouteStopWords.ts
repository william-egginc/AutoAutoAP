// The line on My runs' rockets row when the save is on Humility and the route has the player on another egg (Jordan, 9 Dec
// 2026: he stops on Humility off-route to send ships). Words' wording, in place of the stop's dates line. Kept out of
// humilityStop.ts so swapping the wording is one edit here, and so it stays out of the result-code hash.

import { stopDurationText } from './humilityStop';

/** Jordan OK'd the wording (9 Dec 2026, about 1:57 PM). */
export const OFF_ROUTE_STOP_DRAFT = false;

const LEAD = "You're on Humility now, but your route has you on another egg. This plans from now until your next Humility TE";

/** `lengthSeconds` is the time to the next Humility TE at the save's rate; 0, negative or not a number: no clause. */
export function offRouteStopLine(lengthSeconds: number): string {
  const text = Number.isFinite(lengthSeconds) ? stopDurationText(lengthSeconds) : '';
  return text ? `${LEAD}, about ${text} at your save's rate (an estimate).` : `${LEAD}.`;
}

/** True until the orchestrator relays Jordan's OK on the pass-through wording (Words' draft, 9 Dec 2026). */
export const PASS_THROUGH_STOP_DRAFT = true;

/** `when` is the visit's day and time in the browser's format ("Fri, Dec 11 at 10:00 AM"); the length as above. */
export function passThroughStopLine(when: string, lengthSeconds: number): string {
  const text = Number.isFinite(lengthSeconds) ? stopDurationText(lengthSeconds) : '';
  const lead = `Your route reaches Humility on ${when}, then moves straight on. This plans a longer stay, from then until your next Humility TE`;
  return text ? `${lead}, about ${text} at your save's rate (an estimate).` : `${lead}.`;
}

/** Whether the pass-through case is on: the send-ships tick, and only once Jordan has OK'd its line (no draft wording ships). */
export function passThroughOn(sendShipsTick: boolean): boolean {
  return sendShipsTick && !PASS_THROUGH_STOP_DRAFT;
}
