/**
 * Code review 22 Nov 2026, rel-chainsearch-1-2 (R11.1): opening a saved run kept the last live run's leg spill.
 * `openSavedRun` replaced the cache but not `legSpills.fastest`, so the opened run's full CSV (`streamFullCsv`) and
 * its uploaded table asked that spill for every route without legs in memory, by route key, and carried the other
 * run's per-ascension rows; and `spillNew` wrote the opened run's legs into the live run's spill. Now an opened run
 * lets go of the page's spill (closed once nothing reads it) and its files carry only its own detail.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', () => ({
  saveMetadata: vi.fn(async (hash: string, key: string, value: unknown) => void db.set(`${hash}/${key}`, value)),
  loadMetadata: vi.fn((hash: string, key: string) => Promise.resolve(db.get(`${hash}/${key}`) ?? null)),
  hashID: vi.fn(async (id: string) => id),
}));
vi.mock('@/search/pool', async () => {
  const real = await vi.importActual<typeof import('@/search/pool')>('@/search/pool');
  return {
    WorkerLostError: real.WorkerLostError,
    createChainSearchPool: vi.fn(async () => ({
      size: 1,
      resize: () => 1,
      terminate: () => {},
      hurry: () => {},
      integrityWait: async () => null,
      workerHeaps: () => [],
      evaluate: async (chains: number[][], progress?: (done: number, total: number) => void) => {
        progress?.(chains.length, chains.length);
        // Every priced route has one ascension of detail, so with a budget of 1 most of it lives on the spill only.
        const legs = (c: number[]) => [{ endTE: c[c.length - 1], startTime: 0, endTime: 86400, durationSeconds: 86400, shifts: [] }];
        return { results: chains.map(c => ({ chain: c, seconds: 100 * 86400 + c[0], legs: legs(c) })) };
      },
    })),
  };
});

/** A route the live run spilled, which the opened run also priced but kept no detail for. */
const SHARED = '205,490';
/** The opened run's own route with its detail in memory. */
const OWN = '212,280,490';
const OWN_LEG = { endTE: 490, startTime: 0, endTime: 7 * 86400, durationSeconds: 7 * 86400, shifts: [] };
vi.mock('@/search/runLibrary', async () => {
  const real = await vi.importActual<typeof import('@/search/runLibrary')>('@/search/runLibrary');
  return {
    ...real,
    listRuns: async () => [
      {
        id: 'run1',
        version: 2,
        label: 'x',
        savedAt: 1,
        currentTE: 196,
        finalTE: 490,
        effort: 'balanced',
        seedChain: [],
        bestChain: [212, 280, 490],
        bestDays: 300,
        chainsPriced: 2,
        complete: true,
      },
    ],
    loadRun: async () => ({
      entries: [
        { key: OWN, seconds: 300 * 86400, legs: [OWN_LEG] },
        { key: SHARED, seconds: 310 * 86400, legs: [] },
      ],
      bestLegs: [OWN_LEG],
      runLog: [],
    }),
  };
});

const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');
const { LegSpill, MemorySpillBackend } = await import('@/search/legSpill');

const SAVE_AT = 1_790_000_000;
const NOW = SAVE_AT * 1000 + 3600_000;
function loadSave(te: number): void {
  const iss = useInitialStateStore();
  const e = { curiosity: Math.min(98, te), integrity: te - Math.min(98, te), humility: 0, resilience: 0, kindness: 0 };
  iss.rawBackup = { approxTime: SAVE_AT, farms: [], virtue: { eovEarned: [e.curiosity, e.integrity, 0, 0, 0] }, game: {} } as never;
  iss.initialTeEarned = e;
  iss.epicResearchLevels = { cheaper_research: 1 } as never;
  const a = useActionsStore();
  a.actions[0].endState = { ...a.actions[0].endState, teEarned: e };
  a._initialSnapshot = { ...a.initialSnapshot, teEarned: e };
}
const SPACE = { lo: 200, hi: 299, step: 1, minAsc: 2, maxAsc: 2 };

beforeEach(() => {
  db.clear();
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
  vi.stubGlobal('location', { origin: 'https://example.test' });
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  setActivePinia(createPinia());
  useChainSearchStore().pinPlanStart(SAVE_AT + 600);
  loadSave(196);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("an opened saved run's files never read or write the last run's leg spill (code review 22 Nov 2026, rel-chainsearch-1-2)", () => {
  it('its full CSV asks the old spill nothing, writes nothing to it, and the old spill is closed', async () => {
    const spills: InstanceType<typeof LegSpill>[] = [];
    const store = useChainSearchStore();
    store.setLegSpillOpener(async () => {
      const s = new LegSpill(new MemorySpillBackend(), 'UTC');
      spills.push(s);
      return s;
    });
    store.legDetailBudget = 1;
    await store.startExhaustive('P', SPACE);
    expect(store.error).toBeNull();
    expect(spills).toHaveLength(1);
    const old = spills[0];
    expect(old.has(SHARED)).toBe(true);
    const tails = vi.spyOn(old, 'tails');
    const put = vi.spyOn(old, 'put');
    const close = vi.spyOn(old, 'close');

    await store.refreshSavedRuns('P');
    expect(await store.openSavedRun('P', 'run1')).toBe(true);
    let csv = '';
    for await (const chunk of store.streamFullCsv('fastest')) csv += chunk;
    expect(csv).toContain('212');
    expect(tails).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalled();
  });
});
