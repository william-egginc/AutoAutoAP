import { ei } from 'lib';
import { readPlayerData } from 'lib/mission-optimizer/player-data';
import { ALL_SHIPS, DurationType, FUEL_REQUIREMENTS, Spaceship } from './missions';
import type { ResolvedLaunch } from './humilityMissions';

/**
 * "Wait for ships, then shift" with NO humility missions file loaded (Jordan, 13 Dec 2026: option A; Tables' spec
 * notes/humility-wait-default-2026-12-13.md): the launch plan the wait assumes. Three launches, one per slot (the tracker's SHIP_LAUNCHES;
 * the scheduler's three slots), so the wait is one mission's length; the best ship the save has flown, at the longest length the tank covers.
 *
 * - Which ship: the mission optimizer's own rule (`readPlayerData`, lib/mission-optimizer/player-data.ts): a ship counts if the save has launched
 *   it (the Henliner only on the Path), Chicken One always does. Best first = ALL_SHIPS' order.
 * - Which length: Extended, then Standard, then Short, the first whose 3 launches the tank covers (Curiosity, Integrity, Resilience, Kindness;
 *   Humility is free on the Path). Not even 3 Shorts: one ship down, ending at Chicken One (Humility only).
 * - Short-side fallbacks (staying too long holds the whole route on Humility; leaving early only leaves landed ships in their slot): an unreadable
 *   tank (an old or partial save) = Short, no fuel check; a Standard permit (`permitLevel !== 1`) caps the ship at the BCR (wiki only, UNCONFIRMED);
 *   no save the optimizer can read = null (no default, as before).
 * - Mission-duration events are not known ahead, so they are ignored (during one the wait is too long: the one case that leans long).
 * The wait itself is `launchSchedule` of this plan, the same formula the file path uses (humilityShipsWire.ts).
 */

/** The launch count of the default plan, one per slot. */
export const DEFAULT_LAUNCHES = 3;

const EGG_OF: Record<string, ei.Egg> = {
  curiosity: ei.Egg.CURIOSITY,
  integrity: ei.Egg.INTEGRITY,
  resilience: ei.Egg.RESILIENCE,
  kindness: ei.Egg.KINDNESS,
};

/** Longest first. */
const LENGTHS: readonly DurationType[] = [DurationType.EPIC, DurationType.LONG, DurationType.SHORT];

export function defaultLaunchPlan(backup: ei.IBackup | null | undefined, _ftlLevel: number): ResolvedLaunch[] | null {
  if (!backup) return null;
  const data = readPlayerData(backup);
  if (!data) return null;
  const standardPermit = (backup.game?.permitLevel ?? 0) !== 1;
  const visible = (ship: Spaceship): boolean => ship === Spaceship.CHICKEN_ONE || data.shipsConfig.shipVisibility[ship as unknown as ei.MissionInfo.Spaceship] === true;
  const ships = ALL_SHIPS.filter(s => visible(s) && (!standardPermit || s <= Spaceship.BCR));
  const covers = (ship: Spaceship, duration: DurationType): boolean => {
    const tank = data.tankFuels;
    if (!tank) return true;
    for (const req of FUEL_REQUIREMENTS[ship][duration]) {
      const egg = EGG_OF[req.egg];
      if (egg === undefined) continue; // Humility: free on the Path
      if ((tank.get(egg) ?? 0) < req.amount * DEFAULT_LAUNCHES) return false;
    }
    return true;
  };
  const launch = (ship: Spaceship, duration: DurationType): ResolvedLaunch[] => [{ ship, duration, targetAfxId: 0, count: DEFAULT_LAUNCHES }];
  // No readable tank: Short of the best ship, no fuel check.
  if (!data.tankFuels) return launch(ships[0] ?? Spaceship.CHICKEN_ONE, DurationType.SHORT);
  for (const ship of ships) for (const duration of LENGTHS) if (covers(ship, duration)) return launch(ship, duration);
  return launch(Spaceship.CHICKEN_ONE, DurationType.EPIC);
}
