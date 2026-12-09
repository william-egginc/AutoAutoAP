/**
 * THE IRON COMPASS ON TABLES' TWO MADE-UP SAVES (~/code/aaap-tools/saves, ID zeros; Tables' check cells on gear-d0ffb081,
 * 6 Dec 2026): A owns the T4C compass the table wears, B does not. The page's optimizer drops the compass for both (key
 * T3E-X-T2E), so both read geo 0.877; the simulator wears it, so A's table is exact (truth = the table unmoved) and the page
 * was +11% for A.
 *
 * THE CAUSE (found 6 Dec 2026 while speccing part A): not the optimizer's choice at the table's research but its structure
 * cache. getOptimalELRSet keeps, per backup OBJECT, the artifact structure of the first unforced search (lib/planners/
 * artifacts/virtue.ts structureCache) and later calls re-solve the stones only. instantGearShift searched on the page's own
 * save, so the set it read for a table's research was the one the FIRST table scored had found: maxed table first (its
 * research is lay-limited, the compass adds nothing and is dropped) and Iron's table read A as having no compass (sigma
 * 0.769); Iron's table first and it keeps the compass (sigma 1). The answer depended on which table was scored first.
 * Now the set comes from a fresh copy of the save per research (tableGear.ts deliverySetOf, the way the stamp's is), so it
 * is the same in either order.
 *
 * SKIPPED unless AAP_SLOW_SPECS=1 and the saves and Tables' entry fixture are there:
 *   AAP_SLOW_SPECS=1 npx vitest run src/search/instantGear.compass.save.spec.ts
 */
