import type { ei } from 'lib';
import { HumilityMissionsError, launchSchedule, resolveLaunches, type HumilityMissionsVisit } from './humilityMissions';
import { missionsOut } from './missionsOut';

/**
 * humility-stay, ships (Jordan, 11 Dec 2026: "for the sending ships part you can have it wait for ships"): how long the Humility
 * visit waits on Humility for the ships, in seconds, for `SearchInputs.humilityStayForSeconds`. Undefined when there is nothing
 * to wait for: leave the input unset then, so the route is the one without the ships stay.
 *
 * The longer of:
 * - the visit's launch plan (the humility missions store's file, `useHumilityMissionsStore().file.visits`, the visit for the
 *   leg's first Humility stop): its makespan, `launchSchedule(resolveLaunches(visit), ftlLevel).totalSeconds`, counted from the
 *   arrival on Humility (the ships go out on arrival). A visit whose launches do not read is left out, not thrown.
 * - the ships already out in the save (`missionsOut(backup, planStart)`): until the last is back, counted from the plan start.
 *   For a save already on Humility the arrival IS the plan start, so this is exact; for a visit later in the plan it is an upper
 *   bound (the sim counts the seconds from its arrival, and some of them have already passed by then).
 *
 * How UI calls it (the store's inputs, not from src/search or src/auto, which must not import stores):
 *   humilityShipsStaySeconds({
 *     visit: humilityMissions.file?.visits.find(v => v.visitId === firstHumilityVisitId) ?? null,
 *     ftlLevel: context.epicResearchLevels['afx_mission_time'] ?? 0,
 *     backup: inputs.context.rawBackup as ei.IBackup,
 *     planStart: inputs.planStart,   // unix seconds
 *   })
 * and puts the result in `SearchInputs.humilityStayForSeconds` (only when defined) with the ships mode on.
 */
export function humilityShipsStaySeconds(o: {
  /** The leg's first Humility visit from the humility missions file; null or absent when none is loaded. */
  visit?: HumilityMissionsVisit | null;
  /** Epic research FTL drive upgrades (`afx_mission_time`). */
  ftlLevel: number;
  /** The save, for its ships already out. */
  backup?: ei.IBackup | null;
  /** The plan start, unix seconds. */
  planStart: number;
}): number | undefined {
  let seconds = 0;
  if (o.visit) {
    try {
      const launches = resolveLaunches(o.visit);
      if (launches.length) seconds = Math.max(seconds, launchSchedule(launches, o.ftlLevel).totalSeconds);
    } catch (e) {
      if (!(e instanceof HumilityMissionsError)) throw e;
    }
  }
  const out = missionsOut(o.backup, o.planStart);
  if (out.length) seconds = Math.max(seconds, out[out.length - 1].returnAt - o.planStart);
  return seconds > 0 && Number.isFinite(seconds) ? seconds : undefined;
}
