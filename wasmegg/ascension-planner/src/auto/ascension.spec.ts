import type { VirtueEgg } from '@/types';
import { describe, expect, test } from 'vitest';
import { modifiersFromColleggtibleTiers } from 'lib/collegtibles';
import { deriveNextStartState, isPurchase, runAscensionFromC3Variant, runContinueCurrent, runUntilShift } from './ascension';
import { timeToEarnTE } from './te-thresholds';
import { runMaxVehiclesPlan } from './shifts/helpers/vehicles';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { contextAt, variantsFrom } from '@/buildTable/cell';
import { TE_BREAKPOINTS } from '@/lib/truthEggs';
import { distributeTargetTE } from './shifts/te-wait';
import type { AscensionSummary, EngineState, SimulationContext } from './types';

function fakeState(overrides: Partial<EngineState> = {}): EngineState {
  return {
    currentEgg: 'curiosity',
    shiftCount: 0,
    te: 0,
    soulEggs: 1e20,
    bankValue: 0,
    habIds: [0, null, null, null],
    vehicles: [{ vehicleId: 0, trainLength: 1 }],
    researchLevels: {},
    siloCount: 2,
    tankLevel: 0,
    artifactLoadout: [],
    activeArtifactSet: null,
    artifactSets: { earnings: null, elr: null },
    fuelTankAmounts: {} as EngineState['fuelTankAmounts'],
    eggsDelivered: {} as EngineState['eggsDelivered'],
    teEarned: {} as EngineState['teEarned'],
    population: 1e18,
    lastStepTime: 0,
    activeSales: { research: false, hab: false, vehicle: false },
    earningsBoost: { active: false, multiplier: 1 },
    ...overrides,
  };
}

function fakeContext(overrides: Partial<SimulationContext> = {}): SimulationContext {
  return {
    epicResearchLevels: {},
    colleggtibleModifiers: modifiersFromColleggtibleTiers({}),
    ascensionStartTime: 0,
    planStartOffset: 0,
    assumeDoubleEarnings: false,
    deferForEarningsMode: false,
    ...overrides,
  };
}

const PEAK_ELR = 1;
const T1 = timeToEarnTE(0, PEAK_ELR, 1);

describe('runContinueCurrent: targetTE mode (regression — unaffected by the targetEndTime addition)', () => {
  test('reaches the requested whole-TE total', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const context = fakeContext();

    const { summary } = runContinueCurrent(state, context, 0, PEAK_ELR, 3);

    expect(summary.endTE).toBe(3);
    expect(Object.values(summary.finalTE).reduce((a, b) => a + b, 0)).toBe(3);
  });
});

describe('runContinueCurrent: the plan carries the farm it starts from', () => {
  test("its start action holds the farm, so a saved plan replays from it", () => {
    const state = fakeState({
      currentEgg: 'kindness',
      researchLevels: { comfy_nests: 50 },
      habIds: [18, 18, null, null],
      vehicles: [{ vehicleId: 11, trainLength: 5 }],
      siloCount: 4,
      bankValue: 123,
      lastStepTime: 1_793_000_000,
    });
    const { actions } = runContinueCurrent(state, fakeContext(), 0, PEAK_ELR, 3);
    const start = actions[0];
    expect(start.type).toBe('start_ascension');
    expect(start.type === 'start_ascension' && start.payload.initialFarmState).toMatchObject({
      eggType: 54,
      commonResearches: { comfy_nests: 50 },
      habs: [18, 18, null, null],
      vehicles: [{ vehicleId: 11, trainLength: 5 }],
      numSilos: 4,
      cashEarned: 123,
      cashSpent: 0,
      // Eggs laid before the plan are already counted: its farm clock starts at the plan's.
      lastStepTime: 0,
    });
  });
});

