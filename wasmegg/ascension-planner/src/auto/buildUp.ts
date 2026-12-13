/**
 * "Continue my build-up": the standard build (C1 .. R1, then C3 onwards) run from the farm in the
 * save, as it is part-way through an ascension, rather than from a fresh prestige.
 *
 * Every shift before C3 buys toward a target (research to max, every hab a Chicken Universe, every
 * vehicle slot a full hyperloop, silos within a budget), not a count, so anything the farm already
 * owns is simply not bought again. What does need care is the SHIFT itself: in the game a shift
 * resets the farm's chickens and cash (engine/apply/actions.ts), and the standard build only shifts
 * because it then spends time on that egg. In the game a purchase can only be made on its own egg
 * (silos on Resilience, habs on Integrity, research on Curiosity, vehicles on Kindness). So each
 * step's purchases are first tried where the farm is, without a shift:
 *   - when there is nothing to buy, the step is skipped, shift and all;
 *   - when the farm is already on the step's egg and its purchases take no more than
 *     `IN_PLACE_SECONDS`, they are kept with no shift (no reset, no soul-egg cost);
 *   - otherwise the step runs exactly as the standard build runs it, shift and all.
 * The walk's fixed order is K1 I1 C2 K2 R1 then C3, and a farm already past a step does not go back to it (`stepsBehind`: what it owns
 * and the egg it is on say which visits are behind it).
 * C1 (the opening research sweep) only runs on a farm that has not yet bought a hab or a vehicle;
 * past that the player has done it, and running it again would spend the farm's cash on research at
 * full price just before C3's sale-aware buying. C3 then starts as usual, but a farm already on
 * Curiosity stays on it (C3Params.stayOnCuriosity).
 *
 * The K1/I1 order is fixed (K1 then I1), as a fresh build's first pass runs them (ascension.ts
 * runC1K1I1Segment). As there, I1 is capped at 4 hours (shifts/i1.ts); when it can't max the habs,
 * the build carries on with PR 717's C1/K1/I1 rounds until they max (`continueOpeningRounds`)
 * whichever opening fresh builds take (auto/lowTeOpening.ts): Joo's v2 openings restart from an
 * empty farm, which a build-up does not have. C2, K2 and R1 are dropped when they would buy nothing,
 * as in a fresh build (`SKIP_WHEN_NO_PURCHASES`).
 */
import type { Action } from '@/types/actions/meta';
import type { EngineState, SimulationContext, ShiftResult } from './types';
import { runC1 } from './shifts/c1';
import { runK1 } from './shifts/k1';
import { runI1 } from './shifts/i1';
import { runC2 } from './shifts/c2';
import { runK2, K2_TIME_LIMIT_SECONDS } from './shifts/k2';
import { runR1 } from './shifts/r1';
import { runVehiclesForTimeLimit, runMaxVehiclesPlan } from './shifts/helpers/vehicles';
import { runHabPurchasePlan } from './shifts/helpers/habs';
import { runSiloBudgetPlan } from './shifts/helpers/silos';
import { runBuyResearchLevelByLevel, runTierUnlockMilestone } from './shifts/helpers/milestones';
import { getResearchById, isTierUnlocked } from '@/calculations/commonResearch';
import { eggOfShift, holdForPlayer } from './hold';
import { habsMaxed } from './shifts/i1';
import { HYPERLOOP_ID } from 'lib/planners/calculations/plannerVehiclePurchasePlan';
import { continueOpeningRounds, isPurchase, shipsStay, SKIP_WHEN_NO_PURCHASES, tagShiftName } from './ascension';
import { runTEWaitShift } from './shifts/te-wait';
import { countTEThresholdsPassed } from '@/lib/truthEggs';

/** A step whose purchases, made in place, take no longer than this keeps them and drops its shift. */
export const IN_PLACE_SECONDS = 1800;

/** C2's research (shifts/c2.ts), the same ids and the same 4-hour clock, without its shift. */
const FLEET_RESEARCH_IDS = [
  'vehicle_reliablity',
  'excoskeletons',
  'traffic_management',
  'egg_loading_bots',
  'autonomous_vehicles',
];
const GRAVITON_COUPLING_ID = 'micro_coupling';
const C2_TIME_LIMIT_SECONDS = 14400;

