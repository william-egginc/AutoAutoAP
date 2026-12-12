/**
 * QA 11 Dec 2026 (beta e141752ef, harness t1362): after an account switch to a save with NO Truth Eggs pending, My Runs
 * never set the save up. The tracker kept the older save's plan, Next step stayed "a rough estimate", and Re-plan said
 * "the followed route has no stop ahead of this save".
 *
 * Why: the switch (`submitPlayerId`) loads the save the quick way (setupSource 'switch': `startWait` 'switch', the farm
 * caught up to now). My Runs sets it up again (`loadSaveForMyRuns`) unless `storesSetUpFromSave`, which compares only
 * the save time and the TE. With nothing pending the claimed TE IS the save's TE, so the quick load passed for set up,
 * and the simulation (which waits for `startWait`: the half-applied-save fix) never started.
 *
 *   - loadSaveForMyRuns treats the stores as set up only when `startWait` is '' too, and looks again when it changes.
 *   - While the save is still being set up the tracker says the shipped waiting line ("the planner's inputs are not this
 *     save's yet"), never "no stop ahead".
 *
 * Made-up save (id EI0000000000000000, nothing pending); no id is ever printed.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { resolveColleggtibleContracts } from 'lib';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { getSimulationContext, createBaseEngineState } from 'lib/planners/engine/adapter';
import { catchUpFarmState, initPlanFuture, loadAndSyncBackup } from '@/lib/modes';
import { syntheticBackup } from '@/test/syntheticSave';
import { useInitialStateStore } from '@/stores/initialState';
import { useChainSearchStore } from '@/stores/chainSearch';
import { useUIStore } from '@/stores/ui';
import { plannerStartTEOf } from '@/lib/teOverrideAccount';
import { backupSecondsOf } from '@/lib/saveFreshness';
import { saveFarmOf } from '@/lib/farmFacts';
import { farmPrint } from '@/lib/followSim';
import { buildUpSimGap } from '@/composables/useNowPage';

const app = readFileSync(new URL('./App.vue', import.meta.url), 'utf8');
const nowPage = readFileSync(new URL('./composables/useNowPage.ts', import.meta.url), 'utf8');
function body(src: string, head: string): string {
  const start = src.indexOf(head);
  expect(start, head).toBeGreaterThan(0);
  return src.slice(start, src.indexOf('\n}\n', start));
}

const A_ID = 'EI0000000000000000';
const H = 3600;

beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    key: () => null,
    length: 0,
  });
  setActivePinia(createPinia());
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

function save() {
  const b = syntheticBackup();
  const t = Math.floor(Date.now() / 1000) - 2 * H;
  b.eiUserId = A_ID;
  b.settings.lastBackupTime = t;
  b.approxTime = t;
  b.farms[0].lastStepTime = t;
  resolveColleggtibleContracts(b);
  return markRaw(b);
}

/** What App's `storesSetUpFromSave` reads (save time and TE only). */
function oldSetUpCheck(): boolean {
  const init = useInitialStateStore();
  return (
    init.hasData &&
    init.lastBackupTime > 0 &&
    init.lastBackupTime === backupSecondsOf(init.rawBackup) &&
    useChainSearchStore().currentTE === plannerStartTEOf(init.rawBackup)
  );
}

describe('a switch to a save with nothing pending (the stores, as App loads them)', () => {
  it('passes the save-time-and-TE check while still the quick load; set up, it is the save’s own', async () => {
    const raw = save();
    useUIStore().screenPlayerId = A_ID;
    // submitPlayerId's load: 'default', then the farm caught up to now.
    const { teEarnedPerEgg } = loadAndSyncBackup(A_ID, raw, 'default');
    const context = getSimulationContext();
    const baseState = createBaseEngineState(null);
    catchUpFarmState(
      computeSnapshot(baseState, context),
      baseState.bankValue,
      context.ascensionStartTime,
      teEarnedPerEgg
    );
    const store = useChainSearchStore();
    // The hole: the old check says set up, the stores are still the switch's.
    expect(oldSetUpCheck()).toBe(true);
    expect(store.startWait).toBe('switch');
    // setUpFromSaveInHand: set up from the save in hand.
    await initPlanFuture(A_ID, raw, 'fresh');
    expect(store.startWait).toBe('');
    // The stores' farm is then the save's own: the run's farm matches its key (useCurrentSim).
    expect(farmPrint(useInitialStateStore().currentFarmState)).toBe(farmPrint(saveFarmOf(raw)));
  });
});

describe('App sets a switch’s quick load up on My Runs', () => {
  it('loadSaveForMyRuns treats the stores as set up only when startWait is clear too', () => {
    const load = body(app, 'function loadSaveForMyRuns(): void {');
    expect(load).toMatch(/\|\| \(storesSetUpFromSave\.value && chainSearchStore\.startWait === ''\)\) return;/);
  });
  it('and looks again when startWait changes; still once per account and save (no loop)', () => {
    const w = app.split('\n').find(l => l.startsWith('watch(') && l.includes('loadSaveForMyRuns);'));
    expect(w).toContain('() => chainSearchStore.startWait');
    const load = body(app, 'function loadSaveForMyRuns(): void {');
    expect(load).toContain('if (myRunsLoadFor === forSave');
    expect(load).toContain('myRunsLoadFor = forSave;');
  });
});

describe('the tracker while the save is still being set up', () => {
  it('says the shipped waiting line, never "no stop ahead"', () => {
    const waiting = buildUpSimGap({
      asked: false,
      planWanted: true,
      hasSave: true,
      onVirtue: true,
      followed: true,
      account: true,
      storeReady: false,
    });
    expect(waiting).toEqual({ status: 'waiting', reason: "the planner's inputs are not this save's yet" });
    expect(nowPage).toMatch(/storeReady: storeReady\.value && !store\.startWait,/);
  });
});
