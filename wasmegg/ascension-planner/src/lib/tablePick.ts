/**
 * The "which table answered" ping, the page's side (R10.1, Jordan, 25 Nov 2026; shape agreed with the collector, which
 * pins the same TE list): on by default, off with the Setup tick (`shareTableUse`), and a stored No or a Withdraw stays
 * off. One tiny POST to the collector's `/tablepick`, text/plain, once a day per browser per combination, so counts are
 * answers shown (browser-days), never players:
 *
 *   { kind: own|gear|delivery|maxed, answered?, delivery?, noTable?, te, build }
 *
 *  - `answered`: the delivery key whose table answered, only for kind delivery. `delivery`: the player's own delivery
 *    key (every kind, when known: what shows which tables are missing). `noTable`: no table is listed for their set.
 *  - `te`: the largest of TE_EDGES at or below the player's TE (the collector refuses any other number).
 *  - NO player ID, account code, hash, gear stamp, table file name or timestamp. Every value is checked against the
 *    collector's own patterns here and a bad one is left out (a bad kind, TE or delivery-kind key sends nothing).
 *
 * Never sent when the browser sends Global Privacy Control or Do Not Track (Jordan, 29 Nov 2026): the same check as
 * the version ping (buildCount.ts `asksNotToTrack`), whatever the tick says.
 *
 * Never touches the answer: nothing is awaited, errors are swallowed, the collector's answer is ignored (it is 204 for
 * success and caps, 400 for a probe).
 */
import { consentAgreed } from '@/composables/useConsent';
import { asksNotToTrack, type CountNavigator } from './buildCount';
import { parseDeliveryUrl } from '@/search/precomputedTable';

/** The collector's fixed lower edges (worker code holds the same list; its table edges are 75, 150 and 340). */
export const TE_EDGES = [0, 50, 75, 100, 125, 150, 200, 250, 300, 340, 400] as const;

/** `nearest`: a table of the delivery sets answered that is not the player's own set's (the collector's /tablepick takes it). */
export type PickKind = 'own' | 'gear' | 'delivery' | 'maxed' | 'nearest';
const KINDS: readonly PickKind[] = ['own', 'gear', 'delivery', 'maxed', 'nearest'];

/** collector/worker.js DELIVERY_KEY (a set key). */
const SET_KEY = /^[A-Za-z0-9_-]{1,24}$/;
const BUILD_RE = /^[A-Za-z0-9:._-]{1,40}$/;
const HAS_ID = /EI\d{16}/i;
const setKey = (v: unknown): v is string => typeof v === 'string' && SET_KEY.test(v) && !HAS_ID.test(v);

export interface PickInput {
  kind: PickKind;
  /** The delivery set whose table answered (kind delivery). */
  answered?: string;
  /** The player's own delivery set, when known. */
  delivery?: string | null;
  noTable?: boolean | null;
  /** The TE the answer was worked out for. */
  te: number;
  build: string;
}

export interface TablePick {
  kind: PickKind;
  answered?: string;
  delivery?: string;
  noTable?: boolean;
  te: number;
  build: string;
}

/** What an answer's ping said, kept with its saved answer (InstantRoute.vue `answerPick`): no TE or build, which are
 *  the visit's own when a saved answer is put back and counted again. */
export interface SavedTablePick {
  kind: PickKind;
  answered: string;
  delivery: string;
  noTable?: boolean;
}

/** A saved answer's kept ping fields, or null (an older snapshot without them, or a bad value): then nothing is sent. */
export function savedTablePick(v: unknown): SavedTablePick | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!KINDS.includes(o.kind as PickKind)) return null;
  if (typeof o.answered !== 'string' || typeof o.delivery !== 'string') return null;
  if (o.noTable !== undefined && typeof o.noTable !== 'boolean') return null;
  return {
    kind: o.kind as PickKind,
    answered: o.answered,
    delivery: o.delivery,
    ...(typeof o.noTable === 'boolean' ? { noTable: o.noTable } : {}),
  };
}

