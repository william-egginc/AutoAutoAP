/**
 * THE BUYING TIME, RECALIBRATED (orchestrator job 8 Dec 2026, from notes/aaap-sync-2026-12-08/V1.md: game hands replayed the
 * planner's full fresh-ascension buy list on a contract farm, human estimates per phase, every phase checked against the saves).
 * Before: research only, 2 s a line + 0.03 s a level. Now every kind of buy costs what a person takes, and a check-in that buys
 * research pays 1.5 s to open and close Research. Shifts are not measured on virtue: 0.
 *
 * It moves CHECK-IN times only, never the route's dates (the simulator buys in 0 s). The numbers are pinned here once, then each
 * kind on its own, then the V1 phases as the human estimates give them.
 */
import { describe, expect, it } from 'vitest';
import {
  BUY_SECONDS_PER_CHECK_IN,
  BUY_SECONDS_PER_LEVEL,
  BUY_SECONDS_PER_NAME,
  BUY_SECONDS_HAB,
  BUY_SECONDS_SET_ITEM,
  BUY_SECONDS_SILO,
  BUY_SECONDS_SILO_OPEN,
  BUY_SECONDS_TRAIN_CAR,
  BUY_SECONDS_TRAIN_ROW,
  BUY_SECONDS_VEHICLE_HIRE,
  BUY_SECONDS_VEHICLE_UPGRADE,
  SET_SWAP_ITEMS,
  buildUpTracker,
  buySeconds,
  type TrackerResult, CHECK_IN_GAP } from './buildUpTracker';
// These pin what they pin under the pre-window 60 s rule (`gapSeconds`): the check-in window (13 Dec 2026) is pinned in buildUpTracker.window.spec.ts.
import { mt, NO_BUY_TIME, ZONE } from './buildUpTracker.fixture';
import type { BuildUpAction } from '@/search/buildUpActions';

const NOW = mt(10, 29, 12, 0);
const T0 = mt(10, 29, 12, 0, 0);
const research = (t: number, id: string, from: number, to: number): BuildUpAction => ({ t, kind: 'research', label: id, id, fromLevel: from, level: to });
const hire = (t: number, slot: number): BuildUpAction => ({ t, kind: 'vehicle', label: 'Quantum Transporter', slot, itemId: 7 });
const cars = (t: number, slot: number, from: number, to: number): BuildUpAction => ({ t, kind: 'trainCar', label: 'train car', slot, fromLevel: from, level: to });
const hab = (t: number, slot: number): BuildUpAction => ({ t, kind: 'hab', label: 'Chicken Universe', slot, itemId: 18 });
const silo = (t: number, from: number): BuildUpAction => ({ t, kind: 'silo', label: 'silo', fromLevel: from, count: from + 1 });
const shift = (t: number, egg: string): BuildUpAction => ({ t, kind: 'shift', label: egg, id: egg });
const prestige = (t: number): BuildUpAction => ({ t, kind: 'prestige', label: 'prestige', id: 'curiosity' });
const set = (t: number, id: string): BuildUpAction => ({ t, kind: 'artifactSet', label: `${id} set`, id, detail: 'equip_artifact_set' });
const run = (actions: BuildUpAction[], over: Partial<Parameters<typeof buildUpTracker>[0]> = {}): TrackerResult =>
  buildUpTracker({ gapSeconds: CHECK_IN_GAP, actions, zone: ZONE, hours: null, now: NOW, ...over });
const at = (r: TrackerResult) => r.checkIns.map(c => c.at);
/** A second action of a later check-in, far enough out that only the buying time moves it. */
const after = (t: number) => research(t, 'zz_after', 0, 1);
/** How long the first check-in's buying took, read from where the next one fell (a gap of 60 s after it). */
const took = (first: BuildUpAction[]): number => {
  const next = first[0].t + 1;
  const r = run([...first, after(next)]);
  return at(r)[1] - at(r)[0] - 60;
};

