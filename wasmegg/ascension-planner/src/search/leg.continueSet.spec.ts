/**
 * SETS CHANGE ONLY ON HUMILITY (spec-continueset, 31 Oct 2026; Reliability's confirmation in aaap-tools
 * notes/continue-set-2026-10-31.md). A1's "Continue current ascension" and "Continue my build-up"
 * (search/leg.ts `continueState`, `buildUpState`) on a farm off Humility keep the loadout the save has
 * equipped until H1: research and away cash are priced on it. Before, the build-up put on the earnings
 * set at the plan start on any egg, and continue wore the best delivery set, both swaps the game only
 * allows on Humility.
 *
 * The synthetic save (src/test/syntheticSave.ts; no player data, fixed clock) with four T4 legendaries
 * stoned for earnings (lunar) and four for delivery (tachyon) added to its inventory, so the equipped,
 * earnings and best delivery sets all differ. Its farm put on Kindness or Humility.
 *
 * What it proves:
 * - Kindness, production set worn: both states wear the equipped loadout; the build-up stays on it in
 *   every step until H1, and so ends later than the same farm wearing the earnings set (they were equal);
 * - Kindness, earnings set worn: the build-up is exactly what it was (recorded below before the fix);
 *   continue wears that earnings set, not the best delivery set;
 * - Humility: both exactly what they were (the swap is allowed there);
 * - no virtue farm: still no continue and no build-up.
 * A few build-ups of simulation (seconds each).
 */
import '../../scripts/node-shims';

import { describe, expect, it } from 'vitest';
import { justPrestigedBackup, syntheticBackup, syntheticInputs } from '@/test/syntheticSave';
import { getArtifactLoadoutFromBackup, getOptimalEarningsSet, getOptimalELRSet } from '@/lib/artifacts';
import { sameSet } from '@/lib/gearMatch';
import { getCommonResearches } from '@/calculations/commonResearch';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { buildUpStateForCheck, buildUpVariantForCheck, continueStateForCheck, continueVariantForCheck, builtPastOpening } from './leg';
import type { EquippedArtifact } from '@/lib/artifacts/types';
import type { SearchInputs } from './types';

/** Recorded before the fix (ec96de70): the build-up of the synthetic farm on its earnings set, and on
 *  Humility the build-up and continue. Plan start Oct 1, 2026, 7:00 am Mountain; target 192 TE. */
// sim3 (3 Nov 2026): recorded again. Under the own-egg rule (auto/buildUp.ts) a farm on Kindness and
// one on Humility no longer end the build-up at the same instant (sim3 check-ins: 0.04 s apart).
// sim4 (9 Nov 2026, SIM_VERSION 2026-11-09-sim4): recorded again. Joo's 799a6502 (delivery research as a set) ends
// both build-ups 5,047 s (1.4 h) later; the two farms still end 0.04 s apart, and Humility's continue is unchanged.
// 3 Dec 2026: recorded again. A farm past K2 (17 Hyperloops, on Kindness or Resilience) no longer restarts the walk at K1 (auto/buildUp.ts
// `stepsBehind`): the synthetic built farm skips the visits it already had and the build-up ends 771 s (13 min) later (not
// traced further: which skipped step's purchases move); the two farms still end 0.04 s apart, and Humility's continue is unchanged.
const BEFORE = {
  buildUpEarnings: 1791559629.3044808,
  buildUpHumility: 1791559629.3420615,
  humilityContinue: 39027924345.62065,
};

const KINDNESS = 54;
const HUMILITY = 52;
type Wear = 'production' | 'earnings';

