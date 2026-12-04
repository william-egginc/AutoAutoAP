/**
 * Continue my build-up's walk to C3 (auto/buildUp.ts), with every shift and purchase helper stubbed:
 * a step whose purchases take no time to speak of is bought where the farm is, without its shift
 * (which would reset the farm's chickens and cash); a longer one runs exactly as a fresh build runs
 * it; C1 only on a farm that has bought nothing but research.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineState, ShiftResult } from './types';

/** Seconds each step's in-place purchases take (the trial), by step name. */
let inPlace: Record<string, number> = {};
const ran: string[] = [];
const vehicleLimits: number[] = [];

const result = (name: string, s: EngineState, seconds: number, egg?: string): ShiftResult => {
  ran.push(name);
  // A step with no entry in `inPlace` has nothing to buy, in place or after its shift (the vehicle
  // planner stands for K1's and K2's both).
  const key = name.slice(0, 2);
  const buys = inPlace[key] !== undefined || (name === 'K2 in place' && inPlace.K1 !== undefined);
  return {
    actions: [
      ...(egg ? [{ type: 'shift', payload: { toEgg: egg } } as never] : []),
      ...(buys ? [{ type: 'buy_vehicle', payload: {} } as never] : []),
    ],
    elapsedSeconds: seconds,
    endState: { ...s, ...(egg ? { currentEgg: egg, bankValue: 0, population: 1 } : {}) } as EngineState,
  };
};

const c1Limits: (number | undefined)[] = [];
vi.mock('./shifts/c1', () => ({
  runC1: (s: EngineState, _c: unknown, limit?: number) => {
    c1Limits.push(limit);
    return result('C1', s, limit ?? 1800);
  },
}));
vi.mock('./shifts/k1', () => ({ runK1: (s: EngineState) => result('K1 shift', s, 1800, 'kindness') }));
vi.mock('./shifts/i1', () => ({
  // Maxes the habs, buying them (a capped I1 that can't goes on to the rounds: buildUp.lowTe.spec.ts).
  runI1: (s: EngineState) => {
    const r = result('I1 shift', s, 99999, 'integrity');
    return {
      ...r,
      actions: [...r.actions, { type: 'buy_hab', payload: {} } as never],
      endState: { ...r.endState, habIds: [18, 18, 18, 18] },
    };
  },
  habsMaxed: (s: EngineState) => s.habIds.every(id => id === 18),
  I1_TIME_LIMIT_SECONDS: 4 * 3600,
}));
vi.mock('./shifts/c2', () => ({ runC2: (s: EngineState) => result('C2 shift', s, 14400, 'curiosity') }));
vi.mock('./shifts/k2', () => ({ K2_TIME_LIMIT_SECONDS: 24 * 3600, runK2: (s: EngineState) => result('K2 shift', s, 99999, 'kindness') }));
vi.mock('./shifts/r1', () => ({ runR1: (s: EngineState) => result('R1 shift', s, 3600, 'resilience') }));
vi.mock('./shifts/helpers/vehicles', () => ({
  runVehiclesForTimeLimit: (s: EngineState) => result('K1 in place', s, inPlace.K1 ?? 0),
  runMaxVehiclesPlan: (s: EngineState, _c: unknown, limit: number) => {
    vehicleLimits.push(limit);
    return result('K2 in place', s, inPlace.K2 ?? 0);
  },
}));
vi.mock('./shifts/helpers/habs', () => ({
  runHabPurchasePlan: (s: EngineState) => result('I1 in place', s, inPlace.I1 ?? 0),
}));
vi.mock('./shifts/helpers/silos', () => ({
  runSiloBudgetPlan: (s: EngineState) => result('R1 in place', s, inPlace.R1 ?? 0),
}));
vi.mock('./shifts/helpers/milestones', () => ({
  runBuyResearchLevelByLevel: (s: EngineState) => ({ actions: [], elapsedSeconds: inPlace.C2 ?? 0, endState: s }),
  runTierUnlockMilestone: (s: EngineState) => ({ actions: [], elapsedSeconds: 0, endState: s }),
}));
vi.mock('@/calculations/commonResearch', async importOriginal => ({
  ...(await importOriginal<object>()),
  getResearchById: () => null,
  isTierUnlocked: () => true,
}));
vi.mock('./hold', () => ({
  eggOfShift: () => null,
  holdForPlayer: (s: EngineState, _c: unknown, _t: number, e: number) => ({ heldSeconds: 0, actions: [], state: s, elapsedSeconds: e }),
}));

const { runBuildUpUntilC3, stillInC1, habsBought, vehiclesBought, vehiclesFull, silosBought, stepsBehind, IN_PLACE_SECONDS } = await import('./buildUp');

const farm = (o: Partial<EngineState> = {}): EngineState =>
  ({
    currentEgg: 'curiosity',
    habIds: [18, 18, 18, 18],
    vehicles: [{ vehicleId: 11, trainLength: 6 }],
    bankValue: 1e40,
    population: 1e10,
    lastStepTime: 0,
    researchLevels: {},
    ...o,
  }) as EngineState;

