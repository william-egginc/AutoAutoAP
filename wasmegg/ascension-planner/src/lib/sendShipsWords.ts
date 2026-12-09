/**
 * THE "SEND YOUR SHIPS" WORDS (9 Dec 2026). A DRAFT for Words, then Jordan: HUMILITY_SHIPS_DRAFT stays true until both have seen them.
 * Three strings: the tracker line at a Humility stop, and the Setup row's label and note. They say what the line is and that the time
 * on it is an estimate; they never say what to launch. Words-only file: the result-code hash leaves it out (lib/resultCodeHash.ts
 * `isWordingOnly`).
 */
export const HUMILITY_SHIPS_DRAFT = true;

/** The tracker line, at each Humility stop, after the set swap: 'send your ships (3 launches)'. */
export function sendShipsLine(launches: number): string {
  return `send your ships (${launches} ${launches === 1 ? 'launch' : 'launches'})`;
}

/** The Setup row. */
export const SEND_SHIPS_LABEL = 'Add "send your ships" to Humility stops';
export const SEND_SHIPS_HELP =
  'A line at each Humility stop, with about 30 seconds added to that check-in (an estimate, not measured). It changes the list only, never the route.';
