/**
 * The cheap-sweep lines on Willsalt's real saves of 4 Dec 2026 (10:28 AM and 1:48 PM) (ID-scrubbed, ~/code/aaap-tools/saves): GC is unlocked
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
const file2 = join(DIR, 'alt-2026-12-04-1419.json');

describe.skipIf(!existsSync(file) || !existsSync(file2) || !process.env.AAP_SLOW_SPECS)('cheap sweep on the real saves of 4 Dec 2026', () => {
  afterAll(() => vi.useRealTimers());

  async function listsFor(path: string) {
    const backup = JSON.parse(readFileSync(path, 'utf8'));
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
    const sweepLines = (extra: object) => buildUpTracker({ ...input, ...extra }).lines.filter(l => l.kind === 'research' && l.sweep?.some(Boolean)).map(l => l.text);
    return { old: sweepLines({}), shown: sweepLines({ startLevels: plan.start!.researchLevels }) };
  }

  it('10:28 AM: no cheap-sweep line is shown while GC is open and Tier 13 is out of reach', async () => {
    const { old, shown } = await listsFor(file);
    expect(old.length, 'the old list has sweep lines').toBeGreaterThan(0);
    expect(shown).toEqual([]);
  }, 900_000);

  it('1:48 PM: "Enlightened Chickens (34 → 62), Neural Linking (20 → 23) (cheap sweep)" is gone', async () => {
    const { old, shown } = await listsFor(file2);
    expect(old.some(t => t.includes('Enlightened Chickens (34 → 62)') && t.includes('Neural Linking (20 → 23)') && t.endsWith('(cheap sweep)')), old.join(' | ')).toBe(true);
    expect(shown).toEqual([]);
  }, 900_000);
});