function c2InPlace(startState: EngineState, context: SimulationContext): ShiftResult {
  let state = startState;
  let elapsedSeconds = 0;
  const actions: Action[] = [];
  const left = () => C2_TIME_LIMIT_SECONDS - elapsedSeconds;
  const take = (r: ShiftResult) => {
    state = r.endState;
    elapsedSeconds += r.elapsedSeconds;
    actions.push(...r.actions);
  };
  for (const id of FLEET_RESEARCH_IDS) take(runBuyResearchLevelByLevel(state, context, id, left()));
  const gc = getResearchById(GRAVITON_COUPLING_ID);
  if (gc) {
    const before = { state, elapsedSeconds, n: actions.length };
    const level0 = state.researchLevels[GRAVITON_COUPLING_ID] || 0;
    if (!isTierUnlocked(state.researchLevels, gc.tier)) take(runTierUnlockMilestone(state, context, gc.tier, left()));
    if (isTierUnlocked(state.researchLevels, gc.tier)) take(runBuyResearchLevelByLevel(state, context, GRAVITON_COUPLING_ID, left()));
    if ((state.researchLevels[GRAVITON_COUPLING_ID] || 0) <= level0) {
      state = before.state;
      elapsedSeconds = before.elapsedSeconds;
      actions.length = before.n;
    }
  }
  return { actions, elapsedSeconds, endState: state };
}

interface Step {
  name: 'K1' | 'I1' | 'C2' | 'K2' | 'R1';
  /** The standard build's shift, as fresh builds run it. */
  shift: (s: EngineState, c: SimulationContext) => ShiftResult;
  /** The same purchases on the egg the farm is on, without the shift. */
  inPlace: (s: EngineState, c: SimulationContext) => ShiftResult;
}

/** The egg each step's purchases belong to: vehicles on Kindness, habs on Integrity, research on
 *  Curiosity, silos on Resilience. */
const STEP_EGG: Record<Step['name'], EngineState['currentEgg']> = {
  K1: 'kindness',
  I1: 'integrity',
  C2: 'curiosity',
  K2: 'kindness',
  R1: 'resilience',
};

const STEPS: Step[] = [
  { name: 'K1', shift: (s, c) => runK1(s, c), inPlace: (s, c) => runVehiclesForTimeLimit(s, c, 1800) },
  { name: 'I1', shift: runI1, inPlace: (s, c) => runHabPurchasePlan(s, c, Infinity) },
  { name: 'C2', shift: runC2, inPlace: c2InPlace },
  { name: 'K2', shift: runK2, inPlace: (s, c) => runMaxVehiclesPlan(s, c, K2_TIME_LIMIT_SECONDS) },
  { name: 'R1', shift: (s, c) => runR1(s, c), inPlace: (s, c) => runSiloBudgetPlan(s, c, 3600, 3600) },
];

/** True for a farm that has bought nothing but research yet: one starter hab, one starter vehicle. */
export function stillInC1(state: EngineState): boolean {
  const habs = (state.habIds ?? []).filter(h => h !== null && h !== undefined);
  const vehicles = (state.vehicles ?? []).filter(v => v && v.vehicleId !== null && v.vehicleId !== undefined);
  return habs.length <= 1 && (habs[0] ?? 0) === 0 && vehicles.length <= 1 && (vehicles[0]?.vehicleId ?? 0) === 0;
}

/** The farm has bought a vehicle beyond the starter one: K1's visit is behind it (vehicles are bought only on Kindness). */
export function vehiclesBought(state: EngineState): boolean {
  return (state.vehicles ?? []).some(v => !!v && ((v.vehicleId ?? 0) > 0 || (v.trainLength ?? 1) > 1));
}

/** The farm has bought a hab beyond the starter one: I1's visit is behind it (habs are bought only on Integrity). */
export function habsBought(state: EngineState): boolean {
  const habs = (state.habIds ?? []).filter(h => h !== null && h !== undefined);
  return habs.length > 1 || (habs[0] ?? 0) > 0;
}

/** All 17 vehicle slots hold a Hyperloop: K2's work is done. */
export function vehiclesFull(state: EngineState): boolean {
  return (state.vehicles ?? []).filter(v => !!v && v.vehicleId === HYPERLOOP_ID).length >= 17;
}

/** The farm owns a silo beyond the first: R1's visit has begun. */
export function silosBought(state: EngineState): boolean {
  return (state.siloCount ?? 1) > 1;
}

