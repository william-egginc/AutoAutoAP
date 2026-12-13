/**
 * THE KEPT PLAN IS RE-TIMED ON EVERY NEWER SAVE (Jordan, 4 Dec 2026, 8:20 PM). The plan the simulator makes for the newest
 * save (`fresh`, already asked for while the tracker is open) gives the unbought lines their times from the save's own cash
 * and income; the buys, their order, the bought lines, the plan's start and the anchor stay. A manual tick follows its buys
 * to the line they are on now. Once per save, written once, and a reload does not do it again. The Re-plan button is as
 * before.
 *
 * Placeholder plan and farms (no player), fixed clock, stubbed storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { buildUpWanted, useBuildUpTracker } from './useBuildUpTracker';
import { HOURS, mt, ZONE } from '@/lib/buildUpTracker.fixture';
import { readAnchoredPlan } from '@/lib/buildUpTracker';
import type { SaveFarm } from '@/lib/buildUpBought';
import type { BuildUpAction, BuildUpPlan, BuildUpStart } from '@/search/buildUpActions';

beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const farm = (ec: number, nl: number, nnr: number): SaveFarm => ({
  egg: 'curiosity',
  researchLevels: { enlightened_chickens: ec, neural_linking: nl, neural_net_refine: nnr },
  habIds: [18, 18, 18, 18],
  vehicles: [{ vehicleId: 11, trainLength: 8 }],
  siloCount: 9,
  artifactSet: null,
});
const START: BuildUpStart = {
  egg: 'curiosity',
  researchLevels: { enlightened_chickens: 93, neural_linking: 29, neural_net_refine: 13 },
  habIds: [18, 18, 18, 18],
  vehicles: [{ vehicleId: 11, trainLength: 8 }],
  siloCount: 9,
};
const buy = (t: number, id: string, label: string, from: number, to: number): BuildUpAction => ({ t, kind: 'research', label, id, fromLevel: from, level: to, cost: 1e41 });
const ASC = mt(11, 4, 9, 0);
const SAVE_A = mt(11, 6, 13, 51);
const SAVE_B = mt(11, 6, 14, 50);
const EC = (t: number, from: number, to: number) => buy(t, 'enlightened_chickens', 'Enlightened Chickens', from, to);

/** The plan from the 1:51 PM save: three buys by 2:02 PM, then 2:27 PM and 5:30 PM. */
const planA = (): BuildUpPlan => ({
  startedAt: SAVE_A,
  accountKey: 'acct-hash',
  variantKey: 'buildup',
  start: START,
  actions: [
    EC(mt(11, 6, 13, 59), 93, 101),
    buy(mt(11, 6, 13, 59), 'neural_net_refine', 'Neural Net Refinement', 13, 14),
    buy(mt(11, 6, 14, 2), 'neural_linking', 'Neural Linking', 29, 30),
    EC(mt(11, 6, 14, 27), 101, 102),
    EC(mt(11, 6, 17, 30), 102, 103),
  ],
  siloSeconds: 97200,
  endTime: mt(11, 8, 9, 0),
  from: { backupTime: SAVE_A, farm: farm(93, 29, 13) },
});
/** The plan from the 2:50 PM save: the first three are in the save; the rest come 12 min later (a short save). */
const planB = (shortBy = 12 * 60, from = SAVE_B): BuildUpPlan => ({
  ...planA(),
  startedAt: from + 600,
  actions: [EC(mt(11, 6, 14, 27) + shortBy, 101, 102), EC(mt(11, 6, 17, 30) + shortBy, 102, 103)],
  from: { backupTime: from, farm: farm(101, 30, 14) },
});

function setup() {
  const r = {
    account: ref<string | null>('acct-hash'),
    hasSave: ref(true),
    onVirtue: ref<boolean | null>(true),
    followed: ref(true),
    building: ref(true),
    ascensionStart: ref<number | null>(ASC),
    saveSeconds: ref(SAVE_A),
    zone: ref(ZONE),
    hours: ref(HOURS),
    now: ref(SAVE_A + 60),
    fresh: ref<BuildUpPlan | null>(null),
    sim: ref<{ status: 'working' | 'waiting' | 'failed' | 'done'; reason?: string } | null>({ status: 'working' }),
    saveFarm: ref<SaveFarm | null>(farm(93, 29, 13)),
    saveLoading: ref(false),
    simKey: ref<string | null>(null),
  };
  const scope = effectScope();
  const t = scope.run(() => useBuildUpTracker(r))!;
  return { r, t, scope };
}
const timesOf = (t: ReturnType<typeof useBuildUpTracker>) => t.plan.value!.plan.actions.map(a => a.t);
const lineWith = (t: ReturnType<typeof useBuildUpTracker>, text: string) => t.result.value!.lines.find(l => l.tickable && l.text.includes(text))!;

