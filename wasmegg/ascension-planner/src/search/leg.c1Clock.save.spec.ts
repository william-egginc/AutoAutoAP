/**
 * C1 IS 30 MINUTES FROM WHEN IT BEGAN, NOT FROM EACH SAVE (3 Dec 2026). Willsalt's 2:38 PM run said "shift to Kindness 3:07 PM"; later
 * saves, still in C1, moved it to 3:24 PM and then 4:23 PM, because every mid-C1 save gave C1 a fresh 30 minutes (auto/buildUp.ts
 * runBuildUpUntilC3 called runC1 with its default time limit). Jordan shifted at 3:58 PM: C1 ran about 71 minutes against the engine's 30.
 *
 * The clock is the virtue farm's own `totalStepTime` in the save (lib/farmFacts.ts `farmAgeOf`), which restarts at each prestige.
 * Three of the real saves (ID-scrubbed, ~/code/aaap-tools/saves), every one on Curiosity with nothing bought, run through the build-up
 * from "now" = the save's time + 10 minutes: the first shift (to Kindness) falls within 30 minutes of the prestige for the first, and at once for the
 * other two, whose farms are past 30 minutes.
 *
 * SKIPPED when the saves are absent, and unless AAP_SLOW_SPECS=1:
 *   AAP_SLOW_SPECS=1 TZ=America/Denver npx vitest run src/search/leg.c1Clock.save.spec.ts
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
import { createChainEvaluator } from './chain';

const DIR = process.env.AAP_SAVES ?? join(homedir(), 'code/aaap-tools/saves');
const file = (hhmm: string) => join(DIR, `alt-2026-12-03-${hhmm}.json`);
const has = ['1449', '1509', '1547'].every(h => existsSync(file(h)));

/** The leg's first shift: when (unix seconds) and to which egg, for the save taken at `hhmm` priced 10 minutes after it. */
async function firstShift(hhmm: string): Promise<{ at: number; egg: string; now: number; age: number }> {
  const backup = JSON.parse(readFileSync(file(hhmm), 'utf8'));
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
  const shifts = (route.legs[0] as unknown as { shifts?: { at: number; egg: string }[] }).shifts ?? [];
  const first = shifts[0];
  return { at: first?.at ?? NaN, egg: first?.egg ?? '', now, age: (inputs.farmAge?.seconds ?? NaN) + (now - (inputs.farmAge?.at ?? now)) };
}

describe.skipIf(!has || !process.env.AAP_SLOW_SPECS)('C1 on the real saves of 3 Dec 2026 (Willsalt, Curiosity, nothing bought)', () => {
  afterAll(() => vi.useRealTimers());

  it('the shift to Kindness does not slide from one save to the next, and is now once 30 minutes are up', async () => {
    const a = await firstShift('1449');
    const b = await firstShift('1509');
    const c = await firstShift('1547');
    expect(a.egg).toBe('kindness');
    expect(b.egg).toBe('kindness');
    expect(c.egg).toBe('kindness');
    // 75 s into the farm: C1 ends inside its 30 minutes (prestige + 30 min at the latest), never 30 minutes from the save.
    expect(a.at).toBeLessThanOrEqual(a.now - a.age + 1800 + 60);
    // 26 and 70 minutes into the farm (1356 and 3603 s at the saves): the 30 minutes are up, so the shift is now.
    expect(b.at - b.now).toBeLessThan(120);
    expect(c.at - c.now).toBeLessThan(120);
  }, 900_000);
});
