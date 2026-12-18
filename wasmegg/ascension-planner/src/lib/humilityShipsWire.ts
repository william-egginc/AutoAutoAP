import type { ei } from 'lib';
import { humilityShipsStaySeconds } from './humilityShipsStay';
import { launchSchedule, type HumilityMissionsFile } from './humilityMissions';
import { defaultLaunchPlan } from './humilityShipsDefault';
import { fuelStopsSetUp } from './humilityFuelStops';

/**
 * humility-stay, ships (11 Dec 2026), page side: the two SearchInputs Tables' `humilityShipsStaySeconds` fills, only while the wait for the
 * ships is on (`on`: lib/sendShipsSetting.ts `humilityShipsOn`, the mode 'wait'), else `{}` so every key stays what it was. The launch plan is the loaded
 * humility missions file's FIRST visit (lowest `visitIndex`: the leg's first Humility stop); the ships already out come from the save.
 * With NO file (no visit), 13 Dec 2026 (Jordan: option A): a standard launch plan is assumed, whether or not ships are out
 * (lib/humilityShipsDefault.ts); the sim waits for the later of that and the ships' return.
 */
export function shipsStayInputs(o: {
  on: boolean;
  file: HumilityMissionsFile | null | undefined;
  ftlLevel: number;
  backup: ei.IBackup | null | undefined;
  planStart: number;
}): { humilityStayForSeconds?: number; humilityShipsBackAt?: number } {
  if (!o.on) return {};
  // No fuel stops set up (17 Dec 2026, Jordan): the wait is a no-op, ships already out included (lib/humilityFuelStops.ts).
  if (!fuelStopsSetUp({ file: o.file, backup: o.backup })) return {};
  const visits = o.file?.visits ?? [];
  const first = visits.length ? visits.reduce((a, b) => (b.visitIndex < a.visitIndex ? b : a)) : null;
  const s = humilityShipsStaySeconds({ visit: first, ftlLevel: o.ftlLevel, backup: o.backup, planStart: o.planStart });
  let forSeconds = s.forSeconds;
  if (!first) {
    const plan = defaultLaunchPlan(o.backup, o.ftlLevel);
    const seconds = plan ? launchSchedule(plan, o.ftlLevel).totalSeconds : 0;
    if (seconds > 0 && Number.isFinite(seconds)) forSeconds = seconds;
  }
  return {
    ...(forSeconds !== undefined ? { humilityStayForSeconds: forSeconds } : {}),
    ...(s.shipsBackAt !== undefined ? { humilityShipsBackAt: s.shipsBackAt } : {}),
  };
}

/** The result key's parts for it (`hships:<seconds>`, `hback:<unix seconds>`), only when set. */
export function shipsKeyParts(s: { humilityStayForSeconds?: number; humilityShipsBackAt?: number }): string[] {
  return [
    ...(s.humilityStayForSeconds != null ? [`hships:${s.humilityStayForSeconds}`] : []),
    ...(s.humilityShipsBackAt != null ? [`hback:${s.humilityShipsBackAt}`] : []),
  ];
}
