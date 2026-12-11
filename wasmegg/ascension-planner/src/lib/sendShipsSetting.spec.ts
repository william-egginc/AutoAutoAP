/**
 * The "send your ships" Setup tick (9 Dec 2026): ON by default, LOCAL ONLY (this browser; nothing is sent to the collector), and
 * outside the search inputs, so ticking it never makes the page search again. It only changes the tracker's list.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
  },
});

import { SEND_SHIPS_KEY, readSendShips, sendShipsOn, setSendShips } from './sendShipsSetting';

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  setSendShips(true);
});

describe('the setting', () => {
  it('is on until the player turns it off', () => {
    expect(readSendShips()).toBe(true);
    expect(sendShipsOn.value).toBe(true);
  });
  it('off is remembered in this browser, on removes the key', () => {
    setSendShips(false);
    expect(sendShipsOn.value).toBe(false);
    expect(store[SEND_SHIPS_KEY]).toBe('0');
    expect(readSendShips()).toBe(false);
    setSendShips(true);
    expect(SEND_SHIPS_KEY in store).toBe(false);
    expect(readSendShips()).toBe(true);
  });
  it('a storage that throws is not a reason to fail: it reads as on', () => {
    const real = (globalThis as { localStorage: unknown }).localStorage;
    Object.assign(globalThis, { localStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } } });
    expect(readSendShips()).toBe(true);
    expect(() => setSendShips(false)).not.toThrow();
    Object.assign(globalThis, { localStorage: real });
  });
});

describe('where it is kept', () => {
  const root = new URL('..', import.meta.url).pathname;
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap(n => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : [];
    });
  it('nothing the result-code hash covers (src/search, auto, engine, calculations, workers) imports it: it is not a search input', () => {
    for (const d of ['search', 'auto', 'engine', 'calculations', 'workers'])
      for (const f of walk(join(root, d))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/sendShipsSetting|sendShipsWords/);
  });
  it('is not synced: no collector or prefs file reads it', () => {
    for (const f of ['lib/prefsCloud.ts', 'stores/prefs.ts', 'lib/setupMemory.ts'])
      expect(() => readFileSync(join(root, f), 'utf8')).not.toThrow();
    for (const f of ['lib/prefsCloud.ts', 'stores/prefs.ts', 'lib/setupMemory.ts']) expect(readFileSync(join(root, f), 'utf8')).not.toMatch(/sendShips/);
  });
  it('the tracker composable passes it to both builds of the list, and the My runs dropdown is bound to the shared ref, not to a store field (moved from Setup, 11 Dec 2026)', () => {
    const comp = readFileSync(join(root, 'composables/useBuildUpTracker.ts'), 'utf8');
    expect(comp.match(/sendShips: sendShipsOn\.value/g)?.length).toBe(2);
    const select = readFileSync(join(root, 'components/myruns/HumilityModeSelect.vue'), 'utf8');
    expect(select).toContain('data-testid="myruns-humility-mode"');
    expect(select).toMatch(/humilityMode/);
    expect(select).toContain('setHumilityMode(');
    expect(select).not.toMatch(/store\.sendShips/);
    const setup = readFileSync(join(root, 'components/auto/YourSetup.vue'), 'utf8');
    expect(setup).not.toContain('setup-send-ships');
  });
});