function save(egg: number, wear: Wear, maxed = false, bare = false): () => any {
  return () => {
    const b = bare ? justPrestigedBackup() : syntheticBackup();
    const f = b.farms[0];
    f.eggType = egg;
    const db = b.artifactsDb.virtueAfxDb;
    const inv = db.inventoryItems;
    const add = (name: number, stones: number[]): number => {
      const itemId = 910000100 + inv.length;
      inv.push({
        itemId,
        artifact: {
          spec: { name, level: 3, rarity: 3, egg: 1000 },
          stones: stones.map(n => ({ name: n, level: 2, rarity: 0 })),
        },
        quantity: 1,
        serverId: '',
      });
      return itemId;
    };
    // Metronome, lunar totem, tungsten ankh, Demeter's necklace: lunar-stoned, then tachyon-stoned.
    const earnings = [24, 0, 12, 6].map(n => add(n, [33, 33, 33]));
    [24, 0, 6, 12].forEach(n => add(n, [1, 1, 1]));
    // Otherwise the save's own: metronome, deflector, compass (a production set).
    if (wear === 'earnings') db.activeArtifacts.slots = earnings.map(itemId => ({ occupied: true, itemId }));
    if (maxed) {
      f.commonResearch = getCommonResearches().map(r => ({ id: r.id, level: r.levels }));
      f.habs = [18, 18, 18, 18];
      f.habPopulation = [1e10, 1e10, 1e10, 1e10];
      f.vehicles = Array(17).fill(11);
      f.trainLength = Array(17).fill(10);
      f.silosOwned = 10;
    }
    return b;
  };
}

const raw = (inputs: SearchInputs) => inputs.context.rawBackup as any;
const equipped = (inputs: SearchInputs) => getArtifactLoadoutFromBackup(raw(inputs));
const earningsSet = (inputs: SearchInputs) => getOptimalEarningsSet(raw(inputs));
const cont = (inputs: SearchInputs) => continueStateForCheck(inputs, inputs.baseState);
const start = (inputs: SearchInputs) => buildUpStateForCheck(inputs, inputs.baseState, inputs.planStart);
const buildUp = (inputs: SearchInputs) =>
  buildUpVariantForCheck(inputs, inputs.baseState, inputs.planStart, 192, 0, inputs.currentTE);
const continued = (inputs: SearchInputs) => continueVariantForCheck(inputs, inputs.baseState, inputs.planStart, 192, 0);
const loadout = (s: { artifactLoadout: unknown } | null | undefined) =>
  (s?.artifactLoadout ?? null) as EquippedArtifact[] | null;

/** What each fixture wears (the slots point at items in the inventory, so the loader reads them back). */
const WORN_IDS: Record<Wear, string[]> = {
  production: ['interstellar-compass-4-1', 'quantum-metronome-4-3', 'tachyon-deflector-4-2'],
  earnings: ['demeters-necklace-4-3', 'lunar-totem-4-3', 'quantum-metronome-4-3', 'tungsten-ankh-4-3'],
};

/** The equipped set, checked to be the one the fixture means to wear and to do something: the farm lays faster
 *  with it than bare. A slot pointing at an item not in the inventory reads as empty, so a fixture that wears
 *  nothing cannot pass silently. */
function wornAs(inputs: SearchInputs, wear: Wear): EquippedArtifact[] {
  const worn = equipped(inputs);
  expect(
    worn
      .map(a => a.artifactId)
      .filter(Boolean)
      .sort()
  ).toEqual(WORN_IDS[wear]);
  const farm = cont(inputs)!;
  const elr = (set: EquippedArtifact[]) =>
    computeSnapshot({ ...farm, artifactLoadout: set }, inputs.context, { skipGrowth: true }).elr;
  expect(elr(worn)).toBeGreaterThan(elr(worn.map(() => ({ artifactId: null, stones: [] }))));
  return worn;
}

