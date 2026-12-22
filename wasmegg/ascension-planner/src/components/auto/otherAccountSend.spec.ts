/**
 * ANOTHER ACCOUNT LOADED WHILE A SEARCH RUNS (QA, 22 Dec 2026). The run went out under the name and the yes of the account on screen when it ended, and could
 * carry its owner code. Now nothing of the run does: a progress send keeps the run's own yes, name and owner code, and its result is not sent from the other
 * account, but stays kept under its own (Send it now, once that account is loaded). The panels' own Run (their real `run`, through the button's event), the
 * real store and storage, fake workers. Accounts are the plain strings 'A' and 'B' (the test db hashes an ID to itself).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, getCurrentInstance, h, type Component } from 'vue';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import type { DeadlineCallbacks, DeadlineOutcome, DeadlineRoute, DeadlineSpec } from '@/search/deadline';
import { renderHtml, textOf } from '@/test/renderComponent';

const db = new Map<string, unknown>();
vi.mock('@/lib/storage/db', async () => (await import('@/test/memoryDb')).memoryDbModule(db));

/** Called while the workers price: once a run. */
let midRun: (() => Promise<void>) | null = null;
async function mid(): Promise<void> {
  const f = midRun;
  midRun = null;
  await f?.();
}
vi.mock('@/search/pool', async () => ({
  WorkerLostError: (await vi.importActual<typeof import('@/search/pool')>('@/search/pool')).WorkerLostError,
  createChainSearchPool: vi.fn(async () => ({
    size: 1,
    resize: () => 1,
    terminate: () => {},
    integrityWait: async () => null,
    evaluate: async (
      chains: number[][],
      progress?: (done: number, total: number) => void,
      o?: { onResult?: (c: number[], r: unknown) => void }
    ) => {
      const results = chains.map(chain => ({ chain, seconds: 100 * 86400 + chain[0], legs: [] }));
      for (const r of results) o?.onResult?.(r.chain, r);
      await mid();
      progress?.(chains.length, chains.length);
      return { results, legSims: results.length };
    },
  })),
}));
vi.mock('@/search/deadline', async orig => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runDeadlineSearch: vi.fn(async (spec: DeadlineSpec, cb: DeadlineCallbacks): Promise<DeadlineOutcome> => {
      const first = Math.floor(spec.currentTE) + 1;
      const at = spec.planStart + 30 * 86400;
      const route: DeadlineRoute = { chain: [first, first + 20], reachAt: at, ascendAt: at, spare: 0, legs: [] };
      await cb.evaluate([route.chain]);
      const all = new (real.PricedRoutes as new () => DeadlineOutcome['all'])();
      const byStops = new Map([[2, route]]);
      return { routes: [route], byStops, step: 1, shapes: 1, priced: 1, stoppedEarly: false, all };
    }),
  };
});
// By a date's Nearby routes would wait up to 10 s for an instant answer.
vi.mock('@/search/autoWiden', async orig => ({
  ...((await orig()) as object),
  awaitInstant: async () => ({ go: 'normal' }),
}));
vi.mock('@/composables/useBigBoxConfirm', async orig => ({
  ...((await orig()) as object),
  confirmBigBox: async () => true,
}));
/** The panel's Run and submit, as its button calls it. */
let press: ((andSubmit: boolean) => void) | null = null;
/** The open panel's props: its player ID follows the header's. */
let panelProps: { playerId: string } | null = null;
vi.mock('./RunControls.vue', () => ({
  default: defineComponent({
    inheritAttrs: false,
    setup(_, { attrs }) {
      press ??= attrs.onFind as typeof press;
      panelProps ??= (getCurrentInstance()?.parent?.props ?? null) as typeof panelProps;
      return () => h('i');
    },
  }),
}));

/** Science's sweep window, whose Start has no event of its own: its setup, reached from the dots it shows while getting ready. */
let sweep: { phase: string; canStart: boolean; start: () => Promise<void> } | null = null;
vi.mock('./AnimatedDots.vue', () => ({
  default: defineComponent({
    setup() {
      const up = getCurrentInstance()?.parent as unknown as { setupState?: typeof sweep } | null;
      if (up?.setupState && 'canStart' in up.setupState) sweep ??= up.setupState;
      return () => h('i');
    },
  }),
}));

(globalThis as { __AAP_SUBMIT_URL__?: string }).__AAP_SUBMIT_URL__ = 'https://collector.invalid/submit';
const { useChainSearchStore } = await import('@/stores/chainSearch');
const { useInitialStateStore } = await import('@/stores/initialState');
const { useActionsStore } = await import('@/stores/actions');
const { useShareNameStore } = await import('@/stores/shareName');
const { ownerToken } = await import('@/search/owner');
const { listPendingSends } = await import('@/search/pendingSends');
const { resetConsents, setConsent, setConsentAccount } = await import('@/composables/useConsent');
const { stepAwayOptions } = await import('@/composables/useStepAway');
const { accountHash } = await import('@/lib/accountHash');
const ChainSearchPanel = (await import('./ChainSearchPanel.vue')).default;
const InsanePanel = (await import('./InsanePanel.vue')).default;
const DeadlinePanel = (await import('./DeadlinePanel.vue')).default;
const SweepRunner = (await import('../science/SweepRunner.vue')).default;