import '../../scripts/node-shims';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { markRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { resolveColleggtibleContracts } from 'lib';
import { initPlanFuture } from '@/lib/modes/planFuture';
import { useChainSearchStore } from '@/stores/chainSearch';
import { firstAscensionFromFlags } from '@/search/firstAscension';
import { instantGearShift } from './instantGear';
import { nearestCandidates } from './nearestTable';
import { instantDeliveryScale } from './leg';
import { getOptimalELRSet } from '@/lib/artifacts';
import type { GearShift } from './instantGear';
import type { TableHeader } from './precomputedTable';

const TOOLS = join(homedir(), 'code/aaap-tools');
const A = join(process.env.AAP_SAVES ?? join(TOOLS, 'saves'), 'iron-a-asbuilt.json');
const B = join(process.env.AAP_SAVES ?? join(TOOLS, 'saves'), 'iron-b-nocompass.json');
const ENTRY = join(TOOLS, 'fixtures/iron-d0ffb081-entry.json');
const MAXED = join(TOOLS, 'fixtures/maxed-v2-k3.json');
const ENTRIES = join(TOOLS, 'fixtures/iron-and-4f2e-entries.json');

describe.skipIf(![A, B, ENTRY, MAXED, ENTRIES].every(existsSync) || !process.env.AAP_SLOW_SPECS)('Iron’s table, the compass (saves A and B)', () => {
  // Read in beforeAll, not the describe body: vitest runs describe bodies even when skipIf skips them, so a body-level read
  // fails the file with ENOENT wherever the fixtures aren't there (the PC gate).
  let iron: TableHeader;
  let maxed: TableHeader;
  beforeAll(() => {
    const entry = JSON.parse(readFileSync(ENTRY, 'utf8'));
    iron = { ...entry.formGHeader, from: entry.from, to: entry.to, simVersion: 'x' } as unknown as TableHeader;
    const mh = JSON.parse(readFileSync(MAXED, 'utf8'));
    maxed = { ...mh, k3: { ...mh.k3, peak: 3.3e12 }, simVersion: 'x' } as unknown as TableHeader;
  });
  /** Iron's shift for a save when the tables are scored in this order (the maxed one is what the page scores too). */
  async function ironShift(path: string, order: 'iron-first' | 'maxed-first'): Promise<GearShift> {
    setActivePinia(createPinia());
    const backup = JSON.parse(readFileSync(path, 'utf8'));
    backup.eiUserId = 'EI0000000000000000';
    resolveColleggtibleContracts(backup);
    await initPlanFuture('file', markRaw(backup));
    const store = useChainSearchStore();
    store.setFirstAscension(firstAscensionFromFlags(undefined, () => false));
    const inputs = store.collectInputs();
    const seq = order === 'iron-first' ? [iron, maxed] : [maxed, iron];
    const shifts = seq.map(h => instantGearShift(inputs, h)!);
    return order === 'iron-first' ? shifts[0] : shifts[1];
  }
  it('A (owns the T4C compass): geo 1 and sigma 1 whichever table is scored first (was 0.877 and 0.769 after the maxed one: +11% on his dates)', async () => {
    for (const order of ['iron-first', 'maxed-first'] as const) {
      const s = await ironShift(A, order);
      expect(s.sigma, order).toBeCloseTo(1, 2);
      expect(s.geo, order).toBeGreaterThan(0.99);
      expect(s.geo, order).toBeLessThan(1.01);
    }
  });
  it('B (no compass): the same in either order (it was 0.877 after the maxed table, 0.894 before it)', async () => {
    const a = await ironShift(B, 'iron-first');
    const b = await ironShift(B, 'maxed-first');
    expect(b.geo).toBeCloseTo(a.geo, 9);
    expect(b.sigma).toBeCloseTo(a.sigma, 9);
  });
  it('nearestCandidates: Iron’s table scored alone equals scored after another table, in tables.json order', async () => {
    const entries = JSON.parse(readFileSync(ENTRIES, 'utf8')); // gear-4f2e425d first, then gear-d0ffb081 (tables.json order)
    for (const path of [A, B]) {
      setActivePinia(createPinia());
      const backup = JSON.parse(readFileSync(path, 'utf8'));
      backup.eiUserId = 'EI0000000000000000';
      resolveColleggtibleContracts(backup);
      await initPlanFuture('file', markRaw(backup));
      const store = useChainSearchStore();
      store.setFirstAscension(firstAscensionFromFlags(undefined, () => false));
      const inputs = store.collectInputs();
      // Iron's entry carries an `earnings` key, so it is a candidate only for that key: given here, for the scoring it is about.
      const opts = { maxedFile: 'table-v2.bin', playerFiles: new Set<string>(), earningsKey: 'T4C-T4E-T4C-T3R', simOk: () => true, shiftOf: (h: TableHeader) => instantGearShift(inputs, h) };
      const after = nearestCandidates(entries, opts).find(c => c.file.startsWith('gear-d0ffb081'))!;
      const alone = nearestCandidates(entries.slice(1), opts).find(c => c.file.startsWith('gear-d0ffb081'))!;
      expect(after.shift?.geo, path).toBe(alone.shift?.geo);
      expect(after.shift?.sigma, path).toBe(alone.shift?.sigma);
    }
  });
  it('instantDeliveryScale (leg.ts, the instant answer’s scale) does not depend on what searched the page’s save first (a guard: the compass moves no effective rate at the maxed research, so it passes before the fix too)', async () => {
    for (const path of [A, B]) {
      const scaleAfter = async (seed: boolean) => {
        setActivePinia(createPinia());
        const backup = JSON.parse(readFileSync(path, 'utf8'));
        backup.eiUserId = 'EI0000000000000000';
        resolveColleggtibleContracts(backup);
        await initPlanFuture('file', markRaw(backup));
        const store = useChainSearchStore();
        store.setFirstAscension(firstAscensionFromFlags(undefined, () => false));
        const inputs = store.collectInputs();
        const ctx = inputs.context;
        // Another search of the page's save first (what the instant path or a table score used to do): Iron's research.
        if (seed)
          getOptimalELRSet(ctx.rawBackup as never, {
            commonResearch: iron.k3!.research,
            epicResearchLevels: ctx.epicResearchLevels,
            colleggtibleModifiers: ctx.colleggtibleModifiers,
            assumeMaxHabsVehicles: true,
          });
        return instantDeliveryScale(inputs, maxed.k3!);
      };
      expect(await scaleAfter(true), path).toBe(await scaleAfter(false));
    }
  });
});
