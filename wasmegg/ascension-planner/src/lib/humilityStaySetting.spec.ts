/**
 * "NEXT TE, THEN LEAVE" AS A SEARCH INPUT, PAGE SIDE (Jordan OK'd, 11 Dec 2026; Tables' side: SearchInputs.humilityStay, the keys that
 * carry it only when on). The mode is an input only when it is 'te' AND the words flag TE_MODE_CHANGES_ROUTE is on (Jordan's OK of Words'
 * new 'te' help line); with the flag off nothing is read and every key is what it was. A route-changing mode is never the default: an
 * absent key reads 'ships' once it changes the route (lib/sendShipsSetting.ts humilityModeFrom, pinned in humilityMode.spec.ts).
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

import { humilityStayOf, humilityStayOn, setHumilityMode } from './sendShipsSetting';
import { TE_MODE_CHANGES_ROUTE } from './sendShipsWords';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('humilityStayOf: only the mode "te", and only once it changes the route', () => {
  it('te with the flag on is the input; every other mode, and te with the flag off, is not', () => {
    expect(humilityStayOf('te', true)).toBe(true);
    expect(humilityStayOf('te', false)).toBe(false);
    expect(humilityStayOf('ships', true)).toBe(false);
    expect(humilityStayOf('none', true)).toBe(false);
  });
  it('the live switch follows the stored mode and the flag (the flag is on: Jordan OK\'d the words, 12 Dec 2026)', () => {
    expect(TE_MODE_CHANGES_ROUTE).toBe(true);
    setHumilityMode('te');
    expect(humilityStayOn.value).toBe(true);
    setHumilityMode('ships');
    expect(humilityStayOn.value).toBe(false);
    setHumilityMode('wait');
    expect(humilityStayOn.value).toBe(false);
  });
});

describe('the page hands it to every key and to the search inputs', () => {
  const chain = read('stores/chainSearch.ts');
  const now = read('composables/useNowPage.ts');
  const instant = read('components/auto/InstantRoute.vue');
  it('the store has one computed `humilityStay` from the setting, and collectInputs carries it only when on', () => {
    expect(chain).toMatch(/import \{[^}]*humilityStayOn[^}]*\} from '@\/lib\/sendShipsSetting'/);
    expect(chain).toMatch(/const humilityStay = computed\(\(\) => humilityStayOn\.value\)/);
    expect(chain).toMatch(/function collectInputs\(\): SearchInputs \{[\s\S]*?\.\.\.\(humilityStay\.value \? \{ humilityStay: true \} : \{\}\)/);
    expect(chain).toMatch(/\n    humilityStay,\n/);
  });
  it('the run fingerprint (both builders), the build-up tails memo and the result key carry it', () => {
    expect((chain.match(/fingerprintRun\(\{[\s\S]*?humilityStay: humilityStay\.value/g) ?? []).length).toBe(2);
    expect(chain).toMatch(/inputs\.siloTrick \? 'silo' : '',\s*inputs\.humilityStay \? 'humility' : ''/);
    // The result key reads the run's own silo trick (R11.6, code review 22 Nov 2026, rel-chainsearch-1-4); humility-stay stays live.
    expect(chain).toMatch(/\.\.\.\(used\.siloTrick \? \['trick'\] : \[\]\),\s*\.\.\.\(humilityStay\.value \? \['humility'\] : \[\]\)/);
  });
  it('My runs keys carry it: the pricing record, the instant key and the simulated ascension', () => {
    expect(now).toMatch(/pricingSetupKey\(\{[\s\S]*?humilityStay: store\.humilityStay/);
    expect(now).toMatch(/instantKey\(\{[\s\S]*?humilityStay: store\.humilityStay/);
    expect(now).toMatch(/simSetupKey\(\{[\s\S]*?humilityStay: store\.humilityStay/);
  });
  it('the instant answer page keys carry it: the exact key, the instant key, the pricing record and its own key list', () => {
    expect(instant).toMatch(/instantExactKey\(\{[\s\S]*?humilityStay: store\.humilityStay/);
    expect(instant).toMatch(/instantKey\(\{[\s\S]*?humilityStay: store\.humilityStay/);
    expect(instant).toMatch(/pricingSetupKey\(\{[\s\S]*?humilityStay: store\.humilityStay/);
    expect(instant).toMatch(/!!store\.siloTrick,\s*store\.humilityStay,/);
  });
  it('nothing in the search, simulator or workers imports the setting (the store passes it in)', () => {
    expect(read('search/types.ts')).not.toMatch(/sendShipsSetting/);
  });
});

describe('while the mode is "te" the instant answer is off (the tables model the route without a stay): the page works the route out exactly', () => {
  const instant = read('components/auto/InstantRoute.vue');
  it('run() drops any answer and works nothing out while the input is on, as when already at the target', () => {
    expect(instant).toMatch(/async function run\([^)]*\): Promise<void> \{[\s\S]*?if \(store\.humilityStay(?: \|\| store\.humilityShipsOn)?\) \{[\s\S]*?result\.value = null;[\s\S]*?status\.value = 'idle';\s*return;\s*\}/);
  });
  it('the card says why, in the approved line (HUMILITY_MODE_INSTANT_OFF), with no button to work it out', () => {
    expect(instant).toMatch(/HUMILITY_MODE_INSTANT_OFF/);
    expect(instant).toMatch(/const idle = computed\(\(\) =>\s*store\.humilityStay(?: \|\| store\.humilityShipsOn)?\s*\? \{ text: HUMILITY_MODE_INSTANT_OFF, spin: false, button: false \}/);
  });
});