/** The 1:51 PM plan kept, then the 2:50 PM save on screen with its plan in. */
async function keptThenNewer(shortBy?: number) {
  const s = setup();
  s.r.fresh.value = planA();
  await nextTick();
  s.r.sim.value = { status: 'done' };
  s.r.saveSeconds.value = SAVE_B;
  s.r.saveFarm.value = farm(101, 30, 14);
  s.r.now.value = SAVE_B + 60;
  s.r.fresh.value = planB(shortBy);
  await nextTick();
  return s;
}

describe('the kept plan is re-timed from a newer save', () => {
  it('the unbought buys take the new save\'s times, same buys in the same order; the bought ones stay', async () => {
    const { t, scope } = await keptThenNewer();
    expect(timesOf(t)).toEqual([mt(11, 6, 13, 59), mt(11, 6, 13, 59), mt(11, 6, 14, 2), mt(11, 6, 14, 39), mt(11, 6, 17, 42)]);
    expect(t.plan.value!.plan.actions.map(a => `${a.id} ${a.level}`)).toEqual(planA().actions.map(a => `${a.id} ${a.level}`));
    expect(lineWith(t, 'Enlightened Chickens (101 → 102)').time).toBe('2:44 PM'); // the buy is at 2:39 PM; its check-in is at the end of its 5 minute window (13 Dec 2026)
    scope.stop();
  });

  it('what is anchored does not move: the anchor save and farm, the start, the plan\'s own start time', async () => {
    const { t, scope } = await keptThenNewer();
    const a = t.plan.value!;
    expect(a.saveSeconds).toBe(SAVE_A);
    expect(a.anchorFarm).toEqual(farm(93, 29, 13));
    expect(a.plan.start).toEqual(START);
    expect(a.plan.startedAt).toBe(SAVE_A);
    expect(a.plan.retimedFrom).toBe(SAVE_B);
    scope.stop();
  });

  it('the save\'s ticks are as before (the bought lines are ticked, the others not)', async () => {
    const { t, scope } = await keptThenNewer();
    expect(t.ticks.value.has(lineWith(t, 'Neural Linking').key)).toBe(true);
    expect(t.ticks.value.has(lineWith(t, 'Enlightened Chickens (101 → 102)').key)).toBe(false);
    expect(t.summary.value?.done).toBe(1); // was 2 before the check-in window merged two buys 3 minutes apart into one check-in
    scope.stop();
  });

  it('the player\'s own tick follows its buys to the line they are on now', async () => {
    const s = setup();
    s.r.fresh.value = planA();
    await nextTick();
    const key = lineWith(s.t, 'Enlightened Chickens (101 → 102)').key;
    s.t.toggleTick(key, true);
    expect(s.t.ticks.value.has(key)).toBe(true);
    s.r.sim.value = { status: 'done' };
    s.r.saveSeconds.value = SAVE_B;
    s.r.saveFarm.value = farm(101, 30, 14);
    s.r.fresh.value = planB();
    await nextTick();
    const moved = lineWith(s.t, 'Enlightened Chickens (101 → 102)');
    expect(moved.key).not.toBe(key);
    expect(s.t.ticks.value.has(moved.key)).toBe(true);
    expect(s.t.ticks.value.has(key)).toBe(false);
    s.scope.stop();
  });

  it('written once: the stored plan has the new times and the save it was timed from; a reload does not re-time it again', async () => {
    const { t, r, scope } = await keptThenNewer();
    const stored = readAnchoredPlan('acct-hash')!;
    expect(stored.plan.actions.map(a => a.t)).toEqual(timesOf(t));
    expect(stored.plan.retimedFrom).toBe(SAVE_B);
    scope.stop();
    // The page again, same save, its plan in again.
    const again = setup();
    again.r.saveSeconds.value = SAVE_B;
    again.r.saveFarm.value = farm(101, 30, 14);
    again.r.fresh.value = planB(15 * 60);
    await nextTick();
    expect(timesOf(again.t)).toEqual(timesOf(t));
    void r;
    again.scope.stop();
  });

  it('a save no newer than the one it was timed from (or the plan\'s own) changes nothing', async () => {
    const { t, r, scope } = await keptThenNewer();
    const before = timesOf(t);
    r.fresh.value = planB(30 * 60, SAVE_B);
    await nextTick();
    expect(timesOf(t)).toEqual(before);
    r.fresh.value = planB(30 * 60, SAVE_A);
    await nextTick();
    expect(timesOf(t)).toEqual(before);
    scope.stop();
  });

  it('an even newer save re-times again, from the times it now has', async () => {
    const { t, r, scope } = await keptThenNewer();
    const SAVE_C = mt(11, 6, 16, 10);
    r.saveSeconds.value = SAVE_C;
    r.saveFarm.value = farm(102, 30, 14);
    r.fresh.value = { ...planB(0, SAVE_C), actions: [EC(mt(11, 6, 17, 20), 102, 103)] };
    await nextTick();
    expect(timesOf(t)).toEqual([mt(11, 6, 13, 59), mt(11, 6, 13, 59), mt(11, 6, 14, 2), mt(11, 6, 14, 39), mt(11, 6, 17, 20)]);
    expect(t.plan.value!.plan.retimedFrom).toBe(SAVE_C);
    scope.stop();
  });

  it('a save that holds nothing of the plan changes no time (the Re-plan button is for that), and is not asked for again', async () => {
    const s = setup();
    s.r.fresh.value = planA();
    await nextTick();
    const before = timesOf(s.t);
    s.r.sim.value = { status: 'done' };
    s.r.saveSeconds.value = SAVE_B;
    s.r.fresh.value = { ...planB(), actions: [buy(mt(11, 6, 15, 0), 'comfy_nests', 'Comfortable Nests', 1, 2)] };
    await nextTick();
    expect(timesOf(s.t)).toEqual(before);
    expect(s.t.plan.value!.plan.retimedFrom).toBe(SAVE_B);
    expect(buildUpWanted.value).toBe(false);
    s.scope.stop();
  });

  it('Re-plan still adopts the new plan whole', async () => {
    const { t, scope } = await keptThenNewer();
    t.replan();
    expect(t.replanning.value).toBe(false);
    expect(timesOf(t)).toEqual(planB().actions.map(a => a.t));
    scope.stop();
  });
});

