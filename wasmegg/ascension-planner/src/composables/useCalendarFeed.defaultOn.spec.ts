/**
 * "Put my plan in my calendar" starts ticked (4 Dec 2026, Jordan's decision; it was off by default). The stored value is '1'
 * (on), '0' (the player turned it off: stays off), or missing (on). Being on sends nothing: the link is minted and the plan
 * goes up only after Get link. A fake collector, placeholder URLs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { createCalendarFeed, CAL_DEBOUNCE_MS, type CalendarFeedEnv } from './useCalendarFeed';
import type { SyncFetch } from '@/lib/syncedRecords';
import { CALENDAR_FEED } from '@/lib/calendarCloud';

const K = 'b'.repeat(64);
const ID = 'EI1234567890123456';
const SYNC = 'https://collector.example/sync';
const URL_OK = 'https://collector.example/cal/AbCdEfGhIjKlMnOpQrStUv.ics';

function memStore() {
  const m = new Map<string, string>();
  return { m, st: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } };
}
interface Call { url: string; method?: string }
function collector() {
  const calls: Call[] = [];
  const f: SyncFetch = async (url, init) => {
    calls.push({ url, method: init?.method });
    const res = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body, headers: { get: () => null } });
    if (url.endsWith('/cal/new')) return res(200, { ok: true, url: URL_OK });
    if (url.endsWith('/cal/revoke')) return res(200, { ok: true, revoked: 1 });
    if (url.includes('kind=callink') && init?.method !== 'PUT') return res(404, { error: 'absent' });
    if (url.includes('/sync?')) return res(200, { updatedAt: 1, unchanged: false });
    return res(404);
  };
  return { f, calls, writes: () => calls.filter(c => c.method === 'PUT' || c.method === 'POST'), gets: () => calls.filter(c => (c.method ?? 'GET') === 'GET') };
}
const ENV: CalendarFeedEnv = { account: 'acct1', target: () => ({ url: SYNC, k: K }) };
const ENV_ID: CalendarFeedEnv = { ...ENV, playerId: () => ID, linkRounds: 1000 };
const input = () => ({
  now: 1_799_990_000_000,
  ascensionStart: 1_799_000_000,
  lines: [{ key: 'k0', kind: 'research' as const, at: 1_800_000_000, text: 'buy Thing', tickable: true, checkIn: 0 }],
  ticks: new Set<string>(),
  zone: 'America/Los_Angeles',
  hours: null,
});

beforeEach(() => {
  CALENDAR_FEED.enabled = true;
  vi.useFakeTimers();
});
afterEach(() => {
  CALENDAR_FEED.enabled = false;
  vi.useRealTimers();
});

describe('on by default, off stays off', () => {
  it('no stored value: on', () => {
    const { st } = memStore();
    expect(createCalendarFeed({ storage: st, env: ENV, fetch: collector().f }).enabled.value).toBe(true);
  });
  it('no stored value but not available (no collector): not on', () => {
    const { st } = memStore();
    const c = createCalendarFeed({ storage: st, env: { ...ENV, target: () => null }, fetch: collector().f });
    expect(c.available.value).toBe(false);
    expect(c.enabled.value).toBe(false);
  });
  it("'1': on", () => {
    const { m, st } = memStore();
    m.set('aap.calFeed.acct1', '1');
    expect(createCalendarFeed({ storage: st, env: ENV, fetch: collector().f }).enabled.value).toBe(true);
  });
  it("'0': off", () => {
    const { m, st } = memStore();
    m.set('aap.calFeed.acct1', '0');
    expect(createCalendarFeed({ storage: st, env: ENV, fetch: collector().f }).enabled.value).toBe(false);
  });
  it("turning off writes '0' (not a removed key) and stays off after a reload; turning on writes '1'", async () => {
    const { m, st } = memStore();
    const a = createCalendarFeed({ storage: st, env: ENV, fetch: collector().f });
    await a.turnOff();
    expect(m.get('aap.calFeed.acct1')).toBe('0');
    expect(a.enabled.value).toBe(false);
    const b = createCalendarFeed({ storage: st, env: ENV, fetch: collector().f });
    expect(b.enabled.value).toBe(false);
    b.turnOn();
    expect(m.get('aap.calFeed.acct1')).toBe('1');
    expect(createCalendarFeed({ storage: st, env: ENV, fetch: collector().f }).enabled.value).toBe(true);
  });
  it('turning off with a link still revokes every link and forgets it', async () => {
    const { m, st } = memStore();
    const col = collector();
    const c = createCalendarFeed({ storage: st, env: ENV, fetch: col.f });
    await c.getLink();
    expect(c.linked.value).toBe(true);
    await c.turnOff();
    expect(col.calls.some(x => x.url.endsWith('/cal/revoke'))).toBe(true);
    expect(c.linked.value).toBe(false);
    expect(m.has('aap.calFeed.acct1.linked')).toBe(false);
  });
});

describe('being on sends nothing', () => {
  it('on, no link, no player ID: no calls at all on load, none when the plan changes', async () => {
    const { st } = memStore();
    const col = collector();
    const c = createCalendarFeed({ storage: st, env: ENV, fetch: col.f });
    c.note(input());
    await vi.advanceTimersByTimeAsync(CAL_DEBOUNCE_MS * 3);
    expect(c.linked.value).toBe(false);
    expect(col.calls).toEqual([]);
  });
  it('on, no link, with a player ID: ONE read of the saved link on load, never a mint or a write', async () => {
    const { st } = memStore();
    const col = collector();
    const c = createCalendarFeed({ storage: st, env: ENV_ID, fetch: col.f });
    c.note(input());
    await vi.advanceTimersByTimeAsync(CAL_DEBOUNCE_MS * 3);
    expect(col.gets()).toHaveLength(1);
    expect(col.gets()[0].url).toContain('kind=callink');
    expect(col.writes()).toEqual([]);
    expect(c.linked.value).toBe(false);
  });
  it("off ('0'): no calls on load", async () => {
    const { m, st } = memStore();
    m.set('aap.calFeed.acct1', '0');
    const col = collector();
    createCalendarFeed({ storage: st, env: ENV_ID, fetch: col.f }).note(input());
    await vi.advanceTimersByTimeAsync(CAL_DEBOUNCE_MS * 3);
    expect(col.calls).toEqual([]);
  });
  it('the collector becomes available after the feed is made: one read then, not before', async () => {
    const { st } = memStore();
    const col = collector();
    const target = ref<{ url: string; k: string } | null>(null);
    const c = createCalendarFeed({ storage: st, env: { ...ENV_ID, target: () => target.value }, fetch: col.f });
    expect(c.enabled.value).toBe(false);
    expect(col.calls).toEqual([]);
    target.value = { url: SYNC, k: K };
    await vi.advanceTimersByTimeAsync(10);
    expect(c.enabled.value).toBe(true);
    expect(col.gets()).toHaveLength(1);
    expect(col.writes()).toEqual([]);
  });
  it('the PIN "links gone" path still forgets the link and leaves the switch as it was', async () => {
    const { m, st } = memStore();
    const c = createCalendarFeed({ storage: st, env: ENV, fetch: collector().f });
    await c.getLink();
    c.linksGone();
    expect(c.linked.value).toBe(false);
    expect(m.has('aap.calFeed.acct1.linked')).toBe(false);
    expect(c.enabled.value).toBe(true);
  });
});