describe('runContinueCurrent: targetEndTime (deadline) mode', () => {
  test('never overruns the deadline', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const context = fakeContext();
    const deadline = T1 * 2.5;

    const { summary } = runContinueCurrent(state, context, 0, PEAK_ELR, undefined, 'asc_continue', deadline);

    expect(summary.endTime).toBeLessThanOrEqual(deadline + 1e-6);
  });

  test('a budget landing mid-egg produces fractional (sub-threshold) progress via the top-up pass', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const context = fakeContext();
    const deadline = T1 * 1.5; // one whole TE, plus half of what a second egg would need

    const { summary } = runContinueCurrent(state, context, 0, PEAK_ELR, undefined, 'asc_continue', deadline);

    expect(summary.endTE).toBe(1); // only one whole TE banked
    expect(summary.endTime).toBeCloseTo(deadline, 6); // but the full deadline's worth of time was spent

    // Exactly one egg (besides the one that got the whole TE) should show real, sub-threshold progress.
    const eggs = ['curiosity', 'integrity', 'resilience', 'humility', 'kindness'] as const;
    const finalTE = summary.finalTE as unknown as Record<string, number>;
    const wholeEggs = eggs.filter(e => finalTE[e] > 0);
    expect(wholeEggs.length).toBe(1);
  });

  test('an exact-boundary budget needs no top-up: lands cleanly on a whole TE', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const context = fakeContext();

    const { summary } = runContinueCurrent(state, context, 0, PEAK_ELR, undefined, 'asc_continue', T1);

    expect(summary.endTE).toBe(1);
    expect(summary.endTime).toBeCloseTo(T1, 6);
  });

  test('targetTE takes priority over targetEndTime when both are supplied', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const context = fakeContext();

    // A deadline far too short for 2 TE, but targetTE should win and ignore it entirely.
    const { summary } = runContinueCurrent(state, context, 0, PEAK_ELR, 2, 'asc_continue', T1 * 0.1);

    expect(summary.endTE).toBe(2);
  });

  test('zero remaining budget after the whole-TE pass: no top-up, no negative time', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const context = fakeContext();

    const { summary } = runContinueCurrent(state, context, 0, PEAK_ELR, undefined, 'asc_continue', 0);

    expect(summary.endTE).toBe(0);
    expect(summary.endTime).toBe(0);
  });
});

describe('runAscension: H1 takes over the build-phase wait when K3 has nothing to buy', () => {
  test('waits on humility in H1, then K3/C4/I2/R2 only — no H2', () => {
    const te = { curiosity: 39, integrity: 40, humility: 39, resilience: 39, kindness: 40 };
    const delivered = Object.fromEntries(Object.entries(te).map(([e, n]) => [e, TE_BREAKPOINTS[n - 1]]));
    const state = deriveNextStartState(
      { finalTE: te, endSoulEggs: 1e30, endShiftCount: 0, eggsDelivered: delivered } as unknown as AscensionSummary,
      maxedBaseState()
    );
    const start = 1_793_368_800; // 2026-10-30 08:00 America/Denver
    const context = contextAt(maxedContext(), start);
    const preC3 = runUntilShift(state, context, 'C3');
    const variant = variantsFrom(preC3, context, 197)[0];
    // Leave C3 with a full fleet, so K3 would have nothing to buy.
    variant.result.endState.vehicles = runMaxVehiclesPlan(variant.result.endState, context, Infinity).endState.vehicles;

    const { actions, summary } = runAscensionFromC3Variant(state, preC3, variant, context, start, 'a', 401);

    const shifts = actions.filter(a => a.type === 'shift');
    const names = shifts.map(a => (a.type === 'shift' ? a.payload.autoShiftName : undefined));
    expect(names.slice(-5)).toEqual(['H1', 'K3', 'C4', 'I2', 'R2']);

    const h1 = shifts.find(a => a.type === 'shift' && a.payload.autoShiftName === 'H1')!;
    const k3 = shifts.find(a => a.type === 'shift' && a.payload.autoShiftName === 'K3')!;
    const h1Actions = actions.slice(actions.indexOf(h1), actions.indexOf(k3));
    expect(h1.type === 'shift' && h1.payload.peakELR).toBeGreaterThan(0);
    expect(h1Actions.some(a => a.type === 'wait_for_te' && a.payload.egg === 'humility')).toBe(true);
    expect(summary.endTE).toBe(401);
    expect(summary.endTime).toBeGreaterThanOrEqual(variant.buildPhaseEnd);
  }, 60000);
});

