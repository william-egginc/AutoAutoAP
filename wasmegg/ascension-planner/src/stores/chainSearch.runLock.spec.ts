/**
 * Code review 22 Nov 2026, rel-chainsearch-2-5: a run lock asked for while another tab holds it was granted after this
 * run had ended, then held for good: the request had no signal and dropRunLock released nothing while it was queued.
 * The other tab's later runs then had no freeze protection, and a crash there read as "running in another tab". Now the
 * queued request is withdrawn when the run ends.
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

const RUN_LOCK = 'ascension-planner:chain-search';

/** navigator.locks with the run lock exclusive, as two tabs share it (`holder`: who has it now). Any other lock (the
 *  run-save index's) is granted at once. */
class FakeLocks {
  holder: string | null = null;
  /** Grants to this tab so far. */
  granted = 0;
  queue: { cb: () => unknown; done: (v?: unknown) => void; signal?: AbortSignal }[] = [];
  async query(): Promise<{ held: { name: string }[] }> {
    return { held: this.holder ? [{ name: RUN_LOCK }] : [] };
  }
  request(name: string, a: unknown, b?: unknown): Promise<unknown> {
    const cb = (typeof a === 'function' ? a : b) as () => unknown;
    if (name !== RUN_LOCK) return Promise.resolve().then(cb);
    const signal = typeof a === 'function' ? undefined : (a as { signal?: AbortSignal } | undefined)?.signal;
    return new Promise<unknown>((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
      const entry = { cb, done: resolve, signal };
      signal?.addEventListener('abort', () => {
        const i = this.queue.indexOf(entry);
        if (i >= 0) {
          this.queue.splice(i, 1);
          reject(new DOMException('aborted', 'AbortError'));
        }
      });
      this.queue.push(entry);
      this.next();
    });
  }
  /** The other tab takes the lock and keeps it until `release`. */
  otherTabHolds(): void {
    this.holder = 'other';
  }
  release(): void {
    this.holder = null;
    this.next();
  }
  private next(): void {
    if (this.holder) return;
    const e = this.queue.shift();
    if (!e) return;
    this.holder = 'this';
    this.granted++;
    void Promise.resolve(e.cb()).then(() => {
      this.holder = null;
      e.done();
      this.next();
    });
  }
}

let locks: FakeLocks;
beforeEach(() => {
  db.clear();
  memoryStorage();
  locks = new FakeLocks();
  vi.stubGlobal('navigator', { hardwareConcurrency: 4, locks });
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

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('the run lock while another tab holds it (code review 22 Nov 2026, rel-chainsearch-2-5)', () => {
  it('a run that ends before the lock is free withdraws its request: the lock is not taken and held for good', async () => {
    locks.otherTabHolds();
    const store = useChainSearchStore();
    await store.startExhaustive('P', SPACE);
    expect(store.error).toBeNull();
    expect(store.isRunning).toBe(false);
    // The other tab lets go after this run ended.
    locks.release();
    await flush();
    expect(locks.holder).toBeNull();
    expect(locks.queue).toHaveLength(0);
  });

  it('a run with the lock free holds it while it runs and lets it go at its end', async () => {
    const store = useChainSearchStore();
    await store.startExhaustive('P', SPACE);
    await flush();
    expect(locks.granted).toBe(1);
    expect(locks.holder).toBeNull();
  });
});