describe('A1 off Humility keeps the equipped set (search/leg.ts)', () => {
  it('Kindness, production set worn: continue wears it, not the best delivery set', async () => {
    const inputs = await syntheticInputs(save(KINDNESS, 'production'));
    const worn = wornAs(inputs, 'production');
    expect(sameSet(worn, earningsSet(inputs))).toBe(false);
    const c = cont(inputs)!;
    expect(c.currentEgg).toBe('kindness');
    expect(sameSet(loadout(c), worn)).toBe(true);
  }, 600_000);

  it('Kindness, production set worn: the build-up wears it until H1, and is slower for it', async () => {
    const inputs = await syntheticInputs(save(KINDNESS, 'production'));
    const worn = wornAs(inputs, 'production');
    const s = start(inputs)!;
    expect(s.activeArtifactSet).toBe('elr');
    expect(sameSet(loadout(s), worn)).toBe(true);
    // Filed as the earnings set too, so a C1 equip of "earnings" would change nothing.
    expect(sameSet(s.artifactSets.earnings as EquippedArtifact[], worn)).toBe(true);

    const v = buildUp(inputs)!;
    const h1 = v.actions.findIndex(a => a.type === 'shift' && (a.payload as { toEgg?: string }).toEgg === 'humility');
    expect(h1).toBeGreaterThan(0);
    for (const a of v.actions.slice(0, h1)) expect(sameSet(loadout(a.endState), worn)).toBe(true);
    // From H1 on it may swap: H1 puts on the delivery set.
    expect(sameSet(loadout(v.actions[h1 + 2]?.endState), worn)).toBe(false);

    // Priced on the weaker set, the build-up is slower than the same farm's wearing the earnings set
    // (they were the same: both were priced on the earnings set).
    expect(v.summary.endTime).toBeGreaterThan(BEFORE.buildUpEarnings);
  }, 600_000);

  it('Kindness, earnings set worn: the build-up is unchanged; continue wears that set', async () => {
    const inputs = await syntheticInputs(save(KINDNESS, 'earnings'));
    const worn = wornAs(inputs, 'earnings');
    expect(sameSet(worn, earningsSet(inputs))).toBe(true);

    const c = cont(inputs)!;
    expect(c.activeArtifactSet).toBe('earnings');
    expect(sameSet(loadout(c), worn)).toBe(true);

    const s = start(inputs)!;
    expect(s.activeArtifactSet).toBe('earnings');
    expect(sameSet(loadout(s), worn)).toBe(true);
    expect(buildUp(inputs)!.summary.endTime).toBe(BEFORE.buildUpEarnings);
  }, 600_000);

  it('Humility: the swaps stay allowed, and both are unchanged', async () => {
    const inputs = await syntheticInputs(save(HUMILITY, 'production'));
    const worn = wornAs(inputs, 'production');
    const c = cont(inputs)!;
    expect(c.currentEgg).toBe('humility');
    // The best delivery set, as before.
    const best = getOptimalELRSet(raw(inputs), {
      commonResearch: inputs.currentFarmState!.commonResearches,
      epicResearchLevels: inputs.context.epicResearchLevels,
      colleggtibleModifiers: inputs.context.colleggtibleModifiers,
      currentSet: worn,
      assumeMaxHabsVehicles: false,
    });
    expect(sameSet(loadout(c), best)).toBe(true);
    expect(sameSet(loadout(c), worn)).toBe(false);

    // Its build-up is the next describe's: a delivery set worn on Humility is kept (wood, 1 Dec 2026).
    expect(continued(inputs)!.summary.endTime).toBe(BEFORE.humilityContinue);
  }, 600_000);

  it('a farm with nothing left to buy: no build-up at all, only continue (spec-noemptybuild: one that buys nothing is no option)', async () => {
    const inputs = await syntheticInputs(save(KINDNESS, 'production', true));
    wornAs(inputs, 'production');
    expect(buildUp(inputs)).toBeNull();
    expect(continued(inputs)).not.toBeNull();
  }, 600_000);

  it('no virtue farm: no continue and no build-up', async () => {
    const inputs = await syntheticInputs(save(KINDNESS, 'production'));
    const bare = { ...inputs, currentFarmState: null } as unknown as SearchInputs;
    expect(cont(bare)).toBeNull();
    expect(start(bare)).toBeNull();
  }, 600_000);
});

/**
 * HUMILITY IN A DELIVERY SET IS NOT "BEFORE H1" (wood, Discord, 1 Dec 2026; aaap-tools notes/wood-plan-cause-2026-12-01.md).
 * `buildUpState` read every farm on Humility as before H1 and put the earnings set on it, so a player standing on
 * Humility already in a delivery set (the swap done, the stop under way) was priced as if he could earn on Kindness and
 * Curiosity with the earnings set, and was sent K, C, then back to H. He cannot: a set changes only on Humility, so the
 * trip off it is made in the set he wears. The build-up keeps the worn set and credits the cash that set earns; the
 * trip's own shifts (off Humility and back to H1) are in its actions. runLeg then compares it with continue as ever.
 * The in-progress stop is not modelled (the save does not say how long it has run); its eggs are already in the farm's
 * `eggsDelivered`, and the trip's cost is its time off Humility.
 * Humility in the earnings set is still the opening visit: priced as before.
 */
