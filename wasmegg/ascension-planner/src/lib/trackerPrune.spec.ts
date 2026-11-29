/**
 * 29 Nov 2026 review: the build-up tracker's per-ascension keys (`aap.buildup.{ticks,unticks,fold,ticksSync}.<account>.<n>`)
 * and the one-per-sent-result `aap-submitted:<key>` records were never removed. Now, once a visit, the tracker keeps
 * the newest 10 ascensions per account (always the current one and the synced slots) and the store keeps the newest
 * 200 sent records by `at`.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { TRACKER_KEEP_ASCENSIONS, SENT_KEEP, pruneTrackerKeys, sentKeysToDrop } from './trackerPrune';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: k => m.get(k) ?? null,
    key: i => [...m.keys()][i] ?? null,
    removeItem: k => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

const ACC = 'acc1';
const OTHER = 'acc2';
let s: Storage;
beforeEach(() => {
  s = memoryStorage();
});
const slot = (i: number) => 1_700_000_000 + i * 86_400;
const kinds = ['ticks', 'unticks', 'fold', 'ticksSync'] as const;

describe('pruneTrackerKeys', () => {
  it('keeps the newest 10 ascensions of the account, every kind, and removes the older ones', () => {
    for (let i = 0; i < 15; i++) for (const k of kinds) s.setItem(`aap.buildup.${k}.${ACC}.${slot(i)}`, '[]');
    const removed = pruneTrackerKeys(ACC, [], s);
    expect(removed).toBe(5 * kinds.length);
    for (let i = 0; i < 15; i++)
      for (const k of kinds) expect(s.getItem(`aap.buildup.${k}.${ACC}.${slot(i)}`) !== null, `${k} ${i}`).toBe(i >= 5);
    expect(TRACKER_KEEP_ASCENSIONS).toBe(10);
  });

  it('always keeps the slots it is told to (the current ascension, the synced ones), and other accounts and keys', () => {
    for (let i = 0; i < 15; i++) s.setItem(`aap.buildup.ticks.${ACC}.${slot(i)}`, '[]');
    s.setItem(`aap.buildup.ticks.${OTHER}.${slot(0)}`, '[]');
    s.setItem(`aap.buildup.plan.${ACC}`, '{}');
    s.setItem(`aap.buildup.syncSlots.${ACC}`, '[]');
    s.setItem(`aap.buildup.planSync.${ACC}`, '{}');
    pruneTrackerKeys(ACC, [slot(0), slot(2)], s);
    expect(s.getItem(`aap.buildup.ticks.${ACC}.${slot(0)}`)).not.toBeNull();
    expect(s.getItem(`aap.buildup.ticks.${ACC}.${slot(1)}`)).toBeNull();
    expect(s.getItem(`aap.buildup.ticks.${ACC}.${slot(2)}`)).not.toBeNull();
    expect(s.getItem(`aap.buildup.ticks.${OTHER}.${slot(0)}`)).not.toBeNull();
    expect(s.getItem(`aap.buildup.plan.${ACC}`)).not.toBeNull();
    expect(s.getItem(`aap.buildup.syncSlots.${ACC}`)).not.toBeNull();
    expect(s.getItem(`aap.buildup.planSync.${ACC}`)).not.toBeNull();
  });

  it('removes nothing at 10 or fewer, nothing without an account, and never throws on storage that does', () => {
    for (let i = 0; i < 10; i++) s.setItem(`aap.buildup.ticks.${ACC}.${slot(i)}`, '[]');
    expect(pruneTrackerKeys(ACC, [], s)).toBe(0);
    expect(pruneTrackerKeys('', [], s)).toBe(0);
    const broken = {
      get length(): number {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(pruneTrackerKeys(ACC, [], broken)).toBe(0);
  });
});

describe('sentKeysToDrop', () => {
  it('keeps the newest 200 by `at`; an `at` it cannot read counts as oldest', () => {
    const records = new Map<string, { at: string }>();
    for (let i = 0; i < 205; i++) records.set(`k${i}`, { at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString() });
    records.set('legacy', { at: '' });
    const drop = sentKeysToDrop(records);
    expect(SENT_KEEP).toBe(200);
    expect(drop.sort()).toEqual(['k0', 'k1', 'k2', 'k3', 'k4', 'legacy'].sort());
    expect(sentKeysToDrop(new Map([['a', { at: '' }]]))).toEqual([]);
  });

  it('reads a legacy bare-number time', () => {
    const records = new Map<string, { at: string }>([
      ['old', { at: '1700000000000' }],
      ['new', { at: '2026-11-29T00:00:00.000Z' }],
    ]);
    expect(sentKeysToDrop(records, 1)).toEqual(['old']);
  });
});

describe('wired in (source)', () => {
  const tracker = readFileSync(new URL('../composables/useBuildUpTracker.ts', import.meta.url), 'utf8');
  const store = readFileSync(new URL('../stores/chainSearch.ts', import.meta.url), 'utf8');

  it('the tracker prunes once a visit per account, keeping the current ascension, the kept plan and the synced slots', () => {
    expect(tracker).toMatch(/pruneTrackerKeys\(acct, \[k, anchored\.value\?\.ascensionStart, \.\.\.syncedSlots\(acct\)\]\)/);
    expect(tracker).toContain('prunedTrackerFor.has(acct)');
  });

  it('the store drops the old sent records in its one walk of the keys, inside the try', () => {
    const start = store.indexOf('const sentRecords = ref<Map<string, SentRecord>>(');
    const init = store.slice(start, store.indexOf('})()', start));
    expect(init).toContain('for (const k of sentKeysToDrop(out))');
    expect(init).toContain('localStorage.removeItem(SENT_PREFIX + k);');
    expect(init.indexOf('try {')).toBeLessThan(init.indexOf('sentKeysToDrop(out)'));
    expect(init.match(/Object\.keys\(localStorage\)/g)).toHaveLength(1);
  });
});
