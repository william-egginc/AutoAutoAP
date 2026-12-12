/**
 * THE SHIPS STAY HAS ITS OWN MODE (the orchestrator, 11 Dec 2026): "Next TE, then leave" ('te') is the next-TE stay only; waiting for the ships is
 * 'wait' ("Wait for ships, then shift", Words' version b), behind WAIT_MODE_OFFERED = false until Jordan picks and OKs the words. If he picks
 * version a instead ("Ships, then shift" becomes the wait), SHIPS_MODE_WAITS is the one-line switch. Local setting; never offered here.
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

import { humilityModeFrom, humilityShipsOf, humilityStayOf, sendShipsOfMode, stayCardOfMode } from './sendShipsSetting';
import { HUMILITY_MODE_OPTIONS, SHIPS_MODE_WAITS, WAIT_MODE_OFFERED } from './sendShipsWords';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const base = { mode: null as unknown, tickOff: false, draft: false, teOffered: true, teChangesRoute: false };

describe("the 'wait' mode", () => {
  it('is hidden: not offered, not in the dropdown, and version a is off', () => {
    expect(WAIT_MODE_OFFERED).toBe(false);
    expect(SHIPS_MODE_WAITS).toBe(false);
    expect(Object.keys(HUMILITY_MODE_OPTIONS)).toEqual(['none', 'ships', 'te']);
  });
  it('a stored "wait" is read only once it is offered; else the usual default', () => {
    expect(humilityModeFrom({ ...base, mode: 'wait', waitOffered: true })).toBe('wait');
    expect(humilityModeFrom({ ...base, mode: 'wait', waitOffered: false })).toBe('te');
    expect(humilityModeFrom({ ...base, mode: 'wait' })).toBe('te');
    expect(humilityModeFrom({ ...base, mode: 'wait', waitOffered: true, tickOff: true })).toBe('wait');
  });
  it('the ships line is on; the stay card is not; "Next TE, then leave" stays the next-TE stay only', () => {
    expect(sendShipsOfMode('wait')).toBe(true);
    expect(stayCardOfMode('wait', true)).toBe(false);
    expect(stayCardOfMode('wait', false)).toBe(false);
    expect(humilityStayOf('wait', true)).toBe(false);
    expect(humilityStayOf('te', true)).toBe(true);
  });
  it('humilityShipsOf: the wait for the ships is mode wait (when offered), or "ships" under version a; never te or none', () => {
    expect(humilityShipsOf('wait', true, false)).toBe(true);
    expect(humilityShipsOf('wait', false, false)).toBe(false);
    expect(humilityShipsOf('ships', true, false)).toBe(false);
    expect(humilityShipsOf('ships', false, true)).toBe(true);
    expect(humilityShipsOf('te', true, true)).toBe(false);
    expect(humilityShipsOf('none', true, true)).toBe(false);
  });
});

describe('the store and the pages read it, not the next-TE switch', () => {
  it('the setting exports humilityShipsOn; the store gates humilityShips on it', () => {
    expect(read('lib/sendShipsSetting.ts')).toMatch(/export const humilityShipsOn = computed\(\(\) => humilityShipsOf\(humilityMode\.value, WAIT_MODE_OFFERED, SHIPS_MODE_WAITS\)\)/);
    const chain = read('stores/chainSearch.ts');
    expect(chain).toMatch(/const humilityShips = computed\(\(\) => \{\s*if \(!humilityShipsOn\.value\) return \{\};/);
    expect(chain).toMatch(/\n    humilityShipsOn: humilityShipsOn,\n|\n    humilityShipsOn,\n/);
  });
  it('the instant answer is off for either stay (its tables model no stay)', () => {
    const instant = read('components/auto/InstantRoute.vue');
    expect(instant).toMatch(/if \(store\.humilityStay \|\| store\.humilityShipsOn\) \{/);
  });
});