describe('Humility in a delivery set: the build-up keeps the worn set (wood, 1 Dec 2026)', () => {
  const firstH1 = (acts: { type: string; payload: unknown }[]) =>
    acts.findIndex(a => a.type === 'shift' && (a.payload as { toEgg?: string }).toEgg === 'humility');

  it('the start farm wears the set the save wears, not the earnings set, and earns its cash on it', async () => {
    const inputs = await syntheticInputs(save(HUMILITY, 'production'));
    const worn = wornAs(inputs, 'production');
    expect(sameSet(worn, earningsSet(inputs))).toBe(false);
    const s = start(inputs)!;
    expect(s.activeArtifactSet).toBe('elr');
    expect(sameSet(loadout(s), worn)).toBe(true);
    // Filed as the earnings set too, so a C1 equip of "earnings" changes nothing (as off Humility).
    expect(sameSet(s.artifactSets.earnings as EquippedArtifact[], worn)).toBe(true);
  }, 600_000);

  it('the build-up never wears the earnings set before H1, and its trip has shifts off Humility and back to it', async () => {
    const inputs = await syntheticInputs(save(HUMILITY, 'production'));
    const worn = wornAs(inputs, 'production');
    const v = buildUp(inputs)!;
    expect(v).not.toBeNull();
    const h1 = firstH1(v.actions);
    expect(h1).toBeGreaterThan(1);
    const off = v.actions.slice(0, h1).filter(a => a.type === 'shift');
    expect(off.length).toBeGreaterThanOrEqual(1); // off Humility (to Kindness or Curiosity), before the shift back
    for (const a of v.actions.slice(0, h1)) expect(sameSet(loadout(a.endState), worn)).toBe(true);
  }, 600_000);

  it('priced honestly it ends later than priced on the earnings set (it was that, recorded before the fix)', async () => {
    const inputs = await syntheticInputs(save(HUMILITY, 'production'));
    expect(buildUp(inputs)!.summary.endTime).toBeGreaterThan(BEFORE.buildUpHumility);
  }, 600_000);

  it('Humility in the earnings set with the farm built: the same trip in the set he wears, as before', async () => {
    const inputs = await syntheticInputs(save(HUMILITY, 'earnings'));
    const worn = wornAs(inputs, 'earnings');
    const s = start(inputs)!;
    expect(s.activeArtifactSet).toBe('earnings');
    expect(sameSet(loadout(s), worn)).toBe(true);
    expect(buildUp(inputs)!.summary.endTime).toBe(BEFORE.buildUpHumility);
  }, 600_000);

  /** The farm tells the two apart, not the gear (Joo's `detectBuildStep` calls any Humility "build done"; ours reads a bare
   *  farm as the opening visit): a prestige keeps the last ascension's delivery set, so a bare farm on Humility wearing one
   *  is the visit that swaps to earnings, and a built farm is the stop. */
  it('a bare farm on Humility is the opening visit, whatever it wears: the earnings set goes on', async () => {
    for (const wear of ['production', 'earnings'] as const) {
      const inputs = await syntheticInputs(save(HUMILITY, wear, false, true));
      expect(builtPastOpening(cont(inputs)!)).toBe(false);
      const s = start(inputs)!;
      expect(s.activeArtifactSet).toBe('earnings');
      expect(sameSet(loadout(s), earningsSet(inputs))).toBe(true);
    }
  }, 600_000);

  it('a built farm on Humility is past the opening: the worn set is kept, in either set', async () => {
    for (const wear of ['production', 'earnings'] as const) {
      const inputs = await syntheticInputs(save(HUMILITY, wear));
      expect(builtPastOpening(cont(inputs)!)).toBe(true);
      expect(sameSet(loadout(start(inputs)), equipped(inputs))).toBe(true);
    }
  }, 600_000);
});
