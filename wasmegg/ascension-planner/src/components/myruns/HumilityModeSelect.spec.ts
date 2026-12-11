/**
 * THE HUMILITY STOPS DROPDOWN ON MY RUNS (Jordan, 11 Dec 2026: "move the dropdown to the my runs ... instead of the settings"). The same
 * setting as Setup had (lib/sendShipsSetting.ts: the shared `humilityMode`, key aap.humilityMode), now beside the build-up tracker, a
 * closed control that always shows the choice. Words are only the approved ones (lib/sendShipsWords.ts). Local only, never a search input.
 */
const store: Record<string, string> = {};
Object.assign(globalThis, {
  window: { location: { pathname: '/' } },
  localStorage: {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => void (store[k] = v),
    removeItem: (k: string) => void delete store[k],
  },
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderHtml, textOf } from '@/test/renderComponent';
import { HUMILITY_MODE_KEY, humilityMode, passThroughCardOn, sendShipsOn, setHumilityMode } from '@/lib/sendShipsSetting';
import { HUMILITY_MODE_HELP, HUMILITY_MODE_LABEL, HUMILITY_MODE_OPTIONS } from '@/lib/sendShipsWords';
import HumilityModeSelect from './HumilityModeSelect.vue';

const view = readFileSync(new URL('../MyRunsView.vue', import.meta.url), 'utf8');
const setupSrc = readFileSync(new URL('../auto/YourSetup.vue', import.meta.url), 'utf8');
const draw = async () => renderHtml(HumilityModeSelect, {});

describe('the dropdown on My runs', () => {
  it('shows the approved label, every approved option and the help line for the current choice', async () => {
    setHumilityMode('ships');
    const html = await draw();
    const t = textOf(html);
    expect(t).toContain(HUMILITY_MODE_LABEL);
    for (const label of Object.values(HUMILITY_MODE_OPTIONS)) expect(t).toContain(label);
    expect(t).toContain(HUMILITY_MODE_HELP.ships);
    expect(html).toMatch(/<option[^>]*value="ships"[^>]*selected/);
    expect(html).toContain('data-testid="myruns-humility-mode"');
  });
  it('shows another choice when the shared setting is another (the same ref Setup used)', async () => {
    setHumilityMode('none');
    const html = await draw();
    expect(textOf(html)).toContain(HUMILITY_MODE_HELP.none);
    expect(html).toMatch(/<option[^>]*value="none"[^>]*selected/);
    expect(humilityMode.value).toBe('none');
  });
  it('is a labelled select, at least 44 px tall, capped at its container for a phone, and described by its help line', async () => {
    const html = await draw();
    expect(html).toMatch(/<label[^>]*for="myruns-humility-mode-select"/);
    const select = html.match(/<select[^>]*>/)?.[0] ?? '';
    expect(select).toContain('id="myruns-humility-mode-select"');
    expect(select).toContain('min-h-[44px]');
    expect(select).toContain('max-w-full');
    expect(select).toContain('min-w-0');
    expect(select).toContain('aria-describedby="myruns-humility-mode-help"');
  });
  it('takes as many options as the words give (a fourth one needs no change here)', () => {
    const src = readFileSync(new URL('./HumilityModeSelect.vue', import.meta.url), 'utf8');
    expect(src).toMatch(/v-for="[^"]*in HUMILITY_MODE_OPTIONS|Object\.keys\(HUMILITY_MODE_OPTIONS\)|Object\.entries\(HUMILITY_MODE_OPTIONS\)/);
  });
});

describe('changing it there changes what the tracker and the rockets card read', () => {
  it('writes the shared key and moves the two switches: none off/off, ships on/off, te on/on', () => {
    setHumilityMode('none');
    expect(store[HUMILITY_MODE_KEY]).toBe('none');
    expect([sendShipsOn.value, passThroughCardOn.value]).toEqual([false, false]);
    setHumilityMode('ships');
    expect(store[HUMILITY_MODE_KEY]).toBe('ships');
    expect([sendShipsOn.value, passThroughCardOn.value]).toEqual([true, false]);
    setHumilityMode('te');
    expect([sendShipsOn.value, passThroughCardOn.value]).toEqual([true, true]);
  });
  it('the component hands the picked value to setHumilityMode and nothing else (no search, no store)', () => {
    const src = readFileSync(new URL('./HumilityModeSelect.vue', import.meta.url), 'utf8');
    expect(src).toMatch(/@change="[^"]*setHumilityMode\(/);
    expect(src).not.toMatch(/chainSearch|collectInputs|useChainSearchStore|search\//);
  });
});

describe('where it is: on My runs, and no longer in Setup', () => {
  it('MyRunsView draws it beside the build-up tracker, and where there is a Humility stop without the tracker', () => {
    expect(view).toMatch(/import HumilityModeSelect from '\.\/myruns\/HumilityModeSelect\.vue'/);
    expect(view).toMatch(/<HumilityModeSelect[\s\S]*?\/>[\s\S]*?<BuildUpTracker/);
  });
  it('Setup has neither the tick nor the dropdown', () => {
    expect(setupSrc).not.toMatch(/setup-humility-mode|setup-send-ships|your-setup-humility-mode|your-setup-send-ships/);
    expect(setupSrc).not.toMatch(/setHumilityMode|setSendShips|HUMILITY_MODE_OPTIONS/);
    expect(setupSrc).not.toContain('HUMILITY_MODE_LABEL');
  });
});
