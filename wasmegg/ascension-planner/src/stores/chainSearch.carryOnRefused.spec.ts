/**
 * Code review 22 Nov 2026, rel-chainsearch-1-6: a refused carry-on left its best-so-far row (and phone link) for the
 * next fresh run to take. A By a date run whose stored save was pruned says "Press Run again", and the fresh run's
 * final send then carried `replaces: <the old row>`. A refusal now drops what the carry-on had read.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { DeadlineOutcome, DeadlineRoute, DeadlineSpec } from '@/search/deadline';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', async () => (await import('@/test/memoryDb')).memoryDbModule(db));

vi.mock('@/search/pool', () => ({
  createChainSearchPool: vi.fn(async () => ({
    size: 1,
    resize: () => {},
    terminate: () => {},
    evaluate: async () => ({ results: [] }),
    integrityWait: async () => null,
  })),
}));

/** The deadline search itself, replaced: these tests are about what goes around it. */
let stopEarly = false;
vi.mock('@/search/deadline', async orig => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runDeadlineSearch: vi.fn(async (spec: DeadlineSpec): Promise<DeadlineOutcome> => {
      const first = Math.floor(spec.currentTE) + 1;
      const route: DeadlineRoute = {
        chain: [first, first + 20],
        reachAt: spec.planStart + 30 * 86400,
        ascendAt: spec.planStart + 30 * 86400,
        spare: 0,
        legs: [],
      };
      return {
        routes: [route],
        byStops: new Map([[2, route]]),
        step: 1,
        shapes: 1,
        priced: 1,
        stoppedEarly: stopEarly,
        all: new (real.PricedRoutes as new () => DeadlineOutcome['all'])(),
      };
    }),
  };
});

const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');
const { saveDeadlineCheckpoint, loadDeadlineCheckpoint } = await import('@/search/deadlineStore');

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

function earned(te: number) {
  const c = Math.min(98, te);
  const i = Math.min(98, te - c);
  return { curiosity: c, integrity: i, humility: te - c - i, resilience: 0, kindness: 0 };
}
/** A loaded save at `te`, and the planner's "now" on it. */
function loadSave(te: number): void {
  const iss = useInitialStateStore();
  const e = earned(te);
  iss.rawBackup = { approxTime: SAVE_AT, farms: [], virtue: { eovEarned: [e.curiosity, e.integrity, e.humility, 0, 0] }, game: {} } as never;
  iss.initialTeEarned = e;
  iss.epicResearchLevels = { cheaper_research: 1 } as never;
  const a = useActionsStore();
  a.actions[0].endState = { ...a.actions[0].endState, teEarned: e };
  a._initialSnapshot = { ...a.initialSnapshot, teEarned: e };
}
function spec() {
  return { deadline: PLAN_START + 365 * 86400, minStops: 2, maxStops: 2, lastHi: 300, step: 1, ascendNeeded: false };
}

beforeEach(() => {
  db.clear();
  stopEarly = false;
  installStubs();
  setActivePinia(createPinia());
  useChainSearchStore().pinPlanStart(PLAN_START);
});
afterEach(() => vi.unstubAllGlobals());

describe('a refused By a date carry-on (code review 22 Nov 2026, rel-chainsearch-1-6)', () => {
  it("leaves no best-so-far row for the next fresh run to replace", async () => {
    const store = useChainSearchStore();
    loadSave(196);
    // A run stopped part-way, with a best so far on the board, whose stored save is gone.
    stopEarly = true;
    await store.startDeadline('P', spec());
    expect(store.error).toBeNull();
    const cp = (await loadDeadlineCheckpoint('P'))!;
    expect(cp).not.toBeNull();
    (cp as unknown as Record<string, unknown>).provisional = { id: 'aaaa0001', nickname: '', at: 1 };
    (cp as unknown as Record<string, unknown>).inputsKey = 'pruned-save';
    await saveDeadlineCheckpoint('P', cp);
    store.provisionalRows = { fastest: null, deadline: null };
    await store.resumeDeadline('P');
    expect(store.error).toMatch(/Press Run again/);
    // The fresh run the player then starts.
    stopEarly = false;
    await store.startDeadline('P', spec());
    expect(store.error).toBeNull();
    expect(store.provisionalRows.deadline).toBeNull();
  });
});