const SAVE_AT = 1_790_000_000;
const PLAN_START = SAVE_AT + 600;
let pinia: Pinia;
/** The page before is gone, and its store with it. */
let page: { $dispose(): void } | null = null;
let sent: { token: string | null; nickname?: string }[];
let sendAnswer: number;
const backing = new Map<string, string>();
type Store = ReturnType<typeof useChainSearchStore>;

function newPage(): Store {
  page?.$dispose();
  setActivePinia((pinia = createPinia()));
  const s = useChainSearchStore();
  page = s;
  s.pinPlanStart(PLAN_START);
  // The panels' own forms aren't what is tested: whatever they ask for, a small search runs.
  const { startExhaustive, startDeadline } = s;
  const small = (id: string) => startExhaustive(id, { lo: 200, hi: 299, step: 1, minAsc: 2, maxAsc: 2, minGap: 0 });
  s.start = small;
  s.startExhaustive = small;
  const by = {
    deadline: PLAN_START + 365 * 86400,
    minStops: 2,
    maxStops: 2,
    lastHi: 300,
    step: 1,
    ascendNeeded: false,
  };
  s.startDeadline = id => startDeadline(id, by);
  const iss = useInitialStateStore();
  const te = { curiosity: 98, integrity: 98, humility: 0, resilience: 0, kindness: 0 };
  iss.rawBackup = { approxTime: SAVE_AT, farms: [], virtue: { eovEarned: [98, 98, 0, 0, 0] }, game: {} } as never;
  iss.initialTeEarned = te;
  iss.epicResearchLevels = { cheaper_research: 1 } as never;
  const a = useActionsStore();
  a.actions[0].endState = { ...a.actions[0].endState, teEarned: te };
  a._initialSnapshot = { ...a.initialSnapshot, teEarned: te };
  return s;
}
beforeEach(() => {
  db.clear();
  backing.clear();
  sent = [];
  sendAnswer = 200;
  midRun = press = panelProps = sweep = null;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => void backing.set(k, String(v)),
    removeItem: (k: string) => void backing.delete(k),
    key: (i: number) => [...backing.keys()][i] ?? null,
    get length() {
      return backing.size;
    },
  });
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {},
    createElement: () => ({ style: {} }),
  });
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
  vi.stubGlobal(
    'fetch',
    async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      if (init?.method !== 'POST' || !/\/submit/.test(String(url))) return new Response('{}', { status: 404 });
      sent.push({ token: init.headers?.['x-owner-token'] ?? null, nickname: JSON.parse(init.body!).nickname });
      return new Response(JSON.stringify(sendAnswer === 200 ? { ok: true, id: 'r1' } : { error: 'x' }), {
        status: sendAnswer,
      });
    }
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SAVE_AT * 1000 + 3600_000);
  resetConsents();
});
afterEach(() => {
  page?.$dispose();
  page = null;
  resetConsents();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The header loads an account: its consents and name, the panels' own check, and My Runs reading its By a date state. */
async function loadAccount(s: Store, id: 'A' | 'B'): Promise<void> {
  await accountHash(id);
  if (panelProps) panelProps.playerId = id;
  await setConsentAccount(id);
  await useShareNameStore().load(id);
  await s.checkResumable(id);
  await s.loadDeadlineState(id);
}
/** B, which has said yes and goes by its own name. */
async function loadB(s: Store): Promise<void> {
  await loadAccount(s, 'B');
  setConsent('leaderboard', true, true);
  useShareNameStore().setName('B', 'Bee');
  useShareNameStore().setAnonymous('B', false);
}
/** The run over: the button doesn't wait for it. */
async function runEnds(s: Store): Promise<void> {
  for (let i = 0; i < 400 && (midRun || s.isRunning || s.deadlineRunning); i++)
    await new Promise(r => setTimeout(r, 5));
  expect(midRun, 'the run got to the workers').toBeNull();
  expect(s.error).toBeNull();
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 5));
    await s.settleBackground();
  }
}
const CASES: [string, Component, object][] = [
  ['Fast', ChainSearchPanel, {}],
  ['Exact', ChainSearchPanel, {}],
  ['Custom', InsanePanel, { goal: 'fastest' }],
  ['By a date', DeadlinePanel, {}],
];
/** A's panel open, A's yes and name given. */
async function panelOn(c: (typeof CASES)[number]): Promise<Store> {
  const s = newPage();
  await loadAccount(s, 'A');
  if (c[0] === 'Exact') s.effort = 'thorough';
  setConsent('leaderboard', true, true);
  useShareNameStore().setName('A', 'Ay');
  useShareNameStore().setAnonymous('A', false);
  await renderHtml(c[1], { playerId: 'A', ...c[2] }, {}, [pinia]);
  return s;
}
/** A's owner code: random, kept in this browser's storage. */
const codeA = () => ownerToken('A');

