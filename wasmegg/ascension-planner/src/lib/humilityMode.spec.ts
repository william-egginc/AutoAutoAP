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
    // Jordan OK'd the route-changing mode (12 Dec 2026), so the flag is on.
    expect(TE_MODE_CHANGES_ROUTE).toBe(true);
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
    expect(HUMILITY_MODE_OPTIONS).toEqual({ none: 'No ships', ships: 'Ships, then shift', wait: 'Wait for ships, then shift', te: 'Next TE, then leave' });
    expect(Object.keys(HUMILITY_MODE_OPTIONS)).toEqual(['none', 'ships', 'wait', 'te']);
    // The route-changing line replaces the interim one ("for now this changes the rockets card only").
    expect(HUMILITY_MODE_HELP.te).toBe('Your route stays on Humility until your next Humility TE, then carries on. Every later date moves. This changes your route.');
    expect(HUMILITY_MODE_HELP.te).toBe(HUMILITY_MODE_HELP_ROUTE);
  });
  it('the help lines for modes 1 and 2, and the two kept for the real mode 3 (unused until it lands)', () => {
    expect(HUMILITY_MODE_HELP.none).toBe('No "send your ships" line in the tracker. This changes the tracker, not your route.');
    expect(HUMILITY_MODE_HELP.ships).toBe(
      'Adds a "send your ships" line at each Humility stop, and the route carries on as planned. The ships keep flying after you leave, but their drops come home only when you next visit Humility. This changes the tracker, not your route.'
    );
    expect(HUMILITY_MODE_HELP_ROUTE).toBe('Your route stays on Humility until your next Humility TE, then carries on. Every later date moves. This changes your route.');
    expect(HUMILITY_MODE_INSTANT_OFF).toBe('While this is on, instant answers are off. The page works your route out exactly, and that takes longer.');
  });
  it('mode 3 is offered, and the words are approved (Jordan, 9 Dec 2026: yes to the dropdown wording)', () => {
    expect(TE_MODE_OFFERED).toBe(true);
    expect(HUMILITY_MODE_DRAFT).toBe(false);
  });
});

describe('the dropdown is live: the stored mode drives the tracker and the stay card', () => {
  it('is no longer a draft; each mode sets the two switches', () => {
    expect(HUMILITY_MODE_DRAFT).toBe(false);
    setHumilityMode('none');
    expect(humilityMode.value).toBe('none');
    expect(sendShipsOn.value).toBe(false);
    expect(passThroughCardOn.value).toBe(false);
    setHumilityMode('ships');
    expect(sendShipsOn.value).toBe(true);
    expect(passThroughCardOn.value).toBe(false);
    setHumilityMode('te');
    expect(sendShipsOn.value).toBe(true);
    expect(passThroughCardOn.value).toBe(true);
  });
  it('the dropdown is on My runs, not in Setup (11 Dec 2026), and useNowPage reads the card switch', () => {
    const setup = readFileSync(new URL('../components/auto/YourSetup.vue', import.meta.url), 'utf8');
    expect(setup).not.toMatch(/setup-send-ships|setup-humility-mode/);
    const view = readFileSync(new URL('../components/MyRunsView.vue', import.meta.url), 'utf8');
    expect(view).toMatch(/<HumilityModeSelect/);
    const page = readFileSync(new URL('../composables/useNowPage.ts', import.meta.url), 'utf8');
    expect(page).toMatch(/passThroughOn\(passThroughCardOn\.value\)/);
  });
});