describe('the plan is asked for again, once per newer save', () => {
  it('not while the save on screen is the one the plan was worked out from', async () => {
    const s = setup();
    s.r.fresh.value = planA();
    await nextTick();
    expect(buildUpWanted.value).toBe(false);
    s.scope.stop();
  });

  it('a newer save on screen with the kept plan: asked for, until that save\'s plan is in; then no more', async () => {
    const s = setup();
    s.r.fresh.value = planA();
    await nextTick();
    s.r.fresh.value = null;
    s.r.sim.value = { status: 'working' };
    s.r.saveSeconds.value = SAVE_B;
    s.r.saveFarm.value = farm(101, 30, 14);
    await nextTick();
    expect(buildUpWanted.value).toBe(true);
    // Best effort: the kept plan stays on screen, 'ready', not 'working it out'.
    expect(s.t.state.value).toBe('ready');
    s.r.sim.value = { status: 'done' };
    s.r.fresh.value = planB();
    await nextTick();
    expect(buildUpWanted.value).toBe(false);
    s.scope.stop();
  });

  it('not when the player is not building, or the route is not followed', async () => {
    const s = setup();
    s.r.fresh.value = planA();
    await nextTick();
    s.r.fresh.value = null;
    s.r.saveSeconds.value = SAVE_B;
    s.r.building.value = false;
    await nextTick();
    expect(buildUpWanted.value).toBe(false);
    s.r.building.value = true;
    s.r.followed.value = false;
    await nextTick();
    expect(buildUpWanted.value).toBe(false);
    s.scope.stop();
  });

  it('a run that fails leaves the kept plan as it is, ready', async () => {
    const s = setup();
    s.r.fresh.value = planA();
    await nextTick();
    const before = timesOf(s.t);
    s.r.fresh.value = null;
    s.r.saveSeconds.value = SAVE_B;
    s.r.sim.value = { status: 'failed', reason: 'the worker ran out of memory' };
    await nextTick();
    expect(timesOf(s.t)).toEqual(before);
    expect(s.t.state.value).toBe('ready');
    expect(s.t.replanError.value).toBe('');
    s.scope.stop();
  });
});

