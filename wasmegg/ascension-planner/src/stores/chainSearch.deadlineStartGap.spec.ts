/**
 * Code review 22 Nov 2026, rel-chainsearch-2-6: between prepare and run, `busy` was false while runDeadline opened its
 * leg spill (`restoreLegSpill`), so a second By a date run could start in that gap (the step-away countdown's carry-on,
 * or a click in the other box). `preparing` now holds over that await.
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
const { LegSpill, MemorySpillBackend } = await import('@/search/legSpill');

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

describe('the gap while a By a date run opens its spill (code review 22 Nov 2026, rel-chainsearch-2-6)', () => {
  it('the store is busy, so a second run cannot start in it', async () => {
    const store = useChainSearchStore();
    loadSave(196);
    let open: (() => void) | null = null;
    let busyWhileOpening: boolean | null = null;
    store.setLegSpillOpener(async () => {
      busyWhileOpening = store.busy;
      await new Promise<void>(r => (open = r));
      return new LegSpill(new MemorySpillBackend(), 'UTC');
    });
    const first = store.startDeadline('P', spec());
    await vi.waitFor(() => expect(open).not.toBeNull());
    expect(busyWhileOpening).toBe(true);
    expect(store.busy).toBe(true);
    open!();
    await first;
    expect(store.error).toBeNull();
    expect(store.busy).toBe(false);
    expect(store.preparing).toBe(false);
  });
});
