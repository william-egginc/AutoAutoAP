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
