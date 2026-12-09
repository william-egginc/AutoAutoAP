/**
 * The Humility odds card's Experimental tick (Jordan, 9 Dec 2026): OFF by default on beta and live ("they have to check"), local only,
 * remembered in this browser like Prestige by's stored value, and never a search input.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => void (store[k] = v),
    removeItem: (k: string) => void delete store[k],
  },
});

import { HUMILITY_ODDS_KEY, humilityOddsOn, readHumilityOdds, setHumilityOdds } from './humilityOddsSetting';

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  setHumilityOdds(false);
});

describe('the tick', () => {
  it('is off until the player ticks it', () => {
    expect(readHumilityOdds()).toBe(false);
    expect(humilityOddsOn.value).toBe(false);
  });
  it('on is remembered in this browser, off removes the key', () => {
    setHumilityOdds(true);
    expect(humilityOddsOn.value).toBe(true);
    expect(store[HUMILITY_ODDS_KEY]).toBe('1');
    expect(readHumilityOdds()).toBe(true);
    setHumilityOdds(false);
    expect(HUMILITY_ODDS_KEY in store).toBe(false);
  });
  it('is the same on beta and live: no host check', () => {
    expect(readFileSync(new URL('./humilityOddsSetting.ts', import.meta.url), 'utf8')).not.toMatch(/hostname|isBetaHost/);
  });
  it('a storage that throws reads as off and does not fail', () => {
    const real = (globalThis as { localStorage: unknown }).localStorage;
    const boom = () => {
      throw new Error('blocked');
    };
    Object.assign(globalThis, { localStorage: { getItem: boom, setItem: boom, removeItem: boom } });
    expect(readHumilityOdds()).toBe(false);
    expect(() => setHumilityOdds(true)).not.toThrow();
    Object.assign(globalThis, { localStorage: real });
  });
  it('nothing the result-code hash covers imports it: it is not a search input', () => {
    const root = new URL('..', import.meta.url).pathname;
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap(n => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : [];
      });
    for (const d of ['search', 'auto', 'engine', 'calculations', 'workers']) {
      for (const f of walk(join(root, d))) expect(readFileSync(f, 'utf8'), f).not.toContain('humilityOddsSetting');
    }
  });
});
