/**
 * The current ascension of the followed route, simulated on the live save (lib/followSim.ts): search/chain.ts
 * `createChainEvaluator` on a one-stop route (the route's first stop), in ONE chain worker (search/pool.ts, a pool of
 * size 1, as the store's integrity probe and build-up tails make one), so the page stays responsive. No new simulator.
 *
 *   - Once per save, route and setup: a kept record (localStorage `aap-follow-sim`) is used at once.
 *   - One at a time, the newest wins: a request for another key lets the running one go.
 *   - Never while a search runs (it has the memory): it waits ('waiting') and starts when the search ends; a search
 *     that starts lets the running one go.
 *   - The inputs are built ONCE, in the async run (`SimRequest.inputs`), never in a computed or the render: building
 *     them reads the whole save through the stores (the crash lesson of 25 Oct 2026).
 *   - A failure says 'failed' (Right now keeps the table's estimate) and is not tried again for that key on this page.
 *
 *   - BUILD-UP TRACKER: with `wantBuildUp` on (off by default) the simulation also keeps the picked variant's action
 *     list (search/leg.ts `LegOptions.keepPurchases`) and the state carries it (`buildUp`). The leg is the same either
 *     way. A kept record without a kept plan is simulated again when the plan is wanted.
 *
 * Never throws.
 */
import { markRaw, onScopeDispose, ref, shallowRef, toRaw, unref, watch, type Ref } from 'vue';
import type { LegSummary, SearchInputs } from '@/search/types';
import type { BuildUpPlan } from '@/search/buildUpActions';
import {
  buildUpPlanFromSegments,
  farmPrint,
  findSimRecord,
  readBuildUpPlan,
  readSimRecords,
  recordBuildUpPlan,
  recordSim,
  simLegFromSegments,
  type SimLeg,
} from '@/lib/followSim';
import { siloSeconds } from '@/lib/saveAge';
import { saveFarmFor } from '@/lib/buildUpBought';
import { saveFarmOf } from '@/lib/farmFacts';
import { backupSecondsOf } from '@/lib/saveFreshness';
import { buildUpLog, ensureLongTaskWatch, perfEnd, perfOn, perfStart, perfStep, shortKey } from '@/lib/buildUpDebug';

export interface SimRequest {
  /** lib/followSim.ts `simKey`. */
  key: string;
  account: string;
  backupTime: number;
  /** The followed route's stops ahead of the save; the first is simulated to. */
  route: number[];
  setup: string;
  /** The stores' farm the key was made with (lib/followSim.ts `farmPrint`, part of `setup`). When given, a run whose
   *  inputs read another farm (a save still being set up) does not run (`FARM_TRIES`). */
  farm?: string;
  /** Builds the evaluator's inputs from the stores, once, when the run starts. */
  inputs: () => SearchInputs;
}

export type SimState =
  | { key: string; status: 'waiting' | 'working' }
  /** `buildUp`: only when `wantBuildUp` asked for it and the simulation gave one. `planFailed`: only the plan was
   *  wanted (the leg was known) and working it out failed, with why (build-up tracker Phase 2: the tracker says so). */
  | { key: string; status: 'done'; leg: SimLeg; at: number; buildUp?: BuildUpPlan; planFailed?: string }
  /** `reason`: a short why, said on Right now; `retrying`: it is tried once more after `retryMs`. */
  | { key: string; status: 'failed'; reason: string; retrying?: boolean };

type DoneState = Extract<SimState, { status: 'done' }>;

/**
 * The run going and its chain worker (spec-stuck2, 7 Nov 2026): `since` the run started, or the worker's last message;
 * `heard` once the worker has said anything (its start-up answer, a heartbeat). Null when no run is going. The Build-up
 * tracker's stall reads it: a worker silent since the run started is gone or never loaded; one that answered is
 * simulating, which sends nothing until it ends (one route, one chain), and is left to `runMs`.
 */
export interface SimWorker {
  since: number;
  heard: boolean;
}

/** What simulates one route (a chain worker pool of one). */
export interface SimRunner {
  /** Every segment the one-stop route comes back with (one leg; with time off, the cut leg and the rebuild). */
  run(
    inputs: SearchInputs,
    chain: number[],
    opts?: { keepPurchases?: boolean },
    /** Called on every message from the worker (search/pool.ts `onMessage`). */
    heard?: () => void
  ): Promise<LegSummary[] | LegSummary | null>;
  terminate(): void;
}

