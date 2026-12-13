/**
 * A SAVE ON HUMILITY WAITS THERE FIRST (humility-stay now, 13 Dec 2026). Jordan's beta (00b892d6c, 2:52 PM): his save was on
 * Humility (163 TE), with "Wait for ships, then shift"; the route said shift to Kindness at 2:50 PM, Curiosity at 2:51 PM, and
 * only stayed on Humility at H1 on Dec 18. Cause: "Continue my build-up" (search/leg.ts buildUpBuild, auto/buildUp.ts
 * runBuildUpUntilC3) had no stay for a farm already on Humility; only H1's (auto/ascension.ts) read the stay.
 *
 * Shaped like that from Jordan's alt (scrubbed save, Dec 9, 2026, 11:16 AM, 162 TE, on Curiosity, research still to buy: QA's
 * "pass" save), put on Humility in memory (a farm built past its opening, on Humility: the stop in progress). Jordan's main is
 * no model here: fully built, its "Continue my build-up" is plain continue, which already stayed. No real ID is read or
 * printed. The page hands the search a 138,240 s ships wait (the default: 3 Extended Henerprises at FTL 60), as UI measured.
 *
 * Asserts: with the wait, the build-up's first shift comes no sooner than 138,240 s after the start (the stay first); without
 * it, the first shift is within the hour (as before). Before the fix the first shift came at once either way (Jordan's beta).
 * AAP_MODEL_OUT=/path writes both routes' shifts there (the model run for the orchestrator).
 *
 * SKIPPED when the save is absent, and unless AAP_SLOW_SPECS=1:
 *   AAP_SLOW_SPECS=1 TZ=America/Denver npx vitest run src/search/buildUp.stayNow.save.spec.ts
 * Another copy of the save: ALT_SAVE=/path/to/save.json.
 */
import '../../scripts/node-shims';

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { markRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { resolveColleggtibleContracts } from 'lib';
import { initPlanFuture } from '@/lib/modes/planFuture';
import { useChainSearchStore } from '@/stores/chainSearch';
import { buildUpPlanFromSegments } from '@/lib/followSim';
import { createChainEvaluator } from './chain';

const SAVE = process.env.ALT_SAVE ?? join(homedir(), 'code/aaap-tools/saves/alt-2026-12-09-1116.json');
const hasSave = existsSync(SAVE);
const NOW = Math.floor(Date.parse('2026-12-09T11:30:00-07:00') / 1000);
const SHIPS = 138240;
const HUMILITY = 52;

type Act = { kind: string; label?: string; t: number; toEgg?: string; egg?: string };

describe.skipIf(!hasSave || !process.env.AAP_SLOW_SPECS)('a build-up save already on Humility, waiting for ships', () => {
  const firstShift: Record<'off' | 'on', number> = { off: NaN, on: NaN };
  const shifts: Record<'off' | 'on', Act[]> = { off: [], on: [] };
  beforeAll(async () => {
    const backup = JSON.parse(readFileSync(SAVE, 'utf8'));
    backup.farms[0].eggType = HUMILITY;
    vi.useFakeTimers({ now: NOW * 1000, toFake: ['Date'] });
    setActivePinia(createPinia());
    backup.eiUserId = 'EI0000000000000000';
    resolveColleggtibleContracts(backup);
    await initPlanFuture('file', markRaw(backup));
    const store = useChainSearchStore();
    store.setFirstAscension('buildup');
    store.pinPlanStart(NOW);
    const base = store.collectInputs();
    for (const k of ['off', 'on'] as const) {
      const inputs = k === 'on' ? { ...base, humilityStayForSeconds: SHIPS } : base;
      const route = createChainEvaluator(inputs).evaluate([230], { keepPurchases: true })!;
      const plan = buildUpPlanFromSegments(route.legs, { accountKey: 'a', siloSeconds: 0 })!;
      const acts = plan.actions as unknown as Act[];
      shifts[k] = acts.filter(a => a.kind === 'shift');
      firstShift[k] = (shifts[k][0]?.t ?? Infinity) - plan.startedAt;
    }
    if (process.env.AAP_MODEL_OUT) writeFileSync(process.env.AAP_MODEL_OUT, JSON.stringify({ firstShift, shifts }, null, 1));
  }, 900_000);
  afterAll(() => vi.useRealTimers());

  it('without the wait: a build-up (it has an H1), its first shift off Humility at once, as before', () => {
    expect(shifts.off.some(a => a.label === 'H1')).toBe(true);
    expect(firstShift.off).toBeLessThan(3600);
  });

  it('waiting for ships: the stay on Humility comes first, the first shift no sooner than the ships', () => {
    expect(firstShift.on).toBeGreaterThanOrEqual(SHIPS - 1);
  });
});
