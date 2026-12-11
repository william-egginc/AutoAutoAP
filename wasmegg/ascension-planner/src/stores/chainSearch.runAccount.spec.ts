/**
 * Code review 22 Nov 2026, rel-chainsearch-2-1: a running search wrote its checkpoints, its result and its kept send to
 * whatever account `partitionHash` named at the time of each write, and checkResumable (run by every panel that mounts
 * after an ID load) moved it with no busy guard. A run for account A with alt B loaded mid-run wrote A's work into B's
 * records. A run now keeps the account it started on for every write. Accounts are the plain strings 'A' and 'B' (the
 * test db hashes an ID to itself).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { DeadlineCallbacks, DeadlineOutcome, DeadlineRoute, DeadlineSpec } from '@/search/deadline';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', async () => (await import('@/test/memoryDb')).memoryDbModule(db));

/** Holds the first priced batch until the test lets it go: the moment to load another account. */
let gate: Promise<void> | null = null;
let atGate: (() => void) | null = null;
vi.mock('@/search/pool', () => ({
  createChainSearchPool: vi.fn(async () => ({
    size: 1,
    resize: () => 1,
    terminate: () => {},
    integrityWait: async () => null,
    evaluate: async (chains: number[][], progress?: (done: number, total: number) => void) => {
      if (gate) {
        const g = gate;
        gate = null;
        atGate?.();
        await g;
      }
      const results = chains.map(chain => ({ chain, seconds: 100 * 86400 + chain[0], legs: [] }));
      progress?.(chains.length, chains.length);
      return { results };
    },
  })),
}));

/** The deadline search itself, replaced: it prices one batch through the store (which checkpoints it), then answers. */
vi.mock('@/search/deadline', async orig => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runDeadlineSearch: vi.fn(async (spec: DeadlineSpec, cb: DeadlineCallbacks): Promise<DeadlineOutcome> => {
      const first = Math.floor(spec.currentTE) + 1;
      const route: DeadlineRoute = {
        chain: [first, first + 20],
        reachAt: spec.planStart + 30 * 86400,
        ascendAt: spec.planStart + 30 * 86400,
        spare: 0,
        legs: [],
      };
      await cb.evaluate([route.chain]);
      return {
        routes: [route],
        byStops: new Map([[2, route]]),
        step: 1,
        shapes: 1,
        priced: 1,
        stoppedEarly: false,
        all: new (real.PricedRoutes as new () => DeadlineOutcome['all'])(),
      };
    }),
  };
});

/** Every deadline write, with the partition it went to. */
const writes: string[] = [];
vi.mock('@/search/deadlineStore', async orig => {
  const real = (await orig()) as typeof import('@/search/deadlineStore');
  return {
    ...real,
    appendDeadlineCheckpoint: (async (hash: string, ...rest: unknown[]) => {
      writes.push(`checkpoint ${hash}`);
      return (real.appendDeadlineCheckpoint as (...a: unknown[]) => unknown)(hash, ...rest);
    }) as typeof real.appendDeadlineCheckpoint,
    saveDeadlineResult: (async (hash: string, ...rest: unknown[]) => {
      writes.push(`result ${hash}`);
      return (real.saveDeadlineResult as (...a: unknown[]) => unknown)(hash, ...rest);
    }) as typeof real.saveDeadlineResult,
    clearDeadlineCheckpoint: (async (hash: string) => {
      writes.push(`clear ${hash}`);
      return real.clearDeadlineCheckpoint(hash);
    }) as typeof real.clearDeadlineCheckpoint,
  };
});

(globalThis as { __AAP_SUBMIT_URL__?: string }).__AAP_SUBMIT_URL__ = 'https://collector.invalid/submit';
const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');
const { loadAnyCheckpoint } = await import('@/search/persistence');
const { listPendingSends } = await import('@/search/pendingSends');

function installStubs(): void {
  const backing = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => void backing.set(key, String(value)),
    removeItem: (key: string) => void backing.delete(key),
    clear: () => backing.clear(),
    key: (index: number) => [...backing.keys()][index] ?? null,
    get length() {
      return backing.size;
    },
  });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
}

const SAVE_AT = 1_790_000_000;
const PLAN_START = SAVE_AT + 600;
function loadSave(te: number): void {
  const iss = useInitialStateStore();
  const c = Math.min(98, te);
  const i = Math.min(98, te - c);
  const e = { curiosity: c, integrity: i, humility: te - c - i, resilience: 0, kindness: 0 };
  iss.rawBackup = { approxTime: SAVE_AT, farms: [], virtue: { eovEarned: [e.curiosity, e.integrity, e.humility, 0, 0] }, game: {} } as never;
  iss.initialTeEarned = e;
  iss.epicResearchLevels = { cheaper_research: 1 } as never;
  const a = useActionsStore();
  a.actions[0].endState = { ...a.actions[0].endState, teEarned: e };
  a._initialSnapshot = { ...a.initialSnapshot, teEarned: e };
}

beforeEach(() => {
  db.clear();
  writes.length = 0;
  gate = null;
  atGate = null;
  installStubs();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SAVE_AT * 1000 + 3600_000);
  setActivePinia(createPinia());
  useChainSearchStore().pinPlanStart(PLAN_START);
  loadSave(196);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Hold the run's first batch; resolves once the run is waiting on it, with the way to let it go. */
function holdFirstBatch(): { reached: Promise<void>; release: () => void } {
  let release: () => void = () => {};
  gate = new Promise<void>(r => (release = r));
  const reached = new Promise<void>(r => (atGate = r));
  return { reached, release };
}

describe("a run keeps its own account's records when another account loads mid-run (code review 22 Nov 2026, rel-chainsearch-2-1)", () => {
  it('By a date: its checkpoint, result and clears all go to A', async () => {
    const s = useChainSearchStore();
    const held = holdFirstBatch();
    const run = s.startDeadline('A', {
      deadline: PLAN_START + 365 * 86400,
      minStops: 2,
      maxStops: 2,
      lastHi: 300,
      step: 1,
      ascendNeeded: false,
    });
    await held.reached;
    // The player loads alt B: the panels remount and check for B's unfinished run.
    await s.checkResumable('B');
    held.release();
    await run;
    expect(s.error).toBeNull();
    // Its kept result is built in the background: done before the next test's fresh records.
    await s.settleBackground();
    expect(writes.some(w => w.startsWith('checkpoint'))).toBe(true);
    expect(writes.some(w => w.startsWith('result'))).toBe(true);
    expect(writes.filter(w => !w.endsWith(' A'))).toEqual([]);
  });

  it('Fastest: its checkpoint and kept result go to A, and B has none', async () => {
    const s = useChainSearchStore();
    const held = holdFirstBatch();
    const run = s.startExhaustive('A', { lo: 200, hi: 299, step: 1, minAsc: 2, maxAsc: 2, minGap: 0 });
    await held.reached;
    await s.checkResumable('B');
    held.release();
    await run;
    expect(s.error).toBeNull();
    expect(await loadAnyCheckpoint('A')).not.toBeNull();
    expect(await loadAnyCheckpoint('B')).toBeNull();
    await s.settleBackground();
    expect(await listPendingSends('A')).toHaveLength(1);
    expect(await listPendingSends('B')).toHaveLength(0);
  });
});