describe('a Setup change on the same save re-times once (hours, time off, no-prestige days: the simulation\'s request key holds them)', () => {
  /** The 1:51 PM plan kept, the 2:50 PM save on screen under request key B1 with its plan in: re-timed and stamped. */
  async function stampedAtB1() {
    const s = setup();
    s.r.simKey.value = 'A1';
    s.r.fresh.value = planA();
    await nextTick();
    s.r.sim.value = { status: 'done' };
    s.r.saveSeconds.value = SAVE_B;
    s.r.saveFarm.value = farm(101, 30, 14);
    s.r.now.value = SAVE_B + 60;
    s.r.simKey.value = 'B1';
    s.r.fresh.value = planB();
    await nextTick();
    return s;
  }

  it('the plan is stamped with the request key its times were worked out under', async () => {
    const { t, scope } = await stampedAtB1();
    expect(t.plan.value!.plan.retimedKey).toBe('B1');
    expect(readAnchoredPlan('acct-hash')!.plan.retimedKey).toBe('B1');
    scope.stop();
  });

  it('the same save under another setup (another key): asked for, then re-timed from that plan, once', async () => {
    const { t, r, scope } = await stampedAtB1();
    expect(buildUpWanted.value).toBe(false);
    // Hours changed: the page asks for the same save under the new setup; the plan for it is not in yet.
    r.simKey.value = 'B2';
    r.fresh.value = null;
    r.sim.value = { status: 'working' };
    await nextTick();
    expect(buildUpWanted.value).toBe(true);
    expect(t.state.value).toBe('ready');
    r.sim.value = { status: 'done' };
    r.fresh.value = planB(40 * 60);
    await nextTick();
    expect(timesOf(t)).toEqual([mt(11, 6, 13, 59), mt(11, 6, 13, 59), mt(11, 6, 14, 2), mt(11, 6, 15, 7), mt(11, 6, 18, 10)]);
    expect(t.plan.value!.plan.retimedKey).toBe('B2');
    expect(t.plan.value!.plan.retimedFrom).toBe(SAVE_B);
    expect(buildUpWanted.value).toBe(false);
    expect(readAnchoredPlan('acct-hash')!.plan.retimedKey).toBe('B2');
    // The same key again (another plan object): nothing more.
    const before = timesOf(t);
    r.fresh.value = planB(55 * 60);
    await nextTick();
    expect(timesOf(t)).toEqual(before);
    scope.stop();
  });

  it('a plan stamped with its save but no key (kept by the build before the key) is re-timed once when the key is known', async () => {
    const first = await keptThenNewer();
    expect(first.t.plan.value!.plan.retimedFrom).toBe(SAVE_B);
    expect(first.t.plan.value!.plan.retimedKey).toBeUndefined();
    first.scope.stop();
    const again = setup();
    again.r.saveSeconds.value = SAVE_B;
    again.r.saveFarm.value = farm(101, 30, 14);
    again.r.simKey.value = 'B1';
    again.r.sim.value = { status: 'working' };
    await nextTick();
    expect(buildUpWanted.value).toBe(true);
    again.r.sim.value = { status: 'done' };
    again.r.fresh.value = planB(25 * 60);
    await nextTick();
    expect(timesOf(again.t)[3]).toBe(mt(11, 6, 14, 52));
    expect(again.t.plan.value!.plan.retimedKey).toBe('B1');
    expect(buildUpWanted.value).toBe(false);
    again.scope.stop();
  });

  it('an older save under another key changes nothing', async () => {
    const { t, r, scope } = await stampedAtB1();
    const before = timesOf(t);
    r.simKey.value = 'A2';
    r.fresh.value = planB(30 * 60, SAVE_A);
    await nextTick();
    expect(timesOf(t)).toEqual(before);
    expect(t.plan.value!.plan.retimedKey).toBe('B1');
    scope.stop();
  });

  it('a page that gives no key behaves as before: stamped with the save only, no ask for a key', async () => {
    const { t, scope } = await keptThenNewer();
    expect(buildUpWanted.value).toBe(false);
    expect(t.plan.value!.plan.retimedKey).toBeUndefined();
    scope.stop();
  });
});
