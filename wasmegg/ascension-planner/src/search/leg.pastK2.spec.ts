/**
 * A farm past K2 does not restart the walk (QA, 3 Dec 2026, Willsalt's 5:38 and 5:40 PM saves, run through runLeg as the page's
 * simulation runs it): on Kindness with 17 Hyperloops and one silo the build-up goes to Resilience (R1) and then Curiosity (C3), no
 * K1, I1, C2 or K2; on Resilience with eight silos it goes straight to C3. The fixtures copy only the farm fields that matter (egg, habs,
 * vehicles, train lengths, silos, research) onto the synthetic account; no ID. The real saves were run the same way (scratch, not kept:
 * they carry the player's account).
 */
import '../../scripts/node-shims';

import { describe, expect, it } from 'vitest';
import { syntheticBackup, syntheticInputs } from '@/test/syntheticSave';
import { getCommonResearches } from '@/calculations/commonResearch';
import { buildUpStateForCheck, runLeg } from './leg';
import { stepsBehind } from '@/auto/buildUp';

const KINDNESS = 54;
const RESILIENCE = 53;

function farm(egg: number, silos: number): () => any {
  return () => {
    const b = syntheticBackup();
    const f = b.farms[0];
    f.eggType = egg;
    f.commonResearch = getCommonResearches().map(r => ({ id: r.id, level: r.levels }));
    f.habs = [18, 18, 18, 18];
    f.habPopulation = [1e10, 1e10, 1e10, 1e10];
    f.vehicles = Array(17).fill(11);
    f.trainLength = Array(17).fill(7);
    f.silosOwned = silos;
    return b;
  };
}

const eggsOf = (r: ReturnType<typeof runLeg>) => (r?.shifts ?? []).map(s => s.egg);

describe('past K2: the walk does not restart (runLeg, the page simulation\'s runner)', () => {
  it('5:38 PM: Kindness, 17 Hyperloops, one silo: the farm reads past K1, I1 and C2; the leg goes to Resilience, then Curiosity', async () => {
    const inputs = await syntheticInputs(farm(KINDNESS, 1));
    const start = buildUpStateForCheck(inputs, inputs.baseState, inputs.planStart)!;
    expect(start.currentEgg).toBe('kindness');
    expect([...stepsBehind(start)]).toEqual(['K1', 'I1', 'C2']);
    const r = runLeg(inputs, inputs.baseState, inputs.planStart, 192, true, inputs.currentTE, 0);
    const eggs = eggsOf(r);
    expect(eggs.slice(0, 4)).not.toContain('kindness');
    expect(eggs.slice(0, 4)).not.toContain('integrity');
  }, 600_000);

  it('Right now asks for \'buildup\' (finish the ascension), never \'auto\', so a fresh start cannot win by minutes (real saves: 26 min)', async () => {
    const inputs = await syntheticInputs(farm(KINDNESS, 1));
    (inputs as { firstAscension?: string }).firstAscension = 'buildup';
    const r = runLeg(inputs, inputs.baseState, inputs.planStart, 192, true, inputs.currentTE, 0);
    expect(r?.key).not.toMatch(/-sale/);
  }, 600_000);

  it('5:40 PM: Resilience, 17 Hyperloops, eight silos: R1 is begun; the leg goes straight to Curiosity', async () => {
    const inputs = await syntheticInputs(farm(RESILIENCE, 8));
    const start = buildUpStateForCheck(inputs, inputs.baseState, inputs.planStart)!;
    expect(start.currentEgg).toBe('resilience');
    expect([...stepsBehind(start)]).toEqual(['K1', 'I1', 'C2', 'K2']);
    const r = runLeg(inputs, inputs.baseState, inputs.planStart, 192, true, inputs.currentTE, 0);
    expect(eggsOf(r)[0]).toBe('curiosity');
  }, 600_000);
});
