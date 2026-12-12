/**
 * THE "SEND YOUR SHIPS" WORDS (9 Dec 2026). Words drafted them and Jordan approved them (9 Dec 2026), so HUMILITY_SHIPS_DRAFT is false.
 * Three strings: the tracker line at a Humility stop, and the Setup row's label and note. They say what the line is and that the time
 * on it is an estimate; they never say what to launch. Words-only file: the result-code hash leaves it out (lib/resultCodeHash.ts
 * `isWordingOnly`).
 */
export const HUMILITY_SHIPS_DRAFT = false;

/** The tracker line, at each Humility stop, after the set swap: 'send your ships (3 launches)'. */
export function sendShipsLine(launches: number): string {
  return `send your ships (${launches} ${launches === 1 ? 'launch' : 'launches'})`;
}

/** The Setup row. */
export const SEND_SHIPS_LABEL = 'Show "send your ships" at Humility stops';
export const SEND_SHIPS_HELP =
  'Adds a line at each Humility stop, and about 30 seconds to that check-in (an estimate, not measured). It changes the list only, never the route.';

/**
 * THE HUMILITY MODE DROPDOWN (Jordan, 9 Dec 2026). False: Words' texts are approved (Jordan, 9 Dec 2026, about 8:00 PM: yes to the
 * dropdown wording), so Setup shows the dropdown. True would show the old tick and behave as before.
 */
export const HUMILITY_MODE_DRAFT = false;
/** Whether "Next TE, then leave" is offered. False hides it: tick-on then migrates to "ships" and keeps the stay card. */
export const TE_MODE_OFFERED = true;
/** Whether "Next TE, then leave" changes the ROUTE. False while it is the interim (the rockets card only). When the Joo patch lands and this turns true,
 *  the default for an absent key becomes Ships, then shift: a route-changing default is not OK. */
export const TE_MODE_CHANGES_ROUTE = false;
/** Whether the mode 'wait' ("Wait for ships, then shift", Words' version b) is offered. False: it is not in the dropdown and a stored 'wait' is
 *  ignored, until Jordan picks and OKs the words. */
export const WAIT_MODE_OFFERED = false;
/** Version a instead: "Ships, then shift" becomes the wait for the ships. The one-line switch; false while Jordan has not picked. */
export const SHIPS_MODE_WAITS = false;
export const HUMILITY_MODE_LABEL = 'Humility stops';
export const HUMILITY_MODE_OPTIONS = {
  none: 'No ships',
  ships: 'Ships, then shift',
  te: 'Next TE, then leave',
} as const;
export const HUMILITY_MODE_HELP = {
  none: 'No "send your ships" line in the tracker. This changes the tracker, not your route.',
  ships:
    'Adds a "send your ships" line at each Humility stop, and the route carries on as planned. The ships keep flying after you leave, but their drops come home only when you next visit Humility. This changes the tracker, not your route.',
  te: "For now this changes the rockets card only. It plans a stay on Humility until your next Humility TE, but your route and its dates don't include the stay yet.",
} as const;
/** For the real mode 3 (the route changes); unused until it lands. */
export const HUMILITY_MODE_HELP_ROUTE = 'Your route stays on Humility until your next Humility TE, then carries on. Every later date moves. This changes your route.';
export const HUMILITY_MODE_INSTANT_OFF = 'While this is on, instant answers are off. The page works your route out exactly, and that takes longer.';
