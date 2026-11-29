/**
 * 29 Nov 2026 review: an account switch during a slow save set-up. prepareAutoPlanner(A) awaited initPlanFuture(A),
 * whose fetch was slow; the player entered B (keyboard, behind the loading overlay), B's save loaded, and then A's
 * fetch came back and initPlanFuture reset the stores and loaded A's save under B's ID. Now the caller passes
 * stillCurrent, initPlanFuture checks it once the save is in and leaves the stores alone when a newer load took over,
 * and App only clears `loading` for the load that is still current.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let releaseFetch: () => void = () => {};

vi.mock('./reset', () => ({ resetAllStores: vi.fn(async () => void calls.push('reset')) }));
vi.mock('lib/planners/modes/fetchBackup', () => ({
  fetchPlayerBackup: vi.fn(
    (id: string) => new Promise(res => (releaseFetch = () => res({ backup: { eiUserId: id } })))
  ),
}));
vi.mock('./utils', () => ({
  loadAndSyncBackup: vi.fn((id: string) => void calls.push(`load ${id}`)),
  rollUpPendingTE: vi.fn(),
}));
vi.mock('@/stores/actions', () => ({
  useActionsStore: () => ({ getStartAction: () => null, setInitialSnapshot: vi.fn(async () => {}) }),
}));
vi.mock('@/stores/plan', () => ({
  usePlanStore: () => ({ resetToCurrentDateTime() {}, setBankValue() {}, setCurrentEgg() {} }),
}));
vi.mock('lib/planners/engine/compute', () => ({ computeSnapshot: () => ({}) }));
vi.mock('lib/planners/engine/adapter', () => ({ getSimulationContext: () => ({}), createBaseEngineState: () => ({}) }));
vi.mock('@/lib/teOverrideAccount', () => ({ syncTEOverrideToAccount: () => false }));
vi.mock('@/auto/startingTE', () => ({ applyAutoStartingTE: vi.fn() }));
vi.mock('@/stores/initialState', () => ({
  useInitialStateStore: () => ({ markSetUp: (s: string) => void calls.push(`setUp ${s}`) }),
}));

const { initPlanFuture } = await import('./planFuture');
const A = 'EI9876543210987654';

beforeEach(() => {
  calls.length = 0;
});

describe('initPlanFuture with stillCurrent', () => {
  it('a load that a newer one took over while its save was fetched leaves the stores alone', async () => {
    let current = true;
    const run = initPlanFuture(A, undefined, undefined, { stillCurrent: () => current });
    await Promise.resolve();
    current = false; // the player entered another account and its save came in first
    releaseFetch();
    await run;
    expect(calls).toEqual([]);
  });

  it('a load still current sets up as before', async () => {
    const run = initPlanFuture(A, undefined, undefined, { stillCurrent: () => true });
    await Promise.resolve();
    releaseFetch();
    await run;
    expect(calls).toEqual(['reset', `load ${A}`, 'setUp fresh']);
  });

  it('with no option it sets up as before', async () => {
    const run = initPlanFuture(A);
    await Promise.resolve();
    releaseFetch();
    await run;
    expect(calls).toEqual(['reset', `load ${A}`, 'setUp fresh']);
  });
});

describe('App passes it, and only the current load clears loading (source)', () => {
  const app = readFileSync(new URL('../../App.vue', import.meta.url), 'utf8');
  function fn(head: string): string {
    const start = app.indexOf(head);
    expect(start, head).toBeGreaterThan(0);
    return app.slice(start, app.indexOf('\n}\n', start));
  }

  it('submitPlayerId starts a new load generation before it fetches', () => {
    const body = fn('async function submitPlayerId(');
    expect(body.indexOf('saveGen++;')).toBeGreaterThan(body.indexOf('if (isPlaceholderId(id)) {'));
    expect(body.indexOf('saveGen++;')).toBeLessThan(body.indexOf('await requestSave(id)'));
  });

  for (const head of ['async function prepareAutoPlanner(): Promise<string> {', 'async function setUpFromSaveInHand(): Promise<void> {']) {
    it(`${head.split('(')[0]} sets up only while its load is current`, () => {
      const body = fn(head);
      expect(body).toContain('const gen = saveGen;');
      const calls = body.match(/await initPlanFuture\([^;]*\);/g) ?? [];
      expect(calls.length).toBeGreaterThan(0);
      for (const c of calls) expect(c).toContain('{ stillCurrent }');
      expect(body).toMatch(/finally \{\s*if \(gen === saveGen\) loading\.value = false;\s*\}/);
    });
  }

  it('a stale prepareAutoPlanner shows no failure and does not fall back to the older save', () => {
    const body = fn('async function prepareAutoPlanner(): Promise<string> {');
    const caught = body.slice(body.indexOf('} catch (e) {'));
    expect(caught.indexOf('if (!stillCurrent())')).toBeLessThan(caught.indexOf('error.value = LATEST_SAVE_FAILED;'));
    expect(caught.indexOf('if (!stillCurrent())')).toBeLessThan(caught.indexOf('await planFromLastGoodSave();'));
  });
});
