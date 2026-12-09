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
 * THE HUMILITY MODE DROPDOWN (Jordan, 9 Dec 2026). True until Words' texts are approved: Setup then shows the tick above and
 * behaves as today. The label, the options and the mode 3 line are Words' (Jordan saw them, 9 Dec 2026); the help lines for No ships and Ships, then shift are still placeholders.
 */
export const HUMILITY_MODE_DRAFT = true;
/** Whether "Next TE, then leave" is offered. False hides it: tick-on then migrates to "ships" and keeps the stay card. */
export const TE_MODE_OFFERED = true;
export const HUMILITY_MODE_LABEL = 'Humility stops';
export const HUMILITY_MODE_OPTIONS = {
  none: 'No ships',
  ships: 'Ships, then shift',
  te: 'Next TE, then leave',
} as const;
export const HUMILITY_MODE_HELP = {
  none: 'No "send your ships" line, and no rockets card at a Humility stop you only pass through.',
  ships: 'A "send your ships" line at each Humility stop, then your route carries on. No rockets card at a stop you only pass through.',
  te: "For now this changes the rockets card only. It plans a stay on Humility until your next Humility TE, but your route and its dates don't include the stay yet.",
} as const;
