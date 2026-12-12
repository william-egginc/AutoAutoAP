/**
 * QA 11 Dec 2026 (addendum, qa-34e53655e): an opened saved run's CSV header said "final target 490", the page's target box now,
 * where the run's own target was 330. Both CsvMeta builders read the opened run's own finalTE. Mocks and setup as
 * chainSearch.openedRunSpill.spec.ts.
 */
import { readFileSync } from 'node:fs';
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

vi.mock('@/search/runLibrary', async () => {
  const real = await vi.importActual<typeof import('@/search/runLibrary')>('@/search/runLibrary');
  const leg = { endTE: 330, startTime: 0, endTime: 7 * 86400, durationSeconds: 7 * 86400, shifts: [] };
  return {
    ...real,
    listRuns: async () => [
      { id: 'runA', version: 2, label: 'A', savedAt: 1, currentTE: 162, finalTE: 330, effort: 'balanced', seedChain: [], bestChain: [212, 330], bestDays: 300, chainsPriced: 1, complete: true },
    ],
    loadRun: async () => ({ entries: [{ key: '212,330', seconds: 300 * 86400, legs: [leg] }], bestLegs: [leg], runLog: [] }),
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

describe('an opened saved run\'s CSV header says the run\'s own target (QA, 11 Dec 2026)', () => {
  it('"# current TE 162 -> final target 330", while the page\'s target box reads 490', async () => {
    const store = useChainSearchStore();
    store.finalTE = 490;
    await store.refreshSavedRuns('P');
    expect(await store.openSavedRun('P', 'runA')).toBe(true);
    store.finalTE = 490;
    let csv = '';
    for await (const chunk of store.streamFullCsv('fastest')) csv += chunk;
    expect(csv).toMatch(/# current TE 162 -> final target 330\b/);
    expect(csv).not.toMatch(/final target 490/);
  });
  it('both CsvMeta builders read the opened run\'s finalTE and fall back to the box', () => {
    const src = readFileSync(new URL('./chainSearch.ts', import.meta.url), 'utf8');
    expect(src.match(/final: openedRun\.value\?\.finalTE \?\? finalTE\.value/g)?.length).toBe(2);
  });
});