describe('the measured numbers (V1, 8 Dec 2026)', () => {
  it('are pinned', () => {
    expect(BUY_SECONDS_PER_LEVEL).toBeCloseTo(1 / 65, 10);
    expect(BUY_SECONDS_PER_NAME).toBe(1.4);
    expect(BUY_SECONDS_PER_CHECK_IN).toBe(1.5);
    expect(BUY_SECONDS_VEHICLE_HIRE).toBe(3);
    expect(BUY_SECONDS_VEHICLE_UPGRADE).toBe(1.5);
    expect(BUY_SECONDS_TRAIN_CAR).toBe(0.4);
    expect(BUY_SECONDS_TRAIN_ROW).toBe(1.4);
    expect(BUY_SECONDS_HAB).toBe(4.5);
    expect(BUY_SECONDS_SILO_OPEN).toBe(3);
    expect(BUY_SECONDS_SILO).toBe(0.8);
    expect(BUY_SECONDS_SET_ITEM).toBe(8);
    expect(SET_SWAP_ITEMS).toBe(6);
  });
});

describe('research: a check-in costs 1.5 s + 1.4 s a line + levels / 65', () => {
  it('a one-line check-in is about 3 s (V1: one-line sittings, 3 s each)', () => {
    expect(buySeconds([research(T0, 'a', 0, 1)], BUY_SECONDS_PER_LEVEL, BUY_SECONDS_PER_NAME)).toBeCloseTo(1.5 + 1.4 + 1 / 65, 6);
  });
  it('65 levels on one line: 1.5 + 1.4 + 1', () => {
    expect(buySeconds([research(T0, 'a', 0, 65)], BUY_SECONDS_PER_LEVEL, BUY_SECONDS_PER_NAME)).toBeCloseTo(3.9, 6);
  });
  it('V1 research totals: 183 check-ins, 312 lines, 1,896 levels fit 746 s', () => {
    const fit = 183 * BUY_SECONDS_PER_CHECK_IN + 312 * BUY_SECONDS_PER_NAME + 1896 * BUY_SECONDS_PER_LEVEL;
    expect(Math.abs(fit - 746) / 746).toBeLessThan(0.01);
  });
  it('the per-check-in time is paid once however many lines, and not at all without research', () => {
    const lines = ['a', 'b', 'c'].map(id => research(T0, id, 0, 0 + 1));
    expect(buySeconds(lines, 0, 0)).toBe(1.5);
    expect(buySeconds([hab(T0, 0)], 0, 0)).toBe(BUY_SECONDS_HAB);
  });
  it('moves the next check-in: 30 one-level lines take 1.5 + 42 + 0.46 s, then the 60 s gap', () => {
    const lines = Array.from({ length: 30 }, (_, i) => research(T0, `n${i}`, 0, 1));
    expect(took(lines)).toBeCloseTo(1.5 + 30 * 1.4 + 30 / 65, 1);
  });
});

describe('vehicles and train cars', () => {
  it('a hire is 3 s, a later upgrade of the same slot 1.5 s', () => {
    expect(took([hire(T0, 0)])).toBeCloseTo(3, 6);
    const r = run([hire(T0, 0), { ...hire(T0 + 600, 0), label: 'Hyperloop Train', itemId: 11 }, after(T0 + 9000)]);
    // The second check-in is the upgrade: 1.5 s.
    const second = at(run([hire(T0, 0), { ...hire(T0 + 600, 0), label: 'Hyperloop Train', itemId: 11 }, after(T0 + 601)]));
    expect(second[2] - second[1] - 60).toBeCloseTo(1.5, 6);
    expect(r.checkIns.length).toBe(3);
  });
  it('the engine climbing Trike, then Quantum Transporter, then Hyperloop in one moment is one hire (the last vehicle is bought straight away)', () => {
    expect(took([hire(T0, 0), { ...hire(T0, 0), label: 'Hyperloop Train', itemId: 11 }])).toBeCloseTo(3, 6);
  });
  it('cars: 0.4 s a car and 1.4 s a train row (K2: 17 trains x 5 to 8 is about 45 s)', () => {
    const k2 = Array.from({ length: 17 }, (_, s) => cars(T0, s, 5, 8));
    expect(took(k2)).toBeCloseTo(17 * (3 * 0.4 + 1.4), 6);
    expect(took(k2)).toBeGreaterThan(43);
    expect(took(k2)).toBeLessThan(47);
  });
  it('K3: 17 trains x 8 to 9 is about 30 s', () => {
    const k3 = Array.from({ length: 17 }, (_, s) => cars(T0, s, 8, 9));
    expect(took(k3)).toBeCloseTo(17 * (0.4 + 1.4), 6);
  });
  it('cars bought one at a time by the engine (5 to 6, 6 to 7, 7 to 8) count three cars and one row', () => {
    expect(took([cars(T0, 0, 5, 6), cars(T0, 0, 6, 7), cars(T0, 0, 7, 8)])).toBeCloseTo(3 * 0.4 + 1.4, 6);
  });
});

