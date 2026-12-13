/**
 * humility-stay now (13 Dec 2026): auto/buildUp.ts `runBuildUpUntilC3`'s `stayNow`, with every shift and purchase helper
 * stubbed as in buildUp.spec.ts and the TE wait stubbed to record its calls.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getThresholdForTE, TE_BREAKPOINTS } from '@/lib/truthEggs';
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

/** runTEWaitShift's calls (the stays), and what each returns: a wait_for_te on the egg, `maxWaitSeconds` long when finite. */
const waits: { egg: string; target: number; rate: number; max: number }[] = [];
vi.mock('./shifts/te-wait', async importOriginal => ({
  ...(await importOriginal<object>()),
  runTEWaitShift: (s: EngineState, _c: unknown, egg: string, target: number, rate: number, max = Infinity) => {
    waits.push({ egg, target, rate, max });
    const seconds = Number.isFinite(max) ? max : 4321;
    return {
      actions: [{ type: 'wait_for_te', payload: { egg, targetTE: target, timeSeconds: seconds } } as never],
      elapsedSeconds: seconds,
      endState: { ...s },
    };
  },
}));

const { runBuildUpUntilC3 } = await import('./buildUp');

/** Humility at exactly 36 TE; R50k lays its 37th in 50,000 s, R500k in 500,000 s. */
const AT36 = getThresholdForTE(36);
const GAP = getThresholdForTE(37) - AT36;
const R50k = GAP / 50000;
const R500k = GAP / 500000;
const TE_CAP = TE_BREAKPOINTS.length;

/** A built farm part-way through its ascension (vehicles and habs bought), on `egg`. */
const farm = (o: Partial<EngineState> = {}): EngineState =>
  ({
    currentEgg: 'humility',
    habIds: [18, 18, 18, 18],
    vehicles: [{ vehicleId: 11, trainLength: 6 }],
    bankValue: 1e40,
    population: 1e10,
    lastStepTime: 0,
    researchLevels: { comfy_nests: 10 },
    eggsDelivered: { humility: AT36 },
    ...o,
  }) as EngineState;

beforeEach(() => {
  inPlace = {};
  ran.length = 0;
  c1Limits.length = 0;
  waits.length = 0;
});

// AAAP (humility-stay now, 13 Dec 2026; Jordan's beta 00b892d6c at 2:52 PM): a save already on Humility with "Wait for ships,
// then shift" was sent to Kindness at once, the stay coming only at H1 five days later. The build-up's farm on Humility now
// stays first, before any step of its walk.
describe('continue my build-up from a farm on Humility: the stay comes first', () => {
  it('(a) wait for ships: the ships are later than the next TE, so it stays for the ships, before any shift', () => {
    inPlace = { K2: 60 };
    const pre = runBuildUpUntilC3(farm(), {} as never, 0, { shipsSeconds: 138240, rate: R50k });
    expect(waits[0]).toEqual({ egg: 'humility', target: TE_CAP, rate: R50k, max: 138240 });
    expect(pre.actions[0]).toMatchObject({ type: 'wait_for_te', payload: { egg: 'humility' } });
    const firstShift = pre.actions.findIndex(a => a.type === 'shift');
    expect(firstShift === -1 || firstShift > 0).toBe(true);
    expect(ran[0]).not.toBe('K1 shift');
    expect(pre.elapsedSeconds).toBeGreaterThanOrEqual(138240);
    expect(pre.humilityStayed).toBe(true);
  });

  it('(a) wait for ships: the next TE is later than the ships, so it stays to the next TE (whichever is later)', () => {
    const pre = runBuildUpUntilC3(farm(), {} as never, 0, { shipsSeconds: 138240, rate: R500k });
    expect(waits[0]).toEqual({ egg: 'humility', target: 37, rate: R500k, max: Infinity });
    expect(pre.humilityStayed).toBe(true);
  });

  it('(b) next TE, then leave: stays to Humility\'s next TE at the save\'s rate', () => {
    const pre = runBuildUpUntilC3(farm(), {} as never, 0, { nextTe: true, rate: R50k });
    expect(waits).toEqual([{ egg: 'humility', target: 37, rate: R50k, max: Infinity }]);
    expect(pre.actions[0]).toMatchObject({ type: 'wait_for_te' });
    expect(pre.humilityStayed).toBe(true);
  });

  it('(d) a farm on another egg: no stay, the walk exactly as without it', () => {
    inPlace = { K1: 10 };
    const without = runBuildUpUntilC3(farm({ currentEgg: 'curiosity' }), {} as never);
    const ranWithout = [...ran];
    ran.length = 0;
    const withIt = runBuildUpUntilC3(farm({ currentEgg: 'curiosity' }), {} as never, 0, { shipsSeconds: 138240, rate: R50k });
    expect(waits).toEqual([]);
    expect(withIt).toEqual(without);
    expect(ran).toEqual(ranWithout);
  });

  it('(e) the mode off (no stayNow): a farm on Humility walks exactly as before, no stay and no humilityStayed', () => {
    inPlace = { K2: 60 };
    const pre = runBuildUpUntilC3(farm(), {} as never);
    expect(waits).toEqual([]);
    expect(pre.actions.some(a => a.type === 'wait_for_te')).toBe(false);
    expect('humilityStayed' in pre).toBe(false);
  });
});
