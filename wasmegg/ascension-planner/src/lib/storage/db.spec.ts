import { afterEach, describe, expect, it, vi } from 'vitest';
import { deletePlanFromLibrary, saveMetadata, savePlanToLibrary } from './db';

/** Just enough of IndexedDB for one put: the test fires the put's success and the commit itself. */
function fakeIDB() {
  const tx: Record<string, unknown> & { oncomplete?: () => void; onabort?: () => void } = {};
  const request: { onsuccess?: () => void; onerror?: () => void; error: null } = { error: null };
  tx.objectStore = () => ({ put: () => request });
  const db = { transaction: () => tx, objectStoreNames: { contains: () => true }, close: () => {} };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const r: { result: unknown; onsuccess?: () => void } = { result: db };
      queueMicrotask(() => r.onsuccess?.());
      return r;
    },
  });
  return { tx, request };
}

const tick = () => new Promise(r => setTimeout(r, 0));

describe('saveMetadata', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('resolves when the transaction commits, not when the put succeeds', async () => {
    const { tx, request } = fakeIDB();
    let done = false;
    const p = saveMetadata('h', 'k', { a: 1 }).then(() => (done = true));
    await tick();
    request.onsuccess?.();
    await tick();
    expect(done).toBe(false);
    tx.oncomplete?.();
    await p;
    expect(done).toBe(true);
  });

  it('rejects when the transaction aborts after the put succeeded', async () => {
    const { tx, request } = fakeIDB();
    const p = saveMetadata('h', 'k', { a: 1 });
    await tick();
    request.onsuccess?.();
    tx.onabort?.();
    await expect(p).rejects.toThrow(/aborted/);
  });
});

/** The plan library's writes, the same rule (code review 22 Nov 2026, rel-state-7): done when the transaction commits. */
describe('savePlanToLibrary and deletePlanFromLibrary', () => {
  afterEach(() => vi.unstubAllGlobals());
  function fakePlans() {
    const tx: Record<string, unknown> & { oncomplete?: () => void; onabort?: () => void; onerror?: () => void } = {};
    const request: { onsuccess?: () => void; onerror?: () => void; error: null } = { error: null };
    tx.objectStore = () => ({ put: () => request, delete: () => request });
    const db = { transaction: () => tx, objectStoreNames: { contains: () => true }, close: () => {} };
    vi.stubGlobal('indexedDB', {
      open: () => {
        const r: { result: unknown; onsuccess?: () => void } = { result: db };
        queueMicrotask(() => r.onsuccess?.());
        return r;
      },
    });
    return { tx, request };
  }
  const plan = { id: 'p1', timestamp: 1 } as never;
  for (const [name, run] of [
    ['savePlanToLibrary', () => savePlanToLibrary('h', plan)],
    ['deletePlanFromLibrary', () => deletePlanFromLibrary('h', 'p1')],
  ] as const) {
    it(`${name}: resolves on the commit, not the request`, async () => {
      const { tx, request } = fakePlans();
      let done = false;
      const p = run().then(() => (done = true));
      await tick();
      request.onsuccess?.();
      await tick();
      expect(done).toBe(false);
      tx.oncomplete?.();
      await p;
      expect(done).toBe(true);
    });
    it(`${name}: rejects when the transaction aborts after the request succeeded`, async () => {
      const { tx, request } = fakePlans();
      const p = run();
      await tick();
      request.onsuccess?.();
      tx.onabort?.();
      await expect(p).rejects.toThrow(/aborted/);
    });
  }
});

/**
 * Red team 6 Nov 2026, R1: `indexedDB.open` that never answers (blocked storage, WebKit's known hang) left every
 * caller waiting for good, the page's startup among them. Now it is told there is no database after 5 s, later
 * calls fail at once while that open is still out, and a database that was only slow is used again once it answers.
 */
