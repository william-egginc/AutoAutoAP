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
/** Whether "Next TE, then leave" changes the ROUTE. True since Jordan's OK (12 Dec 2026): the default for an absent key is Ships, then shift
 *  (a route-changing default is not OK), and 'te' is a search input. Beta only until the release that carries it. */
export const TE_MODE_CHANGES_ROUTE = true;
/** Whether the mode 'wait' ("Wait for ships, then shift", Words' version b) is offered. True since Jordan's pick (12 Dec 2026, the short help
 *  line). False would hide it from the dropdown and ignore a stored 'wait'. */
export const WAIT_MODE_OFFERED = true;
/** Version a instead: "Ships, then shift" becomes the wait for the ships. Jordan picked version b (12 Dec 2026), so this stays false. */
export const SHIPS_MODE_WAITS = false;
export const HUMILITY_MODE_LABEL = 'Humility stops';
export const HUMILITY_MODE_OPTIONS = {
  none: 'No ships',
  ships: 'Ships, then shift',
  wait: 'Wait for ships, then shift',
  te: 'Next TE, then leave',
} as const;
export const HUMILITY_MODE_HELP = {
  none: 'No "send your ships" line in the tracker. This changes the tracker, not your route.',
  ships:
    'Adds a "send your ships" line at each Humility stop, and the route carries on as planned. The ships keep flying after you leave, but their drops come home only when you next visit Humility. This changes the tracker, not your route.',
  wait: 'Send your ships, then stay on Humility until they are back and your next Humility TE has come, whichever is later. Every later date moves. This changes your route.',
  te: 'Your route stays on Humility until your next Humility TE, then carries on. Every later date moves. This changes your route.',
} as const;
/** Mode 3's line, now that it changes the route (the interim "for now this changes the rockets card only" line is gone). */
export const HUMILITY_MODE_HELP_ROUTE = HUMILITY_MODE_HELP.te;
export const HUMILITY_MODE_INSTANT_OFF = 'While this is on, instant answers are off. The page works your route out exactly, and that takes longer.';