describe('runAscension with humilityStay: Humility\'s next TE at H1, then the usual route', () => {
  const te = { curiosity: 39, integrity: 40, humility: 39, resilience: 39, kindness: 40 };
  const delivered = Object.fromEntries(Object.entries(te).map(([e, n]) => [e, TE_BREAKPOINTS[n - 1]]));
  const setup = () => {
    const state = deriveNextStartState(
      { finalTE: te, endSoulEggs: 1e30, endShiftCount: 0, eggsDelivered: delivered } as unknown as AscensionSummary,
      maxedBaseState()
    );
    const start = 1_793_368_800;
    const context = contextAt(maxedContext(), start);
    const preC3 = runUntilShift(state, context, 'C3');
    const variant = variantsFrom(preC3, context, 197)[0];
    return { state, start, context, preC3, variant };
  };
  const names = (actions: { type: string; payload?: unknown }[]) =>
    actions.filter(a => a.type === 'shift').map(a => (a.payload as { autoShiftName?: string }).autoShiftName);

  test('a long build (K3 has purchases): stays on Humility for +1 TE only and K3 still waits out the build', () => {
    const { state, start, context, preC3, variant } = setup();
    // A small fleet, so K3 has things to buy: the build is long (and the old "nothing to buy" branch is not the one taken).
    variant.result.endState.vehicles = variant.result.endState.vehicles.slice(0, 1).map(v => ({ ...v, trainLength: 1 }));
    expect(runMaxVehiclesPlan(variant.result.endState, context, Infinity).actions.some(isPurchase)).toBe(true);
    const on = runAscensionFromC3Variant(state, preC3, variant, context, start, 'a', 401, undefined, { humilityStay: true });
    const order = names(on.actions);
    expect(order).toContain('H1');
    expect(order).toContain('K3');
    const h1 = on.actions.find(a => a.type === 'shift' && a.payload.autoShiftName === 'H1')!;
    const k3 = on.actions.find(a => a.type === 'shift' && a.payload.autoShiftName === 'K3')!;
    const between = on.actions.slice(on.actions.indexOf(h1), on.actions.indexOf(k3));
    expect(between.some(a => a.type === 'wait_for_te' && a.payload.egg === 'humility')).toBe(true);
    // Humility one TE up (not the build phase's worth), and the build phase is not cut short.
    // The share of a 401 goal Humility gets is far more than one TE, so it is not locked: H2 still comes for the rest of it.
    expect(order).toContain('H2');
    expect(on.summary.teEarned.humility).toBeGreaterThan(1);
    expect(on.summary.endTE).toBe(401);
    expect(on.summary.endTime).toBeGreaterThanOrEqual(variant.buildPhaseEnd);
  }, 120000);

  test('a share of one TE or less: the stay is the whole Humility visit, Humility is locked and H2 drops out', () => {
    const { state, start, context, preC3, variant } = setup();
    variant.result.endState.vehicles = variant.result.endState.vehicles.slice(0, 1).map(v => ({ ...v, trainLength: 1 }));
    const passed = (e: VirtueEgg) => TE_BREAKPOINTS.filter(t => (variant.result.endState.eggsDelivered[e] || 0) >= t).length;
    const total = (['curiosity', 'integrity', 'resilience', 'humility', 'kindness'] as VirtueEgg[]).reduce((n, e) => n + passed(e), 0);
    // The smallest goal above what is passed whose Humility share is at most one TE more than it has passed.
    let goal = 0;
    for (let g = total + 1; g < total + 40; g++) {
      if (distributeTargetTE(variant.result.endState.eggsDelivered, g, [])['humility'] <= passed('humility') + 1) {
        goal = g;
        break;
      }
    }
    expect(goal).toBeGreaterThan(0);
    const on = runAscensionFromC3Variant(state, preC3, variant, context, start, 'a', goal, undefined, { humilityStay: true });
    const order = names(on.actions);
    expect(order).not.toContain('H2');
    expect(on.summary.teEarned.humility).toBeLessThanOrEqual(1);
  }, 120000);

  test('flag off (absent or false) is the route it was', () => {
    const a = setup();
    const off = runAscensionFromC3Variant(a.state, a.preC3, a.variant, a.context, a.start, 'a', 401);
    const b = setup();
    const offFalse = runAscensionFromC3Variant(b.state, b.preC3, b.variant, b.context, b.start, 'a', 401, undefined, { humilityStay: false });
    expect(names(offFalse.actions)).toEqual(names(off.actions));
    expect(offFalse.summary.endTime).toBe(off.summary.endTime);
  }, 120000);
});

