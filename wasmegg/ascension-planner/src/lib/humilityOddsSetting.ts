/**
 * THE HUMILITY ODDS TICK (Setup > Experimental, Jordan, 9 Dec 2026: "an experimental box they have to check"): the card in My runs is
 * OFF until the player ticks it, on beta and live alike (no host check, unlike Prestige by). LOCAL ONLY: this browser's, nothing is
 * sent anywhere, and it is not a search input, so nothing under src/search, auto, engine, calculations or workers may import it.
 */
import { ref } from 'vue';

export const HUMILITY_ODDS_KEY = 'aap.experimental.humilityOdds';

/** Off unless this browser remembers on; storage that is blocked or throws reads as off. */
export function readHumilityOdds(): boolean {
  try {
    return localStorage.getItem(HUMILITY_ODDS_KEY) === '1';
  } catch {
    return false;
  }
}

export const humilityOddsOn = ref(readHumilityOdds());

export function setHumilityOdds(on: boolean): void {
  humilityOddsOn.value = on;
  try {
    if (on) localStorage.setItem(HUMILITY_ODDS_KEY, '1');
    else localStorage.removeItem(HUMILITY_ODDS_KEY);
  } catch {
    // a preference for this browser, never a reason to fail
  }
}
