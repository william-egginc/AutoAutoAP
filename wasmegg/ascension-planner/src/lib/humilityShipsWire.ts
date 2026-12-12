import type { ei } from 'lib';
import { humilityShipsStaySeconds } from './humilityShipsStay';
import type { HumilityMissionsFile } from './humilityMissions';

/**
 * humility-stay, ships (11 Dec 2026), page side: the two SearchInputs Tables' `humilityShipsStaySeconds` fills, only while the wait for the
 * ships is on (`on`: lib/sendShipsSetting.ts `humilityShipsOn`, the mode 'wait'), else `{}` so every key stays what it was. The launch plan is the loaded
 * humility missions file's FIRST visit (lowest `visitIndex`: the leg's first Humility stop); the ships already out come from the save.
 */
export function shipsStayInputs(o: {
  on: boolean;
  file: HumilityMissionsFile | null | undefined;
  ftlLevel: number;
  backup: ei.IBackup | null | undefined;
  planStart: number;
}): { humilityStayForSeconds?: number; humilityShipsBackAt?: number } {
  if (!o.on) return {};
  const visits = o.file?.visits ?? [];
  const first = visits.length ? visits.reduce((a, b) => (b.visitIndex < a.visitIndex ? b : a)) : null;
  const s = humilityShipsStaySeconds({ visit: first, ftlLevel: o.ftlLevel, backup: o.backup, planStart: o.planStart });
  return {
    ...(s.forSeconds !== undefined ? { humilityStayForSeconds: s.forSeconds } : {}),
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