async function defaultRunner(): Promise<SimRunner | null> {
  if (typeof Worker === 'undefined') return null;
  const { createChainSearchPool } = await import('@/search/pool');
  let pool: import('@/search/pool').ChainSearchPool | null = null;
  let gone = false;
  return {
    async run(inputs, chain, opts, heard) {
      const t0 = perfStart('sim pool create');
      pool = await createChainSearchPool(inputs, { size: 1, ...(heard ? { onMessage: heard } : {}) });
      perfEnd('sim pool create', t0);
      if (gone) {
        pool.terminate();
        return null;
      }
      const out = await pool.evaluate([chain], undefined, opts?.keepPurchases ? { keepPurchases: true } : {});
      return out.results[0]?.legs ?? null;
    },
    terminate() {
      gone = true;
      pool?.terminate();
      pool = null;
    },
  };
}
let makeRunner: () => Promise<SimRunner | null> | SimRunner | null = defaultRunner;
/** Specs: simulate with this instead of a chain worker (null: back to the worker). */
export function setSimRunner(f: (() => Promise<SimRunner | null> | SimRunner | null) | null): void {
  makeRunner = f ?? defaultRunner;
  failed.clear();
  stopRetried.clear();
  guarded.clear();
}

/**
 * FRIENDLIER (26 Oct 2026, the coordinator: one simulation measured 36-199 s on the synthetic saves). It starts only once
 * the page has been settled `delayMs` (nothing asked changed, no search: the table's estimate is on screen by then),
 * and once it has run `slowMs` Right now adds "(can take a few minutes)". Leaving My Runs lets it go; the next visit
 * starts it again, or reads the record when it finished.
 */
/**
 * `runMs` (spec-buildup-stuck, 6 Nov 2026: Safari's Build-up tracker said "working it out" for hours on a save a
 * headless run plans in about 2 s): the longest one run may take, worker start included. The pool's own watchdog
 * (search/pool.ts) misses a worker that died or never loaded while the tab was hidden (every sweep of a throttled tab
 * reads as a suspend and is skipped), so the run is failed here instead: said, with Try again, never 'working' for good.
 * The slowest simulation measured is 199 s (synthetic saves, 26 Oct 2026).
 */
/**
 * THE HALF-APPLIED SAVE (11 Dec 2026, notes/qa-34e53655e-2026-12-11.md addendum 3): how often a run whose inputs read
 * another farm than its key's (`SimRequest.farm`) is asked again, `delayMs` apart, before it is said failed. The stores
 * settle within one load; a farm that never matches its key is never simulated under it.
 */
const FARM_TRIES = 3;
const TIMING = { delayMs: 3000, slowMs: 20_000, retryMs: 60_000, runMs: 6 * 60_000 };
let timing = { ...TIMING };
/** Specs: other delays (null: back to the defaults). */
export function setSimTiming(t: Partial<typeof TIMING> | null): void {
  timing = { ...TIMING, ...(t ?? {}) };
}

/** Keys that failed on this page load, with why and how often: tried once more after `retryMs`, then not again until
 *  the save, route or setup changes. */
const failed = new Map<string, { reason: string; tries: number }>();
/**
 * STOPPED (spec-buildstop, 30 Oct 2026): keys whose run was stopped from outside (its worker torn down: "stopped",
 * "chain search pool was terminated", "paused") and asked again at once, on this page load. One automatic retry per key,
 * so a second stop is said as failed rather than looping. A run the page lets go itself (a newer key, a search, leaving
 * My Runs) is not one of these: its answer is dropped before it is read.
 */
const stopRetried = new Set<string>();
/**
 * NEVER WANTED AND IDLE (spec-buildcache, 30 Oct 2026): keys the guard below asked again on this page load because the
 * plan was wanted, the state was 'done' without a plan or a planFailed, and nothing was running or waiting. Once per
 * key: a second time says planFailed rather than looping.
 */