for (const c of CASES)
  describe(`${c[0]}: another account loaded mid-run`, () => {
    it('the result is not sent from there, and stays kept under its own account', async () => {
      const s = await panelOn(c);
      midRun = () => loadB(s);
      press!(true);
      await runEnds(s);
      expect(sent).toEqual([]);
      expect(await listPendingSends('A')).toHaveLength(1);
      expect(await listPendingSends('B')).toEqual([]);
      expect(s.lastAutoSend).toBeNull();
      // Send it now, back on A: A's owner code.
      await loadAccount(s, 'A');
      await s.refreshPendingSends('A');
      const [p] = s.pendingSends;
      const res = await s.sendPending(p.id, { nickname: 'Ay', sendCsv: false, sendDiagnostics: false });
      expect(res.ok, res.message).toBe(true);
      expect(sent).toEqual([{ token: codeA(), nickname: 'Ay' }]);
    });
    it("the other account's yes during a run nobody said to send sends nothing", async () => {
      const s = await panelOn(c);
      midRun = async () => {
        await loadB(s);
        s.agreeBestSoFar('Bee');
      };
      press!(false);
      await runEnds(s);
      expect(sent).toEqual([]);
    });
    it('a progress send from there keeps the name and the owner code of the run', async () => {
      const s = await panelOn(c);
      let res: { ok: boolean; text: string } | null = null;
      midRun = async () => {
        await loadB(s);
        s.agreeBestSoFar('Bee');
        // Something found so far (the real one comes in with the batch's end).
        const at = PLAN_START + 30 * 86400;
        if (s.deadlineProgress)
          s.deadlineProgress.best = { chain: [200, 220], reachAt: at, ascendAt: at, spare: 0, legs: [] };
        else Object.assign(s, { bestChain: [208, 490], bestDays: 900 });
        res = await s.sendBestSoFar();
      };
      press!(true);
      await runEnds(s);
      expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
      expect(sent).toEqual([{ token: codeA(), nickname: 'Ay' }]);
    });
    it('control: its own account throughout, or loaded again before the end: sent once, as before', async () => {
      for (const away of [false, true]) {
        const s = await panelOn(c);
        midRun = async () => {
          if (!away) return;
          await loadB(s);
          await loadAccount(s, 'A');
        };
        press!(true);
        await runEnds(s);
        expect(sent).toEqual([{ token: codeA(), nickname: 'Ay' }]);
        sent = [];
        press = panelProps = null;
      }
    });
  });

describe('the yes and the name of a run', () => {
  it("another account's never go on it, and its own still change it", async () => {
    const s = newPage();
    await loadAccount(s, 'A');
    s.beginBestSoFar('fastest', { nickname: 'Ay' });
    await loadB(s);
    s.agreeBestSoFar('Bee');
    expect(s.bestSoFar?.consent).toEqual({ nickname: 'Ay' });
    await loadAccount(s, 'A');
    s.agreeBestSoFar('Ay two');
    expect(s.bestSoFar?.consent).toEqual({ nickname: 'Ay two' });
    s.endBestSoFar();
  });
  it('a carried-on run still takes back the yes of the row it sent, with another account loaded', async () => {
    const s = newPage();
    await loadAccount(s, 'A');
    stepAwayOptions.value = { ...stepAwayOptions.value, autoSendBest: true };
    s.beginBestSoFar('fastest', null);
    s.provisionalRows.fastest = { id: 'r0', nickname: 'Ay', at: Date.now() };
    await loadB(s);
    s.autoTick();
    expect(s.bestSoFar?.consent).toEqual({ nickname: 'Ay' });
    s.endBestSoFar();
  });
});

describe('Science: a sweep run in place', () => {
  it('goes under the name and the account it was started with', async () => {
    const s = newPage();
    await loadAccount(s, 'A');
    setConsent('scienceSweep', true, true);
    useShareNameStore().setName('A', 'Ay');
    useShareNameStore().setAnonymous('A', false);
    const request = { preset: 'x', label: 'x', bands: '200-299', minGap: 0, firstAscension: null };
    await renderHtml(SweepRunner, { playerId: 'A', request, prepare: async () => '' }, {}, [pinia]);
    sweep!.phase = 'ready';
    expect(sweep!.canStart).toBe(true);
    midRun = () => loadB(s);
    const go = sweep!.start();
    await runEnds(s);
    await go;
    expect(sent).toEqual([{ token: codeA(), nickname: 'Ay' }]);
  });
});
