/**
 * "WAIT FOR SHIPS, THEN SHIFT" WITH NO MISSIONS FILE (Jordan, 13 Dec 2026: option A; Tables' spec notes/humility-wait-default-2026-12-13.md): when the
 * mode is on and no file is loaded, the wait assumes a standard launch plan: 3 launches of the best ship the save has flown, at the longest length the
 * tank covers (Extended, then Standard, then Short; Humility is free on the Path), via the same `launchSchedule` the file path uses. Short-side
 * fallbacks: no readable tank = Short with no fuel check; a Standard permit caps the ship at BCR (wiki only, unconfirmed); no launches = Chicken One;
 * no save = nothing. Ships already out stay as they were (`humilityShipsBackAt`); the sim waits for the later of the two.
 */
import { describe, expect, it } from 'vitest';
import { ei } from 'lib';
import { defaultLaunchPlan } from './humilityShipsDefault';
import { shipsStayInputs } from './humilityShipsWire';
import { launchSchedule } from './humilityMissions';

const S = ei.MissionInfo.Spaceship;
const START = 1_800_000_000;
const T = 1e12;
const B = 1e9;
const M = 1e6;

/** Tank positions (lib/mission-optimizer/player-data.ts): Curiosity 20, Integrity 21, Humility 22, Resilience 23, Kindness 24. */
const tank = (o: { cu?: number; ki?: number; re?: number; inte?: number; hu?: number }): number[] => {
  const t = new Array<number>(25).fill(0);
  t[20] = o.cu ?? 0;
  t[21] = o.inte ?? 0;
  t[22] = o.hu ?? 0;
  t[23] = o.re ?? 0;
  t[24] = o.ki ?? 0;
  return t;
};
interface Save {
  flown?: ei.MissionInfo.Spaceship[];
  homeOnly?: ei.MissionInfo.Spaceship[];
  permit?: number;
  tank?: number[] | null;
  out?: ei.IMissionInfo[];
}
const save = (o: Save = {}): ei.IBackup =>
  ({
    game: { permitLevel: o.permit ?? 1 },
    artifactsDb: {
      missionArchive: [
        ...(o.flown ?? []).map(ship => ({ ship, status: ei.MissionInfo.Status.COMPLETE, type: ei.MissionInfo.MissionType.VIRTUE })),
        ...(o.homeOnly ?? []).map(ship => ({ ship, status: ei.MissionInfo.Status.COMPLETE, type: ei.MissionInfo.MissionType.STANDARD })),
      ],
      missionInfos: o.out ?? [],
    },
    ...(o.tank === null ? {} : { virtue: { afx: { tankFuels: o.tank ?? tank({ cu: 1e15, ki: 1e15, re: 1e15, inte: 1e15 }) } } }),
  }) as unknown as ei.IBackup;
const seconds = (b: ei.IBackup, ftl: number) => {
  const plan = defaultLaunchPlan(b, ftl);
  return plan ? launchSchedule(plan, ftl).totalSeconds : null;
};
const ALL = [S.CHICKEN_ONE, S.CHICKEN_NINE, S.CHICKEN_HEAVY, S.BCR, S.MILLENIUM_CHICKEN, S.CORELLIHEN_CORVETTE, S.GALEGGTICA, S.CHICKFIANT, S.VOYEGGER, S.HENERPRISE];

describe("Tables' worked examples (3 launches each)", () => {
  it('Pro, FTL 60, has flown the Henerprise, the tank covers Extended: 3 Extended Henerprises, 38 h 24 m', () => {
    const b = save({ flown: ALL, tank: tank({ cu: 75 * T, ki: 75 * T, re: 60 * T }) });
    expect(seconds(b, 60)).toBeCloseTo(138_240, 3);
  });
  it('the same with only 50T Resilience (Extended needs 60T): Standard Henerprise, 19 h 12 m', () => {
    const b = save({ flown: ALL, tank: tank({ cu: 75 * T, ki: 75 * T, re: 50 * T }) });
    expect(seconds(b, 60)).toBeCloseTo(69_120, 3);
  });
  it('Pro, FTL 30, the best flown ship is the Corvette: Extended Corvette, 16 h 48 m (86,400 x 0.7, not exact in floating point)', () => {
    const b = save({ flown: [S.CHICKEN_ONE, S.CHICKEN_NINE, S.CHICKEN_HEAVY, S.BCR, S.MILLENIUM_CHICKEN, S.CORELLIHEN_CORVETTE], tank: tank({ inte: 30 * B }) });
    expect(seconds(b, 30)).toBeCloseTo(60_480, 3);
  });
  it('Standard permit, has flown the Henerprise at home: capped at BCR, Extended, 8 h', () => {
    const b = save({ permit: 0, flown: [S.CHICKEN_ONE, S.BCR], homeOnly: [S.HENERPRISE], tank: tank({ inte: 90 * M }) });
    expect(seconds(b, 0)).toBeCloseTo(28_800, 3);
  });
  it('Pro, FTL 60, Henerprise, an old save with no tank data: Short Henerprise with no fuel check, 9 h 36 m', () => {
    const b = save({ flown: ALL, tank: null });
    expect(seconds(b, 60)).toBeCloseTo(34_560, 3);
  });
});