const guarded = new Set<string>();
/** The run was stopped from outside rather than failing on its own. */
function wasStopped(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err);
  return /^(stopped|paused)$|pool was terminated/i.test(m.trim());
}
/** The save a run simulated from (BuildUpPlan `from`): its own time (else the request's) and its virtue farm, both read
 *  off the run's inputs. */
function simulatedFrom(inputs: SearchInputs, requestTime: number): NonNullable<BuildUpPlan['from']> {
  const raw: unknown = inputs.context?.rawBackup;
  const farm = saveFarmFor(inputs.currentFarmState ?? saveFarmOf(raw), null);
  return { backupTime: backupSecondsOf(raw) || requestTime, ...(farm ? { farm } : {}) };
}
/** A plain copy of the stores' farm (a shallow one if it cannot be cloned). */
function copyOf<T extends object>(x: T): T {
  const raw = toRaw(x);
  try {
    return structuredClone(raw);
  } catch {
    return { ...raw };
  }
}
/** The words of a failure, short and without any ID (an error message names no account). The error's own message,
 *  never its type: "Error: …" / "RangeError: …" read as raw code on Right now and in the tracker (spec-stuck2). */
function reasonOf(err: unknown): string {
  const text = (err instanceof Error ? err.message || err.name : String(err)).replace(/^\w*Error: /, '');
  return text.replace(/EI\d{16}/gi, 'EI…').slice(0, 160);
}

