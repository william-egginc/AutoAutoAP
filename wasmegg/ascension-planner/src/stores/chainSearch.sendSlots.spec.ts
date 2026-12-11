/**
 * A send that finishes late must not clear a newer send's slot (code review 22 Nov 2026):
 *  - rel-chainsearch-2-3: a full-CSV upload finishing cleared `bigCsvRow` whatever row it was, so the next big run's
 *    full CSV was never sent.
 *  - rel-chainsearch-2-7: postTable cleared `pendingTable` on success even when a newer send had replaced it, and any
 *    Fastest final send emptied the slot even when it held By a date's table.
 * The collector is a stub; nothing is posted anywhere real.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Submission } from '@/search/submission';
import type { BigCsvSink, BigCsvSource } from '@/search/bigCsvUpload';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function memoryStorage() {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  });
}

async function store() {
  vi.stubEnv('VITE_SUBMIT_URL', 'https://collector.test/submit');
  vi.resetModules();
  setActivePinia(createPinia());
  const { useChainSearchStore } = await import('./chainSearch');
  return useChainSearchStore();
}

function memorySink(): BigCsvSink {
  const parts: Uint8Array[] = [];
  return {
    write: b => void parts.push(b.slice()),
    close: (): BigCsvSource => {
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      return { size: all.length, read: (a, n) => all.slice(a, a + n) };
    },
  };
}

beforeAll(async () => {
  await import('./chainSearch');
}, 60_000);
afterAll(() => vi.resetModules());
beforeEach(() => {
  vi.unstubAllGlobals();
  memoryStorage();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a finishing full-CSV upload leaves the next run's row (code review 22 Nov 2026, rel-chainsearch-2-3)", () => {
  it("the second big run's full CSV is still sent once the first one's upload ends", async () => {
    const s = await store();
    let releaseFirst: (() => void) | null = null;
    let sinks = 0;
    s.setBigCsvPlatform({
      auto: true,
      sink: async () => {
        // The first big run's file is slow to start (a big gzip): the second run's send lands meanwhile.
        if (sinks++ === 0) await new Promise<void>(r => (releaseFirst = r));
        return memorySink();
      },
    });
    const started: string[] = [];
    let n = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url));
        if (u.pathname.endsWith('/submit')) {
          n++;
          return json({ ok: true, id: `aaaa000${n}`, uploadToken: `tok${n}` });
        }
        if (u.pathname.endsWith('/csv')) return json({ ok: true, bytes: 10 });
        if (u.pathname.endsWith('/bigcsv/start')) {
          started.push(u.searchParams.get('id') ?? '');
          // Not on this collector: the KV CSV stands, and the row is done with.
          return json({ error: 'no store' }, 503);
        }
        throw new Error('unexpected request ' + url);
      })
    );
    const big = (chain: number[]) => ({ schema: 6, chain, chainsPriced: 150_000 }) as unknown as Submission;
    await s.sendSubmission(big([212, 280, 490]), 'rank,chain\n');
    await vi.waitFor(() => expect(releaseFirst).not.toBeNull());
    await s.sendSubmission(big([213, 281, 490]), 'rank,chain\n');
    releaseFirst!();
    await vi.waitFor(() => expect(started).toEqual(['aaaa0001', 'aaaa0002']), { timeout: 5000 });
  });
});

describe("a finishing table upload leaves a newer send's table (code review 22 Nov 2026, rel-chainsearch-2-7)", () => {
  it("a Retry the table that lands after a newer send keeps the newer send's table", async () => {
    const s = await store();
    const older = { source: 'deadline' as const, url: 'https://collector.test/csv?id=aaaa0001', token: 't1', body: new ArrayBuffer(10) };
    const newer = { source: 'fastest' as const, url: 'https://collector.test/csv?id=aaaa0002', token: 't2', body: new ArrayBuffer(10) };
    s.pendingTable = older;
    let answer: ((r: Response) => void) | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(r => (answer = r)))
    );
    const retry = s.retryTable('deadline');
    await vi.waitFor(() => expect(answer).not.toBeNull());
    // A newer send's table takes the slot while the older one is still uploading.
    s.pendingTable = newer;
    answer!(json({ ok: true, bytes: 10 }));
    await retry;
    expect(s.pendingTable?.url).toBe(newer.url);
  });

  it("a Fastest final send leaves By a date's table waiting for its Retry", async () => {
    const s = await store();
    s.pendingTable = { source: 'deadline', url: 'https://collector.test/csv?id=aaaa0001', token: 't1', body: new ArrayBuffer(10) };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ ok: true, id: 'aaaa0002' }))
    );
    await s.sendSubmission({ schema: 6, chain: [212, 280, 490] } as unknown as Submission);
    expect(s.pendingTable?.source).toBe('deadline');
  });
});
