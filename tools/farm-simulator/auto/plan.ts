/** THE PLAN, from the site's own search code (src/search/leg.ts runLeg, the function My Runs and Fast use), with every action the simulation took. Read only: nothing of the
 *  planner is changed. Built into build/plan.js by auto/build.sh; run by auto/make-plan.mjs. */
import './shims';
import { markRaw } from 'vue';
import { resolveColleggtibleContracts } from 'lib';
import { ei } from 'lib/proto';
import { createPinia, setActivePinia } from 'pinia';
import { loadAndSyncBackup, rollUpPendingTE } from '@/lib/modes';
import { resetAllStores } from '@/lib/modes/reset';
import { getSimulationContext, createBaseEngineState } from 'lib/planners/engine/adapter';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { useActionsStore } from '@/stores/actions';
import { useInitialStateStore } from '@/stores/initialState';
import { usePlanStore } from '@/stores/plan';
import { pickVariant } from '@/stores/autoPlanner';
import { runUntilShift, runAscensionFromC3Variant } from '@/auto/ascension';
import { runC3Variants } from '@/auto/shifts/c3';
import { runLeg, legContext, TIER_13_MIN_STARTING_TE } from '@/search/leg';
import { SIM_VERSION } from '@/search/simVersion';

const slim = (a: any, start: number) => {
  const s = a.endState;
  return {
    type: a.type, t: start + s.lastStepTime, payload: a.payload, cost: a.cost ?? 0, wait: a.totalTimeSeconds ?? 0,
    end: { egg: s.currentEgg, pop: s.population, bank: s.bankValue, elr: s.elr, lay: s.layRate, ship: s.shippingCapacity, habs: s.habCapacity, offline: s.offlineEarnings, online: s.onlineEarnings, ihrAway: s.offlineIHR, te: s.te, teEarned: s.teEarned,
      delivered: s.eggsDelivered, silos: s.siloCount, shiftCount: s.shiftCount, soulEggs: s.soulEggs, set: s.activeArtifactSet, loadout: s.artifactLoadout, boost: s.earningsBoost?.active, sale: s.activeSales?.research },
  };
};
export async function makePlan(save: object, startTime: number, targetTE: number) {
  setActivePinia(createPinia());
  let backup: any = ei.Backup.fromObject(save);
  resolveColleggtibleContracts(backup); backup = markRaw(backup);
  await resetAllStores(); loadAndSyncBackup('file', backup, 'plan_next'); rollUpPendingTE();
  const plan = usePlanStore(); plan.resetToCurrentDateTime(); plan.setBankValue(0); plan.setCurrentEgg('curiosity');
  const actions = useActionsStore(), first: any = actions.getStartAction();
  if (first) Object.assign(first.payload, { initialFarmState: undefined, isQuickContinue: false, initialEgg: 'curiosity' });
  await actions.setInitialSnapshot(computeSnapshot(createBaseEngineState(null), getSimulationContext()));
  const base = createBaseEngineState(null), startTE = base.te;
  const inputs: any = { context: getSimulationContext(), baseState: base, currentFarmState: (useInitialStateStore() as any).currentFarmState, planStart: startTime, currentTE: startTE, final: targetTE, firstAscension: 'fresh', availability: null, milestones: [], deferShifts: false, timeOff: [] };
  const site = runLeg(inputs, base, startTime, targetTE, false, startTE, 0);
  if (!site) throw new Error('the site found no plan');
  // The same steps again, this time holding on to the actions, then checked against the site's own answer.
  const ctx = legContext(inputs, startTime), pre = runUntilShift(base, ctx, 'C3'), out: any = {};
  for (const v of runC3Variants(pre.state, ctx, 3, startTE < TIER_13_MIN_STARTING_TE).filter((x: any) => !x.impossible))
    out[(v as any).attemptTier13Unlock ? `${v.saleCount}-sale-tier13` : `${v.saleCount}-sale`] = runAscensionFromC3Variant(base, { actions: pre.actions, state: pre.state, elapsedSeconds: pre.elapsedSeconds }, v, ctx, startTime, 'asc_0', targetTE);
  const best: any = pickVariant(out, undefined, false), key = Object.keys(out).find(k => out[k] === best);
  return {
    simVersion: SIM_VERSION, startTime, targetTE, startTE, variant: key, siteVariant: site.key, sameAsSite: site.summary.endTime === best.summary.endTime && site.key === key,
    summary: best.summary, siteShifts: site.shifts, start: slim({ type: 'start', endState: computeSnapshot(base, ctx) }, startTime), actions: best.actions.map((a: any) => slim(a, startTime)),
  };
}