export function useCurrentSim(
  request: Ref<SimRequest | null>,
  busy: Ref<boolean>,
  /** BUILD-UP TRACKER: keep the simulated ascension's action list too (`SimState.buildUp`). Off by default. */
  wantBuildUp: Ref<boolean> | boolean = false
) {
  /** Shallow (build-up perf, 30 Oct 2026): the state is replaced whole, never changed in place, and the build-up plan in
   *  it (hundreds to a couple of thousand buys) is never made deeply reactive. */
  const state = shallowRef<SimState | null>(null);
  if (perfOn()) ensureLongTaskWatch();
  /** The perf breadcrumbs (lib/buildUpDebug.ts): a state change measured until the page has taken it (the watchers,
   *  computeds and render it set off, up to the next macrotask). */
  function setState(next: SimState | null, why: string): void {
    const t0 = perfStart(`sim state -> ${why}`);
    state.value = next;
    if (t0 !== null) setTimeout(() => perfEnd(`sim state -> ${why} (page settled)`, t0), 0);
  }
  /** It has run `slowMs` without an answer. */
  const slow = ref(false);
  /** The run going and whether its worker has said anything (`SimWorker`); null when none is going. */
  const worker = shallowRef<SimWorker | null>(null);
  let runner: SimRunner | null = null;
  let runningKey: string | null = null;
  /** Whether the run going asked for the plan (read when it ends: wanted since?). */
  let wantAsked = false;
  let asked = 0;
  /** Runs not started on this page because their inputs read another farm than the key's, per key (`FARM_TRIES`). */
  const farmMisses = new Map<string, number>();
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  function clearTimers(): void {
    if (startTimer) clearTimeout(startTimer);
    if (slowTimer) clearTimeout(slowTimer);
    if (retryTimer) clearTimeout(retryTimer);
    startTimer = slowTimer = retryTimer = null;
    slow.value = false;
  }
  function letGo(): void {
    ++asked;
    runningKey = null;
    worker.value = null;
    clearTimers();
    runner?.terminate();
    runner = null;
  }
  /** Said 'working' at once; started once nothing has changed for `delayMs`. With `have` (the leg is known, only the
   *  build-up plan is wanted) the leg stays on screen meanwhile. */
  function schedule(req: SimRequest, have: DoneState | null = null): void {
    letGo();
    const id = asked;
    runningKey = req.key;
    setState(have ?? { key: req.key, status: 'working' }, 'working');
    buildUpLog(`run scheduled (${have ? 'plan only, the leg on screen' : 'leg'}${unref(wantBuildUp) ? ', plan wanted' : ''}) key ${shortKey(req.key)}`);
    startTimer = setTimeout(() => {
      startTimer = null;
      if (id === asked) void run(req, id, have);
    }, timing.delayMs);
  }
  async function run(req: SimRequest, id: number, have: DoneState | null = null): Promise<void> {
    worker.value = { since: Date.now(), heard: false };
    /** A word from this run's worker (any message): it is alive. */
    const heard = (): void => {
      if (id === asked) worker.value = { since: Date.now(), heard: true };
    };
    slowTimer = setTimeout(() => {
      slowTimer = null;
      if (id === asked) slow.value = true;
    }, timing.slowMs);
    const began = Date.now();
    let result: SimState;
    // The bound (`runMs`): past it the run is let go (its answer, if one ever comes, dropped) and said failed, as a
    // failure of its own would be. A timer beside the run, so the run's own path is not changed.
    const runTimer = setTimeout(() => {
      if (id !== asked) return;
      const reason = `it did not finish in ${Math.round(timing.runMs / 60_000)} minutes`;
      console.warn('My Runs: simulating the ascension you are in failed:', reason);
      buildUpLog(`run timed out${have ? ' (planFailed)' : ''}: ${reason}`);
      letGo();
      const tries = (failed.get(req.key)?.tries ?? 0) + 1;
      failed.set(req.key, { reason, tries: have ? 2 : tries });
      const out: SimState = have ? { ...have, planFailed: reason } : { key: req.key, status: 'failed', reason, ...(tries < 2 ? { retrying: true } : {}) };
      setState(out, out.status);
      const again = asked;
      if (out.status === 'failed' && out.retrying)
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (again === asked && request.value?.key === req.key && !busy.value) schedule(req);
        }, timing.retryMs);
    }, timing.runMs);
    try {
      const read = perfStep('sim request build', () => req.inputs());
      // The farm read now, not the stores' own object: a load moving it on in place (catchUpFarmState) while the worker
      // starts would otherwise reach the run.
      const inputs = read.currentFarmState ? { ...read, currentFarmState: copyOf(read.currentFarmState) } : read;
      if (req.farm !== undefined && farmPrint(inputs.currentFarmState) !== req.farm) {
        const misses = (farmMisses.get(req.key) ?? 0) + 1;
        farmMisses.set(req.key, misses);
        buildUpLog(`run not started: the stores' farm is not the key's (${misses} of ${FARM_TRIES}; the save still being set up)`);
        if (misses < FARM_TRIES) {
          clearTimeout(runTimer);
          worker.value = null;
          if (slowTimer) clearTimeout(slowTimer);
          slowTimer = null;
          if (id === asked && request.value?.key === req.key) schedule(req, have);
          return;
        }
        // Said with the run's own failure line (no new player words; the orchestrator, 11 Dec 2026).
        throw new Error(`the ascension to ${req.route[0]} TE could not be simulated`);
      }
      const r = await perfStep('sim runner', () => makeRunner());
      if (id !== asked) {
        r?.terminate();
        return;
      }
      if (!r) throw new Error('no chain worker');
      runner = r;
      const want = !!unref(wantBuildUp);
      wantAsked = want;
      buildUpLog(`run started${want ? ' with the plan' : ''} key ${shortKey(req.key)}`);
      const got = await (want
        ? r.run(inputs, [req.route[0]], { keepPurchases: true }, heard)
        : r.run(inputs, [req.route[0]], undefined, heard));
      const leg = perfStep('simLegFromSegments', () =>
        simLegFromSegments(Array.isArray(got) ? got : got ? [got] : null, {
          timeOff: inputs.timeOff,
          currentTE: inputs.currentTE,
          planStart: inputs.planStart,
        })
      );
      if (id !== asked) return;
      if (!leg) throw new Error(`the ascension to ${req.route[0]} TE could not be simulated`);
      const at = Date.now();
      perfStep('recordSim', () =>
        recordSim({ account: req.account, backupTime: req.backupTime, route: [...req.route], setup: req.setup, at, ms: at - began, leg })
      );
      const siloLevel = inputs.context?.epicResearchLevels?.['silo_capacity'];
      const made = want
        ? perfStep('buildUpPlanFromSegments', () =>
            buildUpPlanFromSegments(Array.isArray(got) ? got : got ? [got] : null, {
              accountKey: req.account,
              siloSeconds: siloSeconds(inputs.currentFarmState?.numSilos, siloLevel),
            })
          )
        : null;
      // What the START farm's silos hold: a fresh ascension starts on 1 silo, not the save's (the synthetic save has 4:
      // 12 h read as 1 silo's worth made the tracker's silo time 4 times too long, 30 Oct 2026).
      const shaped0 = made?.start ? { ...made, siloSeconds: siloSeconds(made.start.siloCount, siloLevel) } : made;
      // The save it was simulated from, carried with it (spec-anchornewer): the tracker's anchor, never the page's save
      // at the moment the plan is kept (a newer save may have come in meanwhile).
      const shaped = shaped0 ? { ...shaped0, from: simulatedFrom(inputs, req.backupTime) } : shaped0;
      const buildUp = shaped ? markRaw(shaped) : null;
      if (buildUp) buildUpLog(`plan kept for the sim (${perfStep('recordBuildUpPlan', () => recordBuildUpPlan(req.key, buildUp)) ? 'stored' : 'not stored'})`);
      buildUpLog(`run finished in ${Math.round((at - began) / 100) / 10} s: ${buildUp ? `plan with ${buildUp.actions.length} actions` : want ? 'NO build-up list' : 'leg only (plan not asked)'}`);
      // The plan was wanted and none came back: said so (the tracker shows why), never asked again for this key on
      // this page (a request worked out again would otherwise simulate it again and again, 30 Oct 2026).
      const noPlan = want && !buildUp ? 'the simulation gave no build-up list' : '';
      if (noPlan) {
        failed.set(req.key, { reason: noPlan, tries: 2 });
        buildUpLog(`planFailed: ${noPlan}`);
      }
      result = { key: req.key, status: 'done', leg, at, ...(buildUp ? { buildUp } : {}), ...(noPlan ? { planFailed: noPlan } : {}) };
    } catch (err) {
      clearTimeout(runTimer);
      if (id !== asked) return;
      if (wasStopped(err) && !stopRetried.has(req.key)) {
        // Stopped from outside: asked again once, the leg (if any) on screen meanwhile. Never 'working' for good.
        stopRetried.add(req.key);
        buildUpLog('run stopped from outside: asked again once');
        console.warn('My Runs: simulating the ascension you are in was stopped; asking again once.');
        runner?.terminate();
        runner = null;
        schedule(req, have);
        return;
      }
      const reason = reasonOf(err);
      console.warn('My Runs: simulating the ascension you are in failed:', reason);
      buildUpLog(`run failed${have ? ' (planFailed)' : ''}: ${reason}`);
      const tries = (failed.get(req.key)?.tries ?? 0) + 1;
      failed.set(req.key, { reason, tries: have ? 2 : tries });
      // Only the plan was wanted: the leg stays as it was, and it is not tried again on this page.
      result = have ? { ...have, planFailed: reason } : { key: req.key, status: 'failed', reason, ...(tries < 2 ? { retrying: true } : {}) };
    }
    clearTimeout(runTimer);
    runner?.terminate();
    runner = null;
    runningKey = null;
    worker.value = null;
    clearTimers();
    setState(result, result.status);
    // STOPPED → NEVER STUCK (spec-buildstop): the plan became wanted while a run without it was going (the fold opened,
    // the Building badge came as Right now's plan moved). Its answer is the leg only, the key is already 'done', and
    // nothing would ask again: the plan is asked for at once, the leg on screen meanwhile.
    if (result.status === 'done' && !wantAsked && !result.buildUp && !!unref(wantBuildUp)) {
      if (request.value?.key === req.key && !busy.value) schedule(req, result);
      return;
    }
    // Once more, after a longer wait (a worker that ran out of memory, a page that was busy).
    if (result.status === 'failed' && result.retrying)
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (id === asked && request.value?.key === req.key && !busy.value) schedule(req);
      }, timing.retryMs);
  }
  watch(
    [request, busy, () => !!unref(wantBuildUp)],
    ([req, isBusy, want]) => {
      if (!req) {
        letGo();
        state.value = null;
        return;
      }
      const now = state.value?.key === req.key && state.value.status === 'done' ? state.value : null;
      // Done for this key: the plan is in, not wanted, or working it out failed (one request per save and route).
      if (now && (!want || now.buildUp || now.planFailed)) return;
      const kept = perfStep('readSimRecords', () => findSimRecord(readSimRecords(), req));
      const keptPlan = kept && want ? perfStep('readBuildUpPlan', () => readBuildUpPlan(req.key)) : null;
      if (kept && (!want || keptPlan)) {
        buildUpLog(`kept sim restored ${keptPlan ? `with its plan (${keptPlan.actions.length} actions)` : 'without a plan (not wanted)'}`);
        letGo();
        setState({ key: req.key, status: 'done', leg: kept.leg, at: kept.at, ...(keptPlan ? { buildUp: markRaw(keptPlan) } : {}) }, 'done (kept)');
        return;
      }
      // BUILD-UP TRACKER: the leg is known (on screen, or kept) and only the plan is wanted: the leg stays while the
      // plan is simulated.
      const have: DoneState | null =
        want && (now || kept) ? (now ?? { key: req.key, status: 'done', leg: kept!.leg, at: kept!.at }) : null;
      if (kept && !now) buildUpLog('kept sim restored WITHOUT a plan while the plan is wanted: a plan-only run');
      const f = failed.get(req.key);
      if (f && (f.tries >= 2 || retryTimer)) {
        buildUpLog(`not asked again on this page: ${f.reason}`);
        if (!retryTimer) letGo();
        state.value = have
          ? { ...have, planFailed: f.reason }
          : { key: req.key, status: 'failed', reason: f.reason, ...(retryTimer ? { retrying: true } : {}) };
        return;
      }
      if (isBusy) {
        // A search has the memory: started when it ends (this watch runs again then).
        buildUpLog('waiting for a search to end');
        letGo();
        state.value = have ?? { key: req.key, status: 'waiting' };
        return;
      }
      if (runningKey === req.key) return;
      schedule(req, have);
    },
    { immediate: true }
  );
  /**
   * THE GUARD (spec-buildcache, 30 Oct 2026, Jordan's live "working it out…" over 80 s with nothing in the console): the
   * plan is wanted, the state of the request on screen is 'done' with no plan and no planFailed, and nothing is running,
   * scheduled or waiting. Whatever path led there, nothing would ever ask again: a plan-only run starts (the leg on
   * screen meanwhile), once per key per page load; a second time says planFailed.
   */
  watch(
    [state, request, busy, () => !!unref(wantBuildUp)],
    ([st, req, isBusy, want]) => {
      if (!want || !req || isBusy || !st || st.key !== req.key || st.status !== 'done' || st.buildUp || st.planFailed) return;
      if (runningKey === req.key || startTimer || retryTimer) return;
      if (guarded.has(req.key)) {
        const reason = 'the build-up list was asked for twice and did not come';
        buildUpLog(`guard: planFailed (${reason})`);
        failed.set(req.key, { reason, tries: 2 });
        state.value = { ...st, planFailed: reason };
        return;
      }
      guarded.add(req.key);
      buildUpLog('guard: plan wanted, done without a plan, nothing running: a plan-only run');
      schedule(req, st);
    },
    { immediate: true }
  );
  watch(
    () => !!unref(wantBuildUp),
    w => buildUpLog(`wanted ${w ? 'on' : 'off'}`),
    { immediate: true }
  );
  onScopeDispose(letGo);
  /**
   * The player's Try again (the Build-up tracker's failed line): the request on screen is asked again, whatever the
   * one-request-per-key rule said (a failure or planFailed of this key is forgotten); the leg stays on screen meanwhile.
   */
  function retry(): void {
    const req = request.value;
    buildUpLog(`retry${req ? '' : ': no request'}`);
    if (!req) return;
    // A run going for this request whose worker answered is healthy (it simulates, bounded by `runMs`): left alone,
    // never terminated by a press (QA review 7 Nov 2026 #3).
    if (runningKey === req.key && !startTimer && worker.value?.heard) {
      buildUpLog('retry: the run going was heard from, left alone');
      return;
    }
    failed.delete(req.key);
    guarded.delete(req.key);
    const st = state.value;
    let have: DoneState | null = null;
    if (st?.key === req.key && st.status === 'done') {
      const { planFailed: _gone, ...rest } = st;
      void _gone;
      have = rest;
    }
    if (busy.value) {
      letGo();
      state.value = have ?? { key: req.key, status: 'waiting' };
      return;
    }
    schedule(req, have);
  }
  return { state, slow, retry, worker };
}