/** The largest edge at or below `te`; null for a TE that is not a finite number of 0 or more. */
export function teEdge(te: number): number | null {
  if (typeof te !== 'number' || !Number.isFinite(te) || te < 0) return null;
  let edge = 0;
  for (const e of TE_EDGES) if (te >= e) edge = e;
  return edge;
}

/** The ping's body, or null when there is nothing valid to say. */
export function tablePickOf(i: PickInput): TablePick | null {
  if (!KINDS.includes(i.kind)) return null;
  const te = teEdge(i.te);
  if (te === null) return null;
  if (i.kind === 'delivery' && !setKey(i.answered)) return null;
  const stamp = typeof i.build === 'string' && BUILD_RE.test(i.build) && !HAS_ID.test(i.build) ? i.build : 'unknown';
  return {
    kind: i.kind,
    ...(i.kind === 'delivery' ? { answered: i.answered as string } : {}),
    ...(setKey(i.delivery) ? { delivery: i.delivery } : {}),
    ...(typeof i.noTable === 'boolean' ? { noTable: i.noTable } : {}),
    te,
    build: stamp,
  };
}

/** The collector's /tablepick, made from its /submit (as `instantUrlOf`); '' with no collector. */
export function tablePickUrlOf(submitUrl: string): string {
  return /\/submit\/?$/.test(submitUrl) ? submitUrl.replace(/\/submit\/?$/, '/tablepick') : '';
}

/** The day a ping counts for: UTC, as the collector counts. */
export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export const TABLE_PICK_SEEN_KEY = 'aap.tablepick.seen';
const MAX_SEEN = 200;

interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
let memory: { d: string; k: string[] } = { d: '', k: [] };

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Seen today? Records it when not. Kept in this browser as the day and the combinations only; in memory when storage is blocked. */
function firstToday(st: StorageLike | null, day: string, key: string): boolean {
  let from: { d: string; k: string[] } = memory;
  try {
    if (st) {
      const o = JSON.parse(st.getItem(TABLE_PICK_SEEN_KEY) || 'null') as { d?: unknown; k?: unknown } | null;
      from = o && typeof o.d === 'string' && Array.isArray(o.k) ? { d: o.d, k: o.k.filter((x): x is string => typeof x === 'string') } : { d: '', k: [] };
    }
  } catch {
    from = memory; // blocked or unreadable: this visit's memory
  }
  const cur = from.d === day ? from : { d: day, k: [] as string[] };
  if (cur.k.includes(key)) return false;
  const next = { d: day, k: [...cur.k, key].slice(-MAX_SEEN) };
  memory = next;
  try {
    st?.setItem(TABLE_PICK_SEEN_KEY, JSON.stringify(next));
  } catch {
    // blocked: once per visit from memory
  }
  return true;
}

/** Forget one combination of the day (a send that failed), so the next answer shown sends it again. */
function unmark(st: StorageLike | null, day: string, key: string): void {
  if (memory.d === day) memory = { d: day, k: memory.k.filter(x => x !== key) };
  try {
    if (!st) return;
    const o = JSON.parse(st.getItem(TABLE_PICK_SEEN_KEY) || 'null') as { d?: unknown; k?: unknown } | null;
    if (!o || o.d !== day || !Array.isArray(o.k)) return;
    st.setItem(TABLE_PICK_SEEN_KEY, JSON.stringify({ d: day, k: o.k.filter(x => typeof x === 'string' && x !== key) }));
  } catch {
    // blocked: memory only
  }
}

const TIMEOUT_MS = 4000;
/** True when the collector took it (2xx: a cap's drop is a 204 too, which the page can't tell apart); false on a
 *  timeout, a network failure or an error status. Never rejects. */
function postText(url: string, body: string): Promise<boolean> {
  try {
    if (typeof fetch !== 'function') return Promise.resolve(false);
    const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
    const p = fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', ...(signal ? { signal } : {}) });
    return Promise.resolve(p).then(
      res => !!res && res.ok === true,
      () => false
    );
  } catch {
    // a failed send changes nothing
    return Promise.resolve(false);
  }
}

