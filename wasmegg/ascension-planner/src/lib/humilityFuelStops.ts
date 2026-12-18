import { ei } from 'lib';
import { readPlayerData } from 'lib/mission-optimizer/player-data';
import type { HumilityMissionsFile } from './humilityMissions';
import { ALL_SHIPS, DurationType, FUEL_REQUIREMENTS, Spaceship } from './missions';
import { DEFAULT_LAUNCHES } from './humilityShipsDefault';

/**
 * WHAT "FUEL STOPS SET UP" MEANS (Jordan, 17 Dec 2026, a spent-tank save that still got the wait and the rockets card; option A: fuel alone decides).
 * The wait for the ships (lib/humilityShipsWire.ts) and the rockets card only make sense when the player has set up fuel for the stop: a loaded humility
 * missions file with a visit, or a tank that covers the default plan's 3 launches of a ship that costs real fuel. Chicken One to Heavy cost only
 * Humility, which is free on the Path, so they never count (the old fallback to Chicken One Extended stood in for fuel). Ships already out
 * do not count either: they alone no longer start a wait. Wording is untouched: the wait is simply a no-op and the card is simply not shown.
 */

const EGG_OF: Record<string, ei.Egg> = {
  curiosity: ei.Egg.CURIOSITY,
  integrity: ei.Egg.INTEGRITY,
  resilience: ei.Egg.RESILIENCE,
  kindness: ei.Egg.KINDNESS,
};
const DURATIONS: readonly DurationType[] = [DurationType.EPIC, DurationType.LONG, DurationType.SHORT];

/** Whether the save's readable tank covers `DEFAULT_LAUNCHES` launches of a flown ship that needs at least one fuel other than Humility. */
export function tankCoversRealLaunches(backup: ei.IBackup | null | undefined): boolean {
  if (!backup) return false;
  const data = readPlayerData(backup);
  const tank = data?.tankFuels;
  if (!data || !tank) return false;
  const standardPermit = (backup.game?.permitLevel ?? 0) !== 1;
  for (const ship of ALL_SHIPS) {
    if (ship === Spaceship.CHICKEN_ONE || (standardPermit && ship > Spaceship.BCR)) continue;
    if (data.shipsConfig.shipVisibility[ship as unknown as ei.MissionInfo.Spaceship] !== true) continue;
    for (const duration of DURATIONS) {
      const real = FUEL_REQUIREMENTS[ship][duration].filter(r => EGG_OF[r.egg] !== undefined);
      if (real.length && real.every(r => (tank.get(EGG_OF[r.egg]) ?? 0) >= r.amount * DEFAULT_LAUNCHES)) return true;
    }
  }
  return false;
}

const hasVisit = (file: HumilityMissionsFile | null | undefined): boolean => (file?.visits?.length ?? 0) > 0;

/** A loaded missions-file visit, or a tank that covers real launches. Pure. */
export function fuelStopsSetUp(o: { file: HumilityMissionsFile | null | undefined; backup: ei.IBackup | null | undefined }): boolean {
  return hasVisit(o.file) || tankCoversRealLaunches(o.backup);
}

/** A readable tank holding none of the four fuels (an unreadable one is not "spent"). */
export function tankIsSpent(tank: ReadonlyMap<ei.Egg, number> | null | undefined): boolean {
  if (!tank) return false;
  for (const egg of Object.values(EGG_OF)) if ((tank.get(egg) ?? 0) > 0) return false;
  return true;
}

/** The rockets card is not shown for a readable, spent tank with no file visit. Before the save is read (`tankFuels` undefined) it is shown as before. */
export function rocketsCardHidden(o: { file: HumilityMissionsFile | null | undefined; tankFuels: ReadonlyMap<ei.Egg, number> | null | undefined }): boolean {
  return !hasVisit(o.file) && tankIsSpent(o.tankFuels);
}