/**
 * The steps of the walk (K1, I1, C2, K2, R1) the farm is already past, from what it owns and the egg it is on (3 Dec 2026, Willsalt: a farm on
 * C2 went back to K1 and I1; one with K2 done, then one on Resilience with 8 silos, started the whole walk again). The order is fixed
 * (K1 I1 C2 K2 R1, then C3); every purchase is made only on its own egg, so ownership says which visits happened:
 *   vehicles beyond the starter: K1;  habs: I1;  17 Hyperloops: K2 (and C2 before it);  silos beyond one: R1 begun (K2, C2 before it).
 * A step is skipped only when the farm has LEFT it or finished it, so a farm still on a step's own egg carries it on in place:
 *   Curiosity: K1 (vehicles), I1 (habs), K2 (17 Hyperloops);  Integrity: K1 (vehicles);
 *   Kindness with 17 Hyperloops: K1, I1, C2;  Resilience with silos or 17 Hyperloops: K1, I1, C2, K2.
 * Humility and a farm with nothing bought: as before (the whole walk).
 */
export function stepsBehind(state: EngineState): Set<Step['name']> {
  const out = new Set<Step['name']>();
  const veh = vehiclesBought(state);
  const full = vehiclesFull(state);
  switch (state.currentEgg) {
    case 'curiosity':
      if (veh) out.add('K1');
      if (habsBought(state)) out.add('I1');
      if (full) out.add('K2');
      break;
    case 'integrity':
      if (veh) out.add('K1');
      break;
    case 'kindness':
      if (full) for (const n of ['K1', 'I1', 'C2'] as const) out.add(n);
      break;
    case 'resilience':
      if (full || silosBought(state)) for (const n of ['K1', 'I1', 'C2', 'K2'] as const) out.add(n);
      break;
  }
  return out;
}

/** C1's length (shifts/c1.ts `timeLimit` default). */
export const C1_TIME_LIMIT_SECONDS = 1800;

export interface BuildUpPre {
  actions: Action[];
  state: EngineState;
  elapsedSeconds: number;
  /** The steps whose shift was kept (the others were bought in place, or had nothing to buy). */
  shifted: string[];
  /** Whether C3 should start without a shift (the farm is on Curiosity by then). */
  stayOnCuriosity: boolean;
  /** AAAP (humility-stay now): the farm stayed on Humility first (`StayNow`), so H1 does not stay again. Absent otherwise. */
  humilityStayed?: true;
}

/**
 * AAAP (humility-stay now, 13 Dec 2026; Jordan's beta 00b892d6c at 2:52 PM: a save on Humility with "Wait for ships, then shift"
 * was sent to Kindness at once, the stay coming only at H1 five days later): the stay a farm already on Humility makes before
 * anything else, as the Continue leg's Humility visit and H1's are (ascension.ts). search/leg.ts `buildUpStayNow` works it out.
 */
export interface StayNow {
  /** "Wait for ships, then shift": the ships wait from the plan start (ascension.ts `shipsWaitAt`), seconds. The stay is the
   *  longer of this and Humility's next TE (ascension.ts `shipsStay`). */
  shipsSeconds?: number;
  /** "Next TE, then leave": the stay is to Humility's next TE. */
  nextTe?: boolean;
  /** The save's own laying rate, eggs per second (the Continue leg's: search/leg.ts `elrNow`). */
  rate: number;
}

/**
 * The build-up up to C3, from the farm `start` (`lastStepTime` 0 at `context.ascensionStartTime`,
 * which is the plan start). The result plugs into `runC3Variants` and `runAscensionFromC3Variant`
 * exactly as `runUntilShift(.., 'C3')` does for a fresh build.
 */
