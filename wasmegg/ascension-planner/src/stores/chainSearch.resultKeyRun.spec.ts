/**
 * Code review 22 Nov 2026, rel-chainsearch-1-4: the sent-result key (`resultKey`) read the LIVE target, start TE, Hold
 * shifts and silo trick. A Setup change after a send unlocked Submit and stranded the kept copy ("wasn't sent"). It keys
 * on the run's own values now, which equal the live ones at a run's end, so records already written still match.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', () => ({
  saveMetadata: vi.fn(async (hash: string, key: string, value: unknown) => void db.set(`${hash}/${key}`, value)),
  loadMetadata: vi.fn(async (hash: string, key: string) => db.get(`${hash}/${key}`) ?? null),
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
      evaluate: async (chains: number[][], progress?: (done: number, total: number) => void) => {
        progress?.(chains.length, chains.length);
        return { results: chains.map(c => ({ chain: c, seconds: 100 * 86400 + c[0], legs: [] })) };
      },
    })),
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

const SPACE = { lo: 200, hi: 299, step: 1, minAsc: 2, maxAsc: 2 };

function memoryStorage(): void {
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
}

beforeEach(() => {
  db.clear();
  memoryStorage();
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubEnv('VITE_SUBMIT_URL', 'https://collector.test/submit');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SAVE_AT * 1000 + 3600_000);
  setActivePinia(createPinia());
  useChainSearchStore().pinPlanStart(SAVE_AT + 600);
  loadSave(196);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a sent result stays sent when Setup changes after the run (code review 22 Nov 2026, rel-chainsearch-1-4)', () => {
  it('Hold shifts, the silo trick and the target flipped after a send leave Submit locked', async () => {
    const store = useChainSearchStore();
    await store.startExhaustive('P', SPACE);
    expect(store.error).toBeNull();
    expect(store.bestDays).toBeGreaterThan(0);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, id: 'aaaa0001' }), { status: 200, headers: { 'content-type': 'application/json' } }))
    );
    const payload = store.buildRunSubmission('');
    expect(payload).not.toBeNull();
    const res = await store.sendSubmission(payload!);
    expect(res.ok).toBe(true);
    expect(store.alreadySubmitted).toBe(true);
    const key = store.safeResultKey();
    store.deferShifts = !store.deferShifts;
    expect(store.safeResultKey()).toBe(key);
    expect(store.alreadySubmitted).toBe(true);
    store.siloTrick = !store.siloTrick;
    expect(store.alreadySubmitted).toBe(true);
    store.finalTE = store.finalTE + 10;
    expect(store.alreadySubmitted).toBe(true);
  });
});
