/**
 * THE "SEND YOUR SHIPS" TICK (Setup, 9 Dec 2026): ON until the player turns it off. LOCAL ONLY: it lives in this browser and nothing
 * is sent to the collector (no synced pref, so no collector change). The tick and the modes 'none' and 'ships' are NOT search inputs: they only
 * change the tracker's list (lib/buildUpTracker.ts `sendShips`), so they never make the page search again. The mode 'te' is one once its words
 * flag is on (`humilityStayOn` below, SearchInputs.humilityStay). Either way nothing under src/search, auto, engine, calculations or workers
 * may import this file: the store passes the input in. A shared ref, so Setup and the tracker read the same one.
 */
import { computed, ref } from 'vue';

import { HUMILITY_MODE_DRAFT, SHIPS_MODE_WAITS, TE_MODE_CHANGES_ROUTE, TE_MODE_OFFERED, WAIT_MODE_OFFERED } from './sendShipsWords';

export const SEND_SHIPS_KEY = 'aap.sendShips';

/**
 * THE HUMILITY MODE (Jordan, 9 Dec 2026): 'none' (No ships), 'ships' (Ships, then shift) or 'te' (Next TE, then leave). Local only.
 * The tick above was today's setting. While HUMILITY_MODE_DRAFT is true only the tick is read, so Setup and the behaviour are exactly as
 * before. Once the words are approved: a stored mode wins, tick off migrates to 'none', and an absent key or tick on is 'te' (the stay
 * card, the pass-through visit planned to the next Humility TE) while mode 3 is the interim, so nobody's card changes under them;
 * 'ships' if mode 3 is hidden (TE_MODE_OFFERED) or once it changes the route (TE_MODE_CHANGES_ROUTE): a route-changing default is not OK.
 */
export type HumilityMode = 'none' | 'ships' | 'te' | 'wait';
export const HUMILITY_MODE_KEY = 'aap.humilityMode';
/** 'wait' (wait for the ships, then shift) is a mode only once it is offered (WAIT_MODE_OFFERED); until then a stored one is ignored. */
const isMode = (m: unknown, waitOffered = false): m is HumilityMode => m === 'none' || m === 'ships' || m === 'te' || (waitOffered && m === 'wait');

/** The mode from what this browser remembers: pure. */
export function humilityModeFrom(o: { mode: unknown; tickOff: boolean; draft: boolean; teOffered: boolean; teChangesRoute: boolean; waitOffered?: boolean }): HumilityMode {
  if (o.tickOff && (o.draft || !isMode(o.mode, o.waitOffered))) return 'none';
  if (!o.draft && isMode(o.mode, o.waitOffered)) return o.mode;
  // An absent key or tick on keeps today's stay card ('te') while mode 3 is the interim (it changes the rockets card only). A mode that
  // changes the ROUTE is never the default (Jordan, via the orchestrator, 9 Dec 2026): once it does, an absent key is 'ships'.
  return o.teOffered && !o.teChangesRoute ? 'te' : 'ships';
}
/** The tracker's "send your ships" line: every mode but none. */
export const sendShipsOfMode = (m: HumilityMode): boolean => m !== 'none';
/** The stay card (a pass-through visit planned to the next Humility TE): mode 3's; 'ships' keeps it only while mode 3 is hidden. */
export const stayCardOfMode = (m: HumilityMode, teOffered: boolean): boolean => m === 'te' || (m === 'ships' && !teOffered);

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
const readTickOff = (): boolean => readStored(SEND_SHIPS_KEY) === '0';
const readMode = (): HumilityMode =>
  humilityModeFrom({ mode: readStored(HUMILITY_MODE_KEY), tickOff: readTickOff(), draft: HUMILITY_MODE_DRAFT, teOffered: TE_MODE_OFFERED, teChangesRoute: TE_MODE_CHANGES_ROUTE, waitOffered: WAIT_MODE_OFFERED });

/** On unless this browser remembers off; storage that is blocked or throws reads as on. */
export function readSendShips(): boolean {
  return !readTickOff();
}

export const humilityMode = ref<HumilityMode>(readMode());
export const sendShipsOn = computed(() => sendShipsOfMode(humilityMode.value));
/** What useNowPage hands humilityStopOf: whether the stay card (the pass-through visit as a longer stay) is on. */
export const passThroughCardOn = computed(() => stayCardOfMode(humilityMode.value, TE_MODE_OFFERED));

/** "Next TE, then leave" as a SEARCH input (SearchInputs.humilityStay; Jordan OK'd 11 Dec 2026): only the mode 'te', and only once the words flag
 *  says it changes the route (TE_MODE_CHANGES_ROUTE, Jordan's OK of Words' help line). Pure. */
export const humilityStayOf = (m: HumilityMode, changesRoute: boolean): boolean => changesRoute && m === 'te';
/** The stores pass it into the search inputs and every key (stores/chainSearch.ts `humilityStay`); search/, auto/ and the workers never import this. */
export const humilityStayOn = computed(() => humilityStayOf(humilityMode.value, TE_MODE_CHANGES_ROUTE));

/** The wait for the ships (SearchInputs.humilityStayForSeconds / humilityShipsBackAt; lib/humilityShipsWire.ts): mode 'wait' once it is offered, or 'ships'
 *  under version a (SHIPS_MODE_WAITS). Never 'te': "Next TE, then leave" is the next-TE stay only. Pure. */
export const humilityShipsOf = (m: HumilityMode, waitOffered: boolean, shipsWaits: boolean): boolean => (m === 'wait' && waitOffered) || (m === 'ships' && shipsWaits);
/** The store passes it into the search inputs and every key (stores/chainSearch.ts `humilityShips`); search/, auto/ and the workers never import this. */
export const humilityShipsOn = computed(() => humilityShipsOf(humilityMode.value, WAIT_MODE_OFFERED, SHIPS_MODE_WAITS));

export function setSendShips(on: boolean): void {
  try {
    if (on) localStorage.removeItem(SEND_SHIPS_KEY);
    else localStorage.setItem(SEND_SHIPS_KEY, '0');
  } catch {
    // a preference for this browser, never a reason to fail
  }
  humilityMode.value = readMode();
}

export function setHumilityMode(mode: HumilityMode): void {
  try {
    localStorage.setItem(HUMILITY_MODE_KEY, mode);
  } catch {
    // as above
  }
  humilityMode.value = readMode();
}
