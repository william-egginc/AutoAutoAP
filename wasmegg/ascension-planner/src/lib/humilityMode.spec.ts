/**
 * THE HUMILITY MODE (Jordan, 9 Dec 2026: "a drop down for either No ships, ONLY ships (then shift), or Next TE and then leave").
 * Local only, never a search input here (mode 3's route change is a later, separate input). While HUMILITY_MODE_DRAFT is true Setup
 * shows today's tick and everything behaves as today; today's tick-on (the default) keeps the stay card, which belongs to
 * "Next TE, then leave" (or to "ships" while that mode is hidden). In 'ships' the rockets card skips pass-throughs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => void (store[k] = v),
    removeItem: (k: string) => void delete store[k],
  },
});

import { HUMILITY_MODE_KEY, humilityMode, humilityModeFrom, passThroughCardOn, sendShipsOfMode, sendShipsOn, setHumilityMode, setSendShips, stayCardOfMode } from './sendShipsSetting';
import { HUMILITY_MODE_DRAFT, HUMILITY_MODE_HELP, HUMILITY_MODE_HELP_ROUTE, HUMILITY_MODE_INSTANT_OFF, HUMILITY_MODE_LABEL, HUMILITY_MODE_OPTIONS, TE_MODE_CHANGES_ROUTE, TE_MODE_OFFERED } from './sendShipsWords';

describe('humilityModeFrom: the mode from what this browser remembers', () => {
  const base = { mode: null as unknown, tickOff: false, draft: false, teOffered: true, teChangesRoute: false };
  it('draft: only the old tick counts; a stored mode is ignored', () => {
    expect(humilityModeFrom({ ...base, mode: 'none', draft: true })).toBe('te');
    expect(humilityModeFrom({ ...base, mode: 'ships', draft: true, teOffered: false })).toBe('ships');
    expect(humilityModeFrom({ ...base, mode: 'te', tickOff: true, draft: true })).toBe('none');
  });
  it('not a draft: an explicit choice wins; tick off is none; an absent key or tick on keeps today\'s stay card while mode 3 is the interim', () => {
    expect(humilityModeFrom({ ...base, mode: 'ships' })).toBe('ships');
    expect(humilityModeFrom({ ...base, mode: 'te' })).toBe('te');
    expect(humilityModeFrom({ ...base, mode: 'none' })).toBe('none');
    expect(humilityModeFrom({ ...base, tickOff: true })).toBe('none');
    expect(humilityModeFrom({ ...base })).toBe('te');
    expect(humilityModeFrom({ ...base, mode: 'junk' })).toBe('te');
    expect(humilityModeFrom({ ...base, teOffered: false })).toBe('ships');
  });
  it('a route-changing mode 3 is never the default: once it changes the route, an absent key is Ships, then shift', () => {
    expect(humilityModeFrom({ ...base, teChangesRoute: true })).toBe('ships');
    expect(humilityModeFrom({ ...base, tickOff: false, mode: 'junk', teChangesRoute: true })).toBe('ships');
    // An explicit choice of it still wins.
    expect(humilityModeFrom({ ...base, mode: 'te', teChangesRoute: true })).toBe('te');
    // Today mode 3 is the interim (the card only), and the flag says so.
    expect(TE_MODE_CHANGES_ROUTE).toBe(false);
  });
});

describe('what each mode does', () => {
  it('the tracker\'s line is on in every mode but none', () => {
    expect(sendShipsOfMode('none')).toBe(false);
    expect(sendShipsOfMode('ships')).toBe(true);
    expect(sendShipsOfMode('te')).toBe(true);
  });
  it('the stay card is mode 3\'s, and ships\' only while mode 3 is hidden', () => {
    expect(stayCardOfMode('none', true)).toBe(false);
    expect(stayCardOfMode('te', true)).toBe(true);
    expect(stayCardOfMode('te', false)).toBe(true);
    expect(stayCardOfMode('ships', false)).toBe(true);
  });
  it('with mode 3 offered, "ships" skips pass-throughs (no card until the solver can plan one launch per slot)', () => {
    expect(stayCardOfMode('ships', true)).toBe(false);
  });
});

describe('Words\' texts (Jordan, 9 Dec 2026)', () => {
  it('the label, the options and the mode 3 line as given', () => {
    expect(HUMILITY_MODE_LABEL).toBe('Humility stops');
    expect(HUMILITY_MODE_OPTIONS).toEqual({ none: 'No ships', ships: 'Ships, then shift', te: 'Next TE, then leave' });
    expect(HUMILITY_MODE_HELP.te).toBe(
      "For now this changes the rockets card only. It plans a stay on Humility until your next Humility TE, but your route and its dates don't include the stay yet."
    );
  });
  it('the help lines for modes 1 and 2, and the two kept for the real mode 3 (unused until it lands)', () => {
    expect(HUMILITY_MODE_HELP.none).toBe('No "send your ships" line in the tracker. This changes the tracker, not your route.');
    expect(HUMILITY_MODE_HELP.ships).toBe(
      'Adds a "send your ships" line at each Humility stop, and the route carries on as planned. The ships keep flying after you leave, but their drops come home only when you next visit Humility. This changes the tracker, not your route.'
    );
    expect(HUMILITY_MODE_HELP_ROUTE).toBe('Your route stays on Humility until your next Humility TE, then carries on. Every later date moves. This changes your route.');
    expect(HUMILITY_MODE_INSTANT_OFF).toBe('While this is on, instant answers are off. The page works your route out exactly, and that takes longer.');
  });
  it('mode 3 is offered, and the flag is still a draft', () => {
    expect(TE_MODE_OFFERED).toBe(true);
    expect(HUMILITY_MODE_DRAFT).toBe(true);
  });
});

describe('the draft switch: until the words are approved Setup and the behaviour are today\'s', () => {
  it('is a draft now, and the tick drives the mode', () => {
    expect(HUMILITY_MODE_DRAFT).toBe(true);
    setSendShips(true);
    expect(passThroughCardOn.value).toBe(true);
    expect(sendShipsOn.value).toBe(true);
    setSendShips(false);
    expect(passThroughCardOn.value).toBe(false);
    expect(sendShipsOn.value).toBe(false);
    setSendShips(true);
  });
  it('while a draft the dropdown choice is not read: today\'s tick-on keeps the stay card whatever mode was set', () => {
    if (HUMILITY_MODE_DRAFT) {
      setSendShips(true);
      setHumilityMode('none');
      expect(store[HUMILITY_MODE_KEY]).toBe('none');
      expect(humilityMode.value).toBe('te');
      expect(sendShipsOn.value).toBe(true);
    }
  });
  it('Setup shows the tick while a draft and the dropdown after, and useNowPage reads the card switch', () => {
    const setup = readFileSync(new URL('../components/auto/YourSetup.vue', import.meta.url), 'utf8');
    expect(setup).toMatch(/v-if="HUMILITY_MODE_DRAFT"[\s\S]*?data-testid="setup-send-ships"/);
    expect(setup).toMatch(/v-else[\s\S]*?data-testid="setup-humility-mode"/);
    const page = readFileSync(new URL('../composables/useNowPage.ts', import.meta.url), 'utf8');
    expect(page).toMatch(/passThroughOn\(passThroughCardOn\.value\)/);
  });
});