describe('runContinueCurrent with humilityStay (a save mid-ascension)', () => {
  test('a save on Humility stays there for its next TE first, then goes on', () => {
    const state = fakeState({ currentEgg: 'humility', eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const on = runContinueCurrent(state, fakeContext(), 0, PEAK_ELR, 3, 'asc_continue', undefined, true);
    const firstWait = on.actions.find(a => a.type === 'wait_for_te');
    expect(firstWait && firstWait.type === 'wait_for_te' && firstWait.payload.egg).toBe('humility');
    expect(on.summary.teEarned.humility).toBe(1);
    expect(on.summary.endTE).toBe(3);
  });
  test('without the flag it is the route it was', () => {
    const state = fakeState({ eggsDelivered: {} as Record<VirtueEgg, number>, lastStepTime: 0 });
    const off = runContinueCurrent(state, fakeContext(), 0, PEAK_ELR, 3);
    expect(off.summary.teEarned.humility ?? 0).toBe(0);
  });
});

describe('runContinueCurrent with humilityStay: a save on ANOTHER egg (mid-ascension on Curiosity, about TE 160)', () => {
  // A made-up save (the planner's zero id, EI0000000000000000; no real account): on Curiosity, every egg at 33 TE but
  // Humility at 30, so 162 passed, and a goal of 168 gives Humility more than its next TE (the Continue route goes through it).
  const counts: Record<VirtueEgg, number> = { curiosity: 33, integrity: 33, resilience: 33, humility: 30, kindness: 33 };
  const passedTotal = Object.values(counts).reduce((a, b) => a + b, 0);
  const GOAL = 168;
  const ELR = 1e15;
  const save = () =>
    fakeState({
      currentEgg: 'curiosity',
      te: passedTotal,
      eggsDelivered: Object.fromEntries(Object.entries(counts).map(([e, n]) => [e, TE_BREAKPOINTS[n - 1]])) as Record<VirtueEgg, number>,
      teEarned: { ...counts },
      lastStepTime: 0,
    });
  type Act = { type: string; payload?: { egg?: string; targetTE?: number; toEgg?: string } };
  const shiftsTo = (actions: Act[]) => actions.filter(a => a.type === 'shift').map(a => a.payload?.toEgg);

  test('the setup: Humility\'s share of the goal is more than its next TE (so its visit is where the stay differs)', () => {
    expect(passedTotal).toBe(162);
    const share = distributeTargetTE(save().eggsDelivered, GOAL, [], { humility: 1 }).humility;
    expect(share).toBeGreaterThan(counts.humility + 1);
  });

  test('flag on: the Humility visit is the stay (right after its own egg, a wait ending at its next TE, then the next shift), and the goal still lands', () => {
    const on = runContinueCurrent(save(), fakeContext(), 0, ELR, GOAL, 'asc_continue', undefined, true);
    const acts = on.actions as Act[];
    // Its own egg (Curiosity) first, as always; then the shift to Humility is the route's next step (Jordan's alt: "shift to
    // Humility, then straight on"), not wherever the cheapest-first order would put it (last, here).
    expect(shiftsTo(acts)[0]).toBe('humility');
    const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
    const nextShift = acts.findIndex((a, i) => i > toH && a.type === 'shift');
    expect(nextShift).toBeGreaterThan(toH);
    const waits = acts.slice(toH, nextShift).filter(a => a.type === 'wait_for_te' && a.payload?.egg === 'humility');
    expect(waits.length).toBeGreaterThan(0);
    // The wait on Humility before the following shift ends at its NEXT TE (passed + 1), not its whole share.
    expect(waits[waits.length - 1].payload?.targetTE).toBe(counts.humility + 1);
    expect(acts[nextShift].payload?.toEgg).not.toBe('humility');
    // Humility's share is more than one TE, so it is not locked: the route comes back for the rest of it.
    expect(shiftsTo(acts).filter(e => e === 'humility').length).toBe(2);
    expect(on.summary.endTE).toBe(GOAL);
    expect(Object.values(on.summary.finalTE).reduce((a, b) => a + b, 0)).toBe(GOAL);
  });

  test('flag off (false) is identical to the run without the parameter', () => {
    const plain = runContinueCurrent(save(), fakeContext(), 0, ELR, GOAL, 'asc_continue');
    const off = runContinueCurrent(save(), fakeContext(), 0, ELR, GOAL, 'asc_continue', undefined, false);
    // Action ids are random and the start action carries the clock: both left out.
    const same = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'id' || k === 'at' ? undefined : v));
    expect(same(off)).toBe(same(plain));
  });

  test('a share of one TE or less: the stay is the whole Humility visit (one visit, Humility at passed + 1)', () => {
    // The smallest goal above what is passed whose Humility share is at most its next TE.
    let goal = 0;
    for (let g = passedTotal + 1; g < passedTotal + 20; g++) {
      if (distributeTargetTE(save().eggsDelivered, g, [], { humility: 1 }).humility <= counts.humility + 1) goal = g;
      else break;
    }
    expect(goal).toBeGreaterThan(passedTotal);
    const on = runContinueCurrent(save(), fakeContext(), 0, ELR, goal, 'asc_continue', undefined, true);
    expect(shiftsTo(on.actions as Act[]).filter(e => e === 'humility').length).toBe(1);
    expect(shiftsTo(on.actions as Act[])[0]).toBe('humility');
    expect(on.summary.finalTE.humility).toBe(counts.humility + 1);
    expect(on.summary.endTE).toBe(goal);
  });

  test('a deadline: the stay is clipped to the time left and the plan never runs past it', () => {
    const deadline = 30 * 86400;
    const on = runContinueCurrent(save(), fakeContext(), 0, ELR, undefined, 'asc_continue', deadline, true);
    expect(on.summary.endTime).toBeLessThanOrEqual(deadline + 1e-6);
  });
});

