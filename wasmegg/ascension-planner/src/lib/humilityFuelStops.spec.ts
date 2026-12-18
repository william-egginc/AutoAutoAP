/**
 * THE WAIT NEEDS FUEL STOPS (Jordan, 17 Dec 2026, a spent-tank save: "if they don't have the fuel stops already set up then it shouldn't have
 * the fuel ships option"; option A: fuel alone decides, ships already out do not start a wait). "Fuel stops set up" = a loaded missions-file visit, or a
 * tank that covers 3 launches (the default plan's count) that cost real fuel: Chicken One to Heavy cost only Humility, which is free on the Path, so
 * they never count. Otherwise the wait is a no-op: both inputs dropped, the route the same as with the wait off. The rockets card is hidden for a
 * readable, spent tank with no file visit. No new words: the card is simply not shown.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ei } from 'lib';
import { fuelStopsSetUp, rocketsCardHidden, tankCoversRealLaunches, tankIsSpent } from './humilityFuelStops';
import { shipsStayInputs } from './humilityShipsWire';

const S = ei.MissionInfo.Spaceship;
const START = 1_800_000_000;
const B = 1e9;

const tank = (o: { cu?: number; ki?: number; re?: number; inte?: number }): number[] => {
  const t = new Array<number>(25).fill(0);
  t[20] = o.cu ?? 0;
  t[21] = o.inte ?? 0;
  t[23] = o.re ?? 0;
  t[24] = o.ki ?? 0;
  return t;
};
const OUT = [{ ship: 0, type: ei.MissionInfo.MissionType.VIRTUE, status: ei.MissionInfo.Status.EXPLORING, startTimeDerived: START - 600, durationSeconds: 3 * 86400 }];
const save = (o: { tank?: number[] | null; permit?: number; out?: boolean } = {}): ei.IBackup =>
  ({
    game: { permitLevel: o.permit ?? 1 },
    artifactsDb: {
      missionArchive: [S.CHICKEN_ONE, S.CHICKEN_NINE, S.CHICKEN_HEAVY, S.BCR, S.MILLENIUM_CHICKEN].map(ship => ({ ship, status: ei.MissionInfo.Status.COMPLETE, type: ei.MissionInfo.MissionType.VIRTUE })),
      missionInfos: o.out ? OUT : [],
    },
    ...(o.tank === null ? {} : { virtue: { afx: { tankFuels: o.tank ?? tank({}) } } }),
  }) as unknown as ei.IBackup;
const FILE = { visits: [{ visitId: 'v', visitIndex: 0, label: 'H1', launches: [{ ship: 'HENERPRISE', duration: 'LONG', targetAfxId: 25, count: 2 }] }] } as never;
const on = (backup: ei.IBackup | null, file: never | null = null) => shipsStayInputs({ on: true, file, ftlLevel: 60, backup, planStart: START });

describe('the tank test', () => {
  it('a spent tank covers nothing, and Humility-only ships do not stand in for fuel', () => {
    expect(tankCoversRealLaunches(save({ tank: tank({}) }))).toBe(false);
    expect(tankCoversRealLaunches(save({ tank: tank({ cu: 1, ki: 1, re: 1, inte: 1 }) }))).toBe(false);
  });
  it('enough Integrity for 3 BCR Shorts (10M each) counts; 29M does not', () => {
    expect(tankCoversRealLaunches(save({ tank: tank({ inte: 30e6 }) }))).toBe(true);
    expect(tankCoversRealLaunches(save({ tank: tank({ inte: 29e6 }) }))).toBe(false);
  });
  it('a rich Integrity tank covers the Millenium Chicken (flown in this save)', () => {
    expect(tankCoversRealLaunches(save({ tank: tank({ inte: 100 * B }) }))).toBe(true);
  });
  it('a Standard permit caps the ship at the BCR, so 29M Integrity is still short and 30M enough', () => {
    expect(tankCoversRealLaunches(save({ permit: 0, tank: tank({ inte: 30e6 }) }))).toBe(true);
    expect(tankCoversRealLaunches(save({ permit: 0, tank: tank({ inte: 5e6 }) }))).toBe(false);
  });
  it('an unreadable tank, or no save, is not a set-up tank (no fuel to show)', () => {
    expect(tankCoversRealLaunches(save({ tank: null }))).toBe(false);
    expect(tankCoversRealLaunches(null)).toBe(false);
  });
  it('tankIsSpent: a readable tank with none of the four fuels; unreadable is not "spent"', () => {
    expect(tankIsSpent(new Map([[ei.Egg.CURIOSITY, 0], [ei.Egg.INTEGRITY, 0]]))).toBe(true);
    expect(tankIsSpent(new Map([[ei.Egg.CURIOSITY, 0], [ei.Egg.INTEGRITY, 1]]))).toBe(false);
    expect(tankIsSpent(null)).toBe(false);
  });
});

describe('fuelStopsSetUp', () => {
  it('a loaded file visit is a set-up, whatever the tank', () => {
    expect(fuelStopsSetUp({ file: FILE, backup: save({ tank: tank({}) }) })).toBe(true);
    expect(fuelStopsSetUp({ file: FILE, backup: null })).toBe(true);
  });
  it('no file (or an empty one): the tank decides', () => {
    expect(fuelStopsSetUp({ file: null, backup: save({ tank: tank({ inte: 30e6 }) }) })).toBe(true);
    expect(fuelStopsSetUp({ file: { visits: [] } as never, backup: save({ tank: tank({}) }) })).toBe(false);
  });
});

describe('the wait with no fuel stops set up is a no-op', () => {
  it('a spent tank and no file: both inputs dropped, the same as wait off ({})', () => {
    expect(on(save({ tank: tank({}) }))).toEqual({});
  });
  it('a spent tank WITH ships out: still {} (ships already out do not start a wait; Jordan, option A)', () => {
    expect(on(save({ tank: tank({}), out: true }))).toEqual({});
  });
  it('an unreadable tank with ships out: {} too', () => {
    expect(on(save({ tank: null, out: true }))).toEqual({});
  });
  it('a covered tank and no file: the default plan sets the stay, and ships out still set shipsBackAt', () => {
    const r = on(save({ tank: tank({ inte: 30e6 }), out: true }));
    expect(r.humilityStayForSeconds).toBeGreaterThan(0);
    expect(r.humilityShipsBackAt).toBe(START - 600 + 3 * 86400);
  });
  it('a file with a visit keeps both inputs even on a spent tank (the player set the stops up)', () => {
    const r = on(save({ tank: tank({}), out: true }), FILE);
    expect(r.humilityStayForSeconds).toBeGreaterThan(0);
    expect(r.humilityShipsBackAt).toBeGreaterThan(START);
  });
});

describe('the rockets card', () => {
  const spent = new Map([[ei.Egg.CURIOSITY, 0], [ei.Egg.INTEGRITY, 0], [ei.Egg.RESILIENCE, 0], [ei.Egg.KINDNESS, 0]]);
  const some = new Map([[ei.Egg.CURIOSITY, 0], [ei.Egg.INTEGRITY, 5], [ei.Egg.RESILIENCE, 0], [ei.Egg.KINDNESS, 0]]);
  it('hidden for a readable, spent tank with no file visit', () => {
    expect(rocketsCardHidden({ file: null, tankFuels: spent })).toBe(true);
  });
  it('shown with a file visit, with any fuel in the tank, with an unreadable tank, or before the save is read', () => {
    expect(rocketsCardHidden({ file: FILE, tankFuels: spent })).toBe(false);
    expect(rocketsCardHidden({ file: null, tankFuels: some })).toBe(false);
    expect(rocketsCardHidden({ file: null, tankFuels: null })).toBe(false);
    expect(rocketsCardHidden({ file: null, tankFuels: undefined })).toBe(false);
  });
  const src = readFileSync(new URL('../components/myruns/RunsRockets.vue', import.meta.url), 'utf8');
  it('RunsRockets uses it in its v-if and takes the loaded file from the missions store', () => {
    expect(src).toContain("from '@/lib/humilityFuelStops'");
    expect(src).toMatch(/<section v-if="stop && initialStateStore\.proPermit && !cardHidden"/);
    expect(src).toMatch(/const cardHidden = computed\(\(\) => rocketsCardHidden\(\{ file: useHumilityMissionsStore\(\)\.file, tankFuels: store\.player\?\.tankFuels \}\)\)/);
  });
});

describe('where it lives', () => {
  const wire = readFileSync(new URL('./humilityShipsWire.ts', import.meta.url), 'utf8');
  it('the wire asks fuelStopsSetUp before anything is filled', () => {
    expect(wire).toContain("from './humilityFuelStops'");
    expect(wire).toMatch(/if \(!fuelStopsSetUp\(\{ file: o\.file, backup: o\.backup \}\)\) return \{\};/);
  });
});
