import type { ei } from 'lib';
import { HumilityMissionsError, launchSchedule, resolveLaunches, type HumilityMissionsVisit } from './humilityMissions';
import { missionsOut } from './missionsOut';

/**
 * humility-stay, ships (Jordan, 11 Dec 2026: "for the sending ships part you can have it wait for ships"): what the Humility visit
 * waits for, as the two SearchInputs it fills. The sim waits on Humility for the longer of the two, at its own arrival.
 *
 * - `forSeconds` (`SearchInputs.humilityStayForSeconds`): the visit's launch plan (the humility missions store's file,
 *   `useHumilityMissionsStore().file.visits`, the visit for the leg's first Humility stop): its makespan,
 *   `launchSchedule(resolveLaunches(visit), ftlLevel).totalSeconds`, counted from the arrival on Humility (the ships go out on
 *   arrival). A visit whose launches do not read is left out, not thrown.
 * - `shipsBackAt` (`SearchInputs.humilityShipsBackAt`): when the last ship already out in the save is back
 *   (`missionsOut(backup, planStart)`), unix seconds. The sim waits from its arrival until then; back by the arrival, no wait.
 *
 * Each is present only when there is something to wait for; `{}` when there is nothing.
 *
 * How UI calls it (from the store's side; src/search and src/auto must not import stores):
 *   const s = humilityShipsStaySeconds({
 *     visit: humilityMissions.file?.visits.find(v => v.visitId === firstHumilityVisitId) ?? null,
 *     ftlLevel: context.epicResearchLevels['afx_mission_time'] ?? 0,
 *     backup: inputs.context.rawBackup as ei.IBackup,
 *     planStart: inputs.planStart,   // unix seconds
 *   });
 *   if (s.forSeconds !== undefined) inputs.humilityStayForSeconds = s.forSeconds;
 *   if (s.shipsBackAt !== undefined) inputs.humilityShipsBackAt = s.shipsBackAt;
 * (only when defined, so the keys of a plan without them stay what they were).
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
}): { forSeconds?: number; shipsBackAt?: number } {
  const out: { forSeconds?: number; shipsBackAt?: number } = {};
  if (o.visit) {
    try {
      const launches = resolveLaunches(o.visit);
      const seconds = launches.length ? launchSchedule(launches, o.ftlLevel).totalSeconds : 0;
      if (seconds > 0 && Number.isFinite(seconds)) out.forSeconds = seconds;
    } catch (e) {
      if (!(e instanceof HumilityMissionsError)) throw e;
    }
  }
  const back = missionsOut(o.backup, o.planStart);
  if (back.length) out.shipsBackAt = back[back.length - 1].returnAt;
  return out;
}
