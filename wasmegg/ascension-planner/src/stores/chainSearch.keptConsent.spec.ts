/**
 * Code review 22 Nov 2026, rel-chainsearch-1-7: keepFinishedResult read the player's yes before its CSV awaits and
 * stored it after, so a withdrawal while the table gzipped still recorded the old yes, and after a reload "Send it now"
 * sent under the withdrawn name with one press. The yes is read again after the awaits now.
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

/** The kept result's table build, held until the test lets it go. */
let gzGate: Promise<void> | null = null;
let gzCalled = false;
vi.mock('@/search/progressSend', async orig => {
  const real = (await orig()) as typeof import('@/search/progressSend');
  return {
    ...real,
    gzipChunksCapped: async (...a: Parameters<typeof real.gzipChunksCapped>) => {
      gzCalled = true;
      if (gzGate) await gzGate;
      return real.gzipChunksCapped(...a);
    },
  };
});

(globalThis as { __AAP_SUBMIT_URL__?: string }).__AAP_SUBMIT_URL__ = 'https://collector.invalid/submit';
const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');
const consent = await import('@/composables/useConsent');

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
  gzGate = null;
  gzCalled = false;
  installStubs();
  setActivePinia(createPinia());
  useChainSearchStore().pinPlanStart(PLAN_START);
});
afterEach(() => vi.unstubAllGlobals());

describe('a withdrawal while the finished result is kept (code review 22 Nov 2026, rel-chainsearch-1-7)', () => {
  it("the kept result has no yes, so Send it now asks again", async () => {
    const store = useChainSearchStore();
    loadSave(196);
    consent.setConsent('leaderboard', true);
    store.submitsWhenDone = true;
    let release: () => void = () => {};
    gzGate = new Promise<void>(r => (release = r));
    await store.startDeadline('P', spec());
    expect(store.error).toBeNull();
    // The result's table is being gzipped; the player unticks the agreement.
    await vi.waitFor(() => expect(gzCalled).toBe(true));
    consent.setConsent('leaderboard', false);
    expect(store.submitsWhenDone).toBe(false);
    release();
    await vi.waitFor(() => expect(store.pendingSends).toHaveLength(1), { timeout: 5000 });
    expect(store.pendingSends[0].consent).toBeNull();
  });

  it('without a withdrawal the yes is kept with it', async () => {
    const store = useChainSearchStore();
    loadSave(196);
    consent.setConsent('leaderboard', true);
    store.submitsWhenDone = true;
    await store.startDeadline('P', spec());
    await vi.waitFor(() => expect(store.pendingSends).toHaveLength(1), { timeout: 5000 });
    expect(store.pendingSends[0].consent).not.toBeNull();
  });
});
