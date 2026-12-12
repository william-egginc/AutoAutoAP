/**
 * The local check history (search/checkHistory.ts): only read now (My Runs' plans, lib/savedTiles.ts), since
 * Check exactly went on 23 Oct 2026. Kept entries come back newest first, capped per account, and storage
 * that fails reads as no history.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db, blocked } = vi.hoisted(() => ({ db: new Map<string, unknown>(), blocked: { on: false } }));
vi.mock('@/lib/storage/db', async () => {
  const m = (await import('@/test/memoryDb')).memoryDbModule(db);
  const guard =
    <A extends unknown[], R>(f: (...a: A) => Promise<R>) =>
    (...a: A) =>
      blocked.on ? Promise.reject(new Error('blocked')) : f(...a);
  return { ...m, saveMetadata: guard(m.saveMetadata), loadMetadata: guard(m.loadMetadata) };
});

import { HISTORY_CAP, HISTORY_KEY, loadHistory, type CheckEntry } from './checkHistory';

const T0 = 1791000000;
let n = 0;
function entry(o: Partial<CheckEntry> = {}): CheckEntry {
  n++;
  return {
    at: (T0 + n * 3600) * 1000,
    te: 200,
    mode: 'fastest',
    target: 490,
    instant: { chain: [210, 490], end: T0 + 86400 * 300 },
    exact: { chain: [210, 490], end: T0 + 86400 * 301 },
    firstLeg: 'continue',
    shared: false,
    sig: `s${n}`,
    ...o,
  };
}

/** What an older build wrote (saveHistory, gone): the list as stored, under the account's partition. */
const seed = (partition: string, value: unknown) => db.set(`${partition}/${HISTORY_KEY}`, value);

beforeEach(() => {
  db.clear();
  blocked.on = false;
});

describe('loadHistory', () => {
  it('reads per account, and survives storage that throws', async () => {
    const list = [entry(), entry()];
    seed('acct1', list);
    expect(await loadHistory('acct1')).toEqual(list);
    expect(await loadHistory('acct2')).toEqual([]);
    expect(await loadHistory('')).toEqual([]);

    blocked.on = true;
    expect(await loadHistory('acct1')).toEqual([]);
  });

  it('keeps at most the cap, and drops what is not an entry', async () => {
    const many = Array.from({ length: HISTORY_CAP + 5 }, () => entry());
    seed('acct1', many);
    expect(await loadHistory('acct1')).toEqual(many.slice(0, HISTORY_CAP));
    const good = entry();
    seed('acct2', [null, 'x', { at: 1 }, good]);
    expect(await loadHistory('acct2')).toEqual([good]);
    seed('acct3', { not: 'a list' });
    expect(await loadHistory('acct3')).toEqual([]);
  });
});
