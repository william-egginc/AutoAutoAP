/**
 * Code review 22 Nov 2026, rel-search-4: Stop on the start-time sweep (Find the best start time) did nothing while its
 * pool was still starting. stopStartSweep terminated `startSweepPool`, which was still null, and the sweep then priced
 * every start anyway. Now a Stop pressed before the pool is ready ends the sweep as stopped, and the new pool is let go.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/lib/storage/db', () => ({
  saveMetadata: vi.fn(async () => undefined),
  loadMetadata: vi.fn(async () => null),
  hashID: vi.fn(async (id: string) => id),
}));

const terminated = vi.fn();
const evaluatedStarts = vi.fn();
let releasePool: (() => void) | null = null;
vi.mock('@/search/pool', async () => {
  const real = await vi.importActual<typeof import('@/search/pool')>('@/search/pool');
  return {
    WorkerLostError: real.WorkerLostError,
    // The pool takes its time to start: it answers when the test says so.
    createChainSearchPool: vi.fn(
      () =>
        new Promise(resolve => {
          releasePool = () =>
            resolve({
              size: 1,
              resize: () => 1,
              terminate: terminated,
              hurry: () => {},
              integrityWait: async () => null,
              evaluateStarts: async (_chain: number[], starts: number[]) => {
                evaluatedStarts();
                return starts.map(() => 100 * 86400);
              },
            });
        })
    ),
  };
});

const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');

const SAVE_AT = 1_790_000_000;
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

beforeEach(() => {
  terminated.mockClear();
  evaluatedStarts.mockClear();
  releasePool = null;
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
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SAVE_AT * 1000 + 3600_000);
  setActivePinia(createPinia());
  useChainSearchStore().pinPlanStart(SAVE_AT + 600);
  loadSave(196);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Stop on the start-time sweep while its pool is starting (code review 22 Nov 2026, rel-search-4)', () => {
  it('prices nothing, lets the new pool go and ends the sweep as stopped', async () => {
    const store = useChainSearchStore();
    const run = store.findBestStart([200, 300], { days: 1, stepMinutes: 60 });
    await vi.waitFor(() => expect(releasePool).not.toBeNull());
    expect(store.startSweepRunning).toBe(true);
    store.stopStartSweep();
    releasePool!();
    await run;
    expect(evaluatedStarts).not.toHaveBeenCalled();
    expect(terminated).toHaveBeenCalled();
    expect(store.startSweep?.stoppedEarly).toBe(true);
    expect(store.startSweepRunning).toBe(false);
    expect(store.error).toBeNull();
  });
});