describe('habs, silos, set swaps, shifts', () => {
  it('a hab lot is 4.5 s (V1: 4 to 5 s)', () => {
    expect(took([hab(T0, 0), hab(T0, 1)])).toBeCloseTo(9, 6);
  });
  it('silos: 3 s to open the screen + 0.8 s a silo (R1: 7 builds, about 8.6 s)', () => {
    expect(took(Array.from({ length: 7 }, (_, i) => silo(T0, i + 1)))).toBeCloseTo(3 + 7 * 0.8, 6);
    expect(took([silo(T0, 8)])).toBeCloseTo(3.8, 6);
  });
  /** The buying time of the check-in the set action is in: the gap after it, less the 60 s. */
  const swapTook = (actions: BuildUpAction[]): number => {
    const r = run([prestige(T0 - 7200), shift(T0 - 3600, 'humility'), ...actions, after(T0 + 1)]);
    const i = r.checkIns.findIndex(c => c.at === T0);
    return r.checkIns[i + 1].at - r.checkIns[i].at - 60;
  };
  it('a set swap on Humility is 8 s an item, 6 items: 48 s (H1: 3 off and 3 on, about 50 s)', () => {
    expect(SET_SWAP_ITEMS * BUY_SECONDS_SET_ITEM).toBe(48);
    expect(swapTook([set(T0, 'elr')])).toBeCloseTo(48, 6);
  });
  it('the update + equip pair of one swap is charged once', () => {
    expect(swapTook([set(T0, 'elr'), set(T0, 'elr')])).toBeCloseTo(48, 6);
  });
  it('the starting set, equipped at the prestige before any shift, is not a swap: free', () => {
    const r = run([prestige(T0), set(T0, 'earnings'), after(T0 + 1)]);
    expect(at(r)[1] - at(r)[0]).toBeCloseTo(60, 6);
  });
  it('a swap the page leaves out (not on Humility) costs nothing', () => {
    const lead = [prestige(T0 - 7200), shift(T0 - 3600, 'curiosity')];
    expect(at(run([...lead, set(T0, 'elr'), after(T0 + 1)]))).toEqual(at(run([...lead, set(T0, 'elr'), after(T0 + 1)], { buyRates: { setItem: 0 } })));
  });
  it('shifts cost nothing (not measured on virtue); the "send your ships" time at a Humility stop is its own, in buildUpTracker.sendships.spec.ts', () => {
    expect(took([shift(T0, 'kindness')])).toBe(0);
    expect(took([{ ...shift(T0, 'humility') }])).toBeCloseTo(28, 6);
  });
});

describe('a check-in mixes kinds: they add', () => {
  it('research + a hab + silos in one check-in', () => {
    const items = [research(T0, 'a', 0, 65), hab(T0, 0), silo(T0, 1), silo(T0, 2)];
    expect(took(items)).toBeCloseTo(1.5 + 1.4 + 1 + 4.5 + 3 + 1.6, 6);
  });
});

describe('only the check-in times move', () => {
  it('the first check-in stays at its planned time, and a later one planned far out is where it was planned', () => {
    const items = [research(T0, 'a', 0, 65), hab(T0, 0)];
    const r = run([...items, after(T0 + 3600)]);
    expect(at(r)).toEqual([T0, T0 + 3600]);
  });
  it('with every cost set to 0 the times are the plan\'s (the mechanism specs use this)', () => {
    const items = [research(T0, 'a', 0, 650), hab(T0, 0)];
    const r = run([...items, after(T0 + 5)], NO_BUY_TIME);
    expect(at(r)).toEqual([T0, T0 + 60]);
  });
});
