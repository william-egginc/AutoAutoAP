/**
 * Code review 22 Nov 2026, rel-ui-1: the egg-beta timed reload (App.vue `eggBetaBusy`, lib/eggBetaReload.ts) waits while
 * something is busy, and looks again the moment busy goes false. After a Fastest run ended, busy was false while its
 * kept result was still being built and while the run's own send uploaded, so a waiting reload fired mid-send: the
 * send was lost. Busy now holds from the run's end (`keepingResult`) through the end of its own send (`resultSending`,
 * set by `sendSubmission` for a run's own final send). The collector is a stub; nothing is posted anywhere real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Submission } from '@/search/submission';
import { computed, watch } from 'vue';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', async () => (await import('@/test/memoryDb')).memoryDbModule(db));

vi.mock('@/search/pool', () => ({
  createChainSearchPool: vi.fn(async () => ({
    size: 1,
    resize: () => 1,
    terminate: () => {},
    integrityWait: async () => null,
    evaluate: async (chains: number[][], progress?: (done: number, total: number) => void) => {
      const results = [];
      for (let i = 0; i < chains.length; i++) {
        results.push({ chain: chains[i], seconds: 100 * 86400 + chains[i][0], legs: [] });
        progress?.(i + 1, chains.length);
      }
      return { results };
    },
  })),
}));

/** The kept result's table build, held until the test lets it go. */
let gzGate: Promise<void> | null = null;
let gzCalls = 0;
vi.mock('@/search/progressSend', async orig => {
  const real = (await orig()) as typeof import('@/search/progressSend');
  return {
    ...real,
    gzipChunksCapped: async (...a: Parameters<typeof real.gzipChunksCapped>) => {
      gzCalls++;
      if (gzGate) await gzGate;
      return real.gzipChunksCapped(...a);
    },
  };
});

(globalThis as { __AAP_SUBMIT_URL__?: string }).__AAP_SUBMIT_URL__ = 'https://collector.invalid/submit';
const { useChainSearchStore } = await import('./chainSearch');
const { useInitialStateStore } = await import('./initialState');
const { useActionsStore } = await import('./actions');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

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

const BOX = { lo: 200, hi: 299, step: 1, minAsc: 2, maxAsc: 2, minGap: 0 };

beforeEach(() => {
  db.clear();
  gzGate = null;
  gzCalls = 0;
  installStubs();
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

describe("the egg-beta reload waits for a run's kept result and its own send (code review 22 Nov 2026, rel-ui-1)", () => {
  it("busy (as App's eggBetaBusy reads the store) holds from the run's end through the end of its send's upload", async () => {
    const s = useChainSearchStore();
    // App.vue: myRunsRunning (the store's isRunning, among others) || resultSending || keepingResult.
    const busy = computed(
      () => s.isRunning || s.resultSending || !!(s as unknown as { keepingResult?: boolean }).keepingResult
    );
    let releaseGz: () => void = () => {};
    gzGate = new Promise<void>(r => (releaseGz = r));
    let releaseUpload: () => void = () => {};
    const uploadGate = new Promise<void>(r => (releaseUpload = r));
    let uploading = false;
    let uploadDone = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url));
        if (u.pathname.endsWith('/submit')) return json({ ok: true, id: 'aaaa0001', uploadToken: 'tok1' });
        if (u.pathname.endsWith('/csv')) {
          uploading = true;
          await uploadGate;
          uploadDone = true;
          return json({ ok: true, bytes: 10 });
        }
        throw new Error('unexpected request ' + url);
      })
    );

    // Any moment busy is false before the upload has answered is a moment the reload could fire.
    let wentIdle = 0;
    const stop = watch(busy, b => void (b || uploadDone || wentIdle++), { flush: 'sync' });
    await s.startExhaustive('P', BOX);
    expect(s.error).toBeNull();
    expect(s.isRunning).toBe(false);
    expect(busy.value).toBe(true);

    // The panel sends the run's result as it ends (Find and submit); the kept build is still gzipping its table.
    const sent = s.sendSubmission({ schema: 6, chain: [...s.bestChain] } as unknown as Submission, 'rank,chain\n');
    await vi.waitFor(() => expect(gzCalls).toBeGreaterThan(0));
    releaseGz();
    await vi.waitFor(() => expect(uploading).toBe(true), { timeout: 5000 });
    expect(busy.value).toBe(true);
    releaseUpload();
    const res = await sent;
    expect(res.ok).toBe(true);
    stop();

    expect(wentIdle).toBe(0);
    await vi.waitFor(() => expect(busy.value).toBe(false));
  });

  it("a kept result's Send it now (sendPending) holds busy itself: the send inside it does not clear it early", async () => {
    const s = useChainSearchStore();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url));
        if (u.pathname.endsWith('/submit')) return json({ ok: true, id: 'aaaa0002', uploadToken: 'tok2' });
        if (u.pathname.endsWith('/csv')) return json({ ok: true, bytes: 10 });
        throw new Error('unexpected request ' + url);
      })
    );
    await s.startExhaustive('P', BOX);
    await vi.waitFor(() => expect(s.pendingSends).toHaveLength(1), { timeout: 5000 });
    let endedEarly = false;
    const stop = watch(
      () => s.resultSending,
      v => {
        // Still in sendPending (its kept row not yet dropped) when the hold went.
        if (!v && s.pendingSends.length === 1) endedEarly = true;
      },
      { flush: 'sync' }
    );
    const res = await s.sendPending(s.pendingSends[0].id, { nickname: '', sendCsv: true, sendDiagnostics: false });
    stop();
    expect(res.ok).toBe(true);
    expect(endedEarly).toBe(false);
    expect(s.resultSending).toBe(false);
  });
});
