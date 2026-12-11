/**
 * Code review 22 Nov 2026, rel-chainsearch-1-5 (R11.5): opening a saved run kept the last live run's end-of-run
 * recheck prices. `recheckPriced` is filled when a live run ends (the routes its own table did not price, priced on
 * its pool) and was emptied only when a run started, while `knownSeconds` falls back to it. So after a live run Y,
 * opening saved run X and sending it sent X's rechecks with Y's days, and the board dated them from X's start.
 * Now an opened run's send prices its rechecks from its own table only.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Submission } from '@/search/submission';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', () => ({
  saveMetadata: vi.fn(async (hash: string, key: string, value: unknown) => void db.set(`${hash}/${key}`, value)),
  loadMetadata: vi.fn((hash: string, key: string) => Promise.resolve(db.get(`${hash}/${key}`) ?? null)),
  hashID: vi.fn(async (id: string) => id),
}));
const evaluated: number[][][] = [];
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
        evaluated.push(chains.map(c => [...c]));
        progress?.(chains.length, chains.length);
        return { results: chains.map(c => ({ chain: c, seconds: 100 * 86400 + c[0], legs: [] })) };
      },
    })),
  };
});

/** Two of the player's plans on the board: one the opened run's table priced, one only the live run's end priced. */
const IN_OPENED = [240, 340, 490];
const ONLY_LIVE_END = [230, 330, 490];
const OPENED_BEST = [212, 280, 490];
const SUMMARY = {
  id: 'run1',
  version: 2,
  label: 'x',
  savedAt: 1,
  currentTE: 196,
  finalTE: 490,
  effort: 'balanced',
  seedChain: [],
  bestChain: OPENED_BEST,
  bestDays: 760.5,
  chainsPriced: 2,
  complete: true,
  settings: { effort: 'balanced', forceContinue: true, availability: null, deferShifts: true, timeOff: [] },
};
vi.mock('@/search/runLibrary', async () => {
  const real = await vi.importActual<typeof import('@/search/runLibrary')>('@/search/runLibrary');
  return {
    ...real,
    listRuns: async () => [SUMMARY],
    loadRun: async () => ({
      entries: [
        { key: OPENED_BEST.join(','), seconds: 760.5 * 86400, legs: [] },
        { key: IN_OPENED.join(','), seconds: 771.25 * 86400, legs: [] },
      ],
      bestLegs: [],
      runLog: [],
    }),
  };
});

vi.stubEnv('VITE_SUBMIT_URL', 'https://collector.test/submit');
const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');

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

function plan(id: string, chain: number[]) {
  const start = new Date(NOW - 2 * 86_400_000);
  return {
    id,
    chain,
    finalTE: 490,
    durationDays: 772,
    startLocal: start.toISOString().slice(0, 16).replace('T', ' '),
    timezone: 'UTC',
    currentTE: 0,
    window: null,
    holdShifts: true,
    // No A1 setting recorded (as rows sent before it existed): it matches either run's.
    submittedAt: start.toISOString(),
  };
}

/** Answers /mine with both plans and records each /submit body. */
function collector(): Submission[] {
  const submitted: Submission[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (path === '/mine') return reply({ count: 2, rows: [plan('a1', IN_OPENED), plan('a2', ONLY_LIVE_END)] });
      if (path === '/submit') {
        submitted.push(JSON.parse(String(init?.body)) as Submission);
        return reply({ ok: true, id: 'aaaa1111' });
      }
      throw new Error('unexpected request ' + path);
    })
  );
  return submitted;
}

beforeEach(() => {
  db.clear();
  evaluated.length = 0;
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
  // This browser has sent for the account before: it has its owner code, so the rechecks read /mine.
  backing.set('aap-owner:P', 'a'.repeat(32));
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

describe('an opened saved run sends its own rechecks (code review 22 Nov 2026, rel-chainsearch-1-5)', () => {
  it("not the days the last live run priced at its end", async () => {
    const submitted = collector();
    const store = useChainSearchStore();
    store.setLegSpillOpener(async () => null);
    await store.startExhaustive('P', SPACE, { recheck: true });
    expect(store.error).toBeNull();
    // The live run's end priced the plan its table did not have, on its own pool.
    expect(evaluated.some(batch => batch.some(c => c.join(',') === ONLY_LIVE_END.join(',')))).toBe(true);

    await store.refreshSavedRuns('P');
    expect(await store.openSavedRun('P', 'run1')).toBe(true);
    await store.sendSubmission({ schema: 6, chain: OPENED_BEST, finalTE: 490 } as unknown as Submission);
    expect(submitted).toHaveLength(1);
    // Only the plan the opened run's own table priced, with its days; never the live run's price for the other.
    expect(submitted[0].rechecks).toEqual([{ chain: IN_OPENED, days: 771.25 }]);
  });
});