describe('the fallbacks', () => {
  it('no launches at all: Chicken One, Extended, 2 h (its fuel is Humility only)', () => {
    expect(seconds(save({ tank: tank({}) }), 0)).toBeCloseTo(7_200, 3);
  });
  it('a tank too thin for the best ships: one ship down until one fits (the ships that cost only Humility always fit: Chicken Heavy here, Chicken One if only it was flown)', () => {
    const thin = (flown: ei.MissionInfo.Spaceship[]) => save({ flown, tank: tank({ cu: 1, ki: 1, re: 1, inte: 1 }) });
    const heavy = defaultLaunchPlan(thin(ALL), 60)!;
    expect([heavy[0].ship, heavy[0].duration]).toEqual([S.CHICKEN_HEAVY, 3]);
    expect(defaultLaunchPlan(thin([S.CHICKEN_ONE]), 60)![0].ship).toBe(S.CHICKEN_ONE);
  });
  it('no save, or one the optimizer cannot read (no game or artifacts data): nothing', () => {
    expect(defaultLaunchPlan(null as never, 0)).toBeNull();
    expect(defaultLaunchPlan({} as ei.IBackup, 0)).toBeNull();
    expect(defaultLaunchPlan({ game: {} } as ei.IBackup, 0)).toBeNull();
  });
  it('the Henliner counts only when it was flown on the Path (the optimizer\'s own rule)', () => {
    const home = save({ flown: ALL, homeOnly: [S.ATREGGIES], tank: tank({ cu: 1e15, ki: 1e15, re: 1e15, inte: 1e15 }) });
    expect(defaultLaunchPlan(home, 0)![0].ship).toBe(S.HENERPRISE);
    const path = save({ flown: [...ALL, S.ATREGGIES], tank: tank({ cu: 1e15, ki: 1e15, re: 1e15, inte: 1e15 }) });
    expect(defaultLaunchPlan(path, 0)![0].ship).toBe(S.ATREGGIES);
  });
  it('three launches in one entry: one per slot, so the wait is one mission\'s length', () => {
    const plan = defaultLaunchPlan(save({ flown: ALL }), 0)!;
    expect(plan).toHaveLength(1);
    expect(plan[0].count).toBe(3);
  });
});

describe('shipsStayInputs: the default when no file is loaded (whether or not ships are out)', () => {
  const on = (o: Partial<Parameters<typeof shipsStayInputs>[0]> & { backup: ei.IBackup | null }) => shipsStayInputs({ on: true, file: null, ftlLevel: 60, planStart: START, ...o });
  const b = () => save({ flown: ALL, tank: tank({ cu: 75 * T, ki: 75 * T, re: 60 * T }) });
  it('the QA Dec 4 shape, no file and no ships out, goes from {} to a real stay', () => {
    expect(on({ backup: b() })).toEqual({ humilityStayForSeconds: expect.closeTo(138_240, 3) });
  });
  it('ships out and no file: both inputs, the default and shipsBackAt (the sim waits for the later)', () => {
    const out = save({ flown: ALL, tank: tank({ cu: 75 * T, ki: 75 * T, re: 60 * T }), out: [{ ship: 0, type: ei.MissionInfo.MissionType.VIRTUE, status: ei.MissionInfo.Status.EXPLORING, startTimeDerived: START - 600, durationSeconds: 3600 + 600 }] });
    const r = on({ backup: out });
    expect(r.humilityStayForSeconds).toBeCloseTo(138_240, 3);
    expect(r.humilityShipsBackAt).toBe(START + 3600);
  });
  it('ships that were back before the plan start: the default only', () => {
    const back = save({ flown: ALL, tank: tank({ cu: 75 * T, ki: 75 * T, re: 60 * T }), out: [{ ship: 0, type: ei.MissionInfo.MissionType.VIRTUE, status: ei.MissionInfo.Status.EXPLORING, startTimeDerived: START - 9000, durationSeconds: 3600 }] });
    const r = on({ backup: back });
    expect(r.humilityStayForSeconds).toBeCloseTo(138_240, 3);
    expect('humilityShipsBackAt' in r).toBe(false);
  });
  it('the FTL level is the page\'s (ftlLevel), not a guess', () => {
    expect(on({ backup: b(), ftlLevel: 0 }).humilityStayForSeconds).toBeCloseTo(345_600, 3);
  });
  it('a file with a first visit still wins, unchanged; an empty file has no visit, so the default', () => {
    const visit = { visitId: 'v', visitIndex: 0, label: 'H1', launches: [{ ship: 'HENERPRISE', duration: 'LONG', targetAfxId: 25, count: 2 }] };
    const withFile = on({ backup: b(), file: { visits: [visit] } as never });
    expect(withFile.humilityStayForSeconds).not.toBeCloseTo(138_240, 0);
    expect(on({ backup: b(), file: { visits: [] } as never }).humilityStayForSeconds).toBeCloseTo(138_240, 3);
  });
  it('mode off: nothing; no save: nothing (as today)', () => {
    expect(shipsStayInputs({ on: false, file: null, ftlLevel: 60, backup: b(), planStart: START })).toEqual({});
    expect(on({ backup: null })).toEqual({});
  });
  it('the key part is the same hships:<seconds>', async () => {
    const { shipsKeyParts } = await import('./humilityShipsWire');
    expect(shipsKeyParts(on({ backup: b() }))).toEqual([`hships:${on({ backup: b() }).humilityStayForSeconds}`]);
  });
});
