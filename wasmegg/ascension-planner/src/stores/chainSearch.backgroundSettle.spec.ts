/**
 * Code review 22 Nov 2026, rel-chainsearch-2-2 and 2-9: work a finished run left going in the background read the store
 * after the next run had reset it.
 *  - 2-2: a big run's full CSV streams from live state, so a Full sweep queue's next chain (or a new Find) starting a
 *    second later emptied what it read: the file came out blank or failed.
 *  - 2-9: the kept result's build (`keepFinishedResult`) reads the run's answer when its turn comes; a next run that had
 *    already started left it nothing to keep.
 * A run now waits for both (`settleBackground`) before it resets anything. The collector is a stub; nothing is posted
 * anywhere real.
 */
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Submission } from '@/search/submission';
import type { BigCsvSink, BigCsvSource } from '@/search/bigCsvUpload';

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

/** Two boxes of a queue: 100 routes each, from a different hundred. */
const BOX1 = { lo: 200, hi: 299, step: 1, minAsc: 2, maxAsc: 2, minGap: 0 };
const BOX2 = { lo: 300, hi: 399, step: 1, minAsc: 2, maxAsc: 2, minGap: 0 };

function memorySink(into: Uint8Array[]): BigCsvSink {
  return {
    write: b => void into.push(b.slice()),
    close: (): BigCsvSource => {
      const all = new Uint8Array(into.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of into) {
        all.set(p, at);
        at += p.length;
      }
      return { size: all.length, read: (a, n) => all.slice(a, a + n) };
    },
  };
}

/** Lets the store's own awaits run (each `await` in a start is a turn of the microtask queue, IndexedDB a few). */
const settle = () => new Promise<void>(r => setTimeout(r, 20));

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

describe('the next run waits for the last run\'s background work (code review 22 Nov 2026, rel-chainsearch-2-2, 2-9)', () => {
  it("2-9: box 1's kept result is still being built when box 2 starts: box 1 is kept as box 1, then box 2 is kept too", async () => {
    const s = useChainSearchStore();
    let release: () => void = () => {};
    gzGate = new Promise<void>(r => (release = r));
    await s.startExhaustive('P', BOX1);
    expect(s.error).toBeNull();
    const box1Best = [...s.bestChain];
    expect(box1Best[0]).toBe(200);
    await vi.waitFor(() => expect(gzCalls).toBeGreaterThan(0));

    // The queue starts box 2 while box 1's table is still gzipping.
    const box2 = s.startExhaustive('P', BOX2);
    await settle();
    expect(s.isRunning).toBe(false);
    expect([...s.bestChain]).toEqual(box1Best);
    release();
    await box2;
    expect(s.bestChain[0]).toBe(300);

    await vi.waitFor(() => expect(s.pendingSends).toHaveLength(2), { timeout: 5000 });
    const firsts = s.pendingSends.map(p => (p.payload as { chain?: number[] }).chain?.[0]).sort();
    expect(firsts).toEqual([200, 300]);
  });

  it("2-2: a big run's full CSV is still being made when the next box starts: the file is that run's routes", async () => {
    const s = useChainSearchStore();
    await s.startExhaustive('P', BOX1);
    expect(s.error).toBeNull();
    // Box 1's own kept result is done before its send, as a send waits for it.
    await vi.waitFor(() => expect(s.pendingSends).toHaveLength(1), { timeout: 5000 });

    const parts: Uint8Array[] = [];
    let uploadAsked = false;
    let openSink: (() => void) | null = null;
    s.setBigCsvPlatform({
      auto: true,
      sink: async () => {
        // A big gzip is slow: the queue's next box starts meanwhile.
        await new Promise<void>(r => (openSink = r));
        return memorySink(parts);
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url));
        if (u.pathname.endsWith('/submit')) return json({ ok: true, id: 'aaaa0001', uploadToken: 'tok1' });
        if (u.pathname.endsWith('/csv')) return json({ ok: true, bytes: 10 });
        // Not on this collector: what matters here is the file made before the upload.
        if (u.pathname.endsWith('/bigcsv/start')) return (uploadAsked = true), json({ error: 'no store' }, 503);
        throw new Error('unexpected request ' + url);
      })
    );
    const payload = { schema: 6, chain: [...s.bestChain], chainsPriced: 150_000 } as unknown as Submission;
    await s.sendSubmission(payload, 'rank,chain\n');
    await vi.waitFor(() => expect(openSink).not.toBeNull());

    const box2 = s.startExhaustive('P', BOX2);
    await settle();
    expect(s.isRunning).toBe(false);
    openSink!();
    await box2;
    expect(s.bestChain[0]).toBe(300);

    // The file is made and its upload tried, or it failed.
    await vi.waitFor(() => expect(uploadAsked || s.bigCsvState?.state === 'failed').toBe(true), { timeout: 5000 });
    expect(s.bigCsvState?.message ?? '').not.toMatch(/did not upload/);
    expect(uploadAsked).toBe(true);
    const text = gunzipSync(Buffer.concat(parts.map(p => Buffer.from(p)))).toString('utf8');
    // Box 1's routes ("200 490" ...), none of box 2's.
    expect(text).toMatch(/chains priced 100\b/);
    expect(text).toMatch(/,2\d\d 490,/);
    expect(text).not.toMatch(/,3\d\d 490,/);
  });
});
