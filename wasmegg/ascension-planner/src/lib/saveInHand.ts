import type { ei } from 'lib';

/**
 * The save an ID load just fetched (App.vue submitPlayerId), to set the Auto Planner up from without downloading
 * it again (29 Nov 2026 review): only when it was marked for this account and the loaded save is this account's.
 */
export function saveInHandFor(
  markedFor: string,
  playerId: string,
  raw: ei.IBackup | null | undefined
): ei.IBackup | undefined {
  if (!markedFor || markedFor !== playerId || !raw || raw.eiUserId !== playerId) return undefined;
  return raw;
}