export function runBuildUpUntilC3(start: EngineState, context: SimulationContext, c1Spent = 0, stayNow?: StayNow): BuildUpPre {
  let state = JSON.parse(JSON.stringify(start)) as EngineState;
  let elapsedSeconds = 0;
  const actions: Action[] = [];
  const shifted: string[] = [];
  const take = (r: ShiftResult) => {
    actions.push(...r.actions);
    state = r.endState;
    elapsedSeconds += r.elapsedSeconds;
  };

  // AAAP (humility-stay now): a farm on Humility with a stay asked for stays first, from the plan start, with no shift (it is
  // there already) and so no wait for the player; then the walk below goes on from the farm the stay left. Not on Humility,
  // or no stay asked for: nothing here, the walk exactly as it was.
  let humilityStayed = false;
  if (stayNow && state.currentEgg === 'humility' && stayNow.rate > 0 && (stayNow.shipsSeconds !== undefined || stayNow.nextTe)) {
    const passed = countTEThresholdsPassed(state.eggsDelivered?.['humility'] || 0);
    state.lastStepTime = elapsedSeconds;
    const stay =
      stayNow.shipsSeconds !== undefined
        ? shipsStay(state, context, passed, stayNow.rate, Infinity, stayNow.shipsSeconds)
        : runTEWaitShift(state, context, 'humility', passed + 1, stayNow.rate, Infinity);
    // A stay with nothing to wait (at the TE cap with no ships, or no time to it): H1 keeps its own.
    if (stay.elapsedSeconds > 0) {
      take(stay);
      humilityStayed = true;
    }
  }

  if (stillInC1(state)) {
    state.lastStepTime = elapsedSeconds;
    // C1 is 30 minutes from when it began, not from this save: what is left of them (a farm past them shifts at once).
    take(runC1(state, context, Math.max(0, C1_TIME_LIMIT_SECONDS - Math.max(0, c1Spent))));
  }

  for (const step of STEPS) {
    // K1 and I1 are the build's first visits, made once: a farm that already bought on their egg has had them (3 Dec 2026, Willsalt
    // on C2 after K1 and I1, was sent back to Kindness "to buy trucks" and Integrity again: two shifts, each costing soul eggs).
    // What they left to buy is K2's (vehicles) and C3's: it carries on from here.
    // The steps the farm is already past (what it owns says which visits are behind it; the save has no shift count). See `stepsBehind`.
    if (stepsBehind(state).has(step.name)) continue;
    state.lastStepTime = elapsedSeconds;
    const trial = step.inPlace(JSON.parse(JSON.stringify(state)) as EngineState, context);
    // Nothing left to buy (habs or vehicles already maxed; the uncapped probes): no shift, which
    // would reset the farm and cost soul eggs for nothing. C2 and R1 are capped, so their shift is
    // tried and dropped if it buys nothing (SKIP_WHEN_NO_PURCHASES), as in a fresh build.
    if (step.name === 'I1' || step.name === 'K2') {
      if (!trial.actions.some(isPurchase)) continue;
    } else if (step.name === 'K1') {
      const probe = runMaxVehiclesPlan(JSON.parse(JSON.stringify(state)) as EngineState, context, Infinity);
      if (!probe.actions.some(isPurchase)) continue;
    }
    // Purchases happen only on their own egg (Jordan, 3 Nov 2026): in place only when the farm is
    // already on it; otherwise the step shifts there first (paid in soul eggs, as any shift).
    if (state.currentEgg === STEP_EGG[step.name] && trial.elapsedSeconds <= IN_PLACE_SECONDS) {
      take(trial);
      continue;
    }
    // Where to go back to if the shift is dropped.
    const before = { state, elapsedSeconds, actions: actions.length };
    // The player's hours (auto/hold.ts): a real shift waits for them, as in a fresh build.
    const h = holdForPlayer(state, context, context.ascensionStartTime, elapsedSeconds, eggOfShift(step.name));
    if (h.heldSeconds) {
      actions.push(...h.actions);
      state = h.state;
      elapsedSeconds = h.elapsedSeconds;
    }
    state.lastStepTime = elapsedSeconds;
    const result = step.shift(state, context);
    // The same rules as a fresh build: a C2, K2 or R1 that buys nothing is dropped with its wait.
    if (SKIP_WHEN_NO_PURCHASES.has(step.name) && !result.actions.some(isPurchase)) {
      state = before.state;
      elapsedSeconds = before.elapsedSeconds;
      actions.length = before.actions;
      continue;
    }
    tagShiftName(result.actions, step.name);
    // An I1 that can't max the habs within its 4-hour cap: PR 717's rounds from here (see the note
    // at the top). An I1 that bought nothing is left to the rounds as well, as `continueOpening`
    // drops an empty visit.
    if (step.name === 'I1' && !habsMaxed(result.endState)) {
      if (result.actions.some(isPurchase)) {
        take(result);
        shifted.push(step.name);
      } else {
        state = before.state;
        elapsedSeconds = before.elapsedSeconds;
        actions.length = before.actions;
      }
      state.lastStepTime = elapsedSeconds;
      const rounds = continueOpeningRounds(
        { actions: [...actions], elapsedSeconds, endState: state, shiftTimings: [] },
        context,
        2
      );
      actions.length = 0;
      actions.push(...rounds.actions);
      state = rounds.endState;
      elapsedSeconds = rounds.elapsedSeconds;
      continue;
    }
    take(result);
    shifted.push(step.name);
  }

  state.lastStepTime = elapsedSeconds;
  return {
    actions,
    state,
    elapsedSeconds,
    shifted,
    stayOnCuriosity: state.currentEgg === 'curiosity',
    ...(humilityStayed ? { humilityStayed: true as const } : {}),
  };
}
