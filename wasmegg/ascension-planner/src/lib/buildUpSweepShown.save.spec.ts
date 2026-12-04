/**
 * The cheap-sweep lines on Willsalt's real save of 4 Dec 2026 10:28 AM (ID-scrubbed, ~/code/aaap-tools/saves): GC is unlocked
 * and Tier 13 is not in reach, so no cheap-sweep line is shown (spec-hide-cheap-sweep). With the plan's start levels left out
 * the old lines (with "(cheap sweep)") are there, so the spec is not vacuous.
 *
 * SKIPPED when the save is absent, and unless AAP_SLOW_SPECS=1:
 *   AAP_SLOW_SPECS=1 TZ=America/Denver npx vitest run src/lib/buildUpSweepShown.save.spec.ts
 */
import '../../scripts/node-shims';

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { markRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { resolveColleggtibleContracts } from 'lib';
import { initPlanFuture } from '@/lib/modes/planFuture';
import { useChainSearchStore } from '@/stores/chainSearch';
import { createChainEvaluator } from '@/search/chain';
import { buildUpPlanFromSegments } from './followSim';
import { buildUpTracker } from './buildUpTracker';

const DIR = process.env.AAP_SAVES ?? join(homedir(), 'code/aaap-tools/saves');
const file = join(DIR, 'alt-2026-12-04-1028.json');

describe.skipIf(!existsSync(file) || !process.env.AAP_SLOW_SPECS)('cheap sweep on the real save of 4 Dec 2026 10:28 AM', () => {
  afterAll(() => vi.useRealTimers());

  it('no cheap-sweep line is shown while GC is open and Tier 13 is out of reach', async () => {
    const backup = JSON.parse(readFileSync(file, 'utf8'));
    const now = Math.floor(backup.approxTime) + 600;
    vi.useFakeTimers({ now: now * 1000, toFake: ['Date'] });
    setActivePinia(createPinia());
    backup.eiUserId = 'EI0000000000000000';
    resolveColleggtibleContracts(backup);
    await initPlanFuture('file', markRaw(backup));
    const store = useChainSearchStore();
    store.setFirstAscension('buildup');
    store.pinPlanStart(now);
    const inputs = store.collectInputs();
    const route = createChainEvaluator(inputs).evaluate([221], { keepPurchases: true })!;
    const plan = buildUpPlanFromSegments(route.legs, { accountKey: 'acct-synthetic', siloSeconds: 0 })!;
    expect(plan.start?.researchLevels).toBeTruthy();
    const input = { actions: plan.actions, zone: 'America/Denver', hours: null, siloSeconds: 0, startSilos: plan.start?.siloCount ?? null, startEgg: plan.start?.egg ?? null, now };
    const old = buildUpTracker(input).lines.filter(l => l.kind === 'research' && l.sweep?.some(Boolean));
    const now2 = buildUpTracker({ ...input, startLevels: plan.start!.researchLevels }).lines.filter(l => l.kind === 'research' && l.sweep?.some(Boolean));
    expect(old.length, 'the old list has sweep lines').toBeGreaterThan(0);
    expect(now2.map(l => l.text)).toEqual([]);
  }, 900_000);
});
