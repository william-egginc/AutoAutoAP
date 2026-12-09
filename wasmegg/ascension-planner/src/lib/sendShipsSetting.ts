/**
 * THE "SEND YOUR SHIPS" TICK (Setup, 9 Dec 2026): ON until the player turns it off. LOCAL ONLY: it lives in this browser and nothing
 * is sent to the collector (no synced pref, so no collector change). It is NOT a search input: it only changes the tracker's list
 * (lib/buildUpTracker.ts `sendShips`), so ticking it never makes the page search again, and nothing under src/search, auto, engine,
 * calculations or workers may import it. A shared ref, so Setup and the tracker read the same one.
 */
import { ref } from 'vue';

export const SEND_SHIPS_KEY = 'aap.sendShips';

/** On unless this browser remembers off; storage that is blocked or throws reads as on. */
export function readSendShips(): boolean {
  try {
    return localStorage.getItem(SEND_SHIPS_KEY) !== '0';
  } catch {
    return true;
  }
}

export const sendShipsOn = ref(readSendShips());

export function setSendShips(on: boolean): void {
  sendShipsOn.value = on;
  try {
    if (on) localStorage.removeItem(SEND_SHIPS_KEY);
    else localStorage.setItem(SEND_SHIPS_KEY, '0');
  } catch {
    // a preference for this browser, never a reason to fail
  }
}