beforeEach(() => {
  inPlace = {};
  ran.length = 0;
  c1Limits.length = 0;
});

describe('continue my build-up, up to C3', () => {
  it('a step with nothing to buy is skipped, shift and all: a finished farm stays on Curiosity', () => {
    const pre = runBuildUpUntilC3(farm(), {} as never);
    expect(ran).not.toContain('K1 shift');
    expect(ran).not.toContain('I1 shift');
    expect(ran).not.toContain('K2 shift');
    expect(pre.shifted).toEqual([]);
    expect(pre.state.bankValue).toBe(1e40);
    expect(pre.stayOnCuriosity).toBe(true);
  });

  it('buys only on its own egg (Jordan): quick leftovers on another egg still shift there first', () => {
    inPlace = { I1: 30, R1: 10 };
    const pre = runBuildUpUntilC3(farm({ habIds: [0, null, null, null] }), {} as never);
    expect(pre.shifted).toEqual(['I1', 'R1']);
    expect(ran).toContain('I1 shift');
    expect(ran).toContain('R1 shift');
    expect(pre.state.currentEgg).toBe('resilience');
    expect(pre.stayOnCuriosity).toBe(false);
  });

  it('on the step\'s own egg, quick purchases are bought where the farm is: no shift, no reset', () => {
    inPlace = { K1: 10 };
    const pre = runBuildUpUntilC3(farm({ currentEgg: 'kindness' }), {} as never);
    expect(pre.shifted).toEqual([]);
    expect(ran).not.toContain('K1 shift');
    expect(pre.elapsedSeconds).toBe(10);
    expect(pre.state.bankValue).toBe(1e40);
    expect(pre.state.population).toBe(1e10);
  });

  it('runs a step as a fresh build does, shift and all, when its purchases take longer than the in-place limit', () => {
    inPlace = { I1: IN_PLACE_SECONDS + 1 };
    const pre = runBuildUpUntilC3(farm({ habIds: [0, null, null, null] }), {} as never);
    expect(pre.shifted).toEqual(['I1']);
    expect(ran).toContain('I1 shift');
    expect(pre.state.currentEgg).toBe('integrity');
    expect(pre.stayOnCuriosity).toBe(false);
  });

  it('K1 and I1 are made once: a farm on C2 that has bought vehicles and habs goes on to C2, K2 and R1, not back to K1 and I1 (Willsalt, 3 Dec 2026)', () => {
    // On Curiosity after K1 (five hyperloop trains and more) and I1 (habs), AV not maxed, silos to do: every step still has something to
    // buy, as the target-driven walk sees it. The shifts it kept before were K1, I1, K2, R1.
    inPlace = { K1: 3000, I1: 3000, C2: 10, K2: 3000, R1: 10 };
    const pre = runBuildUpUntilC3(farm({ habIds: [16, 16, null, null], vehicles: [{ vehicleId: 11, trainLength: 5 }] }), {} as never);
    expect(ran).not.toContain('K1 shift');
    expect(ran).not.toContain('I1 shift');
    expect(pre.shifted).toEqual(['K2', 'R1']);
  });

  it('a farm still on Kindness or Integrity carries on its step: K1 and I1 are skipped only from Curiosity', () => {
    inPlace = { K1: 3000, I1: 3000 };
    const onK = runBuildUpUntilC3(farm({ currentEgg: 'kindness', habIds: [0, null, null, null], vehicles: [{ vehicleId: 11, trainLength: 5 }] }), {} as never);
    expect(onK.shifted).toContain('I1');
    ran.length = 0;
    const onI = runBuildUpUntilC3(farm({ currentEgg: 'integrity', habIds: [16, 16, null, null], vehicles: [{ vehicleId: 11, trainLength: 5 }] }), {} as never);
    expect(ran).toContain('I1 in place');
    // On Integrity with the vehicles bought (the 4:07 PM save, I1 under way after K1): K1 is behind it, no shift back to Kindness.
    expect(ran).not.toContain('K1 shift');
    expect(onI.shifted).not.toContain('K1');
  });

  describe('a farm past K2 or into R1 does not restart the walk (QA, 3 Dec 2026: the 5:38 and 5:40 PM saves)', () => {
    const hyper = (n: number) => Array.from({ length: n }, () => ({ vehicleId: 11, trainLength: 7 }));
    it('5:38 PM: on Kindness, 17 Hyperloops, habs, 1 silo: R1 next, then C3 (no K1, I1, C2, K2)', () => {
      inPlace = { K1: 3000, I1: 3000, C2: 3000, K2: 0, R1: 3000 };
      const pre = runBuildUpUntilC3(farm({ currentEgg: 'kindness', vehicles: hyper(17), siloCount: 1 }), {} as never);
      expect(pre.shifted).toEqual(['R1']);
      expect(ran).not.toContain('K1 shift');
      expect(ran).not.toContain('I1 shift');
      expect(ran).not.toContain('C2 shift');
    });
    it('5:40 PM: on Resilience with 8 silos: R1 in place, nothing else; C3 next', () => {
      inPlace = { K1: 3000, I1: 3000, C2: 3000, K2: 3000, R1: 10 };
      const pre = runBuildUpUntilC3(farm({ currentEgg: 'resilience', vehicles: hyper(17), siloCount: 8 }), {} as never);
      expect(pre.shifted).toEqual([]);
      expect(ran).toEqual(['R1 in place']);
    });
    it('what is behind the farm, by egg', () => {
      expect([...stepsBehind(farm({ currentEgg: 'curiosity', habIds: [0, null, null, null], vehicles: hyper(3) }))]).toEqual(['K1']);
      expect([...stepsBehind(farm({ currentEgg: 'curiosity', vehicles: hyper(17) }))]).toEqual(['K1', 'I1', 'K2']);
      expect([...stepsBehind(farm({ currentEgg: 'integrity', vehicles: hyper(5) }))]).toEqual(['K1']);
      expect([...stepsBehind(farm({ currentEgg: 'kindness', vehicles: hyper(10) }))]).toEqual([]);
      expect([...stepsBehind(farm({ currentEgg: 'kindness', vehicles: hyper(17) }))]).toEqual(['K1', 'I1', 'C2']);
      expect([...stepsBehind(farm({ currentEgg: 'resilience', vehicles: hyper(5), siloCount: 1 }))]).toEqual([]);
      expect([...stepsBehind(farm({ currentEgg: 'resilience', vehicles: hyper(5), siloCount: 3 }))]).toEqual(['K1', 'I1', 'C2', 'K2']);
      expect([...stepsBehind(farm({ currentEgg: 'humility', vehicles: hyper(17), siloCount: 8 }))]).toEqual([]);
      expect(vehiclesFull(farm({ vehicles: hyper(16) }))).toBe(false);
      expect(silosBought(farm({ siloCount: 1 }))).toBe(false);
    });
  });

  it('what counts as bought: a vehicle or a hab beyond the starter one, never the starter alone', () => {
    expect(vehiclesBought(farm({ vehicles: [{ vehicleId: 0, trainLength: 1 }] }))).toBe(false);
    expect(vehiclesBought(farm({ vehicles: [{ vehicleId: 0, trainLength: 3 }] }))).toBe(true);
    expect(vehiclesBought(farm({ vehicles: [{ vehicleId: 11, trainLength: 1 }] }))).toBe(true);
    expect(habsBought(farm({ habIds: [0, null, null, null] }))).toBe(false);
    expect(habsBought(farm({ habIds: [0, 0, null, null] }))).toBe(true);
    expect(habsBought(farm({ habIds: [16, null, null, null] }))).toBe(true);
  });

  it('runs C1 only on a farm that has bought nothing but research', () => {
    expect(stillInC1(farm({ habIds: [0, null, null, null], vehicles: [{ vehicleId: 0, trainLength: 1 }] }))).toBe(true);
    expect(stillInC1(farm())).toBe(false);
    runBuildUpUntilC3(farm({ habIds: [0, null, null, null], vehicles: [{ vehicleId: 0, trainLength: 1 }] }), {} as never);
    expect(ran[0]).toBe('C1');
    ran.length = 0;
    runBuildUpUntilC3(farm(), {} as never);
    expect(ran).not.toContain('C1');
  });

  it('the in-place K2 has K2\'s 24-hour budget, never an unlimited one', () => {
    vehicleLimits.length = 0;
    inPlace = { K2: 30 };
    runBuildUpUntilC3(farm({ currentEgg: 'kindness' }), {} as never);
    // The last call is K2's trial (K1's nothing-to-buy probe before it is uncapped on purpose).
    expect(vehicleLimits.at(-1)).toBe(24 * 3600);
  });
});

describe('C1 is 30 minutes from when it began, not from each save (3 Dec 2026, Willsalt: the shift to Kindness slid 3:07, 3:24, 4:23 PM)', () => {
  const bare = () => farm({ habIds: [0, null, null, null], vehicles: [{ vehicleId: 0, trainLength: 1 }] });

  it('a farm in its first minute gets the whole 30 minutes', () => {
    runBuildUpUntilC3(bare(), {} as never, 60);
    expect(c1Limits).toEqual([1740]);
  });

  it('with no start known it is the 30 minutes, as before', () => {
    runBuildUpUntilC3(bare(), {} as never);
    expect(c1Limits).toEqual([1800]);
  });

  it('a farm 20 minutes in has 10 left, so each save moves the shift by nothing', () => {
    runBuildUpUntilC3(bare(), {} as never, 1200);
    expect(c1Limits).toEqual([600]);
  });

  it('a farm past 30 minutes has none left: C1 is told 0 seconds (shift to Kindness now)', () => {
    const pre = runBuildUpUntilC3(bare(), {} as never, 4260);
    expect(c1Limits).toEqual([0]);
    expect(pre.elapsedSeconds).toBeGreaterThanOrEqual(0);
  });
});
