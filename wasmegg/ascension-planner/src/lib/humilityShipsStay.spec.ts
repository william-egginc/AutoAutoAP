// humility-stay, ships (11 Dec 2026): how long the Humility visit waits for the ships (SearchInputs.humilityStayForSeconds).
import { describe, expect, it } from 'vitest';
import { ei } from 'lib';
import { humilityShipsStaySeconds } from './humilityShipsStay';
import { launchSchedule, resolveLaunches, type HumilityMissionsVisit } from './humilityMissions';

const START = 1_800_000_000;
const visit = (launches: unknown[]): HumilityMissionsVisit =>
  ({ visitId: 'shift_0000000', visitIndex: 0, label: 'H1', launches }) as unknown as HumilityMissionsVisit;
const PLAN = visit([
  { ship: 'HENERPRISE', duration: 'LONG', targetAfxId: 25, count: 4 },
  { ship: 'ATREGGIES', duration: 'EPIC', targetAfxId: 25, count: 2 },
]);
const mission = (o: Partial<ei.IMissionInfo>) =>
  ({
    ship: ei.MissionInfo.Spaceship.CHICKEN_ONE,
    type: ei.MissionInfo.MissionType.VIRTUE,
    status: ei.MissionInfo.Status.EXPLORING,
    startTimeDerived: START - 3600,
    durationSeconds: 7200,
    ...o,
  }) as ei.IMissionInfo;
const backup = (list: ei.IMissionInfo[]) => ({ artifactsDb: { missionInfos: list } }) as unknown as ei.IBackup;

describe('humilityShipsStaySeconds', () => {
  it('nothing to wait for: no launch plan and no ships out (or all back by the start)', () => {
    expect(humilityShipsStaySeconds({ ftlLevel: 0, planStart: START })).toBeUndefined();
    expect(humilityShipsStaySeconds({ visit: null, backup: null, ftlLevel: 0, planStart: START })).toBeUndefined();
    expect(
      humilityShipsStaySeconds({ backup: backup([mission({ startTimeDerived: START - 9000, durationSeconds: 3600 })]), ftlLevel: 0, planStart: START })
    ).toBeUndefined();
    expect(humilityShipsStaySeconds({ visit: visit([]), ftlLevel: 0, planStart: START })).toBeUndefined();
  });

  it("a launch plan: its makespan (launchSchedule's totalSeconds at the FTL level), from arrival", () => {
    for (const ftl of [0, 30, 60]) {
      const expected = launchSchedule(resolveLaunches(PLAN), ftl).totalSeconds;
      expect(expected).toBeGreaterThan(0);
      expect(humilityShipsStaySeconds({ visit: PLAN, ftlLevel: ftl, planStart: START })).toBe(expected);
    }
  });

  it('ships already out: until the last one is back, counted from the plan start', () => {
    const out = backup([mission({ durationSeconds: 20_000 }), mission({ durationSeconds: 7200 })]);
    expect(humilityShipsStaySeconds({ backup: out, ftlLevel: 0, planStart: START })).toBe(20_000 - 3600);
  });

  it('both: the longer of the two', () => {
    const makespan = launchSchedule(resolveLaunches(PLAN), 0).totalSeconds;
    const short = backup([mission({ durationSeconds: 3600 + 60 })]);
    expect(humilityShipsStaySeconds({ visit: PLAN, backup: short, ftlLevel: 0, planStart: START })).toBe(makespan);
    const long = backup([mission({ durationSeconds: 3600 + makespan + 500 })]);
    expect(humilityShipsStaySeconds({ visit: PLAN, backup: long, ftlLevel: 0, planStart: START })).toBe(makespan + 500);
  });

  it('a launch plan that does not read (an unknown ship) is left out, not thrown', () => {
    const bad = visit([{ ship: 'CHICKEN_TWELVE', duration: 'LONG', targetAfxId: 25, count: 1 }]);
    expect(humilityShipsStaySeconds({ visit: bad, ftlLevel: 0, planStart: START })).toBeUndefined();
  });
});