describe('humilityStayForSeconds (ships): the Humility visit sends ships and waits on Humility until they are back', () => {
  type Act = { type: string; payload?: { egg?: string; targetTE?: number; toEgg?: string; timeSeconds?: number; autoShiftName?: string } };
  const shiftsTo = (actions: Act[]) => actions.filter(a => a.type === 'shift').map(a => a.payload?.toEgg);
  /** The Humility waits from index `from` up to the next shift after it, and their total time. */
  const humilityWaitFrom = (acts: Act[], from: number) => {
    const next = acts.findIndex((a, i) => i > from && a.type === 'shift');
    const waits = acts.slice(from, next === -1 ? acts.length : next).filter(a => a.type === 'wait_for_te' && a.payload?.egg === 'humility');
    return { next, seconds: waits.reduce((n, a) => n + (a.payload?.timeSeconds ?? 0), 0), waits };
  };
  const same = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'id' || k === 'at' ? undefined : v));

  describe('runAscension, H1 (a fresh leg)', () => {
    const te = { curiosity: 39, integrity: 40, humility: 39, resilience: 39, kindness: 40 };
    const delivered = Object.fromEntries(Object.entries(te).map(([e, n]) => [e, TE_BREAKPOINTS[n - 1]]));
    const setup = () => {
      const state = deriveNextStartState(
        { finalTE: te, endSoulEggs: 1e30, endShiftCount: 0, eggsDelivered: delivered } as unknown as AscensionSummary,
        maxedBaseState()
      );
      const start = 1_793_368_800;
      const context = contextAt(maxedContext(), start);
      const preC3 = runUntilShift(state, context, 'C3');
      const variant = variantsFrom(preC3, context, 197)[0];
      variant.result.endState.vehicles = variant.result.endState.vehicles.slice(0, 1).map(v => ({ ...v, trainLength: 1 }));
      return { state, start, context, preC3, variant };
    };
    const SHIPS = 2 * 86400;

    test('after H1 the farm waits on Humility for the ships (the seconds given), then K3; the goal still lands', () => {
      const { state, start, context, preC3, variant } = setup();
      const on = runAscensionFromC3Variant(state, preC3, variant, context, start, 'a', 401, undefined, { humilityStayForSeconds: SHIPS });
      const acts = on.actions as Act[];
      const h1 = acts.findIndex(a => a.type === 'shift' && a.payload?.autoShiftName === 'H1');
      expect(h1).toBeGreaterThan(-1);
      const { next, seconds, waits } = humilityWaitFrom(acts, h1);
      expect(acts[next].payload?.autoShiftName).toBe('K3');
      // v3 (Jordan, 11 Dec: "whichever is later"): here Humility's next TE comes after the 2 days, so the stay is to that TE.
      const humilityAtH1 = (waits[0].payload as { startTE?: number }).startTE ?? 0;
      expect(seconds).toBeGreaterThan(SHIPS - 1);
      expect(waits[waits.length - 1].payload?.targetTE).toBeGreaterThanOrEqual(humilityAtH1 + 1);
      expect(on.summary.endTE).toBe(401);
      expect(on.summary.endTime).toBeGreaterThanOrEqual(variant.buildPhaseEnd);
    }, 120000);

    test('humilityStay true with no seconds is the "Next TE, then leave" route it was', () => {
      const a = setup();
      const t = runAscensionFromC3Variant(a.state, a.preC3, a.variant, a.context, a.start, 'a', 401, undefined, { humilityStay: true });
      const b = setup();
      const u = runAscensionFromC3Variant(b.state, b.preC3, b.variant, b.context, b.start, 'a', 401, undefined, {
        humilityStay: true,
        humilityStayForSeconds: undefined,
      });
      // The route (each action's kind, egg and TE) and the summary; a fresh build's actions carry other run-to-run ids.
      const route = (r: { actions: unknown[] }) =>
        (r.actions as Act[]).map(x => [x.type, x.payload?.toEgg ?? x.payload?.egg ?? null, x.payload?.targetTE ?? null, x.payload?.timeSeconds ?? null]);
      expect(route(u)).toEqual(route(t));
      expect(same(u.summary)).toBe(same(t.summary));
    }, 120000);

    test('ships already out (humilityShipsBackAt): the wait runs from the arrival on Humility to when they are back', () => {
      const A = setup();
      const r1 = runAscensionFromC3Variant(A.state, A.preC3, A.variant, A.context, A.start, 'a', 401, undefined, {
        humilityShipsBackAt: A.start + 30 * 86400,
      });
      const B = setup();
      const r2 = runAscensionFromC3Variant(B.state, B.preC3, B.variant, B.context, B.start, 'a', 401, undefined, {
        humilityShipsBackAt: B.start + 31 * 86400,
      });
      const waitAfterH1 = (r: { actions: unknown[] }) => {
        const acts = r.actions as Act[];
        const h1 = acts.findIndex(a => a.type === 'shift' && a.payload?.autoShiftName === 'H1');
        const w = humilityWaitFrom(acts, h1);
        expect(acts[w.next].payload?.autoShiftName).toBe('K3');
        return w.seconds;
      };
      const w1 = waitAfterH1(r1);
      const w2 = waitAfterH1(r2);
      expect(w1).toBeGreaterThan(0);
      // Counted from the arrival, not from the plan start: less than the 30 days (H1 comes after the build), and a day later
      // back is a day more on Humility.
      expect(w1).toBeLessThan(30 * 86400 - 1);
      expect(Math.abs(w2 - w1 - 86400)).toBeLessThan(1);
      expect(r1.summary.endTE).toBe(401);
    }, 240000);

    test('ships back before Humility\'s next TE (1 minute from arrival): the stay goes on to that TE, the next-TE route', () => {
      // Jordan, 11 Dec: "whichever is later". Same route as humilityStay true without ships.
      const a = setup();
      const t = runAscensionFromC3Variant(a.state, a.preC3, a.variant, a.context, a.start, 'a', 401, undefined, { humilityStay: true });
      const b = setup();
      const u = runAscensionFromC3Variant(b.state, b.preC3, b.variant, b.context, b.start, 'a', 401, undefined, { humilityStayForSeconds: 60 });
      const route = (r: { actions: unknown[] }) =>
        (r.actions as Act[]).map(x => [x.type, x.payload?.toEgg ?? x.payload?.egg ?? null, x.payload?.targetTE ?? null, x.payload?.timeSeconds ?? null]);
      expect(route(u)).toEqual(route(t));
      expect(same(u.summary)).toBe(same(t.summary));
    }, 240000);

    test('the goal met on Humility before the ships are back: it still waits for the ships (no early finish)', () => {
      // Jordan, 11 Dec: "always wait for ships". 197 passed, a goal of 198: Humility's next TE meets it, the ships take 10 days.
      const { state, start, context, preC3, variant } = setup();
      const WAIT = 10 * 86400;
      const on = runAscensionFromC3Variant(state, preC3, variant, context, start, 'a', 198, undefined, { humilityStayForSeconds: WAIT });
      const acts = on.actions as Act[];
      const h1 = acts.findIndex(a => a.type === 'shift' && a.payload?.autoShiftName === 'H1');
      expect(h1).toBeGreaterThan(-1);
      expect(Math.abs(humilityWaitFrom(acts, h1).seconds - WAIT)).toBeLessThan(1);
      expect(on.summary.endTE).toBeGreaterThanOrEqual(198);
    }, 120000);

    test('ships back before the arrival: no ships wait (humilityStay true is the next-TE stay it was)', () => {
      const a = setup();
      const t = runAscensionFromC3Variant(a.state, a.preC3, a.variant, a.context, a.start, 'a', 401, undefined, { humilityStay: true });
      const b = setup();
      const u = runAscensionFromC3Variant(b.state, b.preC3, b.variant, b.context, b.start, 'a', 401, undefined, {
        humilityStay: true,
        humilityShipsBackAt: b.start + 1,
      });
      const route = (r: { actions: unknown[] }) =>
        (r.actions as Act[]).map(x => [x.type, x.payload?.toEgg ?? x.payload?.egg ?? null, x.payload?.targetTE ?? null, x.payload?.timeSeconds ?? null]);
      expect(route(u)).toEqual(route(t));
      expect(same(u.summary)).toBe(same(t.summary));
    }, 240000);
  });

  describe('runContinueCurrent (a save mid-ascension)', () => {
    const counts: Record<VirtueEgg, number> = { curiosity: 33, integrity: 33, resilience: 33, humility: 30, kindness: 33 };
    const passedTotal = Object.values(counts).reduce((a, b) => a + b, 0);
    const GOAL = 168;
    const ELR = 1e15;
    const save = (currentEgg: VirtueEgg = 'curiosity') =>
      fakeState({
        currentEgg,
        te: passedTotal,
        eggsDelivered: Object.fromEntries(Object.entries(counts).map(([e, n]) => [e, TE_BREAKPOINTS[n - 1]])) as Record<VirtueEgg, number>,
        teEarned: { ...counts },
        lastStepTime: 0,
      });
    const run = (egg: VirtueEgg, goal: number | undefined, deadline: number | undefined, stay?: boolean, ships?: number) =>
      runContinueCurrent(save(egg), fakeContext(), 0, ELR, goal, 'asc_continue', deadline, stay, ships);

    test('on another egg: Humility right after its own egg, waiting there for the ships, then on; the goal still lands', () => {
      // 1000 s on Humility earns it more than its share of 168 (3 TE in 570 s here): the others get the rest.
      const on = run('curiosity', GOAL, undefined, undefined, 1000);
      const acts = on.actions as Act[];
      expect(shiftsTo(acts)[0]).toBe('humility');
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      const { next, seconds } = humilityWaitFrom(acts, toH);
      // Jordan, 11 Dec: "always wait for ships". The goal is met on Humility before the ships are back, and it still waits
      // the whole 1000 s: no early finish.
      expect(Math.abs(seconds - 1000)).toBeLessThan(1e-6);
      expect(on.summary.endTE).toBeGreaterThanOrEqual(GOAL);
      if (next !== -1) expect(acts[next].payload?.toEgg).not.toBe('humility');
    });

    test('ships back before Humility\'s next TE: it stays on to that TE (the later of the two), then on', () => {
      // Jordan, 11 Dec: "whichever is later". 1 s of ships is far less than the time to Humility's next TE.
      const on = run('curiosity', GOAL, undefined, undefined, 1);
      const acts = on.actions as Act[];
      expect(shiftsTo(acts)[0]).toBe('humility');
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      const { waits, seconds } = humilityWaitFrom(acts, toH);
      expect(seconds).toBeGreaterThan(1);
      expect(waits[waits.length - 1].payload?.targetTE).toBe(counts.humility + 1);
      expect(on.summary.endTE).toBe(GOAL);
    });

    test('ships already out, back before Humility\'s next TE: it stays on to that TE', () => {
      // Back 1 s after its arrival (the own egg's wait comes first).
      const probe = runB('curiosity', 1e9).actions as Act[];
      const on = runB('curiosity', arrival(probe) + 1);
      const acts = on.actions as Act[];
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      const { waits, seconds } = humilityWaitFrom(acts, toH);
      expect(seconds).toBeGreaterThan(1);
      expect(waits[waits.length - 1].payload?.targetTE).toBe(counts.humility + 1);
    });

    test('on another egg, ships back before the goal: the full wait, then the rest of the route; the goal lands', () => {
      const on = run('curiosity', GOAL, undefined, undefined, 300);
      const acts = on.actions as Act[];
      expect(shiftsTo(acts)[0]).toBe('humility');
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      const { next, seconds } = humilityWaitFrom(acts, toH);
      expect(Math.abs(seconds - 300)).toBeLessThan(1e-6);
      expect(next).toBeGreaterThan(toH);
      expect(acts[next].payload?.toEgg).not.toBe('humility');
      expect(on.summary.endTE).toBe(GOAL);
      expect(Object.values(on.summary.finalTE).reduce((a, b) => a + b, 0)).toBe(GOAL);
    });

    test('a save already on Humility: it waits there for the ships already out first, then goes on', () => {
      const on = run('humility', GOAL, undefined, undefined, 300);
      const acts = on.actions as Act[];
      const first = acts.findIndex(a => a.type === 'shift');
      const before = acts.slice(0, first).filter(a => a.type === 'wait_for_te' && a.payload?.egg === 'humility');
      expect(Math.abs(before.reduce((n, a) => n + (a.payload?.timeSeconds ?? 0), 0) - 300)).toBeLessThan(1e-6);
      expect(acts[first].payload?.toEgg).not.toBe('humility');
      expect(on.summary.endTE).toBe(GOAL);
    });

    test('a deadline: the stay is clipped to it and the plan never runs past it', () => {
      const deadline = 600;
      const on = run('curiosity', undefined, deadline, undefined, 10_000);
      expect(on.summary.endTime).toBeLessThanOrEqual(deadline + 1e-6);
      expect(on.actions.some(a => a.type === 'wait_for_te' && a.payload.egg === 'humility')).toBe(true);
    });

    test('the goal already met: no stay', () => {
      const on = run('curiosity', passedTotal, undefined, undefined, 1000);
      expect(on.actions.some(a => a.type === 'wait_for_te')).toBe(false);
    });

    const runB = (egg: VirtueEgg, backAt: number | undefined, forSeconds?: number, deadline?: number) =>
      runContinueCurrent(save(egg), fakeContext(), 0, ELR, deadline === undefined ? GOAL : undefined, 'asc_continue', deadline, undefined, forSeconds, backAt);
    /** Seconds spent before the first shift to Humility (the own egg's wait): when the farm arrives on Humility. */
    const arrival = (acts: Act[]) => {
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      return acts.slice(0, toH).reduce((n, a) => n + (a.type === 'wait_for_te' ? (a.payload?.timeSeconds ?? 0) : 0), 0);
    };

    test('on another egg, ships already out: the wait runs from its arrival on Humility (after its own egg) to when they are back', () => {
      const on = runB('curiosity', 500);
      const acts = on.actions as Act[];
      expect(shiftsTo(acts)[0]).toBe('humility');
      const at = arrival(acts);
      expect(at).toBeGreaterThan(0);
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      expect(Math.abs(humilityWaitFrom(acts, toH).seconds - (500 - at))).toBeLessThan(1e-6);
      expect(on.summary.endTE).toBe(GOAL);
    });

    test('both: the longer of the launch plan (from arrival) and the ships already out (to when they are back)', () => {
      for (const [forSeconds, backAt] of [
        [400, 500],
        [100, 500],
      ]) {
        const acts = runB('curiosity', backAt, forSeconds).actions as Act[];
        const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
        expect(Math.abs(humilityWaitFrom(acts, toH).seconds - Math.max(forSeconds, backAt - arrival(acts)))).toBeLessThan(1e-6);
      }
    });

    test('ships back before the arrival and no launch plan: no ships wait, the visit goes to its share', () => {
      const acts = runB('curiosity', 100).actions as Act[];
      const toH = acts.findIndex(a => a.type === 'shift' && a.payload?.toEgg === 'humility');
      const { waits } = humilityWaitFrom(acts, toH);
      expect(waits[waits.length - 1].payload?.targetTE).toBe(distributeTargetTE(save().eggsDelivered, GOAL, [], { humility: 1 }).humility);
    });

    test('a save already on Humility: it waits there until the ships already out are back (its arrival is the start)', () => {
      const acts = runB('humility', 300).actions as Act[];
      const first = acts.findIndex(a => a.type === 'shift');
      const before = acts.slice(0, first).filter(a => a.type === 'wait_for_te' && a.payload?.egg === 'humility');
      expect(Math.abs(before.reduce((n, a) => n + (a.payload?.timeSeconds ?? 0), 0) - 300)).toBeLessThan(1e-6);
    });

    test('ships already out by a deadline: clipped, never past it', () => {
      const on = runB('curiosity', 10_000, undefined, 600);
      expect(on.summary.endTime).toBeLessThanOrEqual(600 + 1e-6);
    });

    test('humilityStay true with no seconds is what it was, and both off is the run without them', () => {
      expect(same(run('curiosity', GOAL, undefined, true, undefined))).toBe(same(run('curiosity', GOAL, undefined, true)));
      expect(same(run('curiosity', GOAL, undefined, undefined, undefined))).toBe(same(run('curiosity', GOAL, undefined)));
    });
  });
});