describe('openDB that does not answer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function hangingIDB(stored: Record<string, unknown>) {
    const opens: { result?: unknown; onsuccess?: () => void; onerror?: () => void }[] = [];
    let closed = 0;
    const db = {
      objectStoreNames: { contains: () => true },
      close: () => void closed++,
      transaction: () => ({
        objectStore: () => ({
          get: (key: string) => {
            const r: { result?: unknown; onsuccess?: () => void } = {};
            queueMicrotask(() => {
              r.result = key in stored ? { value: stored[key] } : undefined;
              r.onsuccess?.();
            });
            return r;
          },
        }),
      }),
    };
    vi.stubGlobal('indexedDB', {
      open: () => {
        const r: (typeof opens)[number] = {};
        opens.push(r);
        return r;
      },
    });
    /** The first open still out answers now, late. */
    const answer = () => {
      const r = opens.find(o => o.result === undefined)!;
      r.result = db;
      r.onsuccess?.();
    };
    return { opens, answer, closed: () => closed };
  }

  it('rejects after the timeout, fails at once while the open is out, and works again once it answers late', async () => {
    vi.useFakeTimers();
    const idb = hangingIDB({ h_k: { mine: 1 } });
    const { loadMetadata } = await import('./db');

    const first = loadMetadata('h', 'k');
    const settled = vi.fn();
    first.then(settled, settled);
    await vi.advanceTimersByTimeAsync(4900);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    // Told by 5 s (before: never, and the page's startup waited with it).
    expect(settled).toHaveBeenCalledTimes(1);
    await expect(first).rejects.toThrow(/did not open within 5 s/);

    // No-DB mode: no second 5 s wait, and no second open.
    await expect(loadMetadata('h', 'k')).rejects.toThrow(/not answering/);
    expect(idb.opens).toHaveLength(1);

    // It was only slow: its late connection is closed, nothing was written, and the next call reads the data.
    idb.answer();
    expect(idb.closed()).toBe(1);
    const again = loadMetadata('h', 'k');
    await vi.advanceTimersByTimeAsync(0);
    idb.answer();
    await expect(again).resolves.toEqual({ mine: 1 });
  });
});

/**
 * 29 Nov 2026 review: every call opened its own connection and never closed it (onversionchange kept each one alive), so
 * an overnight run piled up about a thousand open connections in one tab. Each call now closes its connection once its
 * transaction is made (the database finishes that transaction first), so opens == closes, and never closes before it.
 */
describe('one connection per call, closed after its transaction is made', () => {
  afterEach(() => vi.unstubAllGlobals());

  function countingIDB() {
    const log: string[] = [];
    let opens = 0;
    let closes = 0;
    const request = (result: unknown, tx: { oncomplete?: () => void }) => {
      const r: { result?: unknown; onsuccess?: (e: unknown) => void; onerror?: () => void; error: null } = { error: null };
      queueMicrotask(() => {
        r.result = result;
        r.onsuccess?.({ target: r });
        queueMicrotask(() => tx.oncomplete?.());
      });
      return r;
    };
    const db = {
      objectStoreNames: { contains: () => true },
      close: () => {
        closes++;
        log.push('close');
      },
      transaction: () => {
        log.push('transaction');
        const tx: Record<string, unknown> & { oncomplete?: () => void } = {};
        tx.objectStore = () => ({
          put: () => request(undefined, tx),
          delete: () => request(undefined, tx),
          get: () => request({ value: 1 }, tx),
          getAll: () => request([{ value: 1 }], tx),
          openCursor: () => request(null, tx),
        });
        return tx;
      },
    };
    vi.stubGlobal('IDBKeyRange', { bound: (lo: string, hi: string) => ({ lo, hi }) });
    vi.stubGlobal('indexedDB', {
      open: () => {
        opens++;
        log.push('open');
        const r: { result: unknown; onsuccess?: () => void } = { result: db };
        queueMicrotask(() => r.onsuccess?.());
        return r;
      },
    });
    return { log, opens: () => opens, closes: () => closes };
  }

  it('every exported call closes the connection it opened', async () => {
    const idb = countingIDB();
    const db = await import('./db');
    await db.saveMetadata('h', 'k', { a: 1 });
    await db.loadMetadata('h', 'k');
    await db.loadMetadataPrefix('h', 'p');
    await db.putMetadataRecords('h', [{ key: 'a', value: 1 }], ['old']);
    await db.savePlanToLibrary('h', { id: 'p1', timestamp: 1 } as never);
    await db.loadLibraryPlans('h');
    await db.deletePlanFromLibrary('h', 'p1');
    expect(idb.opens()).toBe(7);
    expect(idb.closes()).toBe(7);
    // Never closed before its transaction was made (that would throw InvalidStateError).
    const order = idb.log.filter(s => s !== 'open');
    for (let i = 0; i < order.length; i += 2) expect(order.slice(i, i + 2)).toEqual(['transaction', 'close']);
  });
});