/** GPC or DNT from this browser (read at each send, so one switched on mid-visit counts). */
const browserAsksNotToTrack = (): boolean => {
  try {
    return asksNotToTrack(
      typeof navigator === 'undefined' ? undefined : (navigator as CountNavigator),
      typeof window === 'undefined' ? undefined : (window as unknown as { doNotTrack?: string | null })
    );
  } catch {
    return true; // unreadable: do not send
  }
};

const isOnline = (): boolean => {
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  } catch {
    return true;
  }
};

export interface SendOptions {
  /** The collector's /tablepick ('' for none). */
  url: string;
  /** The account's `shareTableUse` consent (the default). */
  enabled?: () => boolean;
  now?: () => number;
  storage?: StorageLike | null;
  /** Sends it. A false (or a promise of false, or a rejection, or a throw) is a failed send: the combination is
   *  unmarked for the day. Nothing returned is taken as sent. */
  post?: (url: string, body: string) => void | boolean | Promise<boolean | void>;
  online?: () => boolean;
  /** True when the browser asks not to be tracked (GPC or DNT): nothing is sent. Defaults to buildCount's check. */
  noTrack?: () => boolean;
}

/** Tell the collector which table answered. True when a ping went out; never throws, never waits. */
export function sendTablePick(i: PickInput, o: SendOptions): boolean {
  try {
    if (!o.url) return false;
    if (!(o.enabled ?? (() => consentAgreed('shareTableUse')))()) return false;
    if ((o.noTrack ?? browserAsksNotToTrack)()) return false;
    if (!(o.online ?? isOnline)()) return false;
    const pick = tablePickOf(i);
    if (!pick) return false;
    const body = JSON.stringify(pick);
    if (body.length > 256) return false;
    const key = [pick.kind, pick.answered ?? '', pick.delivery ?? '', pick.noTable === undefined ? '' : pick.noTable ? '1' : '0', pick.te, pick.build].join('|');
    const st = o.storage === undefined ? defaultStorage() : o.storage;
    const day = dayOf((o.now ?? Date.now)());
    // Marked before the send, so a second answer while it is in flight is not sent twice; unmarked when it fails
    // (29 Nov 2026 review: a failed send was lost for the rest of the day).
    if (!firstToday(st, day, key)) return false;
    let sent: ReturnType<NonNullable<SendOptions['post']>>;
    try {
      sent = (o.post ?? postText)(o.url, body);
    } catch {
      unmark(st, day, key);
      return false;
    }
    if (sent === false) unmark(st, day, key);
    else if (sent && typeof (sent as Promise<unknown>).then === 'function')
      (sent as Promise<boolean | void>).then(
        ok => {
          if (ok === false) unmark(st, day, key);
        },
        () => unmark(st, day, key)
      );
    return sent !== false;
  } catch {
    return false;
  }
}

/** For specs: forget what this visit has seen. */
export function resetTablePickMemory(): void {
  memory = { d: '', k: [] };
}

/**
 * Whether a table of the delivery sets answered, the player's own set's (exact) or the nearest (R10): the answer's url is a
 * `delivery:` composite (search/precomputedTable.ts). The maxed table, moved to the gear or not, and an own table are not.
 */
export function setTableAnswered(url: string): boolean {
  return !!url && parseDeliveryUrl(url) !== null;
}

/**
 * The record's gear with `noTable` corrected (12 Dec 2026): the search side says no table is LISTED for the player's own set,
 * which stays true to that; but when a set table answered (exact or nearest) the record must not say they have none, so
 * `noTable` is false then. Absent stays absent, and the gear is otherwise as it was.
 */
export function withSetTableAnswered<G extends { noTable?: boolean }>(gear: G | null, url: string): G | null {
  if (!gear || gear.noTable !== true || !setTableAnswered(url)) return gear;
  return { ...gear, noTable: false };
}
